import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { createPortfolioPublishing, resolvePublishingConfig } from "./portfolioPublishing.js";
import { registerPortfolioRoutes } from "./portfolio.routes.js";
import { minimal } from "./portfolioTestContent.js";

const HOOK = "https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/11111111-2222-3333-4444-555555555555";
const PREVIEW_HOOK = "https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/66666666-7777-8888-9999-000000000000";
const config = resolvePublishingConfig({ PORTFOLIO_DEPLOY_HOOK_LIVE: HOOK, PORTFOLIO_DEPLOY_HOOK_PREVIEW: PREVIEW_HOOK, PORTFOLIO_BUILD_TOKEN: "build-secret", PORTFOLIO_PREVIEW_URL: "https://portfolio-preview.example.pages.dev" });
const pdf = Buffer.from("%PDF-1.7\n%%EOF\n");

// A stand-in database: organisation 7 publishes the portfolio; organisation 9 does not.
const setup = ({ hookOk = true, draft = minimal(), resume = pdf } = {}) => {
  const db = { publications: [], hookCalls: [], clock: Date.parse("2027-01-02T10:00:00Z") };
  const prisma = {
    organization: { findFirst: async ({ where }) => (where.slug === "bynana-portfolio" ? { id: 7 } : null) },
    portfolioContent: { findUnique: async ({ where }) => (where.organizationId === 7 && draft ? { draft, revision: 4 } : null) },
    portfolioDocument: { findUnique: async () => (resume ? { bytes: resume, checksum: "pdf-checksum" } : null) },
    portfolioPublication: {
      create: async ({ data }) => { const row = { id: db.publications.length + 1, createdAt: new Date(db.clock += 1000), ...data }; db.publications.push(row); return row; },
      update: async ({ where, data }) => Object.assign(db.publications.find((row) => row.id === where.id), data),
      findFirst: async ({ where }) => [...db.publications].reverse().find((row) => row.organizationId === where.organizationId && (!where.id || row.id === where.id) && (!where.target || row.target === where.target)) ?? null,
      findMany: async ({ where }) => [...db.publications].reverse().filter((row) => row.organizationId === where.organizationId),
    },
    portfolioRevision: { findFirst: async () => ({ content: minimal() }) },
    user: { findMany: async () => [{ id: 3, fullName: "Ama Owusu" }] },
  };
  const fetchImpl = async (url, options) => { db.hookCalls.push([url, options.method]); if (hookOk === "throw") throw new Error("down"); return { ok: hookOk, status: hookOk ? 200 : 500 }; };
  return { db, publishing: createPortfolioPublishing({ prisma, config, fetchImpl }), prisma, fetchImpl };
};
const ama = { organizationId: 7, userId: 3 };

test("settings come from the environment, with the portfolio organisation as the default", () => {
  assert.equal(resolvePublishingConfig({}).organizationSlug, "bynana-portfolio");
  assert.equal(resolvePublishingConfig({ DEFAULT_ORG_SLUG: "studio" }).organizationSlug, "studio");
  assert.equal(resolvePublishingConfig({ DEFAULT_ORG_SLUG: "studio", PORTFOLIO_ORGANIZATION_SLUG: "folio" }).organizationSlug, "folio");
});

test("publishing saves an unchangeable snapshot with the résumé PDF, then starts the build", async () => {
  const { db, publishing } = setup();
  const result = await publishing.publish(ama, "live", 4);
  assert.deepEqual(result, { id: 1, target: "LIVE", revision: 4, hookStatus: "SENT", hookError: null, privacyWarnings: [] });
  assert.deepEqual(db.hookCalls, [[HOOK, "POST"]]);
  assert.deepEqual(db.publications[0].content, minimal());
  assert.deepEqual(db.publications[0].resumePdf, pdf);
  assert.equal(db.publications[0].publishedById, 3);
  assert.equal((await publishing.publish(ama, "preview", 4)).target, "PREVIEW");
  assert.deepEqual(db.hookCalls.at(-1), [PREVIEW_HOOK, "POST"]);
});

