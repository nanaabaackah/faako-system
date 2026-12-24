import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after, beforeEach } from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const key = "__reebsVariantStockTest";
let fixture;

const variantRow = (overrides = {}) => ({
  id: 41,
  organizationId: 1,
  inventoryItemId: 9,
  sku: "SUP-HAT-008-R",
  variantName: null,
  variantNumber: null,
  color: "Red",
  size: null,
  stockQty: 25,
  reservedQty: 0,
  availableQty: 25,
  reorderLevel: 0,
  priceOverride: null,
  status: "active",
  createdAt: new Date("2026-12-01T00:00:00Z"),
  updatedAt: new Date("2026-12-01T00:00:00Z"),
  ...overrides,
});

globalThis[key] = {
  createClient: () => ({
    async connect() {},
    async end() {},
    async query(sql, params = []) {
      const text = String(sql);
      fixture.queries.push({ text, params });
      if (/FROM "inventoryVariant" v\s+JOIN "product" p/.test(text) && /FOR UPDATE/.test(text)) {
        return { rowCount: 1, rows: [variantRow({ stockQty: fixture.currentStockQty })] };
      }
      if (/^\s*UPDATE "inventoryVariant"/.test(text)) {
        return { rowCount: 1, rows: [variantRow({ stockQty: fixture.currentStockQty, color: "Crimson" })] };
      }
      return { rowCount: 0, rows: [] };
    },
  }),
  requireInternalUser: async () => ({
    authUser: { id: 3, role: "owner", fullName: "Owner", email: "owner@example.test" },
    organizationId: 1,
  }),
};

const handlerUrl = new URL("./inventoryVariants.js", import.meta.url).href;
const internalApiUrl = new URL("./_shared/internalApi.js", import.meta.url).href;
const stubs = new Map([
  ["./_shared/databaseClient.js", `export const createDatabaseClient = globalThis.${key}.createClient;`],
  ["./_shared/internalApi.js", `
    export { respond } from ${JSON.stringify(internalApiUrl)};
    export const requireInternalUser = globalThis.${key}.requireInternalUser;
  `],
]);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === handlerUrl && stubs.has(specifier)) {
      return { url: `data:text/javascript,${encodeURIComponent(stubs.get(specifier))}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
let handler;
try {
  ({ handler } = await import("./inventoryVariants.js"));
} finally {
  hooks.deregister();
}
after(() => { delete globalThis[key]; });
beforeEach(() => { fixture = { queries: [], currentStockQty: 25 }; });

const patch = (body) => handler({
  httpMethod: "PATCH",
  headers: { origin: "http://localhost:5174" },
  body: JSON.stringify(body),
});
const wrote = (pattern) => fixture.queries.some(({ text }) => pattern.test(text));

test("RB-03: a stale absolute variant quantity is refused and nothing is written", async () => {
  // Another user received +5 (20 -> 25); an editor opened earlier still holds 20.
  const response = await patch({ id: 41, stockQty: 20, color: "Crimson" });
  assert.equal(response.statusCode, 409);
  const body = JSON.parse(response.body);
  assert.equal(body.code, "INVALID_STOCK_ADJUSTMENT");
  assert.equal(body.details.currentStockQty, 25);
  assert.equal(wrote(/^\s*UPDATE "inventoryVariant"/), false);
  assert.equal(wrote(/INSERT INTO "stockMovement"/), false);
  assert.equal(wrote(/ROLLBACK/), true);
});

test("RB-03: a metadata edit carrying the unchanged quantity still saves, without a movement", async () => {
  const response = await patch({ id: 41, stockQty: 25, color: "Crimson" });
  assert.equal(response.statusCode, 200);
  const update = fixture.queries.find(({ text }) => /^\s*UPDATE "inventoryVariant"/.test(text));
  assert.ok(update, "variant metadata update ran");
  assert.doesNotMatch(update.text, /"stockQty"\s*=/);
  assert.equal(wrote(/INSERT INTO "stockMovement"/), false);
});

test("RB-03: a metadata-only edit never touches stock", async () => {
  const response = await patch({ id: 41, color: "Crimson" });
  assert.equal(response.statusCode, 200);
  const update = fixture.queries.find(({ text }) => /^\s*UPDATE "inventoryVariant"/.test(text));
  assert.doesNotMatch(update.text, /"stockQty"\s*=/);
  assert.equal(wrote(/INSERT INTO "stockMovement"/), false);
});

test("RB-03: an invalid quantity is a validation error, not a stock change", async () => {
  const response = await patch({ id: 41, stockQty: -4 });
  assert.equal(response.statusCode, 400);
  assert.equal(wrote(/^\s*UPDATE "inventoryVariant"/), false);
});

test("reserved quantity edits keep their own message instead of the duplicate-variant text", async () => {
  const response = await patch({ id: 41, reservedQty: 3 });
  assert.equal(response.statusCode, 409);
  assert.match(JSON.parse(response.body).error, /managed by Bookings/);
});
