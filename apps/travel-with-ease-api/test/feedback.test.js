import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import express from "express";
import { readFeedbackConfig } from "../src/feedback/config.js";
import { createFeedbackCapabilities, requestIdFromToken } from "../src/feedback/capabilities.js";
import { feedbackSubmissionSchema, feedbackSettingsSchema, reviewDisplayName } from "../src/feedback/schema.js";
import { canDispatchFeedback, feedbackPayload } from "../src/feedback/outbox.js";
import { feedbackPublicRoutes, feedbackStaffRoutes } from "../src/feedback/routes.js";
import { feedbackTemplate } from "../src/notifications/enquiry-template.js";
import { transactionalDefaults, transactionalTemplateOptions } from "../src/notifications/transactional-templates.js";
import { isAllowedPortalApiRoute } from "../src/portal/proxy.js";
import { ROLE_PERMISSIONS } from "../src/auth/permissions.js";
import { contentForPage } from "../src/content/schema.js";

const secret = Buffer.alloc(32, 7).toString("base64url");
const key = Buffer.from(secret, "base64url");
const request = Object.freeze({
  id: "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b", organisation_id: "11111111-1111-4111-8111-111111111111", environment: "staging",
  generation: 1, recipient_email: "ama@example.com", recipient_name: "Ama Mensah", destination: "Lisbon", trip_end_date: "2027-02-19",
  status: "sent", expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
});

test("feedback stays off unless enabled with its own 32-byte secret", () => {
  assert.equal(readFeedbackConfig({ APP_ENV: "staging", TWE_FEEDBACK_LINK_SECRET: secret }), null);
  assert.throws(() => readFeedbackConfig({ APP_ENV: "staging", TWE_FEEDBACK_ENABLED: "true" }), /TWE_FEEDBACK_LINK_SECRET/);
  assert.throws(() => readFeedbackConfig({ APP_ENV: "staging", TWE_FEEDBACK_ENABLED: "true", TWE_FEEDBACK_LINK_SECRET: "short" }));
  assert.throws(() => readFeedbackConfig({ APP_ENV: "staging", TWE_FEEDBACK_ENABLED: "true", TWE_FEEDBACK_LINK_SECRET: secret, TWE_PROPOSAL_SHARING_SECRET: secret }), /distinct/);
  const staging = readFeedbackConfig({ APP_ENV: "staging", TWE_FEEDBACK_ENABLED: "true", TWE_FEEDBACK_LINK_SECRET: secret, TWE_PUBLIC_SITE_ORIGIN: "https://evil.example" });
  assert.equal(staging.siteOrigin, "https://staging.travelwitheasegh.com");
  assert.equal(readFeedbackConfig({ APP_ENV: "production", TWE_FEEDBACK_ENABLED: "true", TWE_FEEDBACK_LINK_SECRET: secret }).siteOrigin, "https://travelwitheasegh.com");
  assert.throws(() => readFeedbackConfig({ APP_ENV: "development", TWE_FEEDBACK_ENABLED: "true", TWE_FEEDBACK_LINK_SECRET: secret, TWE_PUBLIC_SITE_ORIGIN: "https://evil.example" }));
});

test("a feedback link opens only its own current, unexpired request", () => {
  let now = Date.now();
  const links = createFeedbackCapabilities({ environment: "staging", key }, () => now);
  const token = links.issue(request);
  assert.equal(requestIdFromToken(token), request.id);
  assert.equal(links.verify(request, token), true);
  assert.equal(links.verify({ ...request, generation: 2 }, token), false, "a resend revokes the earlier link");
  assert.equal(links.verify({ ...request, recipient_email: "kofi@example.com" }, token), false);
  assert.equal(links.verify({ ...request, id: "7f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b" }, token), false);
  assert.equal(links.verify({ ...request, environment: "production" }, token), false);
  assert.equal(createFeedbackCapabilities({ environment: "staging", key: Buffer.alloc(32, 8) }).verify(request, token), false);
  assert.equal(links.verify(request, token.slice(0, -1) + (token.endsWith("A") ? "B" : "A")), false);
  now += 31 * 86_400_000;
  assert.equal(links.verify(request, token), false, "expired");
  assert.equal(requestIdFromToken("v1.anything"), null);
});

