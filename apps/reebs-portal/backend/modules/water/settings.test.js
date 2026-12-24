import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const audits = [];
const auditUrl = `data:text/javascript,${encodeURIComponent(
  "export const writeAuditLog = async (_client, entry) => { globalThis.__waterSettingsAudits.push(entry); };"
)}`;
globalThis.__waterSettingsAudits = audits;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith("/auditLog.js")) return { url: auditUrl, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { loadWaterSettings, parseWaterSettingsUpdate, updateWaterSettings } = await import("./settings.js");
hooks.deregister();

// In-memory commercialConfiguration and waterProductConfig.
const createStore = ({ rows = [], configs = [] } = {}) => {
  const state = { rows: structuredClone(rows), configs: structuredClone(configs), statements: [], nextId: 100 };
  const client = {
    async query(sql, values = []) {
      const statement = sql.replace(/\s+/g, " ").trim();
      state.statements.push(statement);
      if (/^SELECT pg_advisory_xact_lock/.test(statement)) return { rows: [] };
      if (statement.includes('FROM "commercialConfiguration"') && statement.includes("FOR UPDATE")) {
        return { rows: state.rows.filter((row) => row.key === values[2] && row.active) };
      }
      if (statement.includes('FROM "commercialConfiguration"')) {
        const at = new Date(values[3]);
        return { rows: state.rows.filter((row) => row.key === values[2] && row.active
          && new Date(row.effectiveFrom) <= at && (!row.effectiveTo || new Date(row.effectiveTo) > at)) };
      }
      if (/^UPDATE "commercialConfiguration" SET "effectiveTo"/.test(statement)) {
        Object.assign(state.rows.find((row) => row.id === values[0]), { effectiveTo: values[1] });
        return { rows: [] };
      }
      if (/^UPDATE "commercialConfiguration" SET active = false/.test(statement)) {
        Object.assign(state.rows.find((row) => row.id === values[0]), { active: false });
        return { rows: [] };
      }
      if (/^INSERT INTO "commercialConfiguration"/.test(statement)) {
        const row = { id: state.nextId++, organizationId: values[0], businessUnit: values[1], key: values[2], value: values[3],
          valueType: values[4], effectiveFrom: values[5], effectiveTo: values[6], active: true, description: values[7] };
        state.rows.push(row);
        return { rows: [row] };
      }
      if (/^SELECT "productKey", "productName", "bulkThreshold" FROM "waterProductConfig"/.test(statement)) {
        return { rows: state.configs };
      }
      if (/^INSERT INTO "waterProductConfig"/.test(statement)) {
        const existing = state.configs.find((row) => row.productKey === values[1]);
        if (existing) Object.assign(existing, { productName: values[2], bulkThreshold: values[3] });
        else state.configs.push({ productKey: values[1], productName: values[2], bulkThreshold: values[3] });
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${statement}`);
    },
  };
  return { client, state };
};

const form = (overrides = {}) => ({
  creditTermsDays: 14,
  paymentMethods: { momo: true, credit: true },
  products: [
    { key: "gwater-15pk", name: "15pk Gwater", bulkThreshold: 10 },
    { key: "sachet-water-30pk", name: "30pcs sachet water", bulkThreshold: 10 },
  ],
  ...overrides,
});
const input = (client, payload, now = new Date("2026-12-24T10:00:00.000Z")) => ({
  organizationId: 7, actorId: 3, actorName: "Owner", requestId: "req-1", payload, now, client,
});

test("unset settings are the Water defaults and keep the catalogue names", async () => {
  const { client } = createStore();
  const settings = await loadWaterSettings(client, 7);
  assert.equal(settings.creditTermsDays, 14);
  assert.deepEqual(settings.paymentMethods, { cash: true, momo: true, credit: true });
  assert.deepEqual(settings.products.map((product) => [product.key, product.name, product.bulkThreshold]),
    [["gwater-15pk", "15pk Gwater", 10], ["sachet-water-30pk", "30pcs sachet water", 10]]);
});

test("every field is checked before anything is saved", () => {
  const cases = [
    [form({ creditTermsDays: -1 }), /Credit terms/],
    [form({ creditTermsDays: 366 }), /Credit terms/],
    [form({ creditTermsDays: "7.5" }), /Credit terms/],
    [form({ paymentMethods: { momo: "yes", credit: true } }), /MoMo/],
    [form({ products: form().products.slice(0, 1) }), /every Water product/],
    [form({ products: [form().products[0], form().products[0]] }), /Unknown Water product/],
    [form({ products: [{ ...form().products[0], name: "x" }, form().products[1]] }), /2 to 60 characters/],
    [form({ products: [{ ...form().products[0], name: "Same" }, { ...form().products[1], name: " same " }] }), /different name/],
    [form({ products: [{ ...form().products[0], bulkThreshold: 0 }, form().products[1]] }), /bulk price/],
  ];
  for (const [payload, message] of cases) assert.throws(() => parseWaterSettingsUpdate(payload), message);
  // A blank name goes back to the catalogue name; spacing and control characters are removed.
  const parsed = parseWaterSettingsUpdate(form({ products: [
    { key: "gwater-15pk", name: "  ", bulkThreshold: "12" },
    { key: "sachet-water-30pk", name: "Sachet\u0007   bag", bulkThreshold: 10 },
  ] }));
  assert.deepEqual(parsed.products.map((product) => [product.name, product.bulkThreshold]), [["15pk Gwater", 12], ["Sachet bag", 10]]);
});

test("a change is scheduled from now, closes the old rule, and is audited once with old and new values", async () => {
  audits.length = 0;
  const { client, state } = createStore({ rows: [{
    id: 5, organizationId: 7, businessUnit: "WATER", key: "water_credit_terms_days", value: "14", valueType: "INTEGER",
    effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: null, active: true,
  }], configs: [{ productKey: "gwater-15pk", productName: "15pk Gwater", bulkThreshold: 10 }] });
  const payload = form({ creditTermsDays: 30, paymentMethods: { momo: false, credit: true },
    products: [{ key: "gwater-15pk", name: "15pk Gwater", bulkThreshold: 12 }, form().products[1]] });
  const result = await updateWaterSettings(client, input(client, payload));
  assert.equal(state.rows.find((row) => row.id === 5).effectiveTo, "2026-12-24T10:00:00.000Z", "the old terms end now; history is kept");
  assert.deepEqual(state.rows.filter((row) => row.active && !row.effectiveTo).map((row) => [row.key, row.value]).sort(),
    [["water_credit_terms_days", "30"], ["water_momo_enabled", "false"]]);
  assert.equal(result.settings.creditTermsDays, 30);
  assert.equal(result.settings.paymentMethods.momo, false);
  assert.equal(result.settings.products[0].bulkThreshold, 12);
  assert.equal(state.statements.filter((statement) => /^INSERT INTO "waterProductConfig"/.test(statement)).length, 1, "the unchanged product is not written");
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "WATER_SETTINGS_UPDATED");
  assert.deepEqual(audits[0].metadata.changes.map(({ setting, from, to }) => [setting, from, to]), [
    ["creditTermsDays", 14, 30], ["paymentMethods.momo", true, false], ["products.gwater-15pk.bulkThreshold", 10, 12],
  ]);
});

test("saving without a change is refused and writes nothing", async () => {
  audits.length = 0;
  const { client, state } = createStore();
  await assert.rejects(updateWaterSettings(client, input(client, form())), { code: "WATER_SETTINGS_UNCHANGED", statusCode: 400 });
  assert.equal(state.statements.some((statement) => /^(INSERT|UPDATE)/.test(statement)), false);
  assert.equal(audits.length, 0);
});
