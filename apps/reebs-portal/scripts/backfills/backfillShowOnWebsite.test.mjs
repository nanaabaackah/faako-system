import assert from "node:assert/strict";
import test from "node:test";

// Pure functions and a fake client only: these tests reach no database and no network.
const {
  applyVisibility,
  loadSnapshot,
  loadWebsiteRules,
  planVisibility,
  resolveTarget,
  selectWebsiteSkus,
} = await import("./backfillShowOnWebsite.mjs");

const rules = await loadWebsiteRules();

const feed = [
  { sku: "SUP-BALLOON-001", name: "Latex balloons", sourceCategoryCode: "SUPPLIES", specificCategory: "Balloons" },
  { sku: "ren-castle-006", name: "Princess Bouncy Castle", sourceCategoryCode: "RENTAL", isActive: false },
  { sku: "CLO-SOCKS-001", name: "White school socks", sourceCategoryCode: "CLOTHES", specificCategory: "Clothing" },
  { sku: "WAT-G-WATER-PA-000", name: "15pk Gwater", sourceCategoryCode: "WATER" },
  { sku: "TOY-TESTER-GI6", name: "Tester", sourceCategoryCode: "TOYS", specificCategory: "Test" },
  { sku: "", name: "No SKU", sourceCategoryCode: "SUPPLIES" },
];

test("selection uses the website's own rules: shop and rentals in, apparel, Water and test items out", () => {
  const selection = selectWebsiteSkus({ feed, snapshot: {}, rules });
  assert.deepEqual(selection.ruleSkus, ["REN-CASTLE-006", "SUP-BALLOON-001"]);
});

test("a rental under maintenance or inactive stays listed: availability is not publication", () => {
  const selection = selectWebsiteSkus({ feed: [feed[1]], snapshot: {}, rules });
  assert.deepEqual(selection.skus, ["REN-CASTLE-006"]);
});

test("the snapshot and the live feed are combined, and differences are reported", () => {
  const snapshot = { rentals: [{ sku: "BOU-ROCK-CLIMB-002" }], shop: [{ sku: "sup-balloon-001" }] };
  const selection = selectWebsiteSkus({ feed, snapshot, rules });
  assert.deepEqual(selection.skus, ["BOU-ROCK-CLIMB-002", "REN-CASTLE-006", "SUP-BALLOON-001"]);
  assert.deepEqual(selection.onlyInFeed, ["REN-CASTLE-006"]);
  assert.deepEqual(selection.onlyInSnapshot, ["BOU-ROCK-CLIMB-002"]);
});

test("the committed website snapshot loads and every entry has a SKU", () => {
  const snapshot = loadSnapshot();
  const items = [...snapshot.rentals, ...snapshot.shop];
  assert.ok(items.length > 0);
  assert.equal(items.filter((item) => !item.sku).length, 0);
});

test("deployed environments must be run inside the matching Railway service", () => {
  assert.throws(() => resolveTarget({ APP_ENV: "production", PUBLIC_ORGANIZATION_ID: "1" }), /Railway production service/);
  assert.throws(() => resolveTarget({ APP_ENV: "staging", RAILWAY_ENVIRONMENT_NAME: "production", PUBLIC_ORGANIZATION_ID: "1" }), /staging/);
  assert.throws(() => resolveTarget({ APP_ENV: "test", PUBLIC_ORGANIZATION_ID: "1" }), /APP_ENV/);
  assert.throws(() => resolveTarget({ APP_ENV: "development" }), /positive integer/);
  assert.deepEqual(
    resolveTarget({ APP_ENV: "staging", RAILWAY_ENVIRONMENT_NAME: "staging", REEBS_PUBLIC_ORGANIZATION_ID: "1" }),
    { environment: "staging", organizationId: 1 }
  );
});

const fakeClient = ({ matched = [], updated = 0, column = true } = {}) => {
  const calls = [];
  return {
    calls,
    async query(sql, values) {
      const text = String(sql).trim();
      calls.push({ sql: text, values });
      if (text.includes("information_schema.columns")) return { rows: column ? [{}] : [] };
      if (text.startsWith("SELECT UPPER(p.sku)")) return { rows: matched, rowCount: matched.length };
      if (text.startsWith("SELECT count(*)")) return { rows: [{ n: 0 }] };
      if (text.startsWith("UPDATE")) return { rows: [], rowCount: updated };
      return { rows: [] };
    },
  };
};

test("plan runs in a read-only transaction and only reads", async () => {
  const client = fakeClient({ matched: [{ sku: "SUP-BALLOON-001", showOnWebsite: false }, { sku: "REN-CASTLE-006", showOnWebsite: true }] });
  const plan = await planVisibility(client, 1, ["REN-CASTLE-006", "SUP-BALLOON-001", "GONE-001"]);
  assert.equal(client.calls[0].sql, "BEGIN READ ONLY");
  assert.equal(client.calls.at(-1).sql, "ROLLBACK");
  assert.equal(client.calls.some(({ sql }) => /^(UPDATE|INSERT|DELETE|ALTER|CREATE)/.test(sql)), false);
  assert.deepEqual(
    { toMark: plan.toMark, alreadyVisible: plan.alreadyVisible, notMatched: plan.notMatched },
    { toMark: 1, alreadyVisible: 1, notMatched: ["GONE-001"] }
  );
});

test("apply only turns showOnWebsite on, for active items, and records one audit entry", async () => {
  const client = fakeClient({ updated: 2 });
  const audits = [];
  const result = await applyVisibility(client, 1, ["A", "B"], {
    writeAuditLog: async (_client, entry) => audits.push(entry),
    environment: "staging",
  });
  const update = client.calls.find(({ sql }) => sql.startsWith("UPDATE"));
  assert.match(update.sql, /SET "showOnWebsite" = true\s/);
  assert.match(update.sql, /"isArchived", false\) = false/);
  assert.match(update.sql, /"isDeleted", false\) = false/);
  assert.match(update.sql, /AND p\."showOnWebsite" = false/);
  assert.doesNotMatch(update.sql, /stock|price|"updatedAt"/i);
  assert.deepEqual(update.values, [1, ["A", "B"]]);
  assert.equal(client.calls.at(-1).sql, "COMMIT");
  assert.equal(result.marked, 2);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].action, "CATALOGUE_VISIBILITY_BACKFILL");
});

test("a re-run that marks nothing writes no audit entry", async () => {
  const audits = [];
  const result = await applyVisibility(fakeClient({ updated: 0 }), 1, ["A"], {
    writeAuditLog: async (_client, entry) => audits.push(entry),
    environment: "staging",
  });
  assert.equal(result.marked, 0);
  assert.equal(audits.length, 0);
});

test("apply refuses before the migration and rolls back", async () => {
  const client = fakeClient({ column: false });
  await assert.rejects(
    applyVisibility(client, 1, ["A"], { writeAuditLog: async () => {}, environment: "staging" }),
    /20261224180000_stock_catalogue_fields/
  );
  assert.equal(client.calls.at(-1).sql, "ROLLBACK");
});
