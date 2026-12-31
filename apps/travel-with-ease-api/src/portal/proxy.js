import express from "express";
import { pageNames } from "../content/schema.js";
import { createErrorResponse, errorCodeForStatus, resolveRequestId } from "@faako/api-contracts";
import { buildSecurityHeaders } from "@faako/security";
import { isTravelPlanWrite, TRAVEL_PLAN_JSON_LIMIT } from "../travel-plans/request-limits.js";
import { transactionalTemplateOptions } from "../notifications/transactional-templates.js";

const id = "[a-fA-F0-9-]{36}";
const staffReference = "STAFF-[A-F0-9]{12}";
const handoverReference = "HND-[A-F0-9]{12}";
const publicationReference = "PUB-[0-9]{8}-[A-F0-9]{12}";
const revisionReference = "REV-[0-9]{8}-[A-F0-9]{12}";
const travelPlanReference = "TP-[A-F0-9]{12}";
const driveFileId = "[A-Za-z0-9_-]{10,200}";
const page = `(?:${pageNames.join("|")})`;
// Proposal, travel pack, questionnaire, verification and feedback emails are
// edited and previewed through the same routes as the enquiry templates.
const transactional = transactionalTemplateOptions.map(option => option.slug).join("|");
const template = "(?:" + transactional + "|enquiry-acknowledgement|staff-invitation|enquiry-(?:gift|group|celebration|package|service-(?:readiness|full-planning|premium|group))|enquiry-package-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})";
const form = "(?:intake|detailed)";
const routes = [
  ["GET", /^\/api\/agent\/communications$/],
  ["GET", /^\/api\/agent\/templates\/catalogue$/],
  ["GET", new RegExp("^/api/agent/templates(?:/" + template + "(?:/history)?)?$")],
  ["POST", new RegExp("^/api/agent/templates(?:/" + template + ")?/(?:draft|preview|activate)$")],
  ["POST", new RegExp("^/api/agent/templates/" + template + "/(?:test|restore)$")],
  ["GET", new RegExp("^/api/agent/enquiry-forms/" + form + "(?:/history)?$")],
  ["POST", new RegExp("^/api/agent/enquiry-forms/" + form + "/(?:draft|activate|restore)$")],
  ["GET", /^\/api\/auth\/(activation|invitations|account-promotion\/status)$/],
  ["POST", /^\/api\/auth\/(invitations|activation\/preview|activation\/claim|activation\/initial-superadmin|activation\/owner-invitation|account-promotion\/export|activation\/import-account)$/],
  ["POST", new RegExp(`^/api/auth/(?:invitations|activation/owner-invitation)/${id}/revoke$`)],
  ["GET", /^\/api\/auth\/tutorials$/],
  ["POST", /^\/api\/auth\/tutorials$/],
  ["GET", /^\/api\/auth\/(status|session|profile|profile\/photo)$/],
  ["POST", /^\/api\/auth\/(access-session|logout|logout-all|profile|profile\/photo|profile\/photo\/remove)$/],
  ["GET", /^\/api\/agent\/leads$/],
  ["GET", /^\/api\/agent\/search$/],
  ["GET", /^\/api\/agent\/inquiries(?:\/(?:summary|[a-fA-F0-9-]{36}))?$/],
  ["GET", /^\/api\/agent\/inquiries\/[a-fA-F0-9-]{36}\/(?:revisions|corrections|edit-form|questionnaire-invitations)$/],
  ["POST", /^\/api\/agent\/inquiries$/],
  ["PATCH", /^\/api\/agent\/inquiries\/[a-fA-F0-9-]{36}$/],
  ["POST", /^\/api\/agent\/inquiries\/[a-fA-F0-9-]{36}\/(?:status|archive|corrections|questionnaire-invitations)$/],
  ["GET", /^\/api\/agent\/administration\/(diagnostics|security-events|staff|staff-events|activity|security-activity|handover)$/],
  ["POST", /^\/api\/agent\/administration\/(staff|support-grants|handover)$/],
  ["POST", new RegExp(`^/api/agent/administration/handover/${handoverReference}/approve$`)],
  ["POST", new RegExp(`^/api/agent/administration/staff/${staffReference}/(?:status|role|revoke-sessions)$`)],
  ["POST", new RegExp(`^/api/agent/administration/support-grants/${id}/revoke$`)],
  ["GET", new RegExp(`^/api/agent/content(?:/publication-jobs|/${page}(?:/(?:preview|revisions))?)?/?$`)],
  ["GET", new RegExp(`^/api/agent/content/previews/${id}(?:/files/(?!.*(?:\\.\\.|//))(?:[a-zA-Z0-9_./-]|%20){1,500})?$`)],
  ["POST", new RegExp(`^/api/agent/content/${page}/visual-preview$`)],
  ["POST", new RegExp(`^/api/agent/content/(?:publication-jobs/${publicationReference}/(?:retry|cancel)|${page}/(?:draft|publish|unpublish|revert/${revisionReference}))$`)],
  ["GET", new RegExp(`^/api/agent/travel-plans(?:/summary|/attention|/closeout-settings|/${travelPlanReference}(?:/revisions|/payments|/overpayment-notices|/participants|/pack-delivery|/booking-attachments|/conversion|/closeout)?)?/?$`)],
  ["POST", new RegExp(`^/api/agent/travel-plans(?:/closeout-settings|/${travelPlanReference}/(?:draft|client-preview|submit-review|approve|return-draft|convert|start-update|start-proposal-update|update/(?:review|approve|return|publish|discard)|payment-terms|payments|payment-reversals|payment-refunds|overpayment-notices|group-trip|participants|send-proposal|proposal-link|pack-delivery|pack-link|turn-into-travel-plan|complete|reopen|cancel|restore))?/?$`)],
  ["GET", /^\/api\/agent\/retention\/?$/],
  ["POST", /^\/api\/agent\/retention\/holds$/],
  ["GET", new RegExp(`^/api/agent/feedback(?:/summary|/settings|/reviews|/${id}|/plans/${id})?/?$`)],
  ["POST", new RegExp(`^/api/agent/feedback/(?:settings|standalone|reviews|reviews/(?:${id}|i[0-9]{1,2})/(?:update|remove|feature)|plans/${id}/(?:send|cancelled)|${id}/(?:actions|follow-ups|review/(?:publish|unpublish|decline)))$`)],
  ["GET", new RegExp(`^/api/agent/media(?:/drive(?:/${driveFileId}/(?:preview|source))?|/${id}/preview)?/?$`)],
  ["POST", new RegExp(`^/api/agent/media/(?:upload|logo/upload|drive/import(?:-batch)?|drive/${driveFileId}/import-converted|${id}/(?:replace|archive|classify|edit-brand))$`)],
];

