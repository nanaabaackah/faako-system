import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after } from "node:test";
import { hasAnyRole, hasPermission } from "./_shared/accessControl.js";

// This handler test uses in-memory dependencies only. Never load local dotenv
// files or connect to the database configured for a developer's workspace.
process.env.REEBS_SKIP_ENV_FILES = "true";

let fixture;
const fixtureKey = "__reebsWaterDashboardTest";
globalThis[fixtureKey] = {
  captureError: (error) => { fixture.lastError = error; },
  audit: (entry) => { (fixture.audits ||= []).push(entry); },
  hasAnyRole,
  hasPermission,
  Client: class {
    async connect() {}
    async end() { fixture.closed = true; }

    async query(sql, values = []) {
      assert.equal(fixture.closed, false, "dashboard reads must finish before closing the client");
      const statement = sql.replace(/\s+/g, " ").trim();
      fixture.queries.push({ statement, values });
      if (statement.includes('FROM "waterMutation"')) return { rows: [] };
      if (statement.startsWith('INSERT INTO "waterMutation"')) return { rows: [], rowCount: 1 };
      if (/^SELECT \* FROM "water(?:Sale|Restock|Expense|Adjustment)"/.test(statement)) {
        const list = statement.includes('"waterSale"') ? fixture.sales || []
          : statement.includes('"waterRestock"') ? fixture.restocks : fixture.expenses || [];
        const id = typeof values[1] === "string" ? values[2] : values[1];
        return { rows: structuredClone(list.filter((row) => row.id === id)) };
      }
      if (/^UPDATE "water(?:Sale|Restock|Expense|Adjustment)" SET "updatedAt"/.test(statement)) {
        const list = statement.includes('"waterSale"') ? fixture.sales || []
          : statement.includes('"waterRestock"') ? fixture.restocks : fixture.expenses || [];
        return { rows: structuredClone(list.filter((row) => row.id === values[2])), rowCount: 1 };
      }
      if (statement.includes('FROM "paymentApplication" pa') && statement.includes('AS "amountPaidCents"')) {
        const applied = (fixture.collections || []).filter((row) => row.saleId === values[1]);
        return { rows: [{ amountPaidCents: applied.reduce((sum, row) => sum + row.amountCents, 0), applicationCount: applied.length, lastPaidAt: applied.at(-1)?.paidAt }] };
      }
      if (/^SELECT pr\.\*|^SELECT id FROM "paymentRecord"/.test(statement)) return { rows: [] };
      if (statement.startsWith('INSERT INTO "paymentRecord"')) {
        fixture.payment = { id: 40, amountCents: values[5], method: values[7], paidAt: values[12], status: "PAID" };
        return { rows: [fixture.payment], rowCount: 1 };
      }
      if (statement.startsWith('INSERT INTO "paymentApplication"')) {
        const sale = fixture.sales.find((row) => row.id === values[6]);
        const collection = { ...fixture.payment, applicationId: 41, saleId: sale.id, productKey: sale.productKey, applicationStatus: "APPLIED" };
        (fixture.collections ||= []).push(collection);
        return { rows: [collection], rowCount: 1 };
      }
      if (statement.startsWith('UPDATE "waterSale" SET "paymentStatus"')) {
        Object.assign(fixture.sales.find((row) => row.id === values[1]), { paymentStatus: values[2], paidAt: values[3] });
        return { rows: [], rowCount: 1 };
      }
      if (statement.includes('FROM "paymentApplication" pa')) {
        assert.equal(values[0], 7);
        assert.ok(["gwater-15pk", "sachet-water-30pk"].includes(values[1]));
        return { rows: fixture.collections || [] };
      }
      if (/^SELECT id, phone FROM "customer"/.test(statement)) {
        assert.equal(values[0], 7);
        return { rows: values[1].map((id) => ({ id, phone: `02440000${String(id).padStart(2, "0")}` })) };
      }
      if (statement.includes('FROM "auditLog" a')) {
        assert.equal(values[0], 7);
        (fixture.activityReads ||= []).push(values);
        return { rows: (fixture.auditRows || []).filter((row) => values[2] === null || row.id < values[2]).slice(0, values[3]) };
      }
      if (statement.includes('FROM "waterPaymentCorrection" wc')) {
        assert.equal(values[0], 7);
        (fixture.correctionReads ||= []).push(values);
        return { rows: fixture.corrections || [] };
      }
      if (/^SELECT id, name, "deletedAt" FROM "customer"/.test(statement)) {
        const customer = fixture.customers?.get(Number(values?.[0]));
        if (fixture.customers && !customer) return { rows: [], rowCount: 0 };
        return { rows: [customer || { id: 1, name: "Water customer", deletedAt: null }], rowCount: 1 };
      }
      if (/^SELECT .* FROM "water(?:Restock|Sale|Expense|Adjustment)" WHERE id =/.test(statement)) {
        assert.match(statement, /AND "productKey" = \$3/);
        const rows = statement.includes('FROM "waterRestock"') ? fixture.restocks : fixture.sales || [];
        const matches = rows.filter((row) => row.id === values[0]
          && (row.productKey || "gwater-15pk") === values[2]);
        return { rows: structuredClone(matches), rowCount: matches.length };
      }
      if (/^SELECT "unitCost" FROM "waterRestock"/.test(statement)) {
        const rows = fixture.restocks.filter((row) => row.productKey === values[1]
          && new Date(row.date) <= new Date(values[2]));
        return { rows: rows.slice(0, 1) };
      }
      // Water Settings (RW-10): unset keys fall back to the Water defaults.
      if (statement.includes('FROM "commercialConfiguration"')) {
        assert.equal(values[0], 7);
        return { rows: (fixture.commercialRows || []).filter((row) => row.key === values[2]) };
      }
      if (/^SELECT "productKey", "productName", "bulkThreshold" FROM "waterProductConfig"/.test(statement)) {
        assert.equal(values[0], 7);
        return { rows: [...fixture.productConfigs].filter(([key]) => key.startsWith("7:"))
          .map(([key, config]) => ({ productKey: key.slice(2), productName: config.productName || null, bulkThreshold: config.bulkThreshold })) };
      }
      if (/^SELECT id, "inventoryProductId", "retailPrice"/.test(statement)) {
        const config = fixture.productConfigs.get(`${values[0]}:${values[1]}`);
        return { rows: config ? [structuredClone(config)] : [], rowCount: config ? 1 : 0 };
      }
      if (/^INSERT INTO "waterProductConfig"/.test(statement)) {
        const key = `${values[0]}:${values[1]}`;
        if (!fixture.productConfigs.has(key)) {
          fixture.productConfigs.set(key, {
            id: 1, inventoryProductId: null, retailPrice: null, companyPrice: null,
            bulkPrice: null, bulkThreshold: 10,
          });
        }
        return { rows: [], rowCount: 1 };
      }
      if (/^UPDATE "waterProductConfig" SET/.test(statement)) {
        const config = fixture.productConfigs.get(`${values[0]}:${values[1]}`);
        assert.ok(config);
        const setClause = statement.slice(0, statement.indexOf("WHERE"));
        for (const match of setClause.matchAll(/"(\w+)" = \$(\d+)/g)) {
          config[match[1]] = values[Number(match[2]) - 1];
        }
        return { rows: [], rowCount: 1 };
      }
      if (/^INSERT INTO "waterPriceChange"/.test(statement)) {
        const columns = [...statement.slice(statement.indexOf("(") + 1, statement.indexOf(") VALUES")).matchAll(/"(\w+)"|source/g)]
          .map((match) => match[1] || "source");
        fixture.priceHistory.unshift(Object.fromEntries(columns.map((column, index) => [column, values[index]])));
        return { rows: [], rowCount: 1 };
      }
      if (/^SELECT .* FROM "waterPriceChange"/.test(statement)) {
        return { rows: structuredClone(fixture.priceHistory) };
      }
      if (/^SELECT COUNT\(\*\)::int AS count FROM "waterSale" WHERE "organizationId" = \$1 AND COALESCE\("orderId", id\) = \$2/.test(statement)) {
        const count = (fixture.sales || []).filter((row) => (row.orderId ?? row.id) === values[1]
          && row.id !== values[2] && !row.archivedAt).length;
        return { rows: [{ count }], rowCount: 1 };
      }
      if (/^UPDATE "waterOrder"/.test(statement)) {
        (fixture.orderUpdates ||= []).push({ statement, values });
        return { rows: [], rowCount: 1 };
      }
      if (/^INSERT INTO "waterOrder"/.test(statement)) {
        const columns = [...statement.split("VALUES")[0].matchAll(/"([A-Za-z]+)"/g)].slice(1).map((match) => match[1]);
        fixture.nextOrderId ??= 500;
        const order = { id: fixture.nextOrderId++, ...Object.fromEntries(columns.map((column, index) => [column, values[index]])) };
        (fixture.orders ||= []).push(order);
        return { rows: [{ id: order.id }], rowCount: 1 };
      }
      if (/^INSERT INTO "waterSale"/.test(statement)) {
        const columns = [...statement.split("VALUES")[0].matchAll(/"([A-Za-z]+)"/g)].slice(1).map((match) => match[1]);
        fixture.nextSaleId ??= 12;
        const sale = { id: fixture.nextSaleId++, ...Object.fromEntries(columns.map((column, index) => [column, values[index]])) };
        (fixture.sales ||= []).unshift(sale);
        return { rows: [{ id: sale.id }], rowCount: 1 };
      }
      if (/^INSERT INTO "waterExpense"/.test(statement)) {
        (fixture.expenses ||= []).push({ id: 30, organizationId: values[0], productKey: values[1],
          category: values[2], amount: values[3], description: values[4], date: values[6] });
        return { rows: [{ id: 30 }], rowCount: 1 };
      }
      if (/^INSERT INTO "waterRestock"/.test(statement)) {
        fixture.restocks.unshift({
          id: 2,
          organizationId: values[0],
          productKey: values[1],
          productName: values[2],
          quantity: values[3],
          unitCost: values[4],
          vendorId: values[5],
          vendorName: values[6],
          notes: values[7],
          date: values[8],
          createdByUserId: values[9],
          createdByName: values[10],
        });
        return { rows: [{ id: 2 }], rowCount: 1 };
      }
      if (/^UPDATE "waterRestock" SET/.test(statement)) {
        assert.match(statement, /AND "productKey" = \$9/);
        const row = fixture.restocks.find((row) => row.id === values[0] && row.productKey === values[8]);
        assert.ok(row);
        Object.assign(row, { quantity: values[2], unitCost: values[3], vendorId: values[4],
          vendorName: values[5], notes: values[6], date: values[7] });
        return { rows: [], rowCount: 1 };
      }
      if (/^UPDATE "waterSale" SET "quantity"/.test(statement)) {
        assert.match(statement, /AND "productKey" = \$25/);
        const row = fixture.sales.find((sale) => sale.id === values[0] && sale.productKey === values[24]);
        assert.ok(row);
        Object.assign(row, { quantity: values[2], unitPrice: values[9], standardUnitPrice: values[10],
          unitCostAtSaleCents: values[11], priceOverrideReason: values[12],
          priceOverriddenByUserId: values[13], priceOverriddenAt: values[14],
          totalAmount: values[15], date: values[20] });
        return { rows: [], rowCount: 1 };
      }
      if (/^SELECT COUNT\(\*\)::int AS count/.test(statement)) {
        return { rows: [{ count: 0 }] };
      }
      if (/^SELECT to_regclass/.test(statement)) return { rows: [{ table_ref: null }] };
      if (/^SELECT .* FROM "waterRestock" WHERE/.test(statement)) {
        assert.equal(values[0], 7);
        assert.match(statement, /AND "productKey" = \$2/);
        return { rows: fixture.restocks.filter((row) => (row.productKey || "gwater-15pk") === values[1]) };
      }
      if (/^SELECT .* FROM "waterSale" WHERE/.test(statement)) {
        assert.equal(values[0], 7);
        assert.match(statement, /AND "productKey" = \$2/);
        return { rows: (fixture.sales || []).filter((row) => (row.productKey || "gwater-15pk") === values[1]) };
      }
      if (/^SELECT .* FROM "water(?:Expense|Adjustment)" WHERE/.test(statement)) {
        assert.equal(values[0], 7);
        assert.match(statement, /AND "productKey" = \$2/);
        const rows = statement.includes('FROM "waterExpense"') ? fixture.expenses || [] : [];
        return { rows: rows.filter((row) => (row.productKey || "gwater-15pk") === values[1]) };
      }
      // Org-wide customer credit (Payments › Credits): every customer.
      if (statement.includes('AS "availableCents"') || statement.includes('AS "heldCents"')) {
        assert.deepEqual(values, [7, null]);
        return { rows: statement.includes('AS "heldCents"') ? fixture.reviewCredits || [] : fixture.credits || [] };
      }
      if (/^(?:CREATE TABLE|ALTER TABLE|UPDATE "waterSale"|WITH resolved_cost|BEGIN|COMMIT|ROLLBACK|SELECT pg_advisory_xact_lock)/.test(statement)) {
        return { rows: [], rowCount: 0 };
      }
      throw new Error(`Unexpected fixture query: ${statement}`);
    }
  },
  requireInternalUser: async (_client, _event, options) => {
    fixture.authorization = options;
    const authUser = {
      id: 12,
      role: fixture.role,
      fullName: "Water test user",
    };
    if (
      !globalThis[fixtureKey].hasAnyRole(authUser, options.roles)
      || !globalThis[fixtureKey].hasPermission(authUser, options.permission)
    ) {
      return {
        errorResponse: { statusCode: 403, body: JSON.stringify({ error: "Forbidden" }) },
      };
    }
    return {
      organizationId: 7,
      authUser,
    };
  },
};

