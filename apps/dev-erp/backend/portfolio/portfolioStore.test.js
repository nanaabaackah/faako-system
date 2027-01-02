import assert from "node:assert/strict";
import test from "node:test";
import { minimal } from "./portfolioTestContent.js";
import { createPortfolioStore, fetchSiteContent, portfolioChecksum, resolvePortfolioSiteUrl } from "./portfolioStore.js";
import { registerPortfolioRoutes } from "./portfolio.routes.js";

const jsonResponse = (body, { status = 200, headers = {} } = {}) => ({
  ok: status >= 200 && status < 300, status,
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
});

// A stand-in database holding one organisation's portfolio rows.
const fakeDatabase = () => {
  const db = { content: null, revisions: [], locks: 0 };
  const tx = {
    $queryRaw: async () => { db.locks += 1; return [{ id: 7 }]; },
    portfolioContent: {
      findUnique: async ({ where }) => (db.content?.organizationId === where.organizationId ? db.content : null),
      create: async ({ data }) => { db.content = { ...data, updatedAt: new Date() }; return db.content; },
    },
    portfolioRevision: { create: async ({ data }) => { db.revisions.push(data); return data; } },
  };
  return { db, prisma: { ...tx, $transaction: async (work) => work(tx) } };
};

test("the checksum ignores key order but not content", () => {
  assert.equal(portfolioChecksum({ a: 1, b: [1, { c: 2, d: 3 }] }), portfolioChecksum({ b: [1, { d: 3, c: 2 }], a: 1 }));
  assert.notEqual(portfolioChecksum({ a: 1 }), portfolioChecksum({ a: 2 }));
});

test("the site address comes from configuration and must use https, or http for a local site", () => {
  assert.equal(resolvePortfolioSiteUrl(undefined), "https://nanaabaackah.com");
  assert.equal(resolvePortfolioSiteUrl("https://preview.example.com/"), "https://preview.example.com");
  assert.equal(resolvePortfolioSiteUrl("http://localhost:4321"), "http://localhost:4321");
  assert.throws(() => resolvePortfolioSiteUrl("http://example.com"), /must use https/);
  assert.throws(() => resolvePortfolioSiteUrl("not a url"), /not a valid address/);
});

test("reading the site checks the response, its size and the content format", async () => {
  const siteUrl = "https://site.example";
  let requested;
  const content = await fetchSiteContent({ siteUrl, fetchImpl: async (url, options) => { requested = { url, options }; return jsonResponse(minimal()); } });
  assert.deepEqual(content, minimal());
  assert.equal(requested.url, "https://site.example/portfolio-content.json");
  assert.equal(requested.options.redirect, "error");

  await assert.rejects(fetchSiteContent({ siteUrl, fetchImpl: async () => { throw new Error("offline"); } }), { status: 502, message: /could not be reached/ });
  await assert.rejects(fetchSiteContent({ siteUrl, fetchImpl: async () => jsonResponse("", { status: 404 }) }), { status: 502, message: /answered 404/ });
  await assert.rejects(fetchSiteContent({ siteUrl, fetchImpl: async () => jsonResponse("{oops") }), { status: 502, message: /not valid JSON/ });
  await assert.rejects(fetchSiteContent({ siteUrl, fetchImpl: async () => jsonResponse("{}", { headers: { "content-length": String(3 * 1024 * 1024) } }) }), { status: 502, message: /larger than expected/ });
  const broken = minimal();
  broken.home.portraitImage = "https://elsewhere.example/me.jpg";
  await assert.rejects(fetchSiteContent({ siteUrl, fetchImpl: async () => jsonResponse(broken) }), (error) => {
    assert.equal(error.status, 422);
    assert.ok(error.issues.some((item) => item.path === "home.portraitImage"));
    return true;
  });
});