export const isAllowedPortalApiRoute = (method, pathname) =>
  routes.some(([allowedMethod, pattern]) => allowedMethod === method && pattern.test(pathname));

export function readPortalUpstream(value, environment) {
  let url;
  try { url = new URL(value); } catch { throw new Error("TWE_PORTAL_API_ORIGIN must be an exact API origin."); }
  const local = ["test", "development"].includes(environment) && ["127.0.0.1", "localhost"].includes(url.hostname);
  if (url.origin !== value || url.username || url.password || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("The hosted portal requires a fixed HTTPS API origin without credentials or paths.");
  }
  return url.origin;
}

export function createPortalApp({ settings, upstream, distDirectory, verifier, logger = {}, fetchImpl = fetch }) {
  if (!settings || !verifier) throw new Error("The portal requires Cloudflare Access verification.");
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  const fail = (req, res, status) => res.status(status).json(createErrorResponse({
    code: errorCodeForStatus(status), message: status === 401 ? "Cloudflare Access authentication is required." : "The portal request could not be completed.",
  }, { requestId: req.requestId }));
  app.use((req, res, next) => {
    req.requestId = resolveRequestId(req.headers["x-request-id"]);
    res.set(buildSecurityHeaders({ profileId: "authenticated-workspace", extraHeaders: {
      "Content-Security-Policy": "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'",
      "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "X-Request-Id": req.requestId,
    } }));
    next();
  });
  // Liveness only: deliberately reveals neither upstream configuration nor readiness.
  app.get("/healthz", (_req, res) => res.json({ ok: true, service: "travel-with-ease-portal" }));
  app.use(async (req, res, next) => {
    if (req.headers.host !== new URL(settings.portalOrigin).host) return fail(req, res, 403);
    const assertions = req.rawHeaders.filter((value, index) => index % 2 === 0 && value.toLowerCase() === "cf-access-jwt-assertion");
    if (assertions.length !== 1) return fail(req, res, 401);
    try { await verifier.verify(req.headers["cf-access-jwt-assertion"]); } catch { return fail(req, res, 401); }
    next();
  });
  app.use((req, res, next) => {
    if (!req.url.startsWith("/api")) return next();
    // Reject encoded/ambiguous paths before URL normalization; no caller-controlled host.
    const pathname = req.url.split("?")[0];
    if (!isAllowedPortalApiRoute(req.method, pathname)) return fail(req, res, 404);
    if (req.url.length > 4096 || /[\\#]/.test(req.url)) return fail(req, res, 400);
    if (["POST", "PATCH"].includes(req.method) && req.headers.origin !== settings.portalOrigin) return fail(req, res, 403);
    const mediaUpload = /\/media\/(?:upload|logo\/upload|[a-fA-F0-9-]{36}\/replace|drive\/[A-Za-z0-9_-]{10,200}\/import-converted)$/.test(pathname);
    const profileUpload = pathname === "/api/auth/profile/photo";
    express.raw({ type: () => true, limit: mediaUpload ? "8mb" : profileUpload ? "3mb" : pathname === "/api/auth/activation/import-account" ? "1mb" : isTravelPlanWrite(req.method, pathname) ? TRAVEL_PLAN_JSON_LIMIT : "32kb", inflate: false })(req, res, next);
  });
  app.use(async (req, res, next) => {
    if (!req.url.startsWith("/api")) return next();
    const headers = { "x-request-id": req.requestId, "accept-encoding": "identity" };
    for (const name of ["cf-access-jwt-assertion", "origin", "content-type", "x-csrf-token", "x-twe-session-init", "x-media-alt", "x-media-rights"]) {
      if (typeof req.headers[name] === "string") headers[name] = req.headers[name];
    }
    // Forward only this application's session cookie, not Cloudflare/other-site cookies.
    const cookieName = settings.secure ? "__Host-twe_session" : "twe_session";
    const cookies = String(req.headers.cookie || "").split(";").map(value => value.trim()).filter(value => value.startsWith(`${cookieName}=`));
    if (cookies.length > 1) return fail(req, res, 400);
    if (cookies.length) headers.cookie = cookies[0];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const disconnect = () => { if (!res.writableEnded) controller.abort(); };
    res.on("close", disconnect);
    try {
      const response = await fetchImpl(`${upstream}${req.url}`, {
        method: req.method, headers, redirect: "manual", signal: controller.signal,
        ...(["POST", "PATCH"].includes(req.method) ? { body: req.body } : {}),
      });
      // Never follow or relay upstream redirects containing credential-bearing requests.
      if (response.status >= 300 && response.status < 400) { await response.body?.cancel(); return fail(req, res, 502); }
      const chunks = []; let size = 0;
      for await (const chunk of response.body || []) {
        size += chunk.length;
        if (size > 16 * 1024 * 1024) throw new Error("Response limit exceeded.");
        chunks.push(chunk);
      }
      for (const name of ["content-type", "content-disposition", "retry-after"]) {
        if (response.headers.has(name)) res.setHeader(name, response.headers.get(name));
      }
      if (/^\/api\/agent\/content\/previews\//.test(req.url)) {
        for (const name of ["content-security-policy", "x-frame-options", "x-robots-tag"]) {
          if (response.headers.has(name)) res.setHeader(name, response.headers.get(name));
        }
      }
      const setCookies = response.headers.getSetCookie().filter(value => value.startsWith(`${cookieName}=`));
      if (setCookies.length) res.setHeader("Set-Cookie", setCookies);
      res.status(response.status).send(Buffer.concat(chunks));
    } catch {
      controller.abort();
      logger.warn?.({ requestId: req.requestId, eventName: "portal.upstream.failed" }, "Portal upstream unavailable");
      if (!res.destroyed) fail(req, res, 502);
    } finally { clearTimeout(timer); res.off("close", disconnect); }
  });
  app.use(express.static(distDirectory, { dotfiles: "deny", index: "index.html", etag: false, lastModified: false, cacheControl: false }));
  app.use((req, res) => fail(req, res, 404));
  app.use((error, req, res, _next) => fail(req, res, [400, 413, 415].includes(error.status) ? error.status : 500));
  return app;
}