test("submissions need a star rating; sharing needs a written review and is off by default", () => {
  const key = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b";
  assert.equal(feedbackSubmissionSchema.safeParse({ idempotencyKey: key }).success, false);
  assert.equal(feedbackSubmissionSchema.safeParse({ rating: 6, idempotencyKey: key }).success, false);
  const minimal = feedbackSubmissionSchema.parse({ rating: 4, review: "  ", privateNote: "", idempotencyKey: key });
  assert.deepEqual(JSON.parse(JSON.stringify(minimal)), { rating: 4, publishConsent: false, displayName: "initial", idempotencyKey: key });
  assert.equal(feedbackSubmissionSchema.safeParse({ rating: 5, publishConsent: true, idempotencyKey: key }).success, false);
  assert.equal(feedbackSubmissionSchema.safeParse({ rating: 5, review: "x".repeat(3001), idempotencyKey: key }).success, false);
  assert.equal(feedbackSubmissionSchema.safeParse({ rating: 5, extra: true, idempotencyKey: key }).success, false);
  assert.equal(reviewDisplayName("Ama Serwaa Mensah", "initial"), "Ama M.");
  assert.equal(reviewDisplayName("Ama Mensah", "first_name"), "Ama");
  assert.equal(reviewDisplayName("Ama Mensah", "anonymous"), "Travel With Ease traveller");
  assert.equal(reviewDisplayName("", "initial"), "Travel With Ease traveller");
});

test("settings are bounded: at most three reminders, links open 7 to 180 days", () => {
  const base = { enabled: true, requestDelayHours: 48, reminderIntervalDays: 7, maxReminders: 1, linkValidityDays: 30, followUpThreshold: 3, recipientStaffIds: [], expectedVersion: 0 };
  assert.equal(feedbackSettingsSchema.safeParse(base).success, true);
  for (const change of [{ maxReminders: 4 }, { linkValidityDays: 6 }, { linkValidityDays: 181 }, { requestDelayHours: 0 }, { followUpThreshold: 6 }]) {
    assert.equal(feedbackSettingsSchema.safeParse({ ...base, ...change }).success, false, JSON.stringify(change));
  }
});

