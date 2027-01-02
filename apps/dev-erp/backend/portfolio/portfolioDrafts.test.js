import assert from "node:assert/strict";
import test from "node:test";
import { PORTFOLIO_SESSION_WINDOW_MS, createPortfolioStore } from "./portfolioStore.js";
import { registerPortfolioRoutes } from "./portfolio.routes.js";
import { minimal } from "./portfolioTestContent.js";

// A stand-in database for one organisation's draft and versions, with a movable clock.
const setup = () => {
  const db = { content: null, revisions: [], nextId: 1, clock: new Date("2027-01-04T09:00:00Z") };
  const users = [{ id: 3, fullName: "Ama Owusu", organizationId: 7 }, { id: 4, fullName: "Kofi Mensah", organizationId: 7 }];
  const tx = {
    $queryRaw: async () => [{ id: 7 }],
    portfolioContent: {
      findUnique: async ({ where }) => (db.content?.organizationId === where.organizationId ? db.content : null),
      create: async ({ data }) => { db.content = { ...data }; return db.content; },
      update: async ({ data }) => { Object.assign(db.content, data); return db.content; },
    },
    portfolioRevision: {
      create: async ({ data }) => { const row = { id: db.nextId++, createdAt: db.clock, updatedAt: db.clock, ...data }; db.revisions.push(row); return row; },
      update: async ({ where, data }) => { const row = db.revisions.find((item) => item.id === where.id); Object.assign(row, data, { updatedAt: db.clock }); return row; },
      findFirst: async ({ where }) => [...db.revisions].filter((row) => row.organizationId === where.organizationId).sort((a, b) => b.revision - a.revision)[0] ?? null,
      findMany: async ({ where, take, select }) => [...db.revisions].filter((row) => row.organizationId === where.organizationId)
        .sort((a, b) => b.revision - a.revision).slice(0, take)
        .map((row) => (select ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key]])) : row)),
      findUnique: async ({ where }) => db.revisions.find((row) => row.organizationId === where.organizationId_revision.organizationId && row.revision === where.organizationId_revision.revision) ?? null,
    },
    user: { findMany: async ({ where }) => users.filter((user) => where.id.in.includes(user.id) && user.organizationId === where.organizationId) },
  };
  const prisma = { ...tx, $transaction: async (work) => work(tx) };
  const store = createPortfolioStore({ prisma, now: () => db.clock });
  const advance = (ms) => { db.clock = new Date(db.clock.getTime() + ms); };
  return { db, store, prisma, advance };
};
const ama = { organizationId: 7, userId: 3 };
const kofi = { organizationId: 7, userId: 4 };
const edited = (title) => { const content = minimal(); content.home.heroTitle = title; return content; };

test("a draft can be saved only after an import, and only when it passes the format", async () => {
  const { store } = setup();
  await assert.rejects(store.saveDraft(ama, minimal(), 1), { status: 404, message: /Import the site content first/ });
  await store.applyImport(ama, minimal());
  const broken = minimal();
  broken.home.heroTitle = "";
  await assert.rejects(store.saveDraft(ama, broken, 1), (error) => {
    assert.equal(error.status, 422);
    assert.deepEqual(error.issues.map((item) => item.path), ["home.heroTitle"]);
    return true;
  });
});

test("saves move the revision on, unchanged content saves nothing, and an older tab is refused", async () => {
  const { db, store } = setup();
  await store.applyImport(ama, minimal());
  assert.deepEqual(await store.saveDraft(ama, minimal(), 1), { saved: false, revision: 1, checksum: db.content.checksum });
  const first = await store.saveDraft(ama, edited("One"), 1);
  assert.equal(first.revision, 2);
  assert.equal(db.content.draft.home.heroTitle, "One");
  await assert.rejects(store.saveDraft(ama, edited("Stale tab"), 1), (error) => {
    assert.equal(error.status, 409);
    assert.equal(error.revision, 2);
    return true;
  });
  assert.equal(db.content.draft.home.heroTitle, "One");
});