const commercialUrl = new URL("./_shared/commercialConfig.js", import.meta.url).href;
const actionErrorsUrl = new URL("../modules/water/actionErrors.js", import.meta.url).href;
const mockedModules = new Map([
  ["../modules/water/actionErrors.js", `
    import { getWaterActionError as presentError } from ${JSON.stringify(actionErrorsUrl)};
    export const getWaterActionError = (error) => {
      globalThis.${fixtureKey}.captureError(error);
      return presentError(error);
    };
  `],
  ["./_shared/databaseClient.js", `
    export const createDatabaseClient = () => new globalThis.${fixtureKey}.Client();
  `],
  ["./_shared/internalApi.js", `
    export const requireInternalUser = globalThis.${fixtureKey}.requireInternalUser;
    export const hasPermission = (user) => ["owner", "admin"].includes(user.role);
    export const respond = (_event, statusCode, body) => ({ statusCode, body: JSON.stringify(body) });
  `],
  ["./_shared/requestRateLimit.js", `
    export const applyWindowRateLimit = async () => ({
      allowed: true, remaining: 100, retryAfterSeconds: 0, resetAt: "2026-09-24T12:00:00.000Z"
    });
  `],
  ["./_shared/auditLog.js", `
    export const getEventHeader = (_event, name) => name === "idempotency-key" ? "water-dashboard-fixture-key" : "";
    export const getEventIpAddress = () => null;
    export const writeAuditLog = async (_client, entry) => { globalThis.${fixtureKey}.audit?.(entry); };
  `],
  ["./_shared/commercialConfig.js", `
    export * from ${JSON.stringify(commercialUrl)};
    export const resolveCommercialValue = async () => 1000;
  `],
]);

const handlerUrl = new URL("./water.js", import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith("/auditLog.js")) {
      return { url: `data:text/javascript,${encodeURIComponent(mockedModules.get("./_shared/auditLog.js"))}`, shortCircuit: true };
    }
    if (context.parentURL === handlerUrl && mockedModules.has(specifier)) {
      return {
        url: `data:text/javascript,${encodeURIComponent(mockedModules.get(specifier))}`,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});
let handler;
try {
  ({ handler } = await import(handlerUrl));
} finally {
  hooks.deregister();
}
after(() => { delete globalThis[fixtureKey]; });

const sachetProductKey = "sachet-water-30pk";
const sachetRestock = {
  id: 20, organizationId: 7, productKey: sachetProductKey,
  productName: "30pcs sachet water", quantity: 5, unitCost: 800,
  date: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z",
};

