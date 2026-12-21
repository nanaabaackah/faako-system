import assert from "node:assert/strict";
import test from "node:test";
import { createOrganisationProfile, parseProfile, registerOrganisationProfileRoutes } from "./organisationProfile.js";

const fixture = (profile = null) => {
  const state = { profile, stamps: [], audits: [] };
  const prisma = {
    organisationProfile: {
      findUnique: async () => state.profile,
      upsert: async ({ create, update }) => (state.profile = { ...(state.profile ?? create), ...update }),
    },
    $queryRaw: async () => [],
    $executeRaw: async (_sql, sender, organizationId) => { state.stamps.push({ sender: JSON.parse(sender), organizationId }); return 2; },
    $transaction: async (work) => work(prisma),
  };
  const service = createOrganisationProfile({ prisma, auditAdminChange: async (_req, event) => state.audits.push(event) });
  return { state, service, req: { user: { organizationId: 7, userId: 3 } } };
};

test("changing business details first copies the old ones onto issued invoices", async () => {
  const { state, service, req } = fixture({ businessName: "By Nana", phone: "020", defaultTaxRate: "5.00" });
  await service.save(req, { businessName: "Faako Ltd", phone: "" });
  assert.deepEqual(state.stamps, [{ sender: { businessName: "By Nana", phone: "020" }, organizationId: 7 }]);
  assert.equal(state.profile.businessName, "Faako Ltd");
  assert.equal(state.profile.phone, null);
  assert.deepEqual(state.audits[0].metadata.changes.businessName, { from: "By Nana", to: "Faako Ltd" });
});

test("the first save marks earlier invoices as issued with no details", async () => {
  const { state, service, req } = fixture();
  await service.save(req, { businessName: "Faako Ltd" });
  assert.deepEqual(state.stamps[0].sender, {});
  assert.deepEqual(await service.senderFor({ organizationId: 7, senderSnapshot: {} }), {});
  assert.deepEqual(await service.senderFor({ organizationId: 7, senderSnapshot: null }), { businessName: "Faako Ltd" });
});

test("changing only defaults, or saving the same details, leaves invoices alone", async () => {
  const { state, service, req } = fixture({ businessName: "By Nana" });
  await service.save(req, { businessName: " By Nana ", defaultTaxRate: "12.5", invoicePrefix: "bn" });
  assert.deepEqual(state.stamps, []);
  assert.equal(state.profile.defaultTaxRate, 12.5);
  assert.equal(state.profile.invoicePrefix, "BN");
});

test("invalid values are refused and unknown fields ignored", () => {
  for (const body of [{ email: "nope" }, { defaultCurrency: "USD" }, { defaultTaxRate: 101 }, { defaultTaxRate: "x" }, { paymentTermsDays: 1.5 }, { paymentTermsDays: -1 }, { invoicePrefix: "A-B" }, { invoicePrefix: "TOOLONGPREFIX" }, { businessName: 5 }]) {
    assert.throws(() => parseProfile(body), (error) => error.status === 400, JSON.stringify(body));
  }
  assert.deepEqual(parseProfile({ organizationId: 9, updatedById: 1, address: "" }), { address: null });
});

test("invoice defaults follow the organisation check, and changes need an admin", async () => {
  const routes = {};
  const app = { get: (path, ...handlers) => { routes[`GET ${path}`] = handlers; }, patch: (path, ...handlers) => { routes[`PATCH ${path}`] = handlers; } };
  const requireAdmin = () => {};
  const asked = [];
  registerOrganisationProfileRoutes(app, {
    authMiddleware: () => {}, requireAdmin, getIntegrations: async () => [],
    organisationProfile: { get: async (id) => { asked.push(id); return {}; } },
    resolveOrganizationWriteScope: async ({ organizationId }) => (organizationId === "9" ? { status: 403, error: "No" } : { organizationId: 7 }),
  });
  assert.ok(routes["PATCH /api/settings/organisation"].includes(requireAdmin));
  assert.ok(routes["GET /api/settings/integrations"].includes(requireAdmin));
  const call = async (query) => {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await routes["GET /api/invoice-defaults"].at(-1)({ user: {}, query }, res);
    return res;
  };
  assert.equal((await call({ organizationId: "9" })).code, 403);
  assert.equal((await call({})).code, 200);
  assert.deepEqual(asked, [7]);
});