test("autosaves in one session update one version; a pause, another person or a restore starts a new one", async () => {
  const { db, store, advance } = setup();
  await store.applyImport(ama, minimal());
  await store.saveDraft(ama, edited("A"), 1);
  advance(60_000);
  await store.saveDraft(ama, edited("B"), 2);
  advance(60_000);
  await store.saveDraft(ama, edited("C"), 3);
  assert.deepEqual(db.revisions.map((row) => [row.revision, row.source, row.content.home.heroTitle]), [[1, "IMPORT", "Hi"], [4, "EDIT", "C"]]);

  advance(PORTFOLIO_SESSION_WINDOW_MS + 1);
  await store.saveDraft(ama, edited("D"), 4);
  await store.saveDraft(kofi, edited("E"), 5);
  await store.saveDraft(kofi, minimal(), 6, "RESTORE");
  assert.deepEqual(db.revisions.map((row) => [row.revision, row.source, row.createdById]), [[1, "IMPORT", 3], [4, "EDIT", 3], [5, "EDIT", 3], [6, "EDIT", 4], [7, "RESTORE", 4]]);
});

test("version history lists newest first with who saved it, and opens one version", async () => {
  const { store } = setup();
  await store.applyImport(ama, minimal());
  await store.saveDraft(kofi, edited("Two"), 1);
  const list = await store.listRevisions(7);
  assert.deepEqual(list.map((row) => [row.revision, row.source, row.savedBy]), [[2, "EDIT", "Kofi Mensah"], [1, "IMPORT", "Ama Owusu"]]);
  assert.ok(list.every((row) => !("content" in row)));
  assert.equal((await store.getRevision(7, 2)).content.home.heroTitle, "Two");
  await assert.rejects(store.getRevision(7, 9), { status: 404 });
});

test("routes save drafts, list and open versions, and audit only restores", async () => {
  const routes = {};
  const app = Object.fromEntries(["get", "post", "put", "delete"].map((method) => [method, (path, ...handlers) => { routes[`${method.toUpperCase()} ${path}`] = handlers; }]));
  const audits = [];
  const { store } = setup();
  registerPortfolioRoutes(app, { authMiddleware: "auth", requireAdmin: "admin", portfolioStore: store, auditAdminChange: async (req, entry) => audits.push(entry) });
  for (const key of ["PUT /api/portfolio/draft", "GET /api/portfolio/revisions", "GET /api/portfolio/revisions/:revision", "POST /api/portfolio/revisions/:revision/restore", "GET /api/portfolio/images", "POST /api/portfolio/images", "GET /api/portfolio/images/:id/file", "DELETE /api/portfolio/images/:id"]) {
    assert.deepEqual(routes[key].slice(0, 2), ["auth", "admin"], key);
  }
  const call = async (key, { body, params = {}, query = {} } = {}) => {
    const res = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, set(name, value) { this.headers[name] = value; return this; }, json(payload) { this.body = payload; return this; } };
    await routes[key].at(-1)({ body, params, query, user: ama }, res);
    return res;
  };
  await store.applyImport(ama, minimal());
  assert.equal((await call("PUT /api/portfolio/draft", { body: { content: edited("Two") } })).statusCode, 400);
  const saved = await call("PUT /api/portfolio/draft", { body: { content: edited("Two"), baseRevision: 1 } });
  assert.deepEqual([saved.body.saved, saved.body.revision], [true, 2]);
  const stale = await call("PUT /api/portfolio/draft", { body: { content: edited("Three"), baseRevision: 1 } });
  assert.deepEqual([stale.statusCode, stale.body.revision], [409, 2]);
  const invalid = await call("PUT /api/portfolio/draft", { body: { content: { version: 1 }, baseRevision: 2 } });
  assert.equal(invalid.statusCode, 422);
  assert.ok(invalid.body.issues.length > 0);
  assert.equal(audits.length, 0, "saves are not audited");

  assert.equal((await call("GET /api/portfolio/revisions")).body.revisions.length, 2);
  assert.equal((await call("GET /api/portfolio/revisions/:revision", { params: { revision: "abc" } })).statusCode, 400);
  const restore = await call("POST /api/portfolio/revisions/:revision/restore", { params: { revision: "1" }, body: { baseRevision: 2 } });
  assert.deepEqual([restore.body.saved, restore.body.revision], [true, 3]);
  assert.deepEqual(audits.map((entry) => [entry.action, entry.metadata.restoredRevision]), [["PORTFOLIO_DRAFT_RESTORED", 1]]);
});