const createFixture = (role) => ({
  role,
  queries: [],
  productConfigs: new Map([
    ["7:gwater-15pk", {
      id: 1, inventoryProductId: null, retailPrice: 3000, companyPrice: 2500,
      bulkPrice: 2800, bulkThreshold: 10,
    }],
    ["7:sachet-water-30pk", {
      id: 2, inventoryProductId: null, retailPrice: 1200, companyPrice: 1000,
      bulkPrice: 1100, bulkThreshold: 10,
    }],
  ]),
  priceHistory: [],
  closed: false,
  restocks: [{
    id: 1,
    organizationId: 7,
    productKey: "gwater-15pk",
    productName: "15pk Gwater",
    quantity: 10,
    unitCost: 2000,
    date: "2026-09-01T00:00:00.000Z",
  }],
});

test("Water dashboard reports missing current prices without hiding configured prices", async () => {
  fixture = createFixture("admin");
  fixture.productConfigs.get("7:gwater-15pk").companyPrice = null;
  fixture.productConfigs.get("7:gwater-15pk").bulkPrice = null;
  const response = await handler({ httpMethod: "GET", headers: {} });
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  const pricing = JSON.parse(response.body).product.pricing;
  assert.equal(pricing.retailPrice, 3000);
  assert.equal(pricing.bulkPrice, null);
  assert.equal(pricing.companyPrice, null);
  assert.equal(pricing.configurationErrorCode, "MISSING_WATER_PRICE");
});

for (const role of ["owner", "admin", "water"]) {
  test(`${role} recorded-price correction with no current price preserves cost and stock permissions`, async () => {
    fixture = createFixture(role);
    fixture.productConfigs.get("7:gwater-15pk").retailPrice = null;
    fixture.productConfigs.get("7:gwater-15pk").companyPrice = null;
    fixture.productConfigs.get("7:gwater-15pk").bulkPrice = null;
    fixture.sales = [{ id: 9, productKey: "gwater-15pk", quantity: 2, saleChannel: "retail",
      date: "2026-09-02T14:30:00.000Z", updatedAt: "2026-09-02T14:30:00.000Z",
      unitPrice: 3000, standardUnitPrice: 3000,
      unitCostAtSaleCents: 2000, totalAmount: 6000, customerId: 1,
      paymentMethod: "cash", paymentStatus: "unpaid", discountType: "none", discountValue: 0 }];
    const response = await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({
      action: "update_sale", saleId: 9, unitPrice: "32.00", date: "2026-09-02", expectedUpdatedAt: fixture.sales[0].updatedAt,
    }) });
    assert.equal(response.statusCode, role === "water" ? 403 : 200, fixture.lastError?.stack || response.body);
    const sale = fixture.sales[0];
    assert.equal(sale.unitPrice, role === "water" ? 3000 : 3200);
    assert.equal(sale.totalAmount, role === "water" ? 6000 : 6400);
    assert.equal(sale.unitCostAtSaleCents, 2000);
    assert.equal(sale.standardUnitPrice, 3000);
    assert.equal(sale.quantity, 2);
    if (role !== "water") assert.equal(fixture.queries.find(({ statement }) => /^UPDATE "waterSale" SET "quantity"/.test(statement)).values[20], "2026-09-02T14:30:00.000Z");
    assert.ok(fixture.queries.every(({ statement }) => !statement.includes('"waterProductPrice"')));
  });
}

const assertDashboard = (response, role) => {
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  const dashboard = JSON.parse(response.body);
  const allowed = role === "owner" || role === "admin";
  assert.deepEqual(dashboard.permissions, {
    canRecordSales: allowed || role === "water",
    canReconcilePayments: allowed,
    canManagePricing: allowed,
    canOverridePrice: allowed,
    canViewCost: allowed,
    canViewFinance: allowed,
  });
  assert.equal(dashboard.scope, "water");
  assert.equal(dashboard.businessUnit, "WATER");
  assert.equal(fixture.closed, true);
  assert.deepEqual(fixture.authorization.roles, ["owner", "admin", "water"]);
  assert.equal(fixture.authorization.allowCrossOrgForRoles, undefined);
  return dashboard;
};

for (const [paymentMethod, expectedStatus] of [["cash", "paid"], ["momo", "pending"], ["credit", "unpaid"]]) {
  test(`a new ${paymentMethod} sale records the correct collection state without changing Core`, async () => {
    fixture = createFixture("water");
    const response = await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({
      action: "sale", quantity: 1, customerId: 1, paymentMethod, date: "2026-09-02",
    }) });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(fixture.sales[0].paymentStatus, expectedStatus);
    assert.equal(Boolean(fixture.sales[0].paidAt), expectedStatus === "paid");
    assert.equal(fixture.sales[0].unitPrice, 3000);
    assert.equal(fixture.queries.some(({ statement }) => /(?:INSERT INTO|UPDATE) "(?:order|orderPayment|journalEntry)"/.test(statement)), false);
  });
}

for (const [saleChannel, quantity, unitPrice] of [["retail", 1, 3000], ["retail", 10, 2800], ["company", 1, 2500]]) {
  test(`backdated ${saleChannel} sale of ${quantity} packs uses current prices, dated cost and no retired schedule`, async () => {
    fixture = createFixture("admin");
    fixture.restocks[0].date = "2026-01-01T00:00:00.000Z";
    const response = await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({
      action: "sale", quantity, customerId: 1, paymentMethod: "credit", saleChannel, date: "2026-07-20",
    }) });
    assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
    const dashboard = JSON.parse(response.body);
    assert.equal(fixture.sales[0].unitPrice, unitPrice);
    assert.equal(fixture.sales[0].unitCostAtSaleCents, 2000);
    assert.equal(dashboard.summary.revenue, quantity * unitPrice);
    assert.equal(dashboard.summary.cashCollected, 0);
    assert.equal(dashboard.summary.stockOnHand, 10 - quantity);
    assert.equal(fixture.queries.some(({ statement }) => statement.includes('"waterProductPrice"')), false);
  });
}

test("a stale sale correction fails before changing prices or stock", async () => {
  fixture = createFixture("admin");
  fixture.sales = [{ id: 9, productKey: "gwater-15pk", quantity: 2, totalAmount: 6000,
    date: "2026-09-02T12:00:00.000Z", saleChannel: "retail", unitPrice: 3000,
    standardUnitPrice: 3000, unitCostAtSaleCents: 2000, customerId: 1, paymentMethod: "credit",
    updatedAt: "2026-09-03T12:00:00.000Z", paymentStatus: "unpaid" }];
  const before = structuredClone(fixture.sales);
  const response = await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({
    action: "update_sale", saleId: 9, unitPrice: "32.00", expectedUpdatedAt: "2026-09-02T12:00:00.000Z",
  }) });
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).code, "WATER_RECORD_CHANGED");
  assert.deepEqual(fixture.sales, before);
  assert.ok(fixture.queries.some(({ statement }) => statement === "ROLLBACK"));
});

const customerWrites = () => fixture.queries.filter(({ statement }) =>
  /^(?:INSERT INTO|UPDATE|DELETE FROM) "customer"/.test(statement));
const postWater = (body) => handler({ httpMethod: "POST", headers: {}, body: JSON.stringify(body) });

test("an order without a chosen customer is rejected before creating or matching customers", async () => {
  fixture = createFixture("water");
  const response = await postWater({
    action: "sale", quantity: 1, customerName: "Water customer", customerPhone: "0244000000",
    paymentMethod: "cash", date: "2026-09-02",
  });
  assert.equal(response.statusCode, 400);
  assert.equal(JSON.parse(response.body).code, "WATER_CUSTOMER_REQUIRED");
  assert.deepEqual(fixture.sales || [], []);
  assert.equal(fixture.queries.some(({ statement }) => statement.includes('"customer"')), false);
});

test("saving an order never changes the chosen customer's phone", async () => {
  fixture = createFixture("water");
  const response = await postWater({
    action: "sale", quantity: 1, customerId: 1, customerName: "Someone else", customerPhone: "0200000000",
    paymentMethod: "cash", date: "2026-09-02",
  });
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  assert.deepEqual(customerWrites(), []);
  assert.equal(fixture.sales[0].customerId, 1);
  assert.equal(fixture.sales[0].customerName, "Water customer");
});

