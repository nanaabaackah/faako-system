import { Router } from "express";
import { z } from "zod";
import {
  createErrorResponse,
  createSuccessResponse,
} from "@faako/api-contracts";
import { ContentError } from "../content/schema.js";
// Manual bootstrap and historical subject-bound invitation clients remain
// supported. Routine staff invitations accept email (and optionally role) only.
const issue = z
  .object({
    subject: z.string().trim().min(1).max(255),
    approvalReference: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{2,119}$/),
    role: z.enum(['owner','editor']).default('editor'),
    sendEmail: z.boolean().default(false),
    recipientEmail: z.string().trim().email().max(254).optional(),
  })
  .strict()
  .refine((input) => input.sendEmail ? Boolean(input.recipientEmail) : input.recipientEmail === undefined,
    { path: ["recipientEmail"], message: "Recipient email is required only for email delivery." });
const emailIssue = z.object({
  recipientEmail: z.string().trim().email().max(254),
  role: z.enum(["editor","owner"]).default("editor"),
}).strict();
export function invitationRoutes(service, auth) {
  const router = Router();
  const send = (req, res, result) =>
    res
      .set("Cache-Control", "private, no-store")
      .json(createSuccessResponse(result, { requestId: req.requestId }));
  router.get("/activation", auth.requireAccessIdentity, async (req, res) =>
    send(req, res, await service.identityStatus(req.accessIdentity)),
  );
  router.post(
    "/activation/initial-superadmin",
    auth.requireAccessIdentity,
    auth.requireAccessMutation,
    async (req, res) => {
      z.object({ confirmed: z.literal(true) }).strict().parse(req.body);
      send(req, res, await service.activateInitialSuperadmin(req.accessIdentity, req.requestId));
    },
  );
  router.post(
    "/activation/preview",
    auth.requireAccessIdentity,
    auth.requireAccessMutation,
    async (req, res) => {
      const input = z
        .object({ code: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
        .strict()
        .parse(req.body);
      send(req, res, await service.preview(req.accessIdentity, input.code));
    },
  );
  router.post(
    "/activation/claim",
    auth.requireAccessIdentity,
    auth.requireAccessMutation,
    async (req, res) => {
      const input = z
        .object({ code: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
        .strict()
        .parse(req.body);
      send(
        req,
        res,
        await service.claim(req.accessIdentity, input.code, req.requestId),
      );
    },
  );
  router.post(
    "/activation/owner-invitation",
    auth.requireAccessIdentity,
    auth.requireAccessMutation,
    async (req, res) =>
      send(
        req,
        res,
        await service.issue({
          ...issue.parse(req.body),
          identity: req.accessIdentity,
          requestId: req.requestId,
        }),
      ),
  );
  router.post(
    "/activation/owner-invitation/:id/revoke",
    auth.requireAccessIdentity,
    auth.requireAccessMutation,
    async (req, res) =>
      send(
        req,
        res,
        await service.revoke({
          identity: req.accessIdentity,
          id: z.string().uuid().parse(req.params.id),
          requestId: req.requestId,
        }),
      ),
  );
  router.get(
    "/invitations",
    auth.requireStaff,
    auth.requirePermission('staff.manage'),
    async (req, res) =>
      send(req, res, { items: await service.list(req.staff), emailAvailable: Boolean(service.deliveryConfig) }),
  );
  router.post(
    "/invitations",
    auth.requireStaff,
    auth.requireMutation,
    auth.requirePermission('staff.manage'),
    async (req, res) =>
      send(
        req,
        res,
        await service.issue({
          ...(req.body && Object.hasOwn(req.body, "subject")
            ? issue.parse(req.body)
            : { ...emailIssue.parse(req.body), sendEmail: true }),
          actor: req.staff,
          requestId: req.requestId,
        }),
      ),
  );
  router.post(
    "/invitations/:id/revoke",
    auth.requireStaff,
    auth.requireMutation,
    auth.requirePermission('staff.manage'),
    async (req, res) =>
      send(
        req,
        res,
        await service.revoke({
          actor: req.staff,
          id: z.string().uuid().parse(req.params.id),
          requestId: req.requestId,
        }),
      ),
  );
  router.use((error, req, res, next) => {
    if (!(error instanceof ContentError) && !(error instanceof z.ZodError))
      return next(error);
    res
      .status(error.status || 400)
      .json(
        createErrorResponse(
          {
            code:
              error instanceof ContentError ? error.code : "validation_error",
            message:
              error instanceof ContentError
                ? error.message
                : "Check the invitation details.",
          },
          { requestId: req.requestId },
        ),
      );
  });
  return router;
}
