import { normalizePaymentMethod, normalizeExternalReference } from "../payments/paymentDomain.js";
import { createInternalPaymentReference, createPaymentRecordAndApplication } from "../payments/paymentPersistence.js";
import { deriveWaterSettlement } from "../../../shared/waterSettlement.js";
import { writeAuditLog } from "../../functions/_shared/auditLog.js";
import { MAX_WATER_RECEIPT_ALLOCATIONS } from "@faako/water-domain";

export const waterSettlementError = (message, code, statusCode = 409) =>
  Object.assign(new Error(message), { code, statusCode });

export const loadWaterAppliedCollections = async (client, organizationId, saleId) => {
  const result = await client.query(
    `SELECT COALESCE(SUM(pa."amountCents") FILTER (WHERE pa.status = 'APPLIED' AND pr.status = 'PAID'), 0)::bigint AS "amountPaidCents",
            COUNT(*)::int AS "applicationCount",
            MAX(pa."appliedAt") FILTER (WHERE pa.status = 'APPLIED' AND pr.status = 'PAID') AS "lastPaidAt"
     FROM "paymentApplication" pa
     JOIN "paymentRecord" pr ON pr.id = pa."paymentId" AND pr."organizationId" = pa."organizationId"
     WHERE pa."organizationId" = $1 AND pa."payableId" = $2
       AND pa."payableType" = 'WATER_ORDER' AND pa."businessUnit" = 'WATER'
       AND pr."businessUnit" = 'WATER' AND pa.currency = 'GHS' AND pr.currency = 'GHS'`,
    [organizationId, saleId]
  );
  return result.rows[0] || { amountPaidCents: 0, applicationCount: 0 };
};

export const projectWaterSettlement = async (client, sale, applications) => {
  const totals = applications || await loadWaterAppliedCollections(client, sale.organizationId, sale.id);
  const projection = deriveWaterSettlement(sale, totals);
  // Never turn an unverified legacy fact into an authoritative payment projection.
  if (!projection.legacyPaymentCompatibility) {
    await client.query(
      `UPDATE "waterSale" SET "paymentStatus" = $3, "paidAt" = $4,
         "updatedAt" = GREATEST(clock_timestamp(), COALESCE("updatedAt", "createdAt") + INTERVAL '1 millisecond')
       WHERE "organizationId" = $1 AND id = $2 AND "productKey" = $5 AND "archivedAt" IS NULL`,
      [sale.organizationId, sale.id, projection.paymentStatus,
        projection.paymentStatus === "paid" ? totals.lastPaidAt || null : null, sale.productKey]
    );
  }
  return projection;
};

export const validateWaterCollection = (input) => {
  const method = normalizePaymentMethod(input.method);
  const amountCents = Number(input.amountCents);
  const providerReference = normalizeExternalReference(input.providerReference);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > 100000000) {
    throw waterSettlementError("Enter a positive collection amount in pesewas.", "INVALID_PAYMENT_AMOUNT", 400);
  }
  if (!["Cash", "Mobile Money", "Bank Transfer", "Card"].includes(method)) {
    throw waterSettlementError("Choose a supported collection method.", "INVALID_PAYMENT_METHOD", 400);
  }
  if (method !== "Cash" && !providerReference) {
    throw waterSettlementError("An electronic transaction reference is required.", "INVALID_PAYMENT_REFERENCE", 400);
  }
  if (!/^[A-Za-z0-9:_-]{12,160}$/.test(String(input.idempotencyKey || ""))) {
    throw waterSettlementError("A valid collection idempotency key is required.", "IDEMPOTENCY_KEY_REQUIRED", 400);
  }
  if (String(input.currency || "GHS").toUpperCase() !== "GHS") {
    throw waterSettlementError("Water collections must use GHS.", "PAYMENT_CURRENCY_MISMATCH", 400);
  }
  const parsedDate = new Date(input.paidAt || "");
  if (Number.isNaN(parsedDate.getTime())) {
    throw waterSettlementError("A valid collection date is required.", "INVALID_PAYMENT_DATE", 400);
  }
  if (parsedDate.getTime() > Date.now() + 60000) {
    throw waterSettlementError("A collection cannot be dated in the future.", "INVALID_PAYMENT_DATE", 400);
  }
  return { amountCents, method, providerReference, paidAt: parsedDate.toISOString() };
};


