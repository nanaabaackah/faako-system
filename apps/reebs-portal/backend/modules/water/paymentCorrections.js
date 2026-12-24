import { recordWaterCollection, loadWaterAppliedCollections, projectWaterSettlement, waterSettlementError } from "./settlement.js";
import { deriveWaterSettlement } from "../../../shared/waterSettlement.js";
import { writeAuditLog } from "../../functions/_shared/auditLog.js";
import { MAX_WATER_RECEIPT_ALLOCATIONS } from "@faako/water-domain";

const requireReason = (value) => {
  const reason = String(value || "").trim();
  if (reason.length < 5 || reason.length > 500) {
    throw waterSettlementError("Explain the payment correction in 5 to 500 characters.", "WATER_CORRECTION_REASON_REQUIRED", 400);
  }
  return reason;
};

const lockSale = async (client, { organizationId, saleId, productKey }) => {
  const result = await client.query(
    `SELECT * FROM "waterSale" WHERE "organizationId" = $1 AND id = $2 AND "productKey" = $3
       AND "archivedAt" IS NULL FOR UPDATE`,
    [organizationId, saleId, productKey]
  );
  if (!result.rows[0]) throw waterSettlementError("The Water order is unavailable.", "WATER_SALE_NOT_FOUND", 404);
  return result.rows[0];
};

