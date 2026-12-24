import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after, beforeEach } from "node:test";

// The schema check is replaced, and the client below is a fake: these tests
// cannot reach a database or load environment files.
const scriptUrl = new URL("./copyProductionCatalogueToStaging.mjs", import.meta.url).href;
const key = "__stagingCatalogueCopyFixture";
let state;
globalThis[key] = { ensureInventoryVariantSchema: async () => { state.calls.push({ sql: "SCHEMA CHECK" }); } };
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL === scriptUrl && specifier === "../../backend/functions/_shared/inventoryExtensions.js") {
    const source = `export const ensureInventoryVariantSchema = globalThis.${key}.ensureInventoryVariantSchema;`;
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  }
  return nextResolve(specifier, context);
} });
const {
  applyCatalogueCopy,
  buildCatalogueCopyPlan,
  cedisToPesewas,
  checkCatalogueCopy,
  requireStagingTarget,
  summarizeCatalogueCopyPlan,
} = await import(scriptUrl);
after(() => { hooks.deregister(); delete globalThis[key]; });

const fakeClient = {
  async query(sql, values = []) {
    const text = String(sql).trim();
    state.calls.push({ sql: text, values });
    if (["BEGIN", "BEGIN READ ONLY", "COMMIT", "ROLLBACK"].includes(text)) return { rows: [] };
    if (text.startsWith("SELECT id FROM organization")) return { rowCount: state.orgMissing ? 0 : 1, rows: [{ id: 1 }] };
    if (text.startsWith('SELECT id, slug FROM "sourceCategory"')) return { rows: [{ id: 5, slug: "toys" }] };
    if (text.startsWith('INSERT INTO "sourceCategory"')) return { rowCount: 1, rows: [{ id: 6 }] };
    if (text.startsWith('INSERT INTO "product"')) {
      return state.existingSkus.includes(values[1]) ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ id: 90 }] };
    }
    if (text.startsWith('INSERT INTO "inventoryVariant"') && state.failVariants) {
      throw Object.assign(new Error("duplicate key"), { code: "23505" });
    }
    if (text.startsWith('SELECT sku FROM "product"')) return { rows: state.existingSkus.map((sku) => ({ sku })) };
    if (text.startsWith("SELECT COUNT(*)::int AS products")) return { rows: [{ products: state.existingSkus.length }] };
    return { rowCount: 1, rows: [] };
  },
};

beforeEach(() => { state = { calls: [], existingSkus: [], failVariants: false, orgMissing: false }; });

const source = () => ({
  inventory: [
    {
      id: 12, sku: "clo-leggings-011", name: "Leggings", price: "120.0000", quantity: 3, status: true,
      itemType: "VARIANT_PARENT", sourceCategoryName: "Clothes", sourceCategorySlug: "clothes",
      sourceCategoryCode: "CLOTHES", imageUrl: "/imgs/leggings.png",
      variants: [
        { sku: "CLO-LEGGINGS-011-NAVY", variantName: null, color: "Navy", stockQty: 1, reorderLevel: 2, priceOverride: null, status: "active" },
        { sku: "CLO-LEGGINGS-011-KENTE", variantName: "Kente", stockQty: 2, reorderLevel: 2, priceOverride: "130.50", status: "active" },
      ],
    },
    { id: 20, sku: "TOY-BALL-001", name: "Ball", price: "15.5", quantity: 0, status: true, sourceCategoryName: "Toys", sourceCategorySlug: "toys", sourceCategoryCode: "TOYS", variants: [] },
    { id: 21, sku: "TOY-BALL-001", name: "Ball again", price: "15", quantity: 1, variants: [] },
    { id: 22, sku: "", name: "No sku", price: "1", quantity: 1 },
    { id: 23, sku: "GIF-BAD-001", name: "Bad price", price: "not a price", quantity: 1 },
    { id: 30, sku: "REN-JENGA-001", name: "Giant jenga", price: "200", quantity: 2, sourceCategorySlug: "rentals", sourceCategoryName: "Rentals", sourceCategoryCode: "RENTAL" },
  ],
  indoorGames: [{ name: "Giant jenga", productId: 30, quantity: 2, price: 20000, rate: "per day", piecesTotal: 54 }],
  bouncyCastles: [{ name: "Switched-off castle", productId: 999 }],
  machines: [],
});

test("prices in cedis become pesewas", () => {
  assert.equal(cedisToPesewas("120.0000000000000000"), 12000);
  assert.equal(cedisToPesewas("15.5"), 1550);
  assert.equal(cedisToPesewas(null), null);
  assert.equal(cedisToPesewas("abc"), null);
});