test("an import creates revision 1 once, then changes nothing", async () => {
  const { db, prisma } = fakeDatabase();
  const store = createPortfolioStore({ prisma });
  assert.equal((await store.planImport(7, minimal())).action, "create");
  assert.equal(db.revisions.length, 0, "planning writes nothing");

  const first = await store.applyImport({ organizationId: 7, userId: 3 }, minimal());
  assert.equal(first.action, "create");
  assert.equal(first.revision, 1);
  assert.equal(db.locks, 1);
  assert.deepEqual(db.revisions.map((row) => [row.revision, row.source, row.createdById]), [[1, "IMPORT", 3]]);
  assert.equal(db.content.checksum, portfolioChecksum(minimal()));

  assert.equal((await store.planImport(7, minimal())).action, "unchanged");
  assert.equal((await store.applyImport({ organizationId: 7, userId: 3 }, minimal())).action, "unchanged");
  assert.equal(db.revisions.length, 1);
  const stored = await store.get(7);
  assert.equal(stored.revision, 1);
  assert.equal(stored.summary.caseStudies, 1);
});

test("an import never overwrites a draft that differs from the site", async () => {
  const { db, prisma } = fakeDatabase();
  const store = createPortfolioStore({ prisma });
  await store.applyImport({ organizationId: 7, userId: 3 }, minimal());
  const edited = minimal();
  edited.home.heroTitle = "Edited";
  assert.equal((await store.planImport(7, edited)).action, "conflict");
  await assert.rejects(store.applyImport({ organizationId: 7, userId: 3 }, edited), { status: 409 });
  assert.equal(db.revisions.length, 1);
  assert.equal(db.content.draft.home.heroTitle, "Hi");
});

test("the import route previews first, stores on request, and audits only a real import", async () => {
  const routes = {};
  const app = Object.fromEntries(["get", "post", "put", "delete"].map((method) => [method, (path, ...handlers) => { routes[`${method.toUpperCase()} ${path}`] = handlers; }]));
  const audits = [];
  const { db, prisma } = fakeDatabase();
  registerPortfolioRoutes(app, {
    authMiddleware: "auth", requireAdmin: "admin", portfolioStore: createPortfolioStore({ prisma }),
    auditAdminChange: async (req, entry) => audits.push(entry), siteUrl: "https://site.example",
    fetchImpl: async () => jsonResponse(minimal()),
  });
  assert.deepEqual(routes["POST /api/portfolio/import"].slice(0, 2), ["auth", "admin"]);
  assert.deepEqual(routes["GET /api/portfolio"].slice(0, 2), ["auth", "admin"]);
  const call = async (key, body) => {
    const res = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, set(name, value) { this.headers[name] = value; return this; }, json(payload) { this.body = payload; return this; } };
    await routes[key].at(-1)({ body, user: { organizationId: 7, userId: 3 } }, res);
    return res;
  };
  const preview = await call("POST /api/portfolio/import", {});
  assert.equal(preview.body.applied, false);
  assert.equal(preview.body.action, "create");
  assert.equal(db.revisions.length, 0);

  assert.equal((await call("POST /api/portfolio/import", { apply: true })).body.applied, true);
  assert.equal((await call("POST /api/portfolio/import", { apply: true })).body.action, "unchanged");
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "PORTFOLIO_CONTENT_IMPORTED");

  const draft = await call("GET /api/portfolio");
  assert.equal(draft.body.revision, 1);
  assert.equal(draft.headers["Cache-Control"], "private, no-store");
});

test("the image list is read from the site, checked, and kept for five minutes", async () => {
  const { createSiteMediaReader } = await import("./portfolioStore.js");
  let calls = 0;
  let clock = 0;
  const media = { version: 1, images: ["/imgs/b.png", "/imgs/a.jpg", "/imgs/a.jpg"] };
  const read = createSiteMediaReader({ siteUrl: "https://site.example", now: () => clock, fetchImpl: async (url) => { calls += 1; assert.equal(url, "https://site.example/portfolio-media.json"); return jsonResponse(media); } });
  assert.deepEqual(await read(), { siteUrl: "https://site.example", images: ["/imgs/a.jpg", "/imgs/b.png"] });
  clock = 4 * 60 * 1000;
  await read();
  assert.equal(calls, 1);
  clock = 6 * 60 * 1000;
  await read();
  assert.equal(calls, 2);
  for (const bad of [{ version: 2, images: [] }, { version: 1, images: ["https://elsewhere.example/a.png"] }, { version: 1, images: ["/imgs/a.exe"] }]) {
    const reader = createSiteMediaReader({ siteUrl: "https://site.example", fetchImpl: async () => jsonResponse(bad) });
    await assert.rejects(reader(), { status: 502, message: /not in the expected format/ });
  }
});