test("an archived or unknown customer cannot be used for a new order", async () => {
  for (const [customerId, statusCode] of [[5, 409], [6, 404]]) {
    fixture = createFixture("water");
    fixture.customers = new Map([[5, { id: 5, name: "Archived", deletedAt: "2026-01-01T00:00:00.000Z" }]]);
    const response = await postWater({ action: "sale", quantity: 1, customerId, paymentMethod: "cash", date: "2026-09-02" });
    assert.equal(response.statusCode, statusCode);
    assert.deepEqual(fixture.sales || [], []);
  }
});

test("an order saved with only a name stays editable until its name is changed", async () => {
  const legacySale = () => [{ id: 9, productKey: "gwater-15pk", quantity: 2, saleChannel: "retail",
    date: "2026-09-02T14:30:00.000Z", updatedAt: "2026-09-02T14:30:00.000Z",
    unitPrice: 3000, standardUnitPrice: 3000, unitCostAtSaleCents: 2000, totalAmount: 6000,
    customerId: null, customerName: "Walk-in Ama", paymentMethod: "cash", paymentStatus: "unpaid",
    discountType: "none", discountValue: 0 }];

  fixture = createFixture("admin");
  fixture.sales = legacySale();
  const kept = await postWater({
    action: "update_sale", saleId: 9, notes: "Delivered", date: "2026-09-02",
    expectedUpdatedAt: fixture.sales[0].updatedAt,
  });
  assert.equal(kept.statusCode, 200, fixture.lastError?.stack || kept.body);
  assert.deepEqual(customerWrites(), []);
  assert.equal(fixture.sales[0].customerName, "Walk-in Ama");

  fixture = createFixture("admin");
  fixture.sales = legacySale();
  const renamed = await postWater({
    action: "update_sale", saleId: 9, customerName: "Ama Mensah", date: "2026-09-02",
    expectedUpdatedAt: fixture.sales[0].updatedAt,
  });
  assert.equal(renamed.statusCode, 400);
  assert.equal(JSON.parse(renamed.body).code, "WATER_CUSTOMER_REQUIRED");
  assert.equal(fixture.sales[0].customerName, "Walk-in Ama");
  assert.deepEqual(customerWrites(), []);
});

test("Water dashboard includes partial collections once, separate from sales revenue and stock", async () => {
  fixture = createFixture("admin");
  fixture.sales = [{ id: 12, productKey: "gwater-15pk", quantity: 2, totalAmount: 6000,
    paymentMethod: "momo", paymentStatus: "pending", unitCostAtSaleCents: 2000, date: "2026-09-02" }];
  fixture.collections = [{ saleId: 12, productKey: "gwater-15pk", amountCents: 2500, status: "PAID", applicationStatus: "APPLIED" }];
  const dashboard = assertDashboard(await handler({ httpMethod: "GET" }), "admin");
  assert.equal(dashboard.summary.cashCollected, 2500);
  assert.equal(dashboard.summary.pendingMomo, 3500);
  assert.equal(dashboard.summary.revenue, 6000);
  assert.equal(dashboard.summary.stockOnHand, 8);
  assert.equal(dashboard.sales[0].balanceDueCents, 3500);
  assert.equal(fixture.queries.some(({ statement }) => /^UPDATE "waterSale"/.test(statement)), false);
});

for (const role of ["owner", "admin", "water"]) {
  test(`Water GET returns ${role} capabilities with its standalone dashboard`, async () => {
    fixture = createFixture(role);
    const dashboard = assertDashboard(await handler({ httpMethod: "GET", headers: {} }), role);
    assert.equal(fixture.authorization.permission, "water:read");
    assert.equal(dashboard.summary.stockOnHand, 10);
    if (role === "owner" || role === "admin") {
      assert.equal(dashboard.summary.restockSpend, 20000);
      assert.equal(dashboard.product.purchaseCost, 2000);
    } else {
      assert.equal(Object.hasOwn(dashboard.product, "purchaseCost"), false);
      assert.equal(Object.hasOwn(dashboard.restocks[0], "unitCost"), false);
      assert.equal(Object.hasOwn(dashboard.summary, "restockSpend"), false);
      assert.equal(Object.hasOwn(dashboard.summary, "netProfit"), false);
    }
  });

  if (role === "water") continue;

  test(`Water restock response retains ${role} capabilities and entered cost`, async () => {
    fixture = createFixture(role);
    const response = await handler({
      httpMethod: "POST",
      headers: {},
      body: JSON.stringify({
        action: "restock",
        quantity: 4,
        unitCost: "24.50",
        date: "2026-09-24",
      }),
    });
    const dashboard = assertDashboard(response, role);
    assert.equal(fixture.authorization.permission, "water:write");
    assert.equal(dashboard.restocks[0].unitCost, 2450);
    assert.equal(dashboard.product.purchaseCost, 2450);
    assert.equal(dashboard.summary.stockOnHand, 14);
    assert.equal(dashboard.summary.restockSpend, 29800);
    assert.ok(fixture.queries.some(({ statement }) => statement === "COMMIT"));
    assert.ok(!fixture.queries.some(({ statement }) => statement === "ROLLBACK"));
  });
}

test("Water backend denies users without Water access", async () => {
  fixture = createFixture("staff");
  const response = await handler({ httpMethod: "GET", headers: {} });
  assert.equal(response.statusCode, 403);
  assert.deepEqual(fixture.authorization.roles, ["owner", "admin", "water"]);
  assert.deepEqual(fixture.queries, []);
});

// v1 has no Manager role (owner, 25 Dec 2026): a leftover label reads as Staff.
test("a leftover Manager label can neither read nor write Water data", async () => {
  for (const request of [
    { httpMethod: "GET", headers: {} },
    { httpMethod: "POST", headers: {}, body: JSON.stringify({ action: "restock", quantity: 3, unitCost: "24.00" }) },
  ]) {
    fixture = createFixture("manager");
    const response = await handler(request);
    assert.equal(response.statusCode, 403, request.httpMethod);
    assert.deepEqual(fixture.queries, [], request.httpMethod);
  }
});

test("Water GET never supplies an invented purchase cost on an empty ledger", async () => {
  fixture = { ...createFixture("admin"), restocks: [] };
  const dashboard = assertDashboard(await handler({ httpMethod: "GET", headers: {} }), "admin");
  assert.equal(dashboard.product.purchaseCost, null);
  assert.equal(dashboard.summary.currentUnitCost, null);
});

test("Water GET exposes unknown historical profit without rewriting the ledger", async () => {
  fixture = { ...createFixture("admin"), sales: [
    { id: 1, quantity: 2, totalAmount: 6000, date: "2026-09-02" },
  ] };
  const dashboard = assertDashboard(await handler({ httpMethod: "GET", headers: {} }), "admin");
  assert.equal(dashboard.summary.netProfit, null);
  assert.equal(dashboard.summary.missingCostSaleCount, 1);
  assert.equal(fixture.queries.some(({ statement }) => /^UPDATE "waterSale"/.test(statement)), false);
});

for (const action of [
  "restock", "update_restock", "delete_restock", "expense", "update_expense",
  "delete_expense", "adjustment", "update_adjustment", "delete_adjustment", "update_product_pricing",
]) {
  test(`Water sales staff cannot bypass the UI to perform ${action}`, async () => {
    fixture = createFixture("water");
    const response = await handler({ httpMethod: "POST", body: JSON.stringify({
      action, quantity: 4, unitCost: "0.01", restockId: 1,
    }) });
    assert.equal(response.statusCode, 403);
    assert.equal(JSON.parse(response.body).code, "WATER_ACTION_FORBIDDEN");
    assert.deepEqual(fixture.queries, [], "forbidden actions must not even initialize or mutate Water tables");
    assert.equal(fixture.closed, true);
  });
}

test("Water operational response strips sale cost snapshots but retains sale editing data", async () => {
  fixture = createFixture("water");
  fixture.sales = [{ id: 3, quantity: 2, totalAmount: 6000, unitCostAtSaleCents: 2000,
    date: "2026-09-02T00:00:00.000Z", updatedAt: "2026-09-02T01:00:00.000Z" }];
  const dashboard = assertDashboard(await handler({ httpMethod: "GET" }), "water");
  assert.equal(dashboard.summary.stockOnHand, 8);
  assert.equal(dashboard.sales[0].totalAmount, 6000);
  assert.equal(dashboard.sales[0].updatedAt, fixture.sales[0].updatedAt);
  assert.equal(Object.hasOwn(dashboard.sales[0], "unitCostAtSaleCents"), false);
});

