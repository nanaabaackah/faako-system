import assert from "node:assert/strict";
import test, { after } from "node:test";
import { registerHooks } from "node:module";

// Use an audit stub. These tests never connect to a local or production database.
const correctionUrl = new URL("./paymentCorrections.js", import.meta.url).href;
const settlementUrl = new URL("./settlement.js", import.meta.url).href;
const hooks = registerHooks({ resolve(specifier, context, next) {
  if ([correctionUrl, settlementUrl].includes(context.parentURL) && specifier.endsWith("/auditLog.js")) {
    return { url: "data:text/javascript,export const writeAuditLog = async () => {};", shortCircuit: true };
  }
  return next(specifier, context);
} });
const { correctManualWaterPayment, reallocateWaterPayment, reconcileLegacyWaterPayment } = await import(correctionUrl);
after(() => hooks.deregister());

const base = {
  organizationId: 7, productKey: "gwater-15pk", saleId: 3, paymentId: 19,
  actorId: 1, actor: { userId: 1 }, idempotencyKey: "water-correction-001",
  reason: "The originally recorded payment was incorrect.",
};
const sale = { id: 3, organizationId: 7, productKey: "gwater-15pk", totalAmount: 6000,
  customerId: 2, paymentStatus: "paid" };
const manual = { id: 19, organizationId: 7, amountCents: 6000, appliedAmountCents: 6000,
  applicationId: 31, applicationStatus: "APPLIED", source: "MANUAL",
  provider: "MANUAL_WATER", verificationStatus: "MANUAL", attemptId: null,
  supersededAt: null };

const fixture = ({ receipt = manual, applicationRows = [{ id: 31, payableId: 3, status: "APPLIED" }],
  priorSale = sale, applicationCount = 1 } = {}) => {
  const calls = [];
  const client = { async query(statement, params = []) {
    calls.push({ statement, params });
    if (statement.startsWith('SELECT * FROM "waterSale"')) return { rows: [{ ...priorSale }] };
    if (statement.includes('FROM "paymentRecord" pr JOIN "paymentApplication" pa')) {
      return { rows: receipt ? [{ ...receipt }] : [] };
    }
    if (statement.includes('FROM "paymentApplication"') && statement.includes('ORDER BY id FOR UPDATE')) {
      return { rows: applicationRows };
    }
    if (statement.includes('COUNT(*)::int AS "applicationCount"')) {
      return { rows: [{ amountPaidCents: 0, applicationCount, lastPaidAt: null }] };
    }
    if (statement.startsWith('UPDATE "paymentApplication"') || statement.startsWith('UPDATE "paymentRecord"')
      || statement.startsWith('UPDATE "waterSale"')) return { rows: [], rowCount: 1 };
    if (statement.startsWith('INSERT INTO "waterPaymentCorrection"')) return { rows: [{ id: 91 }], rowCount: 1 };
    assert.fail("Unexpected database statement: " + statement);
  } };
  return { client, calls };
};

test("Correction requires an explanation and cannot silently change a paid receipt", async () => {
  const f = fixture();
  await assert.rejects(correctManualWaterPayment(f.client, { ...base, mode: "reverse", reason: "no" }),
    { code: "WATER_CORRECTION_REASON_REQUIRED" });
  assert.equal(f.calls.length, 0);
});

test("Only manual Water receipts are correctable: provider-verified entries remain protected", async () => {
  for (const property of [
    { source: "ONLINE_PROVIDER" }, { verificationStatus: "VERIFIED" },
    { provider: "PAYSTACK" }, { attemptId: 11 },
  ]) {
    const f = fixture({ receipt: { ...manual, ...property } });
    await assert.rejects(correctManualWaterPayment(f.client, { ...base, mode: "reverse" }),
      { code: "WATER_PROVIDER_CORRECTION_BLOCKED" });
    assert.equal(f.calls.some(({ statement }) => statement.startsWith('UPDATE ')), false);
  }
});

