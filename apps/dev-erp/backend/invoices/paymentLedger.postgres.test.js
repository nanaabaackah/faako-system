import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";

import prismaPkg from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

import { createInvoicePaymentHandlers, settlePaystackInvoice, settlePaystackStandalone, reconcilePaystackRefund, allocateStandaloneReceipt } from "./paymentLedger.js";
import { createPaystackPaymentLink } from "../payments/paystackRequests.js";
import { retirePaystackLink } from "../payments/paystackLifecycle.js";
import { pendingLinkWhere } from "../payments/pendingLinkGuard.js";
import { deleteDraftInvoice } from "./invoiceDeletion.js";
import { invoiceNumberPrefix, isInvoiceNumberConflict, withInvoiceNumber } from "./invoiceNumbering.js";
import { createPublicInvoicePaymentHandler } from "./publicInvoicePayment.js";
import { creditNotePrefix, issueCreditNote, parseCreditNoteRequest } from "./creditNotes.js";

const execFileAsync = promisify(execFile);
const databaseUrl = process.env.DEV_ERP_TEST_DATABASE_URL || "";

const assertDisposableDatabase = (value) => {
  if (!value) return false;
  const parsed = new URL(value);
  const databaseName = parsed.pathname.replace(/^\//, "");
  const loopback = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  if (!loopback || !/(?:^|[_-])(test|tmp|disposable)(?:$|[_-])/i.test(databaseName)) {
    throw new Error("DEV_ERP_TEST_DATABASE_URL must identify a disposable loopback test database.");
  }
  if ([process.env.DATABASE_URL_PRODUCTION, process.env.DATABASE_URL].filter(Boolean).includes(value)) {
    throw new Error("Refusing to use a configured production/default database for payment integration tests.");
  }
  return true;
};

const enabled = assertDisposableDatabase(databaseUrl);
const response = () => ({ statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
const request = ({ invoiceId, paymentId, userId, organizationId, key, body = {} }) => ({
  params: { id: String(invoiceId), ...(paymentId ? { paymentId: String(paymentId) } : {}) },
  body,
  headers: { "idempotency-key": key, "x-request-id": key },
  user: { userId, organizationId, fullName: `Test User ${userId}`, email: `test-${userId}@example.invalid`, roleName: "Admin" },
  ip: "127.0.0.1",
});

test("payment migrations and concurrency invariants hold on disposable PostgreSQL", { skip: !enabled, timeout: 120_000 }, async (t) => {
  const migrationRuns = [];
  for (let run = 1; run <= 2; run += 1) {
    const started = performance.now();
    await execFileAsync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
      cwd: new URL("../../", import.meta.url),
      env: { ...process.env, APP_ENV: "test", DATABASE_URL: databaseUrl, DATABASE_URL_DEVELOPMENT: "", DATABASE_URL_PRODUCTION: "" },
    });
    migrationRuns.push(Math.round(performance.now() - started));
  }
  t.diagnostic(`Migration deploy durations: ${migrationRuns.join("ms, ")}ms; second execution verified idempotency.`);

  const pool = new Pool({ connectionString: databaseUrl });
  const prisma = new prismaPkg.PrismaClient({ adapter: new PrismaPg(pool) });
  t.after(async () => { await prisma.$disconnect(); await pool.end(); });

  const integrity = await pool.query(`
    SELECT
      to_regclass('public."InvoicePayment"') AS payment_table,
      to_regclass('public."InvoicePaymentLedgerEntry"') AS ledger_table,
      to_regclass('public."PaymentIdempotencyClaim"') AS claim_table,
      (SELECT count(*)::int FROM pg_constraint WHERE conrelid = '"InvoicePaymentLedgerEntry"'::regclass AND contype = 'f') AS ledger_foreign_keys,
      (SELECT count(*)::int FROM pg_indexes WHERE tablename IN ('InvoicePayment', 'InvoicePaymentLedgerEntry', 'PaymentIdempotencyClaim')) AS payment_indexes
  `);
  assert.ok(integrity.rows[0].payment_table);
  assert.ok(integrity.rows[0].ledger_table);
  assert.ok(integrity.rows[0].claim_table);
  assert.ok(integrity.rows[0].ledger_foreign_keys >= 4);
  assert.ok(integrity.rows[0].payment_indexes >= 10);

  const recoveryClient = await pool.connect();
  try {
    await recoveryClient.query("BEGIN");
    await recoveryClient.query('CREATE TABLE "Phase6FailedMigrationProbe" ("id" INTEGER PRIMARY KEY)');
    await assert.rejects(recoveryClient.query("SELECT 1 / 0"));
    await recoveryClient.query("ROLLBACK");
  } finally {
    recoveryClient.release();
  }
  const recovery = await pool.query(`SELECT to_regclass('public."Phase6FailedMigrationProbe"') AS probe`);
  assert.equal(recovery.rows[0].probe, null);

  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const organization = await prisma.organization.create({ data: { name: `Payment Test ${suffix}`, slug: `payment-test-${suffix}` } });
  const otherOrganization = await prisma.organization.create({ data: { name: `Other Payment Test ${suffix}`, slug: `other-payment-test-${suffix}` } });
  const role = await prisma.role.create({ data: { organizationId: organization.id, name: `Admin ${suffix}` } });
  const users = await Promise.all([1, 2, 3].map((number) => prisma.user.create({ data: {
    organizationId: organization.id, roleId: role.id, firstName: "Test", lastName: String(number), fullName: `Test User ${number}`,
    email: `payment-${suffix}-${number}@example.invalid`, password: "not-a-real-password",
  } })));
  const invoice = await prisma.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber: `INV-${suffix}`, status: "SENT", currency: "GHS", issueDate: new Date(),
    clientName: "Sanitized Test Client", subtotal: "100.00", taxRate: "0.00", taxAmount: "0.00", discount: "0.00", total: "100.00", paidAmount: "0.00",
  } });
  const legacyInvoice = await prisma.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber: `LEGACY-${suffix}`, status: "SENT", currency: "GHS", issueDate: new Date(),
    clientName: "Sanitized Legacy Client", subtotal: "50.00", taxRate: "0.00", taxAmount: "0.00", discount: "0.00", total: "50.00", paidAmount: "15.00",
  } });
  assert.equal((await prisma.invoice.findUnique({ where: { id: legacyInvoice.id } })).legacyPaidAmount, null);
  assert.equal(await prisma.invoicePayment.count({ where: { invoiceId: legacyInvoice.id } }), 0);
  const serializeInvoice = (value) => ({ id: value.id, invoiceNumber: value.invoiceNumber, status: value.status, currency: value.currency, total: Number(value.total), paidAmount: Number(value.paidAmount) });
  const handlers = createInvoicePaymentHandlers({ prisma, isGlobalAdmin: () => false, serializeInvoice });

  const recordRequest = request({ invoiceId: invoice.id, userId: users[0].id, organizationId: organization.id, key: `record-${suffix}`, body: { amount: "40.00", currency: "GHS", method: "MOBILE_MONEY", provider: "MTN", externalReference: `MOMO-${suffix}`, paidAt: "2026-10-18" } });
  const recordResponses = [response(), response()];
  await Promise.all(recordResponses.map((res) => handlers.record(recordRequest, res)));
  assert.deepEqual(recordResponses.map((res) => res.statusCode).sort(), [200, 201]);
  assert.equal(await prisma.invoicePayment.count({ where: { invoiceId: invoice.id } }), 1);
  const paymentId = recordResponses[0].body.payment.id;

  const conflicting = response();
  await handlers.record({ ...recordRequest, body: { ...recordRequest.body, amount: "41.00" } }, conflicting);
  assert.equal(conflicting.statusCode, 409);
  assert.equal(conflicting.body.code, "IDEMPOTENCY_CONFLICT");

  assert.ok(recordResponses.every((res) => res.body.payment.verificationStatus === "VERIFIED"));
  assert.equal(await prisma.invoicePaymentLedgerEntry.count({ where: { paymentId, entryType: "PAYMENT" } }), 1);
  assert.equal(Number((await prisma.invoice.findUnique({ where: { id: invoice.id } })).paidAmount), 40);

  const overpayment = response();
  await handlers.record(request({ invoiceId: invoice.id, userId: users[0].id, organizationId: organization.id, key: `overpay-${suffix}`, body: { amount: "61.00", method: "CASH" } }), overpayment);
  assert.equal(overpayment.statusCode, 409);
  assert.equal(overpayment.body.code, "OVERPAYMENT");
  assert.equal(await prisma.invoicePayment.count({ where: { invoiceId: invoice.id } }), 1);
  assert.equal(Number((await prisma.invoice.findUnique({ where: { id: invoice.id } })).paidAmount), 40);

  const reverseRequest = request({ invoiceId: invoice.id, paymentId, userId: users[0].id, organizationId: organization.id, key: `reverse-${suffix}`, body: { reason: "Disposable concurrency test reversal" } });
  const reverseResponses = [response(), response()];
  await Promise.all(reverseResponses.map((res) => handlers.reverse(reverseRequest, res)));
  assert.deepEqual(reverseResponses.map((res) => res.statusCode).sort(), [200, 200]);
  assert.equal(await prisma.invoicePaymentLedgerEntry.count({ where: { paymentId, entryType: "REVERSAL" } }), 1);
  assert.equal(Number((await prisma.invoice.findUnique({ where: { id: invoice.id } })).paidAmount), 0);

  const failedAdjustment = response();
  await handlers.adjust(request({ invoiceId: invoice.id, userId: users[2].id, organizationId: organization.id, key: `bad-adjust-${suffix}`, body: { entryType: "RECONCILIATION_ADJUSTMENT", signedAmount: "101.00", reason: "Must roll back" } }), failedAdjustment);
  assert.equal(failedAdjustment.statusCode, 409);
  assert.equal(await prisma.invoicePaymentLedgerEntry.count({ where: { invoiceId: invoice.id, entryType: "RECONCILIATION_ADJUSTMENT" } }), 0);

  const crossTenant = response();
  await handlers.list(request({ invoiceId: invoice.id, userId: users[2].id, organizationId: otherOrganization.id, key: "unused-key" }), crossTenant);
  assert.equal(crossTenant.statusCode, 404);

  const reference = `PAYSTACK-${suffix}`;
  const intent = await prisma.devErpPaystackPaymentIntent.create({ data: {
    organizationId: organization.id, createdByUserId: users[0].id, type: "INVOICE",
    reference, invoiceId: legacyInvoice.id, customerEmail: "client@example.invalid",
    amountPesewas: 3500n, currency: "GHS",
  } });
  const gateway = { verify: async () => ({ reference, status: "success", amountPesewas: 3500, currency: "GHS", paidAt: "2026-10-18T11:30:00Z", feesPesewas: 70 }) };
  const feeEntries = (ref) => prisma.accountingEntry.findMany({ where: { organizationId: organization.id, source: "PAYSTACK_FEE", sourceRef: `paystack-fee:${ref}` } });
  // A verified charge for an unexpected amount is held for review, never posted.
  const mismatch = await settlePaystackInvoice({ prisma, gateway: { verify: async () => ({ ...await gateway.verify(), amountPesewas: 3400 }) }, reference });
  assert.equal(mismatch.needsReview, true);
  assert.match(mismatch.reason, /amount mismatch/i);
  assert.equal((await feeEntries(reference)).length, 0);
  assert.equal((await prisma.devErpPaystackPaymentIntent.findUniqueOrThrow({ where: { id: intent.id } })).status, "NEEDS_REVIEW");
  assert.equal(await prisma.invoicePayment.count({ where: { invoiceId: legacyInvoice.id } }), 0);
  const settled = await Promise.all([1, 2].map(() => settlePaystackInvoice({ prisma, gateway, reference })));
  assert.equal(settled[0].paymentId, settled[1].paymentId);
  assert.deepEqual(settled.map((item) => item.idempotentReplay).sort(), [false, true]);
  const providerPayment = await prisma.invoicePayment.findUniqueOrThrow({ where: { id: settled[0].paymentId } });
  assert.equal(providerPayment.verifiedByUserId, null);
  assert.equal(providerPayment.verificationStatus, "VERIFIED");
  assert.equal(await prisma.invoicePaymentLedgerEntry.count({ where: { paymentId: providerPayment.id, entryType: "PAYMENT" } }), 1);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: legacyInvoice.id } })).paidAmount), 50);
  assert.equal((await prisma.devErpPaystackPaymentIntent.findUniqueOrThrow({ where: { id: intent.id } })).status, "SETTLED");
  const projection = await prisma.accountingEntry.findFirstOrThrow({ where: { organizationId: organization.id, source: "INVOICE_PAYMENT", sourceRef: `invoice:${legacyInvoice.id}:payment-ledger` } });
  assert.equal(Number(projection.amount), 50);
  // Paystack's fee becomes one paid expense, however many settlements race.
  const [invoiceFee] = await feeEntries(reference);
  assert.equal((await feeEntries(reference)).length, 1);
  assert.equal(Number(invoiceFee.amount), 0.7);
  assert.equal(invoiceFee.type, "EXPENSE");
  assert.equal(invoiceFee.status, "PAID");
  assert.equal(invoiceFee.invoiceNumber, legacyInvoice.invoiceNumber);
  // A payment settled before fees were recorded gets its fee on the next check.
  await prisma.accountingEntry.delete({ where: { id: invoiceFee.id } });
  assert.equal((await settlePaystackInvoice({ prisma, gateway, reference })).idempotentReplay, true);
  assert.equal((await feeEntries(reference)).length, 1);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: legacyInvoice.id } })).paidAmount), 50);
  const extraReference = `EXTRA-${suffix}`;
  const extra = await prisma.devErpPaystackPaymentIntent.create({ data: {
    organizationId: organization.id, createdByUserId: users[0].id, type: "INVOICE",
    reference: extraReference, invoiceId: legacyInvoice.id, customerEmail: "client@example.invalid",
    amountPesewas: 100n, currency: "GHS",
  } });
  // An overpaying verified charge becomes exactly one review item and one
  // audit event; webhook replays neither post it nor duplicate the alert.
  const extraGateway = { verify: async () => ({ reference: extraReference, status: "success", amountPesewas: 100, currency: "GHS", paidAt: "2026-10-18T11:30:00Z" }) };
  const held = await Promise.all([1, 2].map(() => settlePaystackInvoice({ prisma, gateway: extraGateway, reference: extraReference })));
  assert.deepEqual(held.map(item => item.needsReview), [true, true]);
  assert.match(held[0].reason, /overpay/i);
  assert.deepEqual(held.map(item => item.idempotentReplay).sort(), [false, true]);
  const heldIntent = await prisma.devErpPaystackPaymentIntent.findUniqueOrThrow({ where: { id: extra.id } });
  assert.equal(heldIntent.status, "NEEDS_REVIEW");
  assert.match(heldIntent.reviewReason, /overpay/i);
  assert.ok(heldIntent.reviewRequiredAt);
  assert.equal(await prisma.auditLog.count({ where: { organizationId: organization.id, action: "PAYSTACK_PAYMENT_NEEDS_REVIEW", metadata: { path: ["reference"], equals: extraReference } } }), 1);
  assert.equal(await prisma.invoicePayment.count({ where: { invoiceId: legacyInvoice.id } }), 1);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: legacyInvoice.id } })).paidAmount), 50);
  // While it awaits review, no other payment can be posted to the invoice.
  const blockedRecord = response();
  await handlers.record(request({ invoiceId: legacyInvoice.id, userId: users[0].id, organizationId: organization.id, key: `blocked-${suffix}`, body: { amount: "1.00", method: "CASH" } }), blockedRecord);
  assert.equal(blockedRecord.statusCode, 409);
  assert.equal(blockedRecord.body.code, "PAYMENT_REVIEW_PENDING");

  const standalone = await prisma.devErpStandalonePaymentRequest.create({ data: {
    organizationId: organization.id, createdByUserId: users[0].id,
    customerName: "Standalone client", customerEmail: "client@example.invalid", description: "Test service",
    currency: "GHS", requestedPesewas: 5000n,
  } });
  const createStandaloneIntent = (reference, amountPesewas, organizationId = organization.id) => prisma.devErpPaystackPaymentIntent.create({ data: {
    organizationId, createdByUserId: users[0].id, type: "STANDALONE",
    reference, standalonePaymentId: standalone.id, customerEmail: "client@example.invalid", amountPesewas, currency: "GHS",
  } });
  const gatewayFor = (reference, amountPesewas, status = "success") => ({ verify: async () => ({
    reference, status, amountPesewas, currency: "GHS", paidAt: "2026-10-18T11:30:00Z", feesPesewas: 59,
  }) });
  const firstRef = "DEV-" + createHash("sha256").update("standalone-" + suffix).digest("hex");
  await createStandaloneIntent(firstRef, 3000n);
  assert.equal((await settlePaystackStandalone({ prisma, gateway: gatewayFor(firstRef, 3000, "pending"), reference: firstRef })).settled, false);
  assert.equal((await settlePaystackStandalone({ prisma, gateway: gatewayFor(firstRef, 3000, "failed"), reference: firstRef })).settled, false);
  const failed = await prisma.devErpPaystackPaymentIntent.findUniqueOrThrow({ where: { reference: firstRef } });
  assert.equal(failed.status, "PENDING");
  assert.equal(failed.lastProviderStatus, "failed");
  assert.ok(failed.lastProviderCheckedAt);
  assert.equal((await settlePaystackStandalone({ prisma, gateway: gatewayFor(firstRef, 2999), reference: firstRef })).needsReview, true);
  const results = await Promise.all([1, 2].map(() => settlePaystackStandalone({ prisma, gateway: gatewayFor(firstRef, 3000), reference: firstRef })));
  assert.equal(results[0].accountingEntryId, results[1].accountingEntryId);
  assert.deepEqual(results.map(item => item.idempotentReplay).sort(), [false, true]);
  const standaloneFees = await prisma.accountingEntry.findMany({ where: { organizationId: organization.id, source: "PAYSTACK_FEE", sourceRef: `paystack-fee:${firstRef}` } });
  assert.equal(standaloneFees.length, 1);
  assert.equal(Number(standaloneFees[0].amount), 0.59);
  assert.equal(standaloneFees[0].type, "EXPENSE");
  const partial = await prisma.devErpStandalonePaymentRequest.findUniqueOrThrow({ where: { id: standalone.id } });
  assert.equal(partial.receivedPesewas, 3000n);
  assert.equal(partial.status, "PARTIAL");
  const allocationArgs = { prisma, reference: firstRef, organizationId: organization.id, userId: users[0].id };
  const allocations = await Promise.all([1, 2].map(() => allocateStandaloneReceipt(allocationArgs)));
  assert.equal(allocations[0].invoiceId, allocations[1].invoiceId);
  assert.deepEqual(allocations.map(item => item.idempotentReplay).sort(), [false, true]);
  const allocatedInvoiceId = allocations[0].invoiceId;
  const allocatedInvoice = await prisma.invoice.findUniqueOrThrow({ where: { id: allocatedInvoiceId } });
  assert.equal(allocatedInvoice.status, "PAID");
  assert.equal(Number(allocatedInvoice.paidAmount), 30);
  assert.equal(await prisma.invoicePayment.count({ where: { invoiceId: allocatedInvoiceId } }), 1);
  assert.equal(await prisma.accountingEntry.count({ where: { organizationId: organization.id, invoiceNumber: allocatedInvoice.invoiceNumber, type: "REVENUE" } }), 1);
  assert.equal((await prisma.accountingEntry.findFirstOrThrow({ where: { organizationId: organization.id, sourceRef: "paystack:" + firstRef } })).invoiceNumber, allocatedInvoice.invoiceNumber);
  assert.equal((await settlePaystackStandalone({ prisma, gateway: gatewayFor(firstRef, 3000, "reversed"), reference: firstRef })).settled, false);
  const reversal = await prisma.devErpPaystackPaymentIntent.findUniqueOrThrow({ where: { reference: firstRef } });
  assert.equal(reversal.status, "SETTLED");
  assert.equal(reversal.lastProviderStatus, "reversed");
  assert.equal((await prisma.devErpStandalonePaymentRequest.findUniqueOrThrow({ where: { id: standalone.id } })).receivedPesewas, 3000n);
  const crossRef = `CROSS-${suffix}`;
  await createStandaloneIntent(crossRef, 2000n, otherOrganization.id);
  const crossHeld = await settlePaystackStandalone({ prisma, gateway: gatewayFor(crossRef, 2000), reference: crossRef });
  assert.equal(crossHeld.needsReview, true);
  assert.match(crossHeld.reason, /reconciliation/i);
  const finalRef = `FINAL-${suffix}`;
  await createStandaloneIntent(finalRef, 2000n);
  await settlePaystackStandalone({ prisma, gateway: gatewayFor(finalRef, 2000), reference: finalRef });
  const complete = await prisma.devErpStandalonePaymentRequest.findUniqueOrThrow({ where: { id: standalone.id } });
  assert.equal(complete.receivedPesewas, 5000n);
  assert.equal(complete.status, "PAID");
  const overflowRef = `OVERFLOW-${suffix}`;
  await createStandaloneIntent(overflowRef, 100n);
  const overflowHeld = await settlePaystackStandalone({ prisma, gateway: gatewayFor(overflowRef, 100), reference: overflowRef });
  assert.equal(overflowHeld.needsReview, true);
  assert.match(overflowHeld.reason, /overpay/i);
  assert.equal(await prisma.devErpPaystackPaymentIntent.count({ where: { organizationId: organization.id, type: "STANDALONE", status: "NEEDS_REVIEW" } }), 1);
  assert.equal(await prisma.accountingEntry.count({ where: { organizationId: organization.id, source: "PAYSTACK_STANDALONE", sourceRef: { in: [`paystack:${firstRef}`, `paystack:${finalRef}`] } } }), 2);
  assert.equal(await prisma.accountingEntry.count({ where: { source: "PAYSTACK_STANDALONE", sourceRef: { in: [`paystack:${overflowRef}`, `paystack:${crossRef}`] } } }), 0);

  const linkInvoice = await prisma.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber: `LINK-${suffix}`, status: "SENT", currency: "GHS", issueDate: new Date(),
    clientName: "Link test", clientEmail: "client@example.invalid", subtotal: "20.00", total: "20.00",
  } });
  let initializations = 0;
  const checkoutGateway = { initialize: async ({ reference }) => {
    initializations += 1;
    return { reference, authorizationUrl: "https://checkout.paystack.com/example" };
  } };
  const linkParams = { prisma, gateway: checkoutGateway, callbackUrl: "https://example.invalid/callback", organizationId: organization.id, userId: users[0].id };
  const invoiceParams = { ...linkParams, invoiceId: linkInvoice.id, amount: "10.00", idempotencyKey: "invoice-link-test-" + suffix };
  await assert.rejects(createPaystackPaymentLink({ ...invoiceParams, organizationId: otherOrganization.id }), /not found/i);
  await assert.rejects(createPaystackPaymentLink({ ...invoiceParams, amount: "21.00" }), /outstanding/i);
  const link = await createPaystackPaymentLink(invoiceParams);
  assert.equal(link.checkoutUrl, "https://checkout.paystack.com/example");
  assert.deepEqual(await createPaystackPaymentLink(invoiceParams), link);
  await assert.rejects(createPaystackPaymentLink({ ...invoiceParams, amount: "11.00" }), /idempotency/i);
  await assert.rejects(createPaystackPaymentLink({ ...invoiceParams, idempotencyKey: "another-invoice-" + suffix }), /existing payment link/i);
  const standaloneParams = { ...linkParams, idempotencyKey: "standalone-link-" + suffix, amount: "12.50", standalone: { customerName: "Customer", customerEmail: "client@example.invalid", description: "Consultation" } };
  const standaloneLink = await createPaystackPaymentLink(standaloneParams);
  assert.deepEqual(await createPaystackPaymentLink(standaloneParams), standaloneLink);
  assert.equal(initializations, 2);
  await assert.rejects(createPaystackPaymentLink({ ...standaloneParams, idempotencyKey: "duplicate-standalone-" + suffix }), /identical payment request/i);
  const uncertain = { ...standaloneParams, standalone: { ...standaloneParams.standalone, description: "Second consultation" }, idempotencyKey: "uncertain-link-" + suffix, gateway: { initialize: async () => { throw Error("timeout"); } } };
  const uncertainResult = await createPaystackPaymentLink(uncertain);
  assert.equal(uncertainResult.status, "PENDING");
  assert.equal(uncertainResult.checkoutUrl, null);
  await assert.rejects(createPaystackPaymentLink({ ...uncertain, idempotencyKey: "duplicate-uncertain-" + suffix, gateway: checkoutGateway }), /identical payment request/i);
  assert.deepEqual(await createPaystackPaymentLink({ ...uncertain, gateway: checkoutGateway }), uncertainResult);
  assert.equal(initializations, 2);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: linkInvoice.id } })).paidAmount), 0);

  // An unpaid link can be cancelled after a Paystack check, a refused start
  // fails without blocking, and a late payment on a retired link is recorded.
  const lifecycleArgs = { prisma, reference: link.reference, organizationId: organization.id, userId: users[0].id, status: "CANCELLED" };
  await assert.rejects(retirePaystackLink({ ...lifecycleArgs, gateway: { verify: async () => ({ status: "success" }) } }), /has been paid/i);
  await assert.rejects(retirePaystackLink({ ...lifecycleArgs, organizationId: otherOrganization.id, gateway: { verify: async () => ({ status: "abandoned" }) } }), /not found/i);
  const cancelled = await retirePaystackLink({ ...lifecycleArgs, gateway: { verify: async () => ({ status: "abandoned" }) } });
  assert.equal(cancelled.status, "CANCELLED");
  assert.equal(cancelled.checkoutUrl, null);
  assert.equal(await prisma.auditLog.count({ where: { organizationId: organization.id, action: "PAYSTACK_LINK_CANCELLED", metadata: { path: ["reference"], equals: link.reference } } }), 1);
  await assert.rejects(retirePaystackLink({ ...lifecycleArgs, gateway: { verify: async () => ({ status: "abandoned" }) } }), /awaiting payment/i);
  const refused = await createPaystackPaymentLink({ ...invoiceParams, idempotencyKey: "refused-invoice-" + suffix, gateway: { initialize: async () => { throw Object.assign(new Error("Paystack request failed"), { rejected: true }); } } });
  assert.equal(refused.status, "FAILED");
  const replacement = await createPaystackPaymentLink({ ...invoiceParams, idempotencyKey: "replacement-invoice-" + suffix });
  assert.equal(replacement.status, "PENDING");
  assert.equal(replacement.checkoutUrl, "https://checkout.paystack.com/example");
  const lateGateway = (ref) => ({ verify: async () => ({ reference: ref, status: "success", amountPesewas: 1000, currency: "GHS", paidAt: "2026-12-20T10:00:00Z" }) });
  assert.equal((await settlePaystackInvoice({ prisma, gateway: lateGateway(link.reference), reference: link.reference })).settled, true);
  assert.equal((await prisma.devErpPaystackPaymentIntent.findUniqueOrThrow({ where: { reference: link.reference } })).status, "SETTLED");
  assert.equal((await settlePaystackInvoice({ prisma, gateway: lateGateway(replacement.reference), reference: replacement.reference })).settled, true);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: linkInvoice.id } })).paidAmount), 20);
  // A late payment on a retired link that would overpay is held for review.
  const lateHeld = await settlePaystackInvoice({ prisma, gateway: lateGateway(refused.reference), reference: refused.reference });
  assert.equal(lateHeld.needsReview, true);
  assert.equal((await prisma.devErpPaystackPaymentIntent.findUniqueOrThrow({ where: { reference: refused.reference } })).status, "NEEDS_REVIEW");
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: linkInvoice.id } })).paidAmount), 20);
  // Refunding it in Paystack closes the review without touching the ledger.
  const ledgerBefore = await prisma.invoicePaymentLedgerEntry.count({ where: { invoiceId: linkInvoice.id } });
  const reviewRefund = await reconcilePaystackRefund({ prisma, reference: refused.reference, refundId: 30001, userId: users[0].id, gateway: {
    verify: async () => ({ reference: refused.reference, transactionId: 40001, amountPesewas: 1000, currency: "GHS", status: "reversed" }),
    fetchRefund: async () => ({ id: 30001, transactionId: 40001, amountPesewas: 1000, currency: "GHS", status: "processed", processedAt: "2026-12-20T11:00:00Z" }),
  } });
  assert.equal(reviewRefund.processed, true);
  assert.equal((await prisma.devErpPaystackPaymentIntent.findUniqueOrThrow({ where: { reference: refused.reference } })).status, "REFUNDED");
  assert.equal(await prisma.invoicePaymentLedgerEntry.count({ where: { invoiceId: linkInvoice.id } }), ledgerBefore);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: linkInvoice.id } })).paidAmount), 20);

  // Invoice mutations guarded at the database: a pending link fails the conditional update.
  const guardedInvoice = await prisma.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber: `GUARD-${suffix}`, status: "SENT", currency: "GHS", issueDate: new Date(),
    clientName: "Guard test", clientEmail: "client@example.invalid", subtotal: "20.00", total: "20.00",
  } });
  const guardedLink = await createPaystackPaymentLink({ ...linkParams, invoiceId: guardedInvoice.id, amount: "20.00", idempotencyKey: "guarded-invoice-" + suffix });
  await assert.rejects(prisma.invoice.update({ where: { id: guardedInvoice.id, ...pendingLinkWhere }, data: { archivedAt: new Date() } }), error => error.code === "P2025");
  assert.equal((await prisma.invoice.updateMany({ where: { id: guardedInvoice.id, status: "SENT", ...pendingLinkWhere }, data: { status: "DECLINED" } })).count, 0);
  const pendingRecord = response();
  await handlers.record(request({ invoiceId: guardedInvoice.id, userId: users[0].id, organizationId: organization.id, key: `pending-link-${suffix}`, body: { amount: "5.00", method: "CASH" } }), pendingRecord);
  assert.equal(pendingRecord.statusCode, 409);
  assert.equal(pendingRecord.body.code, "PAYMENT_LINK_PENDING");
  await retirePaystackLink({ prisma, reference: guardedLink.reference, organizationId: organization.id, userId: users[0].id, status: "CANCELLED", gateway: { verify: async () => ({ status: "abandoned" }) } });
  assert.equal((await prisma.invoice.updateMany({ where: { id: guardedInvoice.id, status: "SENT", ...pendingLinkWhere }, data: { status: "DECLINED" } })).count, 1);

  // Only an unused draft can be deleted; anything with history is refused under the row lock.
  const draftInvoice = await prisma.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber: `DRAFT-${suffix}`, status: "DRAFT", currency: "GHS", issueDate: new Date(),
    clientName: "Draft test", subtotal: "10.00", total: "10.00",
    lineItems: { create: [{ description: "Item", quantity: "1.00", unitPrice: "10.00", amount: "10.00", sortOrder: 0 }] },
  } });
  const draftWithHistory = await prisma.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber: `DRAFT-HIST-${suffix}`, status: "DRAFT", currency: "GHS", issueDate: new Date(),
    clientName: "Draft history", subtotal: "10.00", total: "10.00",
  } });
  await prisma.devErpPaystackPaymentIntent.create({ data: {
    organizationId: organization.id, createdByUserId: users[0].id, type: "INVOICE", reference: `DRAFT-HIST-${suffix}`,
    invoiceId: draftWithHistory.id, customerEmail: "client@example.invalid", amountPesewas: 1000n, currency: "GHS", status: "CANCELLED",
  } });
  assert.equal((await deleteDraftInvoice({ prisma, invoiceId: linkInvoice.id, organizationId: organization.id })).body.code, "INVOICE_NOT_DRAFT");
  assert.equal((await deleteDraftInvoice({ prisma, invoiceId: draftWithHistory.id, organizationId: organization.id })).body.code, "PAYMENT_HISTORY_EXISTS");
  assert.equal((await deleteDraftInvoice({ prisma, invoiceId: draftInvoice.id, organizationId: otherOrganization.id })).status, 404);
  const deletedDraft = await deleteDraftInvoice({ prisma, invoiceId: draftInvoice.id, organizationId: organization.id });
  assert.equal(deletedDraft.status, 200);
  assert.equal(deletedDraft.snapshot.lineItemCount, 1);
  assert.equal(await prisma.invoice.count({ where: { id: { in: [draftInvoice.id, linkInvoice.id, draftWithHistory.id] } } }), 2);

  // Shared numbering: concurrent creates get distinct sequences, a deleted
  // draft leaves a gap that is never reused, and real unique violations on
  // the number are recognised.
  const numberingDate = new Date("2031-03-15T00:00:00Z");
  const prefix = invoiceNumberPrefix(organization.id, numberingDate);
  const createNumbered = () => withInvoiceNumber(prisma, { organizationId: organization.id, date: numberingDate }, (tx, invoiceNumber) => tx.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber, status: "DRAFT", currency: "GHS", issueDate: numberingDate,
    clientName: "Numbering", subtotal: "1.00", total: "1.00",
  } }));
  const numbered = await Promise.all([1, 2, 3, 4, 5].map(createNumbered));
  assert.deepEqual(numbered.map(item => item.invoiceNumber).sort(), [1, 2, 3, 4, 5].map(n => `${prefix}-000${n}`));
  const third = numbered.find(item => item.invoiceNumber === `${prefix}-0003`);
  assert.equal((await deleteDraftInvoice({ prisma, invoiceId: third.id, organizationId: organization.id })).status, 200);
  assert.equal((await createNumbered()).invoiceNumber, `${prefix}-0006`);
  const duplicate = await prisma.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber: `${prefix}-0006`, status: "DRAFT", currency: "GHS", issueDate: numberingDate,
    clientName: "Duplicate", subtotal: "1.00", total: "1.00",
  } }).then(() => null, error => error);
  assert.ok(duplicate, "duplicate invoice number must be rejected");
  assert.equal(isInvoiceNumberConflict(duplicate), true);
  await assert.rejects(withInvoiceNumber(prisma, { organizationId: organization.id, requested: `${prefix}-0006` }, (tx, invoiceNumber) => tx.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber, status: "DRAFT", currency: "GHS", issueDate: numberingDate,
    clientName: "Requested", subtotal: "1.00", total: "1.00",
  } })), error => error.status === 409 && error.code === "INVOICE_NUMBER_EXISTS");

  const verifiedRefundGateway = (ref, amount, transactionId, refundId, status = "processed") => ({
    verify: async () => ({ reference: ref, transactionId, amountPesewas: amount, currency: "GHS", status: "reversed" }),
    fetchRefund: async () => ({ id: refundId, transactionId, amountPesewas: amount, currency: "GHS", status, processedAt: "2026-12-09T10:00:00Z" }),
  });
  const refundArgs = { prisma, reference, refundId: 10001, userId: users[0].id };
  const pendingRefund = await reconcilePaystackRefund({ ...refundArgs, gateway: verifiedRefundGateway(reference, 3500, 20001, 10001, "pending") });
  assert.equal(pendingRefund.processed, false);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: legacyInvoice.id } })).paidAmount), 50);
  const refundGateway = verifiedRefundGateway(reference, 3500, 20001, 10001);
  const refunded = await Promise.all([1, 2].map(() => reconcilePaystackRefund({ ...refundArgs, gateway: refundGateway })));
  assert.deepEqual(refunded.map(item => item.idempotentReplay).sort(), [false, true]);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: legacyInvoice.id } })).paidAmount), 15);
  assert.equal(await prisma.invoicePaymentLedgerEntry.count({ where: { paymentId: providerPayment.id, entryType: "REFUND" } }), 1);
  assert.equal((await prisma.devErpPaystackPaymentIntent.findUniqueOrThrow({ where: { reference } })).status, "REFUNDED");

  const standaloneRefundArgs = { prisma, reference: firstRef, refundId: 10002, userId: users[0].id, gateway: verifiedRefundGateway(firstRef, 3000, 20002, 10002) };
  const standaloneRefunded = await Promise.all([1, 2].map(() => reconcilePaystackRefund(standaloneRefundArgs)));
  assert.deepEqual(standaloneRefunded.map(item => item.idempotentReplay).sort(), [false, true]);
  assert.equal((await prisma.devErpStandalonePaymentRequest.findUniqueOrThrow({ where: { id: standalone.id } })).receivedPesewas, 2000n);
  const refundEntry = await prisma.accountingEntry.findFirstOrThrow({ where: { source: "PAYSTACK_STANDALONE", sourceRef: "paystack:refund:10002" } });
  assert.equal(Number(refundEntry.amount), -30);
  assert.equal(refundEntry.invoiceNumber, allocatedInvoice.invoiceNumber);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: allocatedInvoiceId } })).paidAmount), 0);
  assert.equal(await prisma.invoicePaymentLedgerEntry.count({ where: { invoiceId: allocatedInvoiceId, entryType: "REFUND" } }), 1);
  assert.equal(await prisma.accountingEntry.count({ where: { source: "PAYSTACK_STANDALONE", sourceRef: "paystack:refund:10002" } }), 1);

  // Credit notes: concurrent credits cannot exceed the unpaid balance, and
  // payments cannot exceed the credited total.
  const creditedInvoice = await prisma.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber: `CREDIT-${suffix}`, status: "SENT", currency: "GHS", issueDate: new Date(),
    clientName: "Sanitized Credit Client", subtotal: "100.00", total: "100.00", paidAmount: "0.00",
  } });
  const creditPayment = response();
  await handlers.record(request({ invoiceId: creditedInvoice.id, userId: users[0].id, organizationId: organization.id, key: `credit-pay-${suffix}`, body: { amount: "40.00", currency: "GHS", method: "CASH", paidAt: "2026-12-20" } }), creditPayment);
  assert.equal(creditPayment.statusCode, 201);
  const creditWhere = { id: creditedInvoice.id, organizationId: organization.id, archivedAt: null };
  const credits = await Promise.all([1, 2].map((n) => issueCreditNote({
    prisma, invoiceWhere: creditWhere, userId: users[0].id,
    request: parseCreditNoteRequest({ amount: "40.00", reason: "Amended down" }, `credit-${n}-${suffix}`),
  })));
  assert.deepEqual(credits.map((result) => result.status).sort(), [201, 409]);
  assert.equal(credits.find((result) => result.status === 409).body.code, "CREDIT_EXCEEDS_BALANCE");
  assert.equal(credits.find((result) => result.status === 201).note.creditNoteNumber, `${creditNotePrefix(organization.id)}-0001`);
  assert.equal(Number((await prisma.invoice.findUniqueOrThrow({ where: { id: creditedInvoice.id } })).creditedAmount), 40);
  const crossTenantCredit = await issueCreditNote({
    prisma, invoiceWhere: { ...creditWhere, organizationId: otherOrganization.id }, userId: users[0].id,
    request: parseCreditNoteRequest({ amount: "1.00", reason: "Wrong tenant" }, `credit-x-${suffix}`),
  });
  assert.equal(crossTenantCredit.status, 404);
  const overCredited = response();
  await handlers.record(request({ invoiceId: creditedInvoice.id, userId: users[0].id, organizationId: organization.id, key: `credit-pay2-${suffix}`, body: { amount: "30.00", currency: "GHS", method: "CASH", paidAt: "2026-12-20" } }), overCredited);
  assert.equal(overCredited.statusCode, 409);
  const settling = response();
  await handlers.record(request({ invoiceId: creditedInvoice.id, userId: users[0].id, organizationId: organization.id, key: `credit-pay3-${suffix}`, body: { amount: "20.00", currency: "GHS", method: "CASH", paidAt: "2026-12-20" } }), settling);
  assert.equal(settling.statusCode, 201);
  const settledCredit = await prisma.invoice.findUniqueOrThrow({ where: { id: creditedInvoice.id } });
  assert.equal(settledCredit.status, "PAID");
  assert.equal(Number(settledCredit.paidAmount), 60);
  await assert.rejects(pool.query(`INSERT INTO "InvoiceCreditNote" ("organizationId","invoiceId","creditNoteNumber","amount","currency","reason","issuedByUserId","idempotencyKey","requestFingerprint")
    VALUES ($1,$2,'CN-NEG',-1,'GHS','x',$3,'neg-key-1','x')`, [organization.id, creditedInvoice.id, users[0].id]), /InvoiceCreditNote_amount_positive/);
  assert.equal((await deleteDraftInvoice({ prisma, invoiceId: creditedInvoice.id, organizationId: organization.id })).status, 409);

  // Pay now: simultaneous clicks on the client link open one checkout for the
  // net balance, and a confirmed payment settles the invoice exactly once.
  const payInvoice = await prisma.invoice.create({ data: {
    organizationId: organization.id, invoiceNumber: `PAYNOW-${suffix}`, status: "SENT", currency: "GHS", issueDate: new Date(),
    clientName: "Sanitized Pay Client", clientEmail: "pay@example.invalid", subtotal: "100.00", total: "100.00", creditedAmount: "25.00",
    viewToken: `pay-${suffix}`, viewTokenIssuedByUserId: users[0].id,
  } });
  let paidOnPaystack = false;
  const payNow = createPublicInvoicePaymentHandler({
    prisma, environment: "test", writeAuditLog: async () => {}, getConfig: () => ({ secretKey: "sk_test_x", callbackUrl: "https://erp.example/api/public/paystack/callback" }),
    resolveInvoiceWithToken: (token) => prisma.invoice.findFirst({ where: { viewToken: token } }),
    gatewayFactory: () => ({
      initialize: async () => ({ authorizationUrl: "https://checkout.paystack.com/paynow" }),
      verify: async (ref) => ({ reference: ref, amountPesewas: 7500, currency: "GHS", status: paidOnPaystack ? "success" : "abandoned", paidAt: "2026-12-21T10:00:00Z" }),
    }),
  });
  const clickPay = async () => {
    const res = { ...response(), set() { return this; } };
    await payNow({ params: { token: `pay-${suffix}` }, headers: {} }, res);
    return res;
  };
  const clicks = await Promise.all([1, 2, 3].map(clickPay));
  assert.ok(clicks.some((res) => res.body.checkoutUrl), JSON.stringify(clicks.map((res) => res.body)));
  assert.ok(clicks.every((res) => res.body.amount === 75 || res.body.code === "PAYMENT_RETRY"));
  const payIntents = await prisma.devErpPaystackPaymentIntent.findMany({ where: { invoiceId: payInvoice.id } });
  assert.deepEqual(payIntents.map((row) => [Number(row.amountPesewas), row.status, row.createdByUserId]), [[7500, "PENDING", users[0].id]]);
  paidOnPaystack = true;
  assert.deepEqual((await clickPay()).body, { paid: true });
  assert.deepEqual((await clickPay()).body, { paid: true });
  const paidNow = await prisma.invoice.findUniqueOrThrow({ where: { id: payInvoice.id } });
  assert.deepEqual([paidNow.status, Number(paidNow.paidAmount)], ["PAID", 75]);
  assert.equal(await prisma.invoicePaymentLedgerEntry.count({ where: { invoiceId: payInvoice.id } }), 1);

  const posted = await prisma.invoicePaymentLedgerEntry.findFirstOrThrow({ where: { paymentId, entryType: "PAYMENT" } });
  await assert.rejects(prisma.invoicePaymentLedgerEntry.update({ where: { id: posted.id }, data: { reason: "mutation attempt" } }), /immutable/i);
  await assert.rejects(prisma.invoicePaymentLedgerEntry.delete({ where: { id: posted.id } }), /immutable/i);
});

