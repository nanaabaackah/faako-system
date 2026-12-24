import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after } from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const handlerUrl = new URL("./water.js", import.meta.url).href;
const key = "__waterReadOnlyHandlerFixture";
let state;
globalThis[key] = {
  client: () => ({
    async connect() {},
    async end() {},
    async query(sql, values) {
      state.calls.push({ sql: String(sql), values });
      if (/to_regclass/i.test(sql)) return { rows: [{ table_ref: state.tables.has(values?.[0]) ? values[0] : null }] };
      if (/FROM "productVendorLink"/.test(sql)) return { rows: state.vendorLinks };
      if (/FROM "product"/.test(sql)) return { rows: state.products };
      return { rows: [], rowCount: 0 };
    },
  }),
  auth: async () => ({ authUser: { id: 9, role: state.role }, organizationId: 7 }),
};
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL === handlerUrl) {
    const source = {
      "./_shared/databaseClient.js": `export const createDatabaseClient = globalThis.${key}.client;`,
      "./_shared/internalApi.js": `export const requireInternalUser = globalThis.${key}.auth; export const hasPermission = () => true; export const respond = (_event, statusCode, body) => ({statusCode, body: JSON.stringify(body)});`,
      "./_shared/requestRateLimit.js": "export const applyWindowRateLimit = async () => ({ allowed: true });",
    }[specifier];
    if (source) return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  }
  return nextResolve(specifier, context);
} });
const { handler } = await import(handlerUrl);
after(() => { hooks.deregister(); delete globalThis[key]; });

const reset = (extra = {}) => {
  state = { role: "owner", calls: [], tables: new Set(["product"]), products: [], vendorLinks: [], ...extra };
};
const WRITE_OR_DDL = /^\s*(ALTER|CREATE|DROP|INSERT|UPDATE|DELETE|TRUNCATE)\b/i;
const writes = () => state.calls.map((call) => call.sql).filter((sql) => WRITE_OR_DDL.test(sql));

test("a Water dashboard read runs no DDL, backfill or other write", async () => {
  for (const role of ["owner", "water"]) {
    reset({ role });
    const response = await handler({ httpMethod: "GET", queryStringParameters: {} });
    assert.equal(response.statusCode, 200, response.body);
    assert.deepEqual(writes(), []);
  }
});

test("vendor links are read without creating the link table", async () => {
  reset({ products: [{ id: 31, name: "15pk Gwater", vendorId: 4 }] });
  const response = await handler({ httpMethod: "GET", queryStringParameters: {} });
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(writes(), []);
  assert.equal(state.calls.some((call) => /FROM "productVendorLink"/.test(call.sql)), false);
  const { product } = JSON.parse(response.body);
  assert.equal(product.inventoryProductId, 31);
  assert.deepEqual(product.linkedVendorIds, [4]);
});

test("existing vendor links are read after the product's primary vendor", async () => {
  reset({
    tables: new Set(["product", "productVendorLink"]),
    products: [{ id: 31, name: "15pk Gwater", vendorId: 4 }],
    vendorLinks: [{ productId: 31, vendorIds: [8, 4] }],
  });
  const response = await handler({ httpMethod: "GET", queryStringParameters: {} });
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(writes(), []);
  assert.deepEqual(JSON.parse(response.body).product.linkedVendorIds, [4, 8]);
});
