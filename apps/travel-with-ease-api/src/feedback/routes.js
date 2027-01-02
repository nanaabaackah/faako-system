import { Router } from "express";
import { z } from "zod";
import { createErrorResponse, createSuccessResponse } from "@faako/api-contracts";
import { emailSchema } from "@faako/validation";
import { feedbackTokenPattern, requestIdFromToken } from "./capabilities.js";
import {
  FeedbackError, feedbackListSchema, feedbackSettingsSchema, feedbackSubmissionSchema, followUpSchema,
  standaloneRequestSchema, summaryQuerySchema,
} from "./schema.js";
import { settingsView } from "./repository.js";
import { ContentError } from "../content/schema.js";
import { randomUUID } from "node:crypto";
import { TripCloseout } from "../travel-plans/closeout.js";
import { TravelPlanError } from "../travel-plans/schema.js";
import { requestFailureFields } from "../security/safe-error-log.js";

const token = z.string().regex(feedbackTokenPattern);
const tokenSchema = z.object({ token }).strict();
const submitSchema = z.object({ token, feedback: feedbackSubmissionSchema }).strict();
const WINDOW_MS = 10 * 60_000;

// Limited per feedback link first, so travellers sharing one network never
// block each other, with a generous ceiling per address.
function linkLimits(limiter, perLink) {
  return [
    limiter({ limit: perLink * 10, windowMs: WINDOW_MS }),
    limiter({ limit: perLink, windowMs: WINDOW_MS, evictWhenFull: true,
      key: req => { const id = requestIdFromToken(req.body?.token); return id ? "feedback:" + id : "client:" + (req.ip || "unknown"); } }),
  ];
}

const failure = (res, req, status, code, message, extra = {}) =>
  res.status(status).json(createErrorResponse({ code, message, ...extra }, { requestId: req.requestId }));

export function feedbackPublicRoutes({ repository, allowedOrigins, limiter, logger }) {
  const router = Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "no-referrer");
    if (!allowedOrigins.includes(req.headers.origin) || !req.is("application/json")) return res.sendStatus(403);
    next();
  });
  const handle = (schema, fn) => async (req, res) => {
    try {
      const data = schema.parse(req.body);
      return res.json(createSuccessResponse(await fn(data, req), { requestId: req.requestId }));
    } catch (error) {
      if (error instanceof z.ZodError) return failure(res, req, 400, "validation_error", "Check your feedback.",
        { issues: error.issues.map(issue => ({ field: issue.path.slice(1).join("."), code: issue.code, message: issue.message })) });
      if (error instanceof FeedbackError) {
        if (error.status === 410) logger?.info?.({ eventName: "feedback.link_refused", requestId: req.requestId }, "Feedback link refused");
        return failure(res, req, error.status, error.code, error.message);
      }
      logger?.error?.({ ...requestFailureFields(req, error), eventName: "feedback.public_request_failed" }, "Feedback request failed");
      return failure(res, req, 503, "service_unavailable", "Feedback is temporarily unavailable.");
    }
  };
  const id = data => requestIdFromToken(data.token);
  router.post("/context", ...linkLimits(limiter, 30), handle(tokenSchema, data => repository.contextForToken(id(data), data.token)));
  router.post("/submit", ...linkLimits(limiter, 10), handle(submitSchema, (data, req) => repository.submitWithToken(id(data), data.token, data.feedback, req.requestId)));
  router.post("/withdraw", ...linkLimits(limiter, 10), handle(tokenSchema, (data, req) => repository.withdrawWithToken(id(data), data.token, req.requestId)));
  return router;
}

const idParam = z.string().uuid();
const actionSchema = z.object({ action: z.enum(["send", "resend", "cancel"]) }).strict();
const planSendSchema = z.object({ email: emailSchema }).strict();
// Kept for earlier screens. Cancelling or restoring now needs a reason and
// runs through the trip closeout rules; a key and version are optional here.
const cancelledSchema = z.object({
  cancelled: z.boolean(),
  reason: z.string().trim().min(1).max(500).optional(),
  expectedVersion: z.number().int().min(1).max(2147483646).optional(),
  idempotencyKey: z.string().uuid().optional(),
}).strict();