test("Previously corrected entries and credits used on other Water orders cannot be reversed", async () => {
  const old = fixture({ receipt: { ...manual, supersededAt: new Date().toISOString() } });
  await assert.rejects(correctManualWaterPayment(old.client, { ...base, mode: "reverse" }),
    { code: "WATER_COLLECTION_ALREADY_CORRECTED" });
  const used = fixture({ applicationRows: [
    { id: 31, payableId: 3, status: "APPLIED" },
    { id: 33, payableId: 8, status: "APPLIED" },
  ] });
  await assert.rejects(correctManualWaterPayment(used.client, { ...base, mode: "reverse" }),
    { code: "WATER_CREDIT_ALREADY_USED" });
  assert.equal(used.calls.some(({ statement }) => statement.startsWith('UPDATE ')), false);
});

test("Reversal retains the original receipt, reverses only its application and audits the change", async () => {
  const f = fixture();
  const result = await correctManualWaterPayment(f.client, { ...base, mode: "reverse" });
  assert.deepEqual(result, { originalPaymentId: 19, replacementPaymentId: null });
  assert.equal(f.calls.filter(({ statement }) => statement.startsWith('UPDATE "paymentApplication"')).length, 1);
  assert.equal(f.calls.filter(({ statement }) => statement.startsWith('UPDATE "paymentRecord"')).length, 1);
  assert.equal(f.calls.filter(({ statement }) => statement.startsWith('INSERT INTO "waterPaymentCorrection"')).length, 1);
  const audit = f.calls.find(({ statement }) => statement.startsWith('INSERT INTO "waterPaymentCorrection"'));
  assert.equal(audit.params[5], "REVERSED");
  assert.equal(audit.params[3], 19);
  assert.equal(audit.params[4], null);
  assert.equal(f.calls.some(({ statement }) => /(?:UPDATE|DELETE) "orderPayment"/.test(statement)), false);
});

test("Legacy paid status can be corrected to unpaid without fabricating a receipt", async () => {
  const f = fixture({ applicationCount: 0 });
  const result = await reconcileLegacyWaterPayment(f.client, { ...base, mode: "unpaid" });
  assert.deepEqual(result, { replacementPaymentId: null });
  assert.equal(f.calls.some(({ statement }) => statement.includes('SET "paymentStatus" = \'unpaid\'')), true);
  assert.equal(f.calls.some(({ statement }) => statement.startsWith('INSERT INTO "paymentRecord"')), false);
  const entry = f.calls.find(({ statement }) => statement.startsWith('INSERT INTO "waterPaymentCorrection"'));
  assert.equal(entry.params[5], "LEGACY_UNPAID");
});

test("Legacy reconciliation does not overwrite verified collection history", async () => {
  const f = fixture({ applicationCount: 1 });
  await assert.rejects(reconcileLegacyWaterPayment(f.client, { ...base, mode: "unpaid" }),
    { code: "WATER_LEGACY_RECONCILIATION_NOT_NEEDED" });
  assert.equal(f.calls.some(({ statement }) => statement.startsWith('UPDATE ')), false);
});