test("reading Water never rewrites historical payment status, references or paid dates", async () => {
  fixture = createFixture("admin");
  fixture.sales = [
    { id: 3, quantity: 1, totalAmount: 3000, paymentMethod: "momo", paymentStatus: "pending",
      paymentReference: "WATER-PENDING-3", paidAt: null, date: "2026-09-02T00:00:00Z" },
    { id: 4, quantity: 1, totalAmount: 3000, paymentMethod: "credit", paymentStatus: "paid",
      paymentReference: "WATER-COLLECTED-4", paidAt: "2026-09-03T00:00:00Z", date: "2026-09-02T00:00:00Z" },
  ];
  const dashboard = assertDashboard(await handler({ httpMethod: "GET" }), "admin");
  assert.deepEqual(dashboard.sales.map(({ paymentStatus, paymentReference, paidAt }) => ({
    paymentStatus, paymentReference, paidAt,
  })), fixture.sales.map(({ paymentStatus, paymentReference, paidAt }) => ({
    paymentStatus, paymentReference, paidAt,
  })));
  assert.equal(fixture.queries.some(({ statement }) => /^UPDATE "waterSale"/.test(statement)), false,
    "GET must not normalize or invent historical payment facts");
  assert.equal(dashboard.summary.cashCollected, 0, "Legacy flags are not verified collection records");
  assert.equal(dashboard.summary.legacyPaidTotal, 3000);
  assert.equal(dashboard.summary.pendingMomo, 3000);
  assert.equal(dashboard.summary.outstandingCredit, 0);
});

test("30-piece pack dashboard isolates stock, prices and costs from the existing 15-pack", async () => {
  fixture = createFixture("admin");
  fixture.restocks.push(sachetRestock);
  fixture.sales = [{ id: 4, productKey: "gwater-15pk", quantity: 8, totalAmount: 24000,
    unitCostAtSaleCents: 2000, date: "2026-09-02" }];
  const dashboard = assertDashboard(await handler({ httpMethod: "GET",
    queryStringParameters: { productKey: sachetProductKey } }), "admin");
  assert.equal(dashboard.product.key, sachetProductKey);
  assert.equal(dashboard.product.packSize, 30);
  assert.equal(dashboard.product.purchaseCost, 800);
  assert.equal(dashboard.product.pricing.retailPrice, 1200);
  assert.equal(dashboard.summary.stockOnHand, 5);
  assert.equal(dashboard.summary.restockSpend, 4000);
  assert.deepEqual(dashboard.sales, []);
  assert.deepEqual(dashboard.restocks, [sachetRestock]);
});

test("new 30-piece pack restock preserves legacy stock and records cost per whole pack", async () => {
  fixture = createFixture("admin");
  const legacy = structuredClone(fixture.restocks[0]);
  const dashboard = assertDashboard(await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "restock", productKey: sachetProductKey, quantity: 3, unitCost: "8.50", date: "2026-09-24",
  }) }), "admin");
  assert.equal(dashboard.summary.stockOnHand, 3);
  assert.equal(dashboard.summary.restockSpend, 2550);
  assert.equal(dashboard.restocks[0].productKey, sachetProductKey);
  assert.equal(dashboard.restocks[0].unitCost, 850);
  assert.deepEqual(fixture.restocks.find((row) => row.productKey === legacy.productKey), legacy);
  assert.ok(fixture.queries.some(({ values }) => values.includes(`water-inventory:7:${sachetProductKey}`)));
});

test("restock updates only changed current prices and writes price-change audit entries", async () => {
  fixture = createFixture("admin");
  const dashboard = assertDashboard(await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "restock", quantity: 4, unitCost: "24.50", retailPrice: "31.00",
    companyPrice: "25.00", bulkPrice: "28.00", date: "2026-09-24",
  }) }), "admin");

  assert.equal(dashboard.product.pricing.retailPrice, 3100);
  assert.equal(dashboard.product.pricing.companyPrice, 2500);
  assert.equal(dashboard.product.pricing.bulkPrice, 2800);
  assert.deepEqual(fixture.priceHistory.map(({ priceType, previousPriceCents, newPriceCents, source }) => ({
    priceType, previousPriceCents, newPriceCents, source,
  })), [{
    priceType: "retail",
    previousPriceCents: 3000,
    newPriceCents: 3100,
    source: "restock",
  }]);
});

test("30-piece sale cannot consume available 15-pack stock", async () => {
  fixture = createFixture("water");
  const response = await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "sale", productKey: sachetProductKey, customerId: 1, quantity: 1,
    saleChannel: "retail", paymentMethod: "cash", date: "2026-09-24",
  }) });
  assert.equal(response.statusCode, 400);
  assert.match(JSON.parse(response.body).error, /Not enough 30pcs sachet water/);
  assert.equal(fixture.queries.some(({ statement }) => statement.startsWith('INSERT INTO "waterSale"')), false);
});

test("Water staff sell whole sachet packs at their own price and cost snapshot", async () => {
  fixture = createFixture("water");
  fixture.restocks.push(sachetRestock);
  const dashboard = assertDashboard(await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "sale", productKey: sachetProductKey, customerId: 1, quantity: 2,
    saleChannel: "retail", paymentMethod: "cash", date: "2026-09-24",
  }) }), "water");
  assert.equal(dashboard.summary.stockOnHand, 3);
  assert.equal(dashboard.sales[0].totalAmount, 2400);
  assert.equal(dashboard.sales[0].productKey, sachetProductKey);
  assert.equal(fixture.sales[0].unitCostAtSaleCents, 800);
  assert.equal(Object.hasOwn(dashboard.sales[0], "unitCostAtSaleCents"), false);
  assert.equal(fixture.restocks[0].quantity, 10);
  assert.equal(dashboard.products.length, 2);
});

for (const action of ["update_restock", "delete_restock", "update_sale", "delete_sale"]) {
  test(`${action} cannot access a record belonging to the other Water product`, async () => {
    fixture = createFixture("admin");
    fixture.sales = [{ id: 1, productKey: "gwater-15pk", quantity: 1 }];
    const response = await handler({ httpMethod: "POST", body: JSON.stringify({
      action, productKey: sachetProductKey, restockId: 1, saleId: 1, quantity: 1,
    }) });
    assert.equal(response.statusCode, 404);
    assert.equal(fixture.restocks[0].quantity, 10);
    assert.equal(fixture.sales[0].quantity, 1);
  });
}

test("unconfigured sachet selling prices do not prevent stock recording or borrow legacy prices", async () => {
  fixture = createFixture("admin");
  fixture.productConfigs.set("7:sachet-water-30pk", {
    id: 2, inventoryProductId: null, retailPrice: null, companyPrice: null,
    bulkPrice: null, bulkThreshold: 10,
  });
  const dashboard = assertDashboard(await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "restock", productKey: sachetProductKey, quantity: 3, unitCost: "8.50", date: "2026-09-24",
  }) }), "admin");
  assert.equal(dashboard.summary.stockOnHand, 3);
  assert.equal(dashboard.product.pricing.retailPrice, null);
  assert.match(dashboard.product.pricing.configurationError, /not configured/);
});

test("unknown product keys are rejected without touching the ledger", async () => {
  fixture = createFixture("admin");
  const response = await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "restock", productKey: "unknown-pack", quantity: 3, unitCost: "8.50",
  }) });
  assert.equal(response.statusCode, 400);
  assert.equal(JSON.parse(response.body).code, "INVALID_WATER_PRODUCT");
  assert.deepEqual(fixture.queries, []);
});

test("sachet expense is assigned only to the selected product's profit calculation", async () => {
  fixture = createFixture("admin");
  fixture.expenses = [{ id: 1, productKey: "gwater-15pk", amount: 3000, category: "Other", date: "2026-09-01" }];
  const dashboard = assertDashboard(await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "expense", productKey: sachetProductKey, category: "Transport", description: "Sachet delivery",
    amount: "5.00", date: "2026-09-24",
  }) }), "admin");
  assert.equal(dashboard.expenses.length, 1);
  assert.equal(dashboard.summary.extraExpenses, 500);
  assert.equal(dashboard.expenses[0].productKey, sachetProductKey);
  assert.equal(fixture.expenses[0].amount, 3000);
});