// A receipt names the order lines it pays. Without allocations it pays one
// line (saleId) up to that line's balance, as before.
const normalizeWaterAllocations = (input) => {
  if (!Array.isArray(input.allocations)) {
    const saleId = Number(input.saleId);
    if (!Number.isSafeInteger(saleId) || saleId <= 0) {
      throw waterSettlementError("A valid Water sale is required.", "WATER_SALE_NOT_FOUND", 400);
    }
    return { single: true, allocations: [{ saleId, amountCents: null }] };
  }
  if (!input.allocations.length || input.allocations.length > MAX_WATER_RECEIPT_ALLOCATIONS) {
    throw waterSettlementError(`Allocate the payment to between 1 and ${MAX_WATER_RECEIPT_ALLOCATIONS} order lines.`, "INVALID_PAYMENT_ALLOCATION", 400);
  }
  const seen = new Set();
  const allocations = input.allocations.map((allocation) => {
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
  });
  return { single: false, allocations };
};

const sameAllocations = (left, right) => left.length === right.length
  && left.every((item, index) => item.saleId === right[index].saleId && item.amountCents === right[index].amountCents);

// Caller owns BEGIN/COMMIT. Sale and collection creation must share that transaction.
// This reuses the shared immutable records; it never creates Core accounting rows.
// One receipt may pay several lines of one customer's orders, across products
// (RW-07). Every line is locked, each allocation is capped at that line's
// balance, and an unallocated remainder is customer credit only with consent.
export const recordWaterCollection = async (client, input) => {
  const normalized = validateWaterCollection(input);
  const { organizationId, productKey } = input;
  const { single, allocations: requested } = normalizeWaterAllocations(input);
  const provider = input.source === "ONLINE_PROVIDER" ? String(input.provider || "").toUpperCase() : "MANUAL_WATER";
  if (!single && input.source === "ONLINE_PROVIDER") {
    throw waterSettlementError("Provider payments apply to one order line.", "INVALID_PAYMENT_ALLOCATION", 400);
  }
  // All entry points, including providers which already lock their payable,
  // take the sale locks (in id order) before the shared reference/idempotency locks.
  const saleIds = requested.map((allocation) => allocation.saleId);
  // One line keeps its product-scoped lock; several lines may span products.
  const result = single
    ? await client.query(
      `SELECT * FROM "waterSale" WHERE "organizationId" = $1 AND id = $2
         AND "productKey" = $3 AND "archivedAt" IS NULL FOR UPDATE`,
      [organizationId, saleIds[0], productKey]
    )
    : await client.query(
      `SELECT * FROM "waterSale" WHERE "organizationId" = $1 AND id = ANY($2::int[])
         AND "archivedAt" IS NULL ORDER BY id FOR UPDATE`,
      [organizationId, saleIds]
    );
  const saleById = new Map(result.rows.map((row) => [Number(row.id), row]));
  if (saleIds.some((saleId) => !saleById.has(saleId))) {
    throw waterSettlementError("Water sale not found.", "WATER_SALE_NOT_FOUND", 404);
  }
  const customerIds = new Set(result.rows.map((row) => Number(row.customerId) || null));
  if (customerIds.size > 1) {
    throw waterSettlementError("One payment can only cover orders of the same customer.", "WATER_ALLOCATION_CUSTOMER_MISMATCH", 400);
  }
  const customerId = [...customerIds][0];
  const orderIds = new Set(result.rows.map((row) => Number(row.orderId) || Number(row.id)));
  if (orderIds.size > 1 && !customerId) {
    throw waterSettlementError("Select a customer on the orders before one payment covers several orders.", "WATER_CREDIT_CUSTOMER_REQUIRED", 400);
  }
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`water-collection:${organizationId}:${input.idempotencyKey}`]);
  const replayResult = await client.query(
    `SELECT pr.*, pa."payableId", pa."payableType", pa."amountCents" AS "appliedAmountCents", w."productKey"
     FROM "paymentRecord" pr
     JOIN "paymentApplication" pa ON pa."paymentId" = pr.id AND pa."organizationId" = pr."organizationId"
     JOIN "waterSale" w ON w.id = pa."payableId" AND w."organizationId" = pa."organizationId"
     WHERE pr."organizationId" = $1 AND pr."idempotencyKey" = $2
       AND pr."businessUnit" = 'WATER' AND pa."businessUnit" = 'WATER' AND pa."payableType" = 'WATER_ORDER'
     ORDER BY pa.id ASC`,
    [organizationId, input.idempotencyKey]
  );
  const [replay] = replayResult.rows;
  if (replay) {
    const replayAllocations = replayResult.rows.map((row) => ({ saleId: Number(row.payableId), amountCents: Number(row.appliedAmountCents) }));
    const matchesAllocations = single
      ? Number(replay.payableId) === requested[0].saleId && replay.productKey === productKey
      : sameAllocations(replayAllocations, requested);
    if (!matchesAllocations
      || Number(replay.amountCents) !== normalized.amountCents || replay.method !== normalized.method
      || (replay.providerReference || null) !== normalized.providerReference
      || new Date(replay.paidAt).toISOString() !== normalized.paidAt || replay.provider !== provider) {
      throw waterSettlementError("This request key belongs to a different collection.", "IDEMPOTENCY_CONFLICT");
    }
    if (replay.supersededAt) throw waterSettlementError("This collection has been corrected. Refresh the order before retrying.", "WATER_COLLECTION_ALREADY_CORRECTED");
    return { payment: replay, application: { payableId: Number(replay.payableId), payableType: "WATER_ORDER", businessUnit: "WATER", amountCents: Number(replay.appliedAmountCents ?? normalized.amountCents), status: "APPLIED" }, allocations: replayAllocations, idempotentReplay: true };
  }
  if (normalized.providerReference) {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`water-reference:${organizationId}:${provider}:${normalized.providerReference.toLowerCase()}`]);
    const duplicate = await client.query(
      `SELECT id FROM "paymentRecord" WHERE "organizationId" = $1 AND provider = $2
       AND LOWER(TRIM("providerReference")) = LOWER(TRIM($3)) AND status = 'PAID' AND "supersededAt" IS NULL LIMIT 1`,
      [organizationId, provider, normalized.providerReference]
    );
    if (duplicate.rows.length) throw waterSettlementError("This transaction reference already belongs to a payment.", "DUPLICATE_PAYMENT_REFERENCE");
  }
  const allocations = [];
  for (const allocation of requested) {
    const sale = saleById.get(allocation.saleId);
    const before = deriveWaterSettlement(sale, await loadWaterAppliedCollections(client, organizationId, sale.id));
    if (before.legacyPaymentCompatibility) throw waterSettlementError("This sale has legacy paid information. Reconcile it before recording another collection.", "WATER_LEGACY_PAYMENT_RECONCILIATION");
    const amountCents = allocation.amountCents ?? Math.min(normalized.amountCents, before.balanceDueCents);
    if (before.balanceDueCents <= 0 || amountCents > before.balanceDueCents) {
      throw waterSettlementError("Collection exceeds the remaining Water sale balance.", "PAYMENT_OVERAPPLICATION");
    }
    allocations.push({ sale, saleId: sale.id, amountCents });
  }
  const allocatedCents = allocations.reduce((sum, allocation) => sum + allocation.amountCents, 0);
  if (allocatedCents > normalized.amountCents) {
    throw waterSettlementError("The allocations add up to more than the payment.", "PAYMENT_OVERAPPLICATION", 400);
  }
  const excessCents = normalized.amountCents - allocatedCents;
  if (excessCents && (input.retainCustomerCredit !== true || input.source === "ONLINE_PROVIDER")) {
    throw waterSettlementError("Collection exceeds the remaining Water sale balance.", "PAYMENT_OVERAPPLICATION");
  }
  if (excessCents && !customerId) throw waterSettlementError("Select a customer on the order before retaining an overpayment as Water credit.", "WATER_CREDIT_CUSTOMER_REQUIRED", 400);
  const [first, ...rest] = allocations;
  const recorded = await createPaymentRecordAndApplication(client, {
    organizationId, customerId: customerId || null, attemptId: input.attemptId || null,
    reference: input.reference || createInternalPaymentReference("WATER", organizationId),
    businessUnit: "WATER", ...normalized, currency: "GHS", provider,
    applicationAmountCents: first.amountCents,
    source: input.source === "ONLINE_PROVIDER" ? "ONLINE_PROVIDER" : "MANUAL",
    verificationStatus: input.source === "ONLINE_PROVIDER" ? "VERIFIED" : "MANUAL",
    recordedByUserId: input.actor?.userId || null, notes: String(input.notes || "").trim().slice(0, 500) || null,
    idempotencyKey: input.idempotencyKey, payableType: "WATER_ORDER", payableId: first.saleId, orderPaymentId: null,
  });
  for (const allocation of rest) {
    await client.query(`INSERT INTO "paymentApplication"
      ("organizationId", "customerId", "paymentId", "businessUnit", "payableType", "payableId", "amountCents", currency, status, "appliedAt", "createdAt")
      VALUES ($1,$2,$3,'WATER','WATER_ORDER',$4,$5,'GHS','APPLIED',$6,NOW())`,
    [organizationId, customerId || null, recorded.payment.id, allocation.saleId, allocation.amountCents, normalized.paidAt]);
  }
  const projections = [];
  for (const allocation of allocations) projections.push(await projectWaterSettlement(client, allocation.sale));
  await writeAuditLog(client, {
    organizationId, userId: input.actor?.userId || null, action: "WATER_COLLECTION_RECORDED",
    targetType: "waterSale", targetId: String(first.saleId), category: "finance", status: "ok",
    requestId: input.requestId, summary: "Water collection recorded.",
    metadata: { businessUnit: "WATER", productKey: first.sale.productKey, paymentId: recorded.payment.id,
      amountCents: normalized.amountCents, customerCreditCents: excessCents, method: normalized.method,
      balanceDueCents: projections[0].balanceDueCents, paymentStatus: projections[0].paymentStatus,
      allocations: allocations.map(({ saleId, sale, amountCents }) => ({ saleId, productKey: sale.productKey, amountCents })) },
  });
  return { ...recorded, projection: projections[0], projections,
    allocations: allocations.map(({ saleId, amountCents }) => ({ saleId, amountCents })), idempotentReplay: false };
};