test("feedback emails are editable, signed by Nana, and always keep the link and closing date", () => {
  for (const slug of ["feedback-request", "feedback-reminder", "feedback-thanks"]) {
    const option = transactionalTemplateOptions.find(item => item.slug === slug);
    assert.equal(option.group, "feedback");
    assert.equal(option.editable, true);
  }
  assert.equal(transactionalTemplateOptions.find(item => item.slug === "feedback-staff").editable, false);
  const url = "https://staging.travelwitheasegh.com/feedback#t=abc";
  const email = feedbackTemplate({ kind: "request", url, name: "Ama Mensah", destination: "Lisbon", endDate: "2027-02-19", openUntil: "21 March 2027", staging: true,
    copy: { ...transactionalDefaults["feedback-request"], message: "Short note." } });
  assert.equal(email.subject, "[STAGING] How was your Lisbon trip, Ama?");
  assert.match(email.text, /Hello Ama,/);
  assert.match(email.text, /Talk soon,\nNana/);
  assert.ok(email.text.includes(url) && email.html.includes("works until 21 March 2027"));
  const thanks = feedbackTemplate({ kind: "thanks", name: "", destination: "", openUntil: "21 March 2027" });
  assert.equal(thanks.subject, "Thank you");
  assert.doesNotMatch(thanks.html, /href="https:\/\/staging/);
  const staff = feedbackTemplate({ kind: "staff", url: "https://portal.example/", rating: 2, followUp: true });
  assert.equal(staff.subject, "Travel With Ease — Feedback needs follow-up");
  assert.doesNotMatch(staff.text, /Ama|Mensah|ama@example/);
});

test("staging feedback email goes only to the test mailbox; production to the traveller", () => {
  const links = createFeedbackCapabilities({ environment: "staging", key });
  const config = { environment: "staging", from: "Travel With Ease <hello@travelwitheasegh.com>", portalOrigin: "https://portal.travelwitheasegh.com" };
  const linkConfig = { environment: "staging", siteOrigin: "https://staging.travelwitheasegh.com" };
  const payload = feedbackPayload({ config, linkConfig, capabilities: links }, { kind: "request", sequence: 1 }, request);
  assert.deepEqual(payload.to, ["testing@travelwitheasegh.com"]);
  const link = new URL(payload.text.match(/https:\/\/staging\.travelwitheasegh\.com\/feedback#t=\S+/)[0]);
  assert.equal(links.verify(request, link.hash.slice(3)), true);
  const staff = feedbackPayload({ config, linkConfig, capabilities: links }, { kind: "staff", sequence: 1 }, request, { to: "owner@example.com", rating: 5 });
  assert.deepEqual(staff.to, ["testing@travelwitheasegh.com"]);
  assert.match(staff.text, /section=feedback/);
  const production = { environment: "production", from: config.from, portalOrigin: config.portalOrigin };
  const productionLinks = createFeedbackCapabilities({ environment: "production", key });
  const live = feedbackPayload({ config: production, linkConfig: { environment: "production", siteOrigin: "https://travelwitheasegh.com" }, capabilities: productionLinks },
    { kind: "reminder", sequence: 11 }, { ...request, environment: "production" });
  assert.deepEqual(live.to, ["ama@example.com"]);
  assert.throws(() => feedbackPayload({ config: production, linkConfig, capabilities: links }, { kind: "request", sequence: 1 }, request), /delivery_configuration_changed/);
  assert.throws(() => feedbackPayload({ config: production, linkConfig: { environment: "production", siteOrigin: "https://travelwitheasegh.com" }, capabilities: productionLinks },
    { kind: "staff", sequence: 1 }, { ...request, environment: "production" }, { to: "" }), /recipient_unverified/);
});

test("cancelled, answered, replaced or expired requests are never emailed", () => {
  assert.equal(canDispatchFeedback({ kind: "request", sequence: 1 }, request), true);
  assert.equal(canDispatchFeedback({ kind: "request", sequence: 1 }, { ...request, generation: 2 }), false);
  assert.equal(canDispatchFeedback({ kind: "request", sequence: 1 }, { ...request, status: "cancelled" }), false);
  assert.equal(canDispatchFeedback({ kind: "reminder", sequence: 11 }, request), true);
  assert.equal(canDispatchFeedback({ kind: "reminder", sequence: 11 }, { ...request, status: "submitted" }), false);
  assert.equal(canDispatchFeedback({ kind: "reminder", sequence: 11 }, { ...request, expires_at: new Date(Date.now() - 1000).toISOString() }), false);
  assert.equal(canDispatchFeedback({ kind: "thanks", sequence: 1 }, { ...request, status: "submitted" }), true);
  assert.equal(canDispatchFeedback({ kind: "staff", sequence: 1 }, request), false);
  assert.equal(canDispatchFeedback({ kind: "request", sequence: 1 }, null), false);
});

async function serve(router, path) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.requestId = "req-1"; next(); });
  app.use(path, router);
  const server = http.createServer(app).listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, base: `http://127.0.0.1:${server.address().port}${path}` };
}

test("public feedback routes check the website origin, accept only a feedback token and never cache", async () => {
  const calls = [];
  const repository = {
    contextForToken: async (id, token) => { calls.push(["context", id, token]); return { firstName: "Ama" }; },
    submitWithToken: async (id, token, input) => { calls.push(["submit", id, input.rating]); return { response: { rating: input.rating } }; },
    withdrawWithToken: async () => ({}),
  };
  const limiter = () => (_req, _res, next) => next();
  const { server, base } = await serve(feedbackPublicRoutes({ repository, allowedOrigins: ["https://staging.travelwitheasegh.com"], limiter }), "/api/public/feedback");
  const token = createFeedbackCapabilities({ environment: "staging", key }).issue(request);
  const post = (path, body, origin = "https://staging.travelwitheasegh.com") => fetch(base + path, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) });
  try {
    assert.equal((await post("/context", { token }, "https://evil.example")).status, 403);
    const ok = await post("/context", { token });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "no-store");
    assert.equal((await post("/context", { token: "v1.not-feedback" })).status, 400);
    assert.equal((await post("/submit", { token, feedback: { rating: 4 } })).status, 400, "idempotency key required");
    const submitted = await post("/submit", { token, feedback: { rating: 4, idempotencyKey: "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b" } });
    assert.equal(submitted.status, 200);
    assert.deepEqual(calls.map(call => call.slice(0, 2)), [["context", request.id], ["submit", request.id]]);
  } finally { server.close(); }
});