test("sachet sales fail closed without a configured price", async () => {
  fixture = createFixture("water");
  fixture.productConfigs.set("7:sachet-water-30pk", {
    id: 2, inventoryProductId: null, retailPrice: null, companyPrice: null,
    bulkPrice: null, bulkThreshold: 10,
  });
  fixture.restocks.push(sachetRestock);
  const response = await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "sale", productKey: sachetProductKey, customerId: 1, quantity: 1,
    saleChannel: "retail", paymentMethod: "cash", date: "2026-09-24",
  }) });
  assert.equal(response.statusCode, 503);
  assert.equal(JSON.parse(response.body).code, "MISSING_WATER_PRICE");
  assert.match(JSON.parse(response.body).error, /current selling price/i);
  assert.equal(fixture.queries.some(({ statement }) => statement.startsWith('INSERT INTO "waterSale"')), false);
  assert.ok(fixture.queries.some(({ statement }) => statement === "ROLLBACK"));
});

test("Water staff cannot record sachet purchase costs", async () => {
  fixture = createFixture("water");
  const response = await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "restock", productKey: sachetProductKey, quantity: 3, unitCost: "8.50", date: "2026-09-24",
  }) });
  assert.equal(response.statusCode, 403);
  assert.deepEqual(fixture.queries, []);
});

test("fractional packs are rejected rather than silently rounded", async () => {
  fixture = createFixture("admin");
  const response = await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "restock", productKey: sachetProductKey, quantity: 1.5, unitCost: "8.50", date: "2026-09-24",
  }) });
  assert.equal(response.statusCode, 400);
  assert.equal(fixture.queries.some(({ statement }) => statement.startsWith('INSERT INTO "waterRestock"')), false);
});

test("correcting an existing sachet restock cost leaves the 15-pack unchanged", async () => {
  fixture = createFixture("admin");
  fixture.restocks.push(structuredClone(sachetRestock));
  const legacy = structuredClone(fixture.restocks[0]);
  const dashboard = assertDashboard(await handler({ httpMethod: "POST", body: JSON.stringify({
    action: "update_restock", productKey: sachetProductKey, restockId: 20,
    unitCost: "9.00", expectedUpdatedAt: sachetRestock.updatedAt,
  }) }), "admin");
  assert.equal(dashboard.product.purchaseCost, 900);
  assert.equal(dashboard.summary.stockOnHand, 5);
  assert.deepEqual(fixture.restocks[0], legacy);
  const restatement = fixture.queries.find(({ statement }) => statement.startsWith("SELECT COUNT(*)::int AS count"));
  assert.deepEqual(restatement.values, [7, sachetProductKey]);
});

const mixedOrder = (overrides = {}) => ({
  action: "create_order", customerId: 1, saleChannel: "retail", paymentMethod: "cash", date: "2026-09-24",
  lines: [
    { productKey: sachetProductKey, quantity: 1 },
    { productKey: "gwater-15pk", quantity: 2 },
  ],
  ...overrides,
});

test("one order holds both products, with each line priced, costed and stocked as its own product", async () => {
  fixture = createFixture("water");
  fixture.restocks.push(structuredClone(sachetRestock));
  const response = await postWater(mixedOrder());
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  assert.equal(fixture.orders.length, 1);
  const [order] = fixture.orders;
  assert.equal(order.customerId, 1);
  assert.equal(order.customerName, "Water customer");
  assert.equal(order.paymentMethod, "cash");
  const lines = fixture.sales.filter((sale) => sale.orderId === order.id);
  assert.equal(lines.length, 2);
  const byProduct = Object.fromEntries(lines.map((line) => [line.productKey, line]));
  assert.equal(byProduct[sachetProductKey].totalAmount, 1200);
  assert.equal(byProduct[sachetProductKey].unitCostAtSaleCents, 800);
  assert.equal(byProduct["gwater-15pk"].totalAmount, 6000);
  assert.equal(byProduct["gwater-15pk"].unitCostAtSaleCents, 2000);
  // Cash is collected for the whole order: every line is settled.
  assert.deepEqual(lines.map((line) => line.paymentStatus).sort(), ["paid", "paid"]);
  const orderAudit = fixture.audits.find((entry) => entry.action === "WATER_ORDER_CREATED");
  assert.equal(orderAudit.targetId, String(order.id));
  assert.equal(orderAudit.metadata.totalAmount, 7200);
  assert.deepEqual([...orderAudit.metadata.saleIds].sort(), lines.map((line) => line.id).sort());
  assert.deepEqual(customerWrites(), []);
});

test("order locks are always taken in product order, whatever order the lines arrive in", async () => {
  fixture = createFixture("admin");
  fixture.restocks.push(structuredClone(sachetRestock));
  const response = await postWater(mixedOrder({ paymentMethod: "credit" }));
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  const inventoryLocks = fixture.queries
    .filter(({ statement }) => statement.includes("pg_advisory_xact_lock"))
    .map(({ values }) => String(values?.[0] || ""))
    .filter((key) => /gwater-15pk|sachet-water-30pk/.test(key));
  const firstSachet = inventoryLocks.findIndex((key) => key.includes(sachetProductKey));
  const firstPack = inventoryLocks.findIndex((key) => key.includes("gwater-15pk"));
  assert.ok(firstPack >= 0 && firstSachet > firstPack, inventoryLocks.join(", "));
});

test("an order fails as a whole, naming the line, when one product is short of stock", async () => {
  fixture = createFixture("water");
  fixture.restocks.push(structuredClone(sachetRestock));
  const response = await postWater(mixedOrder({
    lines: [{ productKey: "gwater-15pk", quantity: 1 }, { productKey: sachetProductKey, quantity: 6 }],
  }));
  assert.equal(response.statusCode, 400);
  const body = JSON.parse(response.body);
  assert.equal(body.code, "INSUFFICIENT_WATER_STOCK");
  assert.equal(body.lineIndex, 1);
  assert.ok(fixture.queries.some(({ statement }) => statement === "ROLLBACK"));
  assert.equal(fixture.queries.some(({ statement }) => statement === "COMMIT"), false);
});

test("an order is rejected before any write without a customer, lines, or with a repeated product", async () => {
  for (const [overrides, code] of [
    [{ customerId: null }, "WATER_CUSTOMER_REQUIRED"],
    [{ lines: [] }, "WATER_ORDER_LINES_REQUIRED"],
    [{ lines: [{ productKey: "gwater-15pk", quantity: 1 }, { productKey: "gwater-15pk", quantity: 2 }] }, "WATER_ORDER_DUPLICATE_PRODUCT"],
    [{ lines: [{ productKey: "unknown", quantity: 1 }] }, "INVALID_WATER_PRODUCT"],
    [{ lines: [{ productKey: "gwater-15pk", quantity: 0 }] }, "WATER_ORDER_LINE_INVALID"],
    [{ lines: Array.from({ length: 11 }, () => ({ productKey: "gwater-15pk", quantity: 1 })) }, "WATER_ORDER_TOO_MANY_LINES"],
  ]) {
    fixture = createFixture("water");
    const response = await postWater(mixedOrder(overrides));
    assert.equal(response.statusCode, 400, `${code}: ${response.body}`);
    assert.equal(JSON.parse(response.body).code, code);
    assert.equal(fixture.orders, undefined);
    assert.deepEqual(fixture.sales || [], []);
  }
});

test("an order line price override still needs pricing permission", async () => {
  fixture = createFixture("water");
  fixture.restocks.push(structuredClone(sachetRestock));
  const response = await postWater(mixedOrder({
    paymentMethod: "credit",
    lines: [{ productKey: "gwater-15pk", quantity: 1, unitPrice: "20.00" }],
  }));
  assert.equal(response.statusCode, 403);
  assert.equal(JSON.parse(response.body).code, "WATER_PRICE_OVERRIDE_FORBIDDEN");
});

test("a leftover Manager label cannot create Water orders", async () => {
  fixture = createFixture("manager");
  const response = await postWater(mixedOrder());
  assert.equal(response.statusCode, 403);
  assert.equal(fixture.orders, undefined);
});