const recordCorrection = async (client, input) => {
  const result = await client.query(
    `INSERT INTO "waterPaymentCorrection"
       ("organizationId", "productKey", "saleId", "originalPaymentId", "replacementPaymentId",
        "correctionType", "previousSalePaymentStatus", reason, "actorId", "idempotencyKey", "allocationChange")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [input.organizationId, input.productKey, input.saleId, input.originalPaymentId || null,
      input.replacementPaymentId || null, input.correctionType, input.previousSalePaymentStatus || null,
      input.reason, input.actorId, input.idempotencyKey,
      input.allocationChange ? JSON.stringify(input.allocationChange) : null]
  );
  await writeAuditLog(client, {
    organizationId: input.organizationId, userId: input.actorId,
    action: "WATER_PAYMENT_" + input.correctionType,
    targetType: "waterSale", targetId: String(input.saleId),
    category: "finance", status: "ok", requestId: input.requestId,
    summary: "Water payment reconciliation recorded.",
    metadata: { businessUnit: "WATER", productKey: input.productKey,
      originalPaymentId: input.originalPaymentId || null,
      replacementPaymentId: input.replacementPaymentId || null,
      reason: input.reason, correctionId: result.rows[0]?.id,
      ...(input.allocationChange ? { allocationChange: input.allocationChange } : {}) },
  });
  return result.rows[0];
};

// All callers must run in runWaterCommand's transaction. Do not edit the original
// payment facts: reverse its application, supersede it, and post a new receipt.
export const correctManualWaterPayment = async (client, input) => {
  const reason = requireReason(input.reason);
  const sale = await lockSale(client, input);
  const paymentId = Number(input.paymentId);
  if (!Number.isSafeInteger(paymentId) || paymentId <= 0) {
    throw waterSettlementError("Select a valid recorded payment.", "WATER_PAYMENT_REQUIRED", 400);
  }
  const locked = await client.query(
    `SELECT pr.*, pa.id AS "applicationId", pa."amountCents" AS "appliedAmountCents",
            pa.status AS "applicationStatus"
       FROM "paymentRecord" pr JOIN "paymentApplication" pa
         ON pa."paymentId" = pr.id AND pa."organizationId" = pr."organizationId"
       WHERE pr.id = $1 AND pr."organizationId" = $2
         AND pr."businessUnit" = 'WATER' AND pr.currency = 'GHS'
         AND pa."businessUnit" = 'WATER' AND pa."payableType" = 'WATER_ORDER'
         AND pa."payableId" = $3 AND pa.currency = 'GHS'
       ORDER BY (pa.status = 'APPLIED') DESC, pa.id DESC
       FOR UPDATE OF pr, pa`,
    [paymentId, input.organizationId, input.saleId]
  );
  const payment = locked.rows[0];
  if (!payment) throw waterSettlementError("Payment does not belong to this Water order.", "WATER_PAYMENT_NOT_FOUND", 404);
  if (payment.source !== "MANUAL" || payment.provider !== "MANUAL_WATER"
    || payment.verificationStatus !== "MANUAL" || payment.attemptId) {
    throw waterSettlementError("Provider-verified payments require a separate provider review.", "WATER_PROVIDER_CORRECTION_BLOCKED");
  }
  if (payment.supersededAt || payment.applicationStatus !== "APPLIED") {
    throw waterSettlementError("This collection has already been corrected or reversed. Refresh its history.", "WATER_COLLECTION_ALREADY_CORRECTED");
  }
  const related = await client.query(
    `SELECT id, "payableId", "payableType", "businessUnit", status
       FROM "paymentApplication"
       WHERE "organizationId" = $1 AND "paymentId" = $2 ORDER BY id FOR UPDATE`,
    [input.organizationId, paymentId]
  );
  // Reversed rows left by a reallocation (RW-02) do not hold money; only the
  // applied rows decide whether this receipt pays more than this order line.
  const applied = related.rows.filter((row) => row.status === "APPLIED");
  if (applied.length !== 1 || Number(applied[0].id) !== Number(payment.applicationId)) {
    throw waterSettlementError("This receipt has been used for customer credit or another order. Review the credit allocations before correcting it.", "WATER_CREDIT_ALREADY_USED");
  }
  const replacing = input.mode === "replace";
  if (!replacing && input.mode !== "reverse") {
    throw waterSettlementError("Choose replace or reverse for this payment.", "WATER_CORRECTION_MODE_INVALID", 400);
  }
  await client.query(
    `UPDATE "paymentApplication" SET status = 'REVERSED'
       WHERE id = $1 AND "organizationId" = $2 AND status = 'APPLIED'`,
    [payment.applicationId, input.organizationId]
  );
  await client.query(
    `UPDATE "paymentRecord" SET "supersededAt" = NOW(), "updatedAt" = NOW()
       WHERE id = $1 AND "organizationId" = $2 AND "supersededAt" IS NULL`,
    [paymentId, input.organizationId]
  );
  await projectWaterSettlement(client, sale);
  const replacement = replacing ? await recordWaterCollection(client, {
    ...input, source: "MANUAL", amountCents: input.amountCents,
    providerReference: input.providerReference, method: input.method,
    paidAt: input.paidAt, notes: input.notes,
  }) : null;
  await recordCorrection(client, { ...input, reason, originalPaymentId: paymentId,
    replacementPaymentId: replacement?.payment?.id || null,
    previousSalePaymentStatus: sale.paymentStatus,
    correctionType: replacing ? "REPLACED" : "REVERSED" });
  return { originalPaymentId: paymentId, replacementPaymentId: replacement?.payment?.id || null };
};

// Older imported "paid" flags have no collection proof. An owner may explicitly
// confirm actual money received or reset the status without inventing a receipt.
export const reconcileLegacyWaterPayment = async (client, input) => {
  const reason = requireReason(input.reason);
  const sale = await lockSale(client, input);
  const history = await loadWaterAppliedCollections(client, input.organizationId, input.saleId);
  const current = deriveWaterSettlement(sale, history);
  if (!current.legacyPaymentCompatibility || history.applicationCount !== 0) {
    throw waterSettlementError("This order does not have an unreconciled legacy paid flag.", "WATER_LEGACY_RECONCILIATION_NOT_NEEDED");
  }
  if (!["confirm", "unpaid"].includes(input.mode)) {
    throw waterSettlementError("Choose confirm received or mark unpaid.", "WATER_CORRECTION_MODE_INVALID", 400);
  }
  await client.query(
    `UPDATE "waterSale" SET "paymentStatus" = 'unpaid', "paidAt" = NULL,
      "updatedAt" = NOW() WHERE "organizationId" = $1 AND id = $2 AND "productKey" = $3`,
    [input.organizationId, input.saleId, input.productKey]
  );
  const confirmed = input.mode === "confirm"
    ? await recordWaterCollection(client, { ...input, source: "MANUAL",
      amountCents: input.amountCents, providerReference: input.providerReference,
      method: input.method, paidAt: input.paidAt, notes: input.notes })
    : null;
  await recordCorrection(client, { ...input, reason,
    replacementPaymentId: confirmed?.payment?.id || null,
    previousSalePaymentStatus: sale.paymentStatus,
    correctionType: confirmed ? "LEGACY_CONFIRMED" : "LEGACY_UNPAID" });
  return { replacementPaymentId: confirmed?.payment?.id || null };
};

const normalizeReallocation = (allocations) => {
  if (!Array.isArray(allocations) || allocations.length > MAX_WATER_RECEIPT_ALLOCATIONS) {
    throw waterSettlementError(`Allocate the payment to at most ${MAX_WATER_RECEIPT_ALLOCATIONS} order lines.`, "INVALID_PAYMENT_ALLOCATION", 400);
  }
  const seen = new Set();
  return allocations.map((allocation) => {
    const saleId = Number(allocation?.saleId);
    const amountCents = Number(allocation?.amountCents);
    if (!Number.isSafeInteger(saleId) || saleId <= 0 || seen.has(saleId)) {
      throw waterSettlementError("Each allocation needs a different Water order line.", "INVALID_PAYMENT_ALLOCATION", 400);
    }
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      throw waterSettlementError("Each allocation needs a positive amount.", "INVALID_PAYMENT_ALLOCATION", 400);
    }
    seen.add(saleId);
    return { saleId, amountCents };
  }).sort((left, right) => left.saleId - right.saleId);
};

const loadReceiptApplications = async (client, organizationId, paymentId, lock = false) => (await client.query(
  `SELECT id, "payableId", "payableType", "businessUnit", currency, status, "amountCents", "customerId"
     FROM "paymentApplication" WHERE "organizationId" = $1 AND "paymentId" = $2
     ORDER BY id${lock ? " FOR UPDATE" : ""}`,
  [organizationId, paymentId]
)).rows;

// RW-02: restate where one manual receipt's money goes. The receipt itself
// (amount, method, date, reference) never changes. Applications that change
// are reversed, new ones are added, unchanged ones are left alone, and any
// unallocated money stays as customer credit only with consent. Must run in
// runWaterCommand's transaction. Locks follow the credit path's order: order
// lines (id order), then the customer's credit lock, then the receipt.
export const reallocateWaterPayment = async (client, input) => {
  const reason = requireReason(input.reason);
  const { organizationId } = input;
  const paymentId = Number(input.paymentId);
  if (!Number.isSafeInteger(paymentId) || paymentId <= 0) {
    throw waterSettlementError("Select a valid recorded payment.", "WATER_PAYMENT_REQUIRED", 400);
  }
  const requested = normalizeReallocation(input.allocations);
  // A receipt counts as cash received through its applied rows, so a move must
  // leave at least one; refunding or reversing a payment is Correct payment.
  if (!requested.length) {
    throw waterSettlementError("Keep at least part of this payment on an order. To refund or reverse it, use Correct payment.",
      "WATER_REALLOCATION_EMPTY", 400);
  }
  const preview = await loadReceiptApplications(client, organizationId, paymentId);
  const previewApplied = preview.filter((row) => row.status === "APPLIED");
  const saleIds = [...new Set([...previewApplied.map((row) => Number(row.payableId)), ...requested.map((row) => row.saleId)])]
    .sort((left, right) => left - right);
  const lockedSales = saleIds.length ? (await client.query(
    `SELECT * FROM "waterSale" WHERE "organizationId" = $1 AND id = ANY($2::int[]) ORDER BY id FOR UPDATE`,
    [organizationId, saleIds]
  )).rows : [];
  const saleById = new Map(lockedSales.map((row) => [Number(row.id), row]));

  const paymentResult = await client.query(
    `SELECT * FROM "paymentRecord" WHERE id = $1 AND "organizationId" = $2
       AND "businessUnit" = 'WATER' AND currency = 'GHS'`,
    [paymentId, organizationId]
  );
  const payment = paymentResult.rows[0];
  if (!payment) throw waterSettlementError("Payment not found.", "WATER_PAYMENT_NOT_FOUND", 404);
  const customerId = Number(payment.customerId) || null;
  if (customerId) {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`water-credit:${organizationId}:${customerId}`]);
  }
  const locked = (await client.query(
    `SELECT * FROM "paymentRecord" WHERE id = $1 AND "organizationId" = $2 FOR UPDATE`, [paymentId, organizationId]
  )).rows[0];
  if (locked.source !== "MANUAL" || locked.provider !== "MANUAL_WATER"
    || locked.verificationStatus !== "MANUAL" || locked.attemptId) {
    throw waterSettlementError("Provider-verified payments require a separate provider review.", "WATER_PROVIDER_CORRECTION_BLOCKED");
  }
  if (locked.supersededAt || locked.status !== "PAID") {
    throw waterSettlementError("This collection has already been corrected or reversed. Refresh its history.", "WATER_COLLECTION_ALREADY_CORRECTED");
  }
  const applications = await loadReceiptApplications(client, organizationId, paymentId, true);
  if (applications.some((row) => row.businessUnit !== "WATER" || row.payableType !== "WATER_ORDER" || row.currency !== "GHS")) {
    throw waterSettlementError("This receipt pays records outside Water. Review it before moving it.", "WATER_REALLOCATION_SCOPE");
  }
  const current = applications.filter((row) => row.status === "APPLIED");
  // Another request changed this receipt between the first read and the locks.
  if (current.length !== previewApplied.length || current.some((row, index) => Number(row.id) !== Number(previewApplied[index].id))) {
    throw waterSettlementError("This payment changed while you were moving it. Refresh and try again.", "WATER_REALLOCATION_STALE");
  }
  const before = current.map((row) => ({ saleId: Number(row.payableId), amountCents: Number(row.amountCents) }))
    .sort((left, right) => left.saleId - right.saleId);
  if (before.length === requested.length && before.every((row, index) => row.saleId === requested[index].saleId
    && row.amountCents === requested[index].amountCents)) {
    throw waterSettlementError("The payment already pays these order lines.", "WATER_REALLOCATION_UNCHANGED", 400);
  }
  const currentBySale = new Map(current.map((row) => [Number(row.payableId), row]));
  const originOrders = new Set(before.map((row) => Number(saleById.get(row.saleId)?.orderId) || row.saleId));
  for (const allocation of requested) {
    const sale = saleById.get(allocation.saleId);
    if (!sale || sale.archivedAt) throw waterSettlementError("Water order line not found.", "WATER_SALE_NOT_FOUND", 404);
    if (customerId ? Number(sale.customerId) !== customerId
      : sale.customerId || !originOrders.has(Number(sale.orderId) || Number(sale.id))) {
      throw waterSettlementError(customerId ? "A payment can only move to orders of the same customer."
        : "A payment without a customer can only move within its own order.", "WATER_ALLOCATION_CUSTOMER_MISMATCH", 400);
    }
    const settlement = deriveWaterSettlement(sale, await loadWaterAppliedCollections(client, organizationId, sale.id));
    if (settlement.legacyPaymentCompatibility) {
      throw waterSettlementError("Reconcile the legacy payment on this order line first.", "WATER_LEGACY_PAYMENT_RECONCILIATION");
    }
    // The line can take its balance plus what this receipt already pays on it.
    const capacity = settlement.balanceDueCents + Number(currentBySale.get(allocation.saleId)?.amountCents || 0);
    if (allocation.amountCents > capacity) {
      throw waterSettlementError("An allocation is more than that order line's balance.", "PAYMENT_OVERAPPLICATION");
    }
  }
  const allocatedCents = requested.reduce((sum, row) => sum + row.amountCents, 0);
  if (allocatedCents > Number(locked.amountCents)) {
    throw waterSettlementError("The allocations add up to more than the payment.", "PAYMENT_OVERAPPLICATION", 400);
  }
  const remainderCents = Number(locked.amountCents) - allocatedCents;
  if (remainderCents && !customerId) {
    throw waterSettlementError("Allocate the whole payment, or select a customer before keeping money as credit.", "WATER_CREDIT_CUSTOMER_REQUIRED", 400);
  }
  if (remainderCents && input.retainCustomerCredit !== true) {
    throw waterSettlementError("Confirm that the unallocated amount stays as customer credit.", "PAYMENT_OVERAPPLICATION");
  }

  const keep = new Set();
  for (const allocation of requested) {
    const existing = currentBySale.get(allocation.saleId);
    if (existing && Number(existing.amountCents) === allocation.amountCents) keep.add(Number(existing.id));
  }
  for (const row of current) {
    if (keep.has(Number(row.id))) continue;
    await client.query(
      `UPDATE "paymentApplication" SET status = 'REVERSED'
         WHERE id = $1 AND "organizationId" = $2 AND status = 'APPLIED'`,
      [row.id, organizationId]
    );
  }
  for (const allocation of requested) {
    const existing = currentBySale.get(allocation.saleId);
    if (existing && keep.has(Number(existing.id))) continue;
    // Applied at the receipt's date: this is the money received then, not a
    // new collection or a credit spend.
    await client.query(`INSERT INTO "paymentApplication"
      ("organizationId", "customerId", "paymentId", "businessUnit", "payableType", "payableId", "amountCents", currency, status, "appliedAt", "createdAt")
      VALUES ($1,$2,$3,'WATER','WATER_ORDER',$4,$5,'GHS','APPLIED',$6,NOW())`,
    [organizationId, customerId, paymentId, allocation.saleId, allocation.amountCents, locked.paidAt]);
  }
  const projections = [];
  for (const saleId of saleIds) {
    const sale = saleById.get(saleId);
    if (sale && !sale.archivedAt) projections.push(await projectWaterSettlement(client, sale));
  }
  const primary = saleById.get(requested[0]?.saleId ?? before[0]?.saleId);
  const allocationChange = { before, after: requested, remainderCents };
  await recordCorrection(client, {
    ...input, reason, productKey: primary?.productKey || input.productKey, saleId: primary?.id || saleIds[0],
    originalPaymentId: paymentId, replacementPaymentId: null,
    previousSalePaymentStatus: primary?.paymentStatus || null,
    correctionType: "REALLOCATED", allocationChange,
  });
  return { paymentId, allocations: requested, remainderCents, projections };
};