test("the plan maps public catalogue rows and skips unusable ones with a reason", () => {
  const plan = buildCatalogueCopyPlan(source());
  assert.deepEqual(plan.products.map((product) => product.sku), ["CLO-LEGGINGS-011", "TOY-BALL-001", "REN-JENGA-001"]);
  const leggings = plan.products[0];
  assert.equal(leggings.price, 12000);
  assert.equal(leggings.stock, 3);
  assert.equal(leggings.itemType, "VARIANT_PARENT");
  assert.equal(leggings.variants[1].variantName, "Kente");
  assert.equal(leggings.variants[1].priceOverride, 13050);
  assert.equal(plan.products[2].relationship.type, "indoorGame");
  assert.deepEqual(plan.skipped.map((entry) => entry.reason), [
    "duplicate sku in source",
    "missing sku or name",
    "invalid price",
    'bouncyCastle "Switched-off castle" has no matching catalogue item',
  ]);
  const summary = summarizeCatalogueCopyPlan(plan);
  assert.equal(summary.products, 3);
  assert.equal(summary.variants, 2);
  assert.equal(summary.stockUnits, 5);
  assert.equal(summary.relationships.indoorGame, 1);
});

test("a source that is not a list is refused", () => {
  assert.throws(() => buildCatalogueCopyPlan({ inventory: { error: "nope" } }), /not a list/);
});

test("writes are refused outside the Railway staging environment", () => {
  assert.throws(() => requireStagingTarget({ APP_ENV: "production", RAILWAY_ENVIRONMENT_NAME: "production", PUBLIC_ORGANIZATION_ID: "1" }), /must both be staging/);
  assert.throws(() => requireStagingTarget({ APP_ENV: "staging", RAILWAY_ENVIRONMENT_NAME: "production", PUBLIC_ORGANIZATION_ID: "1" }), /must both be staging/);
  assert.throws(() => requireStagingTarget({ APP_ENV: "staging", RAILWAY_ENVIRONMENT_NAME: "staging" }), /positive integer/);
  assert.equal(requireStagingTarget({ APP_ENV: "staging", RAILWAY_ENVIRONMENT_NAME: "staging", PUBLIC_ORGANIZATION_ID: "1" }), 1);
  assert.equal(requireStagingTarget({ APP_ENV: "staging", RAILWAY_ENVIRONMENT_NAME: "staging", REEBS_PUBLIC_ORGANIZATION_ID: "4" }), 4);
});

test("the check is read-only", async () => {
  state.existingSkus = ["TOY-BALL-001"];
  const result = await checkCatalogueCopy(fakeClient, 1, buildCatalogueCopyPlan(source()));
  assert.equal(result.toInsert, 2);
  assert.equal(result.alreadyPresent, 1);
  assert.equal(result.categoriesToCreate, 2);
  assert.equal(state.calls[0].sql, "BEGIN READ ONLY");
  assert.equal(state.calls.some(({ sql }) => /^(INSERT|UPDATE|DELETE)/.test(sql)), false);
});

test("apply inserts missing items only and never touches existing ones", async () => {
  state.existingSkus = ["CLO-LEGGINGS-011"];
  const result = await applyCatalogueCopy(fakeClient, 1, buildCatalogueCopyPlan(source()));
  assert.equal(result.createdProducts, 2);
  assert.equal(result.existingProducts, 1);
  assert.equal(result.variants, 0, "variants of an existing item are not added");
  assert.equal(result.openingMovements, 1, "only items with stock get an opening entry");
  assert.equal(result.relationships, 1);
  assert.equal(state.calls[0].sql, "SCHEMA CHECK", "the schema check runs before the transaction");
  assert.equal(state.calls[1].sql, "BEGIN");
  assert.equal(state.calls.at(-1).sql, "COMMIT");
  assert.equal(state.calls.some(({ sql }) => /^(UPDATE|DELETE)/.test(sql)), false);
  const movement = state.calls.find(({ sql }) => sql.startsWith('INSERT INTO "stockMovement"'));
  assert.match(movement.sql, /ON CONFLICT \("organizationId", "idempotencyKey"\) DO NOTHING/);
  assert.equal(movement.values[4], "production-catalogue-copy-v1:REN-JENGA-001");
});

test("apply rolls back everything when one insert fails", async () => {
  state.failVariants = true;
  await assert.rejects(() => applyCatalogueCopy(fakeClient, 1, buildCatalogueCopyPlan(source())), /duplicate key/);
  assert.equal(state.calls.at(-1).sql, "ROLLBACK");
  assert.equal(state.calls.some(({ sql }) => sql === "COMMIT"), false);
});

test("apply refuses when the staging organization is missing", async () => {
  state.orgMissing = true;
  await assert.rejects(() => applyCatalogueCopy(fakeClient, 1, buildCatalogueCopyPlan(source())), /organization was not found/);
  assert.equal(state.calls.some(({ sql }) => sql.startsWith('INSERT INTO "product"')), false);
});