const orderLine = (id, productKey, extra = {}) => ({
  id, orderId: 70, productKey, quantity: 1, saleChannel: "retail",
  date: "2026-09-02T14:30:00.000Z", updatedAt: "2026-09-02T14:30:00.000Z",
  unitPrice: 3000, standardUnitPrice: 3000, unitCostAtSaleCents: 2000, totalAmount: 3000,
  customerId: 1, customerName: "Water customer", paymentMethod: "credit", paymentStatus: "unpaid",
  discountType: "none", discountValue: 0, ...extra,
});

test("a line of a mixed order keeps its quantity editable but not the order's customer, date or payment method", async () => {
  for (const [change, expected, code = "WATER_ORDER_SHARED_FIELDS"] of [
    [{ quantity: 2 }, 200],
    [{ customerId: 2 }, 409],
    [{ date: "2026-09-05" }, 409],
    // Payment facts were already locked to Record Collection.
    [{ paymentMethod: "cash" }, 409, "WATER_COLLECTION_REQUIRED"],
  ]) {
    fixture = createFixture("admin");
    fixture.customers = new Map([[1, { id: 1, name: "Water customer", deletedAt: null }], [2, { id: 2, name: "Other", deletedAt: null }]]);
    fixture.sales = [orderLine(71, "gwater-15pk"), orderLine(72, sachetProductKey, { unitPrice: 1200, standardUnitPrice: 1200, totalAmount: 1200, unitCostAtSaleCents: 800 })];
    const response = await postWater({
      action: "update_sale", saleId: 71, date: "2026-09-02", expectedUpdatedAt: "2026-09-02T14:30:00.000Z", ...change,
    });
    assert.equal(response.statusCode, expected, `${JSON.stringify(change)}: ${fixture.lastError?.stack || response.body}`);
    if (expected === 409) {
      assert.equal(JSON.parse(response.body).code, code);
      assert.equal(fixture.orderUpdates, undefined);
    } else {
      // The header is shared, so it is not rewritten from one line.
      assert.equal(fixture.orderUpdates, undefined);
    }
  }
});

test("editing a one-product order keeps its order header in step", async () => {
  fixture = createFixture("admin");
  fixture.sales = [orderLine(71, "gwater-15pk", { orderId: 71 })];
  const response = await postWater({
    action: "update_sale", saleId: 71, quantity: 2, notes: "Gate 2", date: "2026-09-03",
    expectedUpdatedAt: "2026-09-02T14:30:00.000Z",
  });
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  assert.equal(fixture.orderUpdates.length, 1);
  const [{ values }] = fixture.orderUpdates;
  assert.equal(values[0], 71);
  assert.equal(values[6], "Gate 2");
});

test("the order form receives every product's selling prices, and staff receive nothing else", async () => {
  for (const role of ["owner", "water"]) {
    fixture = createFixture(role);
    const dashboard = assertDashboard(await handler({ httpMethod: "GET", headers: {} }), role);
    assert.deepEqual(Object.keys(dashboard.productPricing).sort(), ["gwater-15pk", sachetProductKey]);
    assert.equal(dashboard.productPricing[sachetProductKey].retailPrice, 1200);
    assert.equal(dashboard.productPricing["gwater-15pk"].companyPrice, 2500);
    if (role === "water") {
      for (const pricing of Object.values(dashboard.productPricing)) {
        assert.deepEqual(Object.keys(pricing).sort(), [
          "bulkPrice", "bulkThreshold", "companyPrice", "configurationErrorCode", "currency", "discountLimitBps", "retailPrice",
        ]);
      }
    }
  }
});

test("the all-products view counts a mixed order once and shows staff no finance totals", async () => {
  for (const role of ["owner", "water"]) {
    fixture = createFixture(role);
    fixture.restocks.push(structuredClone(sachetRestock));
    fixture.sales = [
      orderLine(71, "gwater-15pk", { quantity: 2, totalAmount: 6000 }),
      orderLine(72, sachetProductKey, { unitPrice: 1200, standardUnitPrice: 1200, totalAmount: 1200, unitCostAtSaleCents: 800 }),
      orderLine(9, "gwater-15pk", { orderId: 9, totalAmount: 3000 }),
    ];
    const response = await handler({ httpMethod: "GET", headers: {}, queryStringParameters: { scope: "all" } });
    assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
    const dashboard = JSON.parse(response.body);
    assert.equal(dashboard.view, "all-products");
    assert.equal(dashboard.summary.orderCount, 2);
    assert.deepEqual(dashboard.sales.map((sale) => sale.orderId).sort(), [70, 70, 9].sort());
    assert.equal(dashboard.productSummaries["gwater-15pk"].unitsSold, 3);
    assert.equal(dashboard.productSummaries[sachetProductKey].unitsSold, 1);
    assert.ok(dashboard.productPricing[sachetProductKey]);
    assert.ok(dashboard.restocks.some((restock) => restock.productKey === sachetProductKey));
    if (role === "owner") {
      assert.equal(dashboard.summary.revenue, 10200);
      assert.ok(dashboard.restocks.every((restock) => Object.hasOwn(restock, "unitCost")));
      assert.ok(Object.hasOwn(dashboard.productCosts, sachetProductKey));
      assert.deepEqual(dashboard.credits, { availableCents: 0, available: [], needingReviewCents: 0, needingReview: [] });
    } else {
      assert.equal(Object.hasOwn(dashboard, "credits"), false, "staff never receive customer credit lists");
      assert.deepEqual(Object.keys(dashboard.summary), ["orderCount"]);
      assert.equal(dashboard.sales.some((sale) => Object.hasOwn(sale, "unitCostAtSaleCents")), false);
      // Restocks are listed for stock counts only: no cost, vendor or product cost.
      assert.equal(dashboard.restocks.some((restock) => Object.hasOwn(restock, "unitCost") || Object.hasOwn(restock, "vendorName")), false);
      assert.equal(Object.hasOwn(dashboard, "productCosts"), false);
      assert.deepEqual(dashboard.expenses, []);
    }
  }
});

test("a pay-later order is due 14 days after its date and a cash order has no due date", async () => {
  fixture = createFixture("water");
  fixture.restocks.push(structuredClone(sachetRestock));
  let response = await postWater(mixedOrder({ paymentMethod: "credit" }));
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  assert.equal(fixture.orders.at(-1).dueDate, "2026-10-08");
  fixture = createFixture("water");
  fixture.restocks.push(structuredClone(sachetRestock));
  response = await postWater(mixedOrder());
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  assert.equal(fixture.orders.at(-1).dueDate, null);
  // The selected due date reaches staff with each line.
  const select = fixture.queries.find(({ statement }) => /FROM "waterSale"/.test(statement) && /AS "dueDate"/.test(statement));
  assert.ok(select, "sales are read with their order's due date");
});

// Water Settings (RW-10).
const waterSetting = (key, value, valueType) => ({
  id: 90, organizationId: 7, businessUnit: "WATER", key, value: String(value), valueType,
  effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: null, active: true,
});

test("every role gets the Water settings; unset settings use the defaults", async () => {
  for (const role of ["owner", "water"]) {
    fixture = createFixture(role);
    fixture.productConfigs.get("7:sachet-water-30pk").productName = "Sachet bag";
    const response = await handler({ httpMethod: "GET", headers: {}, queryStringParameters: { scope: "all" } });
    assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
    const dashboard = JSON.parse(response.body);
    assert.deepEqual(dashboard.settings.paymentMethods, { cash: true, momo: true, credit: true }, role);
    assert.equal(dashboard.settings.creditTermsDays, 14);
    assert.equal(dashboard.settings.timeZone, "Africa/Accra");
    assert.equal(dashboard.settings.currency, "GHS");
    assert.deepEqual(dashboard.products.map((product) => product.name), ["15pk Gwater", "Sachet bag"], "display names reach every screen");
    assert.equal(dashboard.settings.products[1].defaultName, "30pcs sachet water");
  }
});