export function feedbackStaffRoutes({ repository, reviews = null, auth }) {
  const router = Router();
  const send = (req, res, data, status = 200) => res.status(status).json(createSuccessResponse(data, { requestId: req.requestId }));
  router.use(auth.requirePermission("feedback.read"));
  if (reviews) reviews.mount(router, { auth, send, idParam });
  router.get("/", async (req, res) => send(req, res, await repository.list(feedbackListSchema.parse(req.query))));
  router.get("/summary", async (req, res) => send(req, res, await repository.summary(summaryQuerySchema.parse(req.query))));
  router.get("/settings", async (req, res) => send(req, res, { settings: settingsView(await repository.settings()), staff: await repository.staffOptions() }));
  router.post("/settings", auth.requireMutation, auth.requirePermission("feedback.settings"), async (req, res) =>
    send(req, res, await repository.updateSettings(feedbackSettingsSchema.parse(req.body), req.staff, req.requestId)));
  router.post("/standalone", auth.requireMutation, auth.requirePermission("feedback.write"), async (req, res) =>
    send(req, res, await repository.createStandalone(standaloneRequestSchema.parse(req.body), req.staff, req.requestId), 201));
  router.get("/plans/:planId", auth.requirePermission("plans.read"), async (req, res) => send(req, res, await repository.planRecipients(idParam.parse(req.params.planId))));
  router.post("/plans/:planId/send", auth.requireMutation, auth.requirePermission("feedback.write"), auth.requirePermission("plans.read"), async (req, res) =>
    send(req, res, await repository.sendForPlan(idParam.parse(req.params.planId), planSendSchema.parse(req.body).email.toLowerCase(), req.staff, req.requestId), 201));
  router.post("/plans/:planId/cancelled", auth.requireMutation, auth.requirePermission("plans.approve"), async (req, res) => {
    const input = cancelledSchema.parse(req.body);
    const closeout = new TripCloseout(repository.pool, repository.organisationId, repository.environment);
    const state = await closeout.checklist(await closeout.referenceFor(idParam.parse(req.params.planId)), req.staff);
    if (Boolean(state.cancellation) === input.cancelled) return send(req, res, { cancelled: input.cancelled });
    if (!input.reason) throw new FeedbackError(400, "validation_error", input.cancelled ? "Give a reason for cancelling this trip." : "Give a reason for restoring this trip.");
    const version = input.expectedVersion ?? (await repository.pool.query("SELECT version FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2", [repository.organisationId, state.reference])).rows[0].version;
    const change = { expectedVersion: version, idempotencyKey: input.idempotencyKey ?? randomUUID(), reason: input.reason };
    await (input.cancelled ? closeout.cancel(state.reference, { ...change, overrides: [] }, req.staff, req.requestId) : closeout.restore(state.reference, change, req.staff, req.requestId));
    send(req, res, { cancelled: input.cancelled });
  });
  router.get("/:id", async (req, res) => send(req, res, await repository.detail(idParam.parse(req.params.id))));
  router.post("/:id/actions", auth.requireMutation, auth.requirePermission("feedback.write"), async (req, res) =>
    send(req, res, await repository.act(idParam.parse(req.params.id), actionSchema.parse(req.body).action, req.staff, req.requestId)));
  router.post("/:id/follow-ups", auth.requireMutation, auth.requirePermission("feedback.write"), async (req, res) =>
    send(req, res, await repository.addFollowUp(idParam.parse(req.params.id), followUpSchema.parse(req.body), req.staff, req.requestId), 201));

  router.use((error, req, res, next) => {
    if (!(error instanceof z.ZodError) && !(error instanceof FeedbackError) && !(error instanceof ContentError) && !(error instanceof TravelPlanError)) return next(error);
    return failure(res, req, error.status || 400, error.code || "validation_error",
      error instanceof z.ZodError ? "Check the feedback fields." : error.message,
      error instanceof z.ZodError ? { issues: error.issues.map(issue => ({ field: issue.path.join("."), code: issue.code, message: issue.message })) } : {});
  });
  return router;
}