test("only the portfolio's organisation publishes, only when set up, and only what the page shows", async () => {
  const { db, publishing } = setup();
  await assert.rejects(publishing.publish({ organizationId: 9, userId: 5 }, "live", 4), { status: 403 });
  await assert.rejects(publishing.publish(ama, "somewhere", 4), { status: 400 });
  await assert.rejects(publishing.publish(ama, "live", 3), (error) => error.status === 409 && error.revision === 4);
  const unset = createPortfolioPublishing({ prisma: setup().prisma, config: resolvePublishingConfig({}), fetchImpl: async () => ({ ok: true }) });
  await assert.rejects(unset.publish(ama, "live", 4), { status: 503, message: /live deploy hook is missing/ });
  const lookalike = createPortfolioPublishing({ prisma: setup().prisma, config: resolvePublishingConfig({ PORTFOLIO_DEPLOY_HOOK_LIVE: "https://evil.example/deploy" }), fetchImpl: async () => ({ ok: true }) });
  await assert.rejects(lookalike.publish(ama, "live", 4), { status: 503 });
  const broken = minimal();
  broken.home.heroTitle = "";
  await assert.rejects(setup({ draft: broken }).publishing.publish(ama, "live", 4), { status: 422 });
  assert.equal(db.publications.length, 0);
  assert.equal(db.hookCalls.length, 0);
});

test("secrets stop a publish; new privacy warnings need acknowledging, and only where and what kind is kept", async () => {
  const secret = minimal();
  secret.caseStudies[0].summary = `Key ${["sk_", "live_", "Z".repeat(24)].join("")}`;
  const blocked = setup({ draft: secret });
  await assert.rejects(blocked.publishing.publish(ama, "live", 4, true), (error) => error.status === 422 && error.code === "PRIVACY_BLOCKED" && error.privacy.blocking.length === 1);
  assert.equal(blocked.db.publications.length, 0);

  const priced = minimal();
  priced.caseStudies[0].summary = "The budget was GHS 12,000.";
  const review = setup({ draft: priced });
  const found = await review.publishing.privacyCheck(7);
  assert.deepEqual(found.warnings.map((item) => item.kind), ["a price"]);
  await assert.rejects(review.publishing.publish(ama, "live", 4), (error) => error.status === 409 && error.code === "PRIVACY_REVIEW");
  assert.equal(review.db.publications.length, 0);
  const result = await review.publishing.publish(ama, "live", 4, true);
  assert.deepEqual(result.privacyWarnings, [{ path: "caseStudies.0.summary", kind: "a price" }]);
  // Once live, the same text is public and is not raised again.
  assert.deepEqual((await review.publishing.privacyCheck(7)).warnings, []);
  assert.equal((await review.publishing.publish(ama, "preview", 4)).target, "PREVIEW");
});

test("a build that fails to start keeps the snapshot and says so", async () => {
  for (const hookOk of [false, "throw"]) {
    const { db, publishing } = setup({ hookOk });
    const result = await publishing.publish(ama, "live", 4);
    assert.equal(result.hookStatus, "FAILED");
    assert.match(result.hookError, /Cloudflare/);
    assert.equal(db.publications.length, 1);
  }
});

test("rollback publishes an earlier snapshot to the live site exactly as it was", async () => {
  const { db, publishing } = setup();
  await publishing.publish(ama, "live", 4);
  db.publications[0].content.home.heroTitle = "Earlier";
  const result = await publishing.republish(ama, 1);
  assert.equal(result.target, "LIVE");
  assert.equal(db.publications[1].restoredFromId, 1);
  assert.equal(db.publications[1].content.home.heroTitle, "Earlier");
  assert.deepEqual(db.publications[1].resumePdf, pdf);
  await assert.rejects(publishing.republish(ama, 99), { status: 404 });
  await assert.rejects(publishing.republish({ organizationId: 9, userId: 5 }, 1), { status: 403 });
});