// Reallocation (RW-02): a small in-memory ledger for one receipt.
const createReallocationStore = ({ payment = {}, applications, sales }) => {
  const state = {
    payment: { id: 19, organizationId: 7, customerId: 2, amountCents: 10000, status: "PAID", source: "MANUAL",
      provider: "MANUAL_WATER", verificationStatus: "MANUAL", attemptId: null, supersededAt: null,
      paidAt: "2026-12-01T09:00:00.000Z", ...payment },
    applications: applications.map((row) => ({ businessUnit: "WATER", payableType: "WATER_ORDER", currency: "GHS",
      status: "APPLIED", customerId: 2, paymentId: 19, ...row })),
    sales: sales.map((row) => ({ organizationId: 7, productKey: "gwater-15pk", customerId: 2, paymentStatus: "unpaid",
      archivedAt: null, ...row })),
    corrections: [], statements: [],
  };
  let nextId = 100;
  const client = { async query(statement, params = []) {
    state.statements.push(statement);
    if (statement.includes("pg_advisory_xact_lock")) return { rows: [] };
    if (statement.includes('FROM "paymentApplication" WHERE "organizationId" = $1 AND "paymentId" = $2')) {
      return { rows: structuredClone(state.applications.filter((row) => row.paymentId === params[1]).sort((a, b) => a.id - b.id)) };
    }
    if (statement.startsWith('SELECT * FROM "waterSale"')) {
      return { rows: structuredClone(state.sales.filter((row) => params[1].includes(row.id))) };
    }
    if (statement.startsWith('SELECT * FROM "paymentRecord"')) return { rows: [structuredClone(state.payment)] };
    if (statement.includes('COUNT(*)::int AS "applicationCount"')) {
      const rows = state.applications.filter((row) => row.payableId === params[1]);
      return { rows: [{ amountPaidCents: rows.filter((row) => row.status === "APPLIED").reduce((sum, row) => sum + row.amountCents, 0),
        applicationCount: rows.length, lastPaidAt: null }] };
    }
    if (statement.startsWith('UPDATE "paymentApplication" SET status = \'REVERSED\'')) {
      const row = state.applications.find((entry) => entry.id === params[0] && entry.status === "APPLIED");
      if (row) row.status = "REVERSED";
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (statement.startsWith('INSERT INTO "paymentApplication"')) {
      assert.equal(state.applications.some((row) => row.paymentId === params[2] && row.payableId === params[3] && row.status === "APPLIED"), false,
        "one applied row per receipt and line");
      state.applications.push({ id: nextId++, businessUnit: "WATER", payableType: "WATER_ORDER", currency: "GHS", status: "APPLIED",
        customerId: params[1], paymentId: params[2], payableId: params[3], amountCents: params[4], appliedAt: params[5] });
      return { rows: [], rowCount: 1 };
    }
    if (statement.startsWith('UPDATE "waterSale"')) return { rows: [], rowCount: 1 };
    if (statement.startsWith('INSERT INTO "waterPaymentCorrection"')) {
      state.corrections.push({ type: params[5], originalPaymentId: params[3], saleId: params[2], allocationChange: JSON.parse(params[10]) });
      return { rows: [{ id: 91 }], rowCount: 1 };
    }
    assert.fail("Unexpected database statement: " + statement);
  } };
  return { client, state };
};
const moveInput = (allocations, extra = {}) => ({
  organizationId: 7, productKey: "gwater-15pk", paymentId: 19, actorId: 1, idempotencyKey: "water-move-0001",
  reason: "Recorded against the wrong order.", allocations, ...extra,
});
const threeLines = [
  { id: 3, orderId: 3, totalAmount: 6000 }, { id: 4, orderId: 4, totalAmount: 6000 }, { id: 5, orderId: 4, totalAmount: 4000, productKey: "sachet-water" },
];
const appliedOf = (state) => state.applications.filter((row) => row.status === "APPLIED")
  .map((row) => ({ saleId: row.payableId, amountCents: row.amountCents })).sort((a, b) => a.saleId - b.saleId);

test("a payment moves between one customer's order lines; unchanged lines are left alone", async () => {
  const { client, state } = createReallocationStore({
    applications: [{ id: 31, payableId: 3, amountCents: 6000 }, { id: 32, payableId: 4, amountCents: 4000 }],
    sales: threeLines,
  });
  const result = await reallocateWaterPayment(client, moveInput([{ saleId: 3, amountCents: 6000 }, { saleId: 5, amountCents: 4000 }]));
  assert.deepEqual(appliedOf(state), [{ saleId: 3, amountCents: 6000 }, { saleId: 5, amountCents: 4000 }]);
  assert.equal(state.applications.find((row) => row.id === 31).status, "APPLIED", "the unchanged line keeps its row");
  assert.equal(state.applications.find((row) => row.id === 32).status, "REVERSED");
  assert.equal(state.applications.at(-1).appliedAt, "2026-12-01T09:00:00.000Z", "applied at the receipt's date");
  assert.equal(result.remainderCents, 0);
  assert.deepEqual(state.corrections, [{ type: "REALLOCATED", originalPaymentId: 19, saleId: 3, allocationChange: {
    before: [{ saleId: 3, amountCents: 6000 }, { saleId: 4, amountCents: 4000 }],
    after: [{ saleId: 3, amountCents: 6000 }, { saleId: 5, amountCents: 4000 }], remainderCents: 0 } }]);
  // A second move is allowed, including back to a line this receipt paid before.
  await reallocateWaterPayment(client, moveInput([{ saleId: 3, amountCents: 6000 }, { saleId: 4, amountCents: 4000 }]));
  assert.deepEqual(appliedOf(state), [{ saleId: 3, amountCents: 6000 }, { saleId: 4, amountCents: 4000 }]);
  assert.equal(state.statements.some((statement) => /UPDATE "paymentRecord"/.test(statement)), false, "the receipt is never edited");
});

test("a moved payment keeps any amount it no longer pays as consented credit", async () => {
  const { client, state } = createReallocationStore({
    applications: [{ id: 31, payableId: 3, amountCents: 6000 }, { id: 32, payableId: 4, amountCents: 4000 }], sales: threeLines,
  });
  await assert.rejects(reallocateWaterPayment(client, moveInput([{ saleId: 3, amountCents: 6000 }])), { code: "PAYMENT_OVERAPPLICATION" });
  const result = await reallocateWaterPayment(client, moveInput([{ saleId: 3, amountCents: 6000 }], { retainCustomerCredit: true }));
  assert.equal(result.remainderCents, 4000);
  assert.deepEqual(appliedOf(state), [{ saleId: 3, amountCents: 6000 }]);
});

test("a move is refused without a reason, unchanged, too large, for another customer, or for a protected receipt", async () => {
  const setup = (payment = {}, sales = threeLines) => createReallocationStore({
    payment, applications: [{ id: 31, payableId: 3, amountCents: 6000 }, { id: 32, payableId: 4, amountCents: 4000 }], sales,
  });
  const cases = [
    [setup(), moveInput([{ saleId: 3, amountCents: 6000 }], { reason: "no" }), "WATER_CORRECTION_REASON_REQUIRED"],
    [setup(), moveInput([{ saleId: 4, amountCents: 4000 }, { saleId: 3, amountCents: 6000 }]), "WATER_REALLOCATION_UNCHANGED"],
    [setup(), moveInput([{ saleId: 3, amountCents: 6000 }, { saleId: 5, amountCents: 4001 }]), "PAYMENT_OVERAPPLICATION"],
    [setup(), moveInput([{ saleId: 3, amountCents: 6000 }, { saleId: 3, amountCents: 4000 }]), "INVALID_PAYMENT_ALLOCATION"],
    [setup(), moveInput([], { retainCustomerCredit: true }), "WATER_REALLOCATION_EMPTY"],
    [setup({}, [...threeLines.slice(0, 2), { ...threeLines[2], customerId: 9 }]),
      moveInput([{ saleId: 3, amountCents: 6000 }, { saleId: 5, amountCents: 4000 }]), "WATER_ALLOCATION_CUSTOMER_MISMATCH"],
    [setup({ provider: "PAYSTACK" }), moveInput([{ saleId: 3, amountCents: 6000 }, { saleId: 5, amountCents: 4000 }]), "WATER_PROVIDER_CORRECTION_BLOCKED"],
    [setup({ supersededAt: "2026-12-02T00:00:00.000Z" }), moveInput([{ saleId: 3, amountCents: 6000 }, { saleId: 5, amountCents: 4000 }]), "WATER_COLLECTION_ALREADY_CORRECTED"],
  ];
  for (const [{ client, state }, input, code] of cases) {
    await assert.rejects(reallocateWaterPayment(client, input), { code }, code);
    assert.equal(state.statements.some((statement) => /^(UPDATE|INSERT)/.test(statement)), false, `${code} writes nothing`);
  }
});

test("a reversed row left by a reallocation does not block correcting the receipt", async () => {
  const f = fixture({ applicationRows: [
    { id: 31, payableId: 3, status: "REVERSED" }, { id: 35, payableId: 3, status: "APPLIED" },
  ], receipt: { ...manual, applicationId: 35 } });
  const result = await correctManualWaterPayment(f.client, { ...base, mode: "reverse" });
  assert.equal(result.originalPaymentId, 19);
});