export const assertWaterCommercialEdit = (sale, payload, settlement, nextTotal, nextCustomerId) => {
  for (const field of ["paymentMethod", "paymentStatus", "paymentReference", "providerReference", "paidAt"]) {
    if (Object.hasOwn(payload, field) && String(payload[field] ?? "") !== String(sale[field] ?? "")) {
      throw waterSettlementError("Use Record Collection to change payment facts; Edit Sale only changes commercial details.", "WATER_COLLECTION_REQUIRED");
    }
  }
  if (settlement.legacyPaymentCompatibility && Number(nextTotal) !== Number(sale.totalAmount)) {
    throw waterSettlementError("Reconcile this legacy paid sale before changing its total.", "WATER_LEGACY_PAYMENT_RECONCILIATION");
  }
  if (Number(nextTotal) < settlement.amountPaidCents) {
    throw waterSettlementError("The corrected total is below money already collected. A reviewed refund is required first.", "WATER_REFUND_REQUIRED");
  }
  if (settlement.amountPaidCents > 0 && Number(nextCustomerId || 0) !== Number(sale.customerId || 0)) {
    throw waterSettlementError("A collected sale cannot be reassigned to another customer without reconciliation.", "WATER_CUSTOMER_RECONCILIATION_REQUIRED");
  }
};