test("the build reads the latest snapshot for its target, only with the exact secret", async () => {
  const { publishing } = setup();
  await assert.rejects(publishing.latestForBuild("live", "build-secret"), { status: 404 });
  await publishing.publish(ama, "live", 4);
  await publishing.publish(ama, "preview", 4);
  await publishing.publish(ama, "live", 4);
  assert.equal((await publishing.latestForBuild("live", "build-secret")).id, 3);
  assert.equal((await publishing.latestForBuild("preview", "build-secret")).id, 2);
  for (const token of ["", "build-secre", "build-secret-", "BUILD-SECRET"]) {
    await assert.rejects(publishing.latestForBuild("live", token), { status: 401 }, token);
  }
  const noSecret = createPortfolioPublishing({ prisma: setup().prisma, config: resolvePublishingConfig({}) });
  await assert.rejects(noSecret.latestForBuild("live", ""), { status: 401 });
});

test("routes publish with an audit, report a failed build start, and serve the build behind the secret", async (t) => {
  const { publishing } = setup();
  const audits = [];
  const app = express();
  app.use(express.json());
  const signedIn = (req, _res, next) => { req.user = ama; next(); };
  registerPortfolioRoutes(app, { authMiddleware: signedIn, requireAdmin: (_req, _res, next) => next(), portfolioPublishing: publishing, auditAdminChange: async (_req, entry) => audits.push(entry) });
  const server = await new Promise((resolve) => { const listening = app.listen(0, "127.0.0.1", () => resolve(listening)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const post = (path, body) => fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  assert.equal((await post("/portfolio/publish", { target: "live", baseRevision: 4 })).status, 200);
  assert.equal(audits[0].action, "PORTFOLIO_PUBLISHED");
  const list = await (await fetch(`${base}/portfolio/publications`)).json();
  assert.deepEqual(list.publishing, { portfolioOrganization: true, live: true, preview: true, previewUrl: "https://portfolio-preview.example.pages.dev" });
  assert.equal(list.publications[0].publishedBy, "Ama Owusu");
  assert.equal(list.publications[0].hasResumePdf, true);
  assert.equal((await post("/portfolio/publications/1/republish", {})).status, 200);
  assert.equal(audits[1].action, "PORTFOLIO_ROLLED_BACK");

  assert.equal((await fetch(`${base}/public/portfolio/snapshot?target=live`)).status, 401);
  const snapshot = await fetch(`${base}/public/portfolio/snapshot?target=live`, { headers: { Authorization: "Bearer build-secret" } });
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.headers.get("cache-control"), "no-store");
  const body = await snapshot.json();
  assert.deepEqual([body.publicationId, body.revision, body.resumePdf], [2, 4, true]);
  assert.deepEqual(body.content, minimal());
  const file = await fetch(`${base}/public/portfolio/snapshot/resume.pdf?target=live`, { headers: { Authorization: "Bearer build-secret" } });
  assert.equal(file.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), pdf);
  assert.equal((await fetch(`${base}/public/portfolio/snapshot?target=preview`, { headers: { Authorization: "Bearer build-secret" } })).status, 404);

  const failing = setup({ hookOk: false });
  const failApp = express();
  failApp.use(express.json());
  registerPortfolioRoutes(failApp, { authMiddleware: signedIn, requireAdmin: (_req, _res, next) => next(), portfolioPublishing: failing.publishing, auditAdminChange: async () => {} });
  const failServer = await new Promise((resolve) => { const listening = failApp.listen(0, "127.0.0.1", () => resolve(listening)); });
  t.after(() => new Promise((resolve) => failServer.close(resolve)));
  const failed = await fetch(`http://127.0.0.1:${failServer.address().port}/api/portfolio/publish`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target: "live", baseRevision: 4 }) });
  assert.equal(failed.status, 502);
  assert.match((await failed.json()).error, /snapshot is saved, but the build did not start/);
});