test("a turned-off payment method is refused on new orders, and pay-later uses the current terms", async () => {
  fixture = createFixture("water");
  fixture.restocks.push(structuredClone(sachetRestock));
  fixture.commercialRows = [waterSetting("water_momo_enabled", false, "BOOLEAN"), waterSetting("water_credit_terms_days", 30, "INTEGER")];
  let response = await postWater(mixedOrder({ paymentMethod: "momo" }));
  assert.equal(response.statusCode, 400, response.body);
  assert.equal(JSON.parse(response.body).code, "WATER_PAYMENT_METHOD_DISABLED");
  assert.match(JSON.parse(response.body).error, /MoMo is turned off/);
  assert.equal((fixture.orders || []).length, 0, "nothing is saved");
  fixture.closed = false;
  response = await postWater(mixedOrder({ paymentMethod: "credit" }));
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  assert.equal(fixture.orders.at(-1).dueDate, "2026-10-24", "30-day terms from the settings");
  fixture.commercialRows = [waterSetting("water_pay_later_enabled", false, "BOOLEAN")];
  fixture.closed = false;
  response = await postWater(mixedOrder({ paymentMethod: "credit" }));
  assert.equal(JSON.parse(response.body).code, "WATER_PAYMENT_METHOD_DISABLED");
});

test("only an owner or admin can change Water settings", async () => {
  for (const role of ["water"]) {
    fixture = createFixture(role);
    const response = await postWater({ action: "update_water_settings", creditTermsDays: 7,
      paymentMethods: { momo: true, credit: true }, products: [] });
    assert.notEqual(response.statusCode, 200, role);
    assert.equal(fixture.queries.some(({ statement }) => /commercialConfiguration|waterProductConfig" \(/.test(statement)
      && /^(INSERT|UPDATE)/.test(statement)), false, `${role} writes nothing`);
  }
});

// Reports (RW-09).
const getReport = (query) => handler({ httpMethod: "GET", headers: {}, queryStringParameters: query });

test("reports are for owners and admins only", async () => {
  for (const role of ["water"]) {
    fixture = createFixture(role);
    const response = await getReport({ report: "sales" });
    assert.equal(response.statusCode, 403, role);
    assert.equal(JSON.parse(response.body).code, "WATER_REPORTS_FORBIDDEN");
  }
});

test("a report needs a known name and a valid period", async () => {
  for (const [query, code] of [
    [{ report: "profit" }, "WATER_REPORT_UNKNOWN"],
    [{ report: "sales", from: "2026-12-31", to: "2026-12-01" }, "WATER_REPORT_PERIOD_INVALID"],
    [{ report: "sales", from: "2026-02-30" }, "WATER_REPORT_PERIOD_INVALID"],
  ]) {
    fixture = createFixture("owner");
    const response = await getReport(query);
    assert.equal(response.statusCode, 400, response.body);
    assert.equal(JSON.parse(response.body).code, code);
  }
});

test("viewing a report is not audited; exporting it is, without phone numbers unless asked", async () => {
  fixture = createFixture("owner");
  fixture.sales = [{ id: 15, orderId: 15, productKey: "gwater-15pk", productName: "15pk Gwater", quantity: 2, totalAmount: 6000,
    discountAmount: 0, paymentMethod: "credit", paymentStatus: "unpaid", customerId: 1, customerName: "Water customer",
    date: "2026-12-10T09:00:00.000Z", dueDate: "2026-12-01" }];
  let response = await getReport({ report: "outstanding" });
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  const { report } = JSON.parse(response.body);
  assert.equal(report.rows[0].balanceCents, 6000);
  assert.equal(report.columns.some((column) => column.key === "phone"), false);
  assert.equal((fixture.audits || []).length, 0, "reading is not an export");
  assert.equal(fixture.queries.some(({ statement }) => /FROM "customer" WHERE "organizationId" = \$1 AND id = ANY/.test(statement)), false);

  fixture.closed = false;
  response = await getReport({ report: "outstanding", format: "csv" });
  const exported = JSON.parse(response.body);
  assert.match(exported.filename, /^reebs-water-outstanding-start-to-\d{4}-\d{2}-\d{2}\.csv$/);
  assert.match(exported.csv, /Water customer,1,60\.00/);
  assert.equal(fixture.audits.at(-1).action, "WATER_REPORT_EXPORTED");
  assert.deepEqual(fixture.audits.at(-1).metadata, { businessUnit: "WATER", report: "outstanding", from: null, to: null,
    includePhone: false, rowCount: 1 });
});

test("phone numbers are read and exported only when asked, and corrections follow the period", async () => {
  fixture = createFixture("admin");
  fixture.sales = [{ id: 15, orderId: 15, productKey: "gwater-15pk", productName: "15pk Gwater", quantity: 2, totalAmount: 6000,
    discountAmount: 0, paymentMethod: "credit", paymentStatus: "unpaid", customerId: 1, customerName: "Water customer",
    date: "2026-12-10T09:00:00.000Z", dueDate: null }];
  let response = await getReport({ report: "outstanding", format: "csv", includePhone: "1" });
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  assert.match(JSON.parse(response.body).csv, /Customer,Phone,/);
  assert.match(JSON.parse(response.body).csv, /Water customer,0244000001,1,60\.00/);
  assert.equal(fixture.audits.at(-1).metadata.includePhone, true);

  // Sales has no phone column, so includePhone is ignored there.
  fixture = createFixture("admin");
  response = await getReport({ report: "sales", format: "csv", includePhone: "1" });
  assert.equal(fixture.queries.some(({ statement }) => /^SELECT id, phone FROM "customer"/.test(statement)), false);
  assert.equal(fixture.audits.at(-1).metadata.includePhone, false);

  fixture = createFixture("owner");
  fixture.corrections = [{ id: 3, createdAt: "2026-12-12T10:00:00.000Z", correctionType: "REALLOCATED", reason: "Wrong order.",
    saleId: 15, orderId: 15, productKey: "gwater-15pk", originalReference: "WATER-51", replacementReference: null, actorName: "Owner" }];
  response = await getReport({ report: "reconciliation", from: "2026-12-01", to: "2026-12-31" });
  const { report } = JSON.parse(response.body);
  assert.deepEqual(fixture.correctionReads[0], [7, "2026-12-01", "2026-12-31", "Africa/Accra"]);
  assert.deepEqual(report.rows[0], { createdAt: "2026-12-12", type: "Moved", reference: "WATER-51", replacement: "",
    order: "#15 15pk Gwater", reason: "Wrong order.", actor: "Owner" });
});

// Activity (RW-12).
test("the activity log is for owners and admins, Water events only, and never returns raw metadata", async () => {
  for (const role of ["water"]) {
    fixture = createFixture(role);
    const response = await getReport({ activity: "1" });
    assert.equal(response.statusCode, 403, role);
    assert.equal(JSON.parse(response.body).code, "WATER_ACTIVITY_FORBIDDEN");
  }
  fixture = createFixture("owner");
  let response = await getReport({ activity: "1", before: "abc" });
  assert.equal(JSON.parse(response.body).code, "WATER_ACTIVITY_QUERY_INVALID");
  fixture = createFixture("owner");
  fixture.auditRows = Array.from({ length: 52 }, (_, index) => ({
    id: 100 - index, action: "WATER_COLLECTION_RECORDED", targetType: "waterSale", targetId: "12", userId: 12,
    userName: "Water test user", createdAt: "2026-12-24T09:00:00.000Z",
    metadata: { amountCents: 500, before: { unitCostAtSaleCents: 1500 } },
  }));
  response = await getReport({ activity: "1", type: "payments" });
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  const page = JSON.parse(response.body);
  assert.equal(page.entries.length, 50);
  assert.equal(page.nextBefore, 51);
  assert.equal(JSON.stringify(page).includes("unitCostAtSaleCents"), false, "raw metadata stays on the server");
  assert.deepEqual(fixture.activityReads[0][1], ["WATER\\_COLLECTION\\_%", "WATER\\_CUSTOMER\\_CREDIT\\_%", "WATER\\_PAYMENT\\_%"]);
  fixture.closed = false;
  response = await getReport({ activity: "1", type: "payments", before: "51" });
  assert.deepEqual(JSON.parse(response.body).entries.map((entry) => entry.id), [50, 49]);
  assert.equal(JSON.parse(response.body).nextBefore, null);
});

test("a price change is audited so it appears in Water activity", async () => {
  fixture = createFixture("admin");
  const response = await postWater({ action: "update_product_pricing", retailPrice: "31.00" });
  assert.equal(response.statusCode, 200, fixture.lastError?.stack || response.body);
  const audit = fixture.audits.find((entry) => entry.action === "WATER_PRICES_UPDATED");
  assert.ok(audit, "price change audited");
  assert.deepEqual(audit.metadata.changes, [{ priceType: "retail", previousPriceCents: 3000, newPriceCents: 3100 }]);
});