test("staff feedback routes enforce feedback, settings and publishing permissions", async () => {
  const roles = { editor: ROLE_PERMISSIONS.editor, owner: ROLE_PERMISSIONS.owner };
  let role = "editor";
  const auth = {
    requireMutation: (_req, _res, next) => next(),
    requirePermission: permission => (req, res, next) => roles[role].includes(permission) ? (req.staff = { id: "u1", role }, next()) : res.sendStatus(403),
  };
  const repository = { settings: async () => ({ enabled: false, recipient_staff_ids: [], version: 0 }), staffOptions: async () => [], updateSettings: async input => input, list: async () => ({ items: [], total: 0 }) };
  const reviews = { mount(router, { send }) { router.post("/:id/review/publish", auth.requirePermission("content.publish"), (req, res) => send(req, res, { published: true })); } };
  const { server, base } = await serve(feedbackStaffRoutes({ repository, reviews, auth }), "/api/agent/feedback");
  const settings = { enabled: true, requestDelayHours: 48, reminderIntervalDays: 7, maxReminders: 1, linkValidityDays: 30, followUpThreshold: 3, recipientStaffIds: [], expectedVersion: 0 };
  const post = path => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(settings) });
  try {
    assert.equal((await fetch(base + "/")).status, 200, "editors can read feedback");
    assert.equal((await post("/settings")).status, 403, "editors cannot change settings");
    assert.equal((await post("/" + request.id + "/review/publish")).status, 403, "editors cannot publish reviews");
    role = "owner";
    assert.equal((await post("/settings")).status, 200);
    assert.equal((await post("/" + request.id + "/review/publish")).status, 200);
  } finally { server.close(); }
  assert.equal(ROLE_PERMISSIONS.editor.includes("feedback.settings"), false);
  assert.equal(ROLE_PERMISSIONS.platform_admin.includes("feedback.settings"), true);
});

test("the hosted CMS reaches feedback and every transactional email template, nothing wider", () => {
  const id = request.id;
  for (const path of ["/api/agent/feedback", "/api/agent/feedback/summary", "/api/agent/feedback/settings", "/api/agent/feedback/reviews", `/api/agent/feedback/${id}`, `/api/agent/feedback/plans/${id}`]) {
    assert.equal(isAllowedPortalApiRoute("GET", path), true, path);
  }
  for (const path of ["/api/agent/feedback/settings", "/api/agent/feedback/standalone", `/api/agent/feedback/${id}/actions`, `/api/agent/feedback/${id}/follow-ups`,
    `/api/agent/feedback/${id}/review/publish`, `/api/agent/feedback/plans/${id}/send`, `/api/agent/feedback/plans/${id}/cancelled`, "/api/agent/feedback/reviews", "/api/agent/feedback/reviews/i3/remove", `/api/agent/feedback/reviews/${id}/update`]) {
    assert.equal(isAllowedPortalApiRoute("POST", path), true, path);
  }
  for (const path of ["/api/agent/feedback/x", "/api/agent/feedback/../content", `/api/agent/feedback/${id}/delete`, "/api/agent/feedback/reviews/i333/remove"]) {
    assert.equal(isAllowedPortalApiRoute("POST", path) || isAllowedPortalApiRoute("GET", path), false, path);
  }
  for (const option of transactionalTemplateOptions) {
    assert.equal(isAllowedPortalApiRoute("GET", "/api/agent/templates/" + option.slug), true, option.slug);
    assert.equal(isAllowedPortalApiRoute("POST", "/api/agent/templates/" + option.slug + "/preview"), true, option.slug);
  }
});

test("website reviews keep optional attribution and link back to their feedback", () => {
  const home = contentForPage("home", { heading: "Home", body: "Welcome", seoTitle: "Travel With Ease", seoDescription: "Trips planned with care.", reviews: [
    { fullReview: "Older review" },
    { id: request.id, fullReview: "Lovely trip", rating: 5, displayName: "Ama M.", destination: "Lisbon", featured: true, source: "feedback", feedbackId: request.id },
  ] });
  assert.equal(home.reviews[1].displayName, "Ama M.");
  assert.throws(() => contentForPage("home", { heading: "Home", body: "Welcome", seoTitle: "Travel With Ease", seoDescription: "Trips planned with care.", reviews: [{ fullReview: "x", source: "imported" }] }));
  assert.throws(() => contentForPage("home", { heading: "Home", body: "Welcome", seoTitle: "Travel With Ease", seoDescription: "Trips planned with care.", reviews: [{ fullReview: "x", email: "ama@example.com" }] }));
});
