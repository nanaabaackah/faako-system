import { deriveWaterSettlement } from "../../../shared/waterSettlement.js";

export const loadWaterCollections = async (client, organizationId, productKey, customerId = null) => {
  const result = await client.query(
    `SELECT pr.id, pa.id AS "applicationId", w.id AS "saleId", w."productKey", w."customerId",
            w."customerName", pr.reference, pr."providerReference", pr.method, pr.provider,
            pr.source, pr."verificationStatus", pr.notes, pr."supersededAt",
            wc.reason AS "correctionReason", wc."replacementPaymentId",
            pa."amountCents", pr."amountCents" AS "receiptAmountCents", pr.currency, pr."paidAt", pa."appliedAt", pr.status, pa.status AS "applicationStatus",
            -- A receipt's cash is counted once: each applied row counts its own
            -- amount, and the first applied row also carries the unapplied
            -- remainder (retained credit). Across a receipt's applied rows this
            -- adds up to exactly the amount received, whichever products it paid.
            CASE WHEN pa.status <> 'APPLIED' THEN 0
              ELSE pa."amountCents" + CASE WHEN pa.id = (SELECT MIN(live.id) FROM "paymentApplication" live
                  WHERE live."organizationId" = pr."organizationId" AND live."paymentId" = pr.id AND live.status = 'APPLIED')
                THEN pr."amountCents" - (SELECT SUM(live."amountCents") FROM "paymentApplication" live
                  WHERE live."organizationId" = pr."organizationId" AND live."paymentId" = pr.id AND live.status = 'APPLIED')
                ELSE 0 END
            END AS "cashReceivedCents",
            -- Rows written with the receipt share its transaction time; a later
            -- row spends retained credit, unless a reallocation wrote it (RW-02).
            (pa.id <> (SELECT MIN(origin.id) FROM "paymentApplication" origin
              WHERE origin."organizationId" = pr."organizationId" AND origin."paymentId" = pr.id)
              AND pa."createdAt" <> pr."createdAt"
              AND NOT EXISTS (SELECT 1 FROM "waterPaymentCorrection" moved
                WHERE moved."organizationId" = pr."organizationId" AND moved."originalPaymentId" = pr.id
                  AND moved."correctionType" = 'REALLOCATED' AND moved."createdAt" = pa."createdAt")) AS "isCreditApplication",
            (SELECT moved.reason FROM "waterPaymentCorrection" moved
              WHERE moved."organizationId" = pr."organizationId" AND moved."originalPaymentId" = pr.id
                AND moved."correctionType" = 'REALLOCATED'
              ORDER BY moved."createdAt" DESC, moved.id DESC LIMIT 1) AS "reallocationReason"
     FROM "paymentApplication" pa
     JOIN "paymentRecord" pr ON pr.id = pa."paymentId" AND pr."organizationId" = pa."organizationId"
     JOIN "waterSale" w ON w.id = pa."payableId" AND w."organizationId" = pa."organizationId"
     LEFT JOIN "waterPaymentCorrection" wc ON wc."organizationId" = pr."organizationId"
       AND wc."originalPaymentId" = pr.id AND wc."correctionType" <> 'REALLOCATED'
     WHERE pa."organizationId" = $1 AND w."productKey" = $2 AND w."archivedAt" IS NULL
       AND pa."businessUnit" = 'WATER' AND pa."payableType" = 'WATER_ORDER'
       AND pr."businessUnit" = 'WATER' AND pr.currency = 'GHS' AND pa.currency = 'GHS'
       AND ($3::int IS NULL OR w."customerId" = $3)
     ORDER BY pr."paidAt" DESC, pr.id DESC`, [organizationId, productKey, customerId]
  );
  return result.rows;
};

export const projectWaterSales = (sales, collections = []) => {
  const applied = new Map();
  for (const collection of collections) {
    const key = `${collection.productKey}:${collection.saleId}`;
    const total = applied.get(key) || { amountPaidCents: 0, applicationCount: 0 };
    // Retain reversed application history so a stale paid flag cannot become
    // a fabricated legacy collection after the last payment is reversed.
    if (collection.status === "PAID" && collection.applicationStatus === "APPLIED") {
      total.amountPaidCents += Number(collection.amountCents);
    }
    total.applicationCount += 1;
    applied.set(key, total);
  }
  return sales.map((sale) => ({ ...sale, ...deriveWaterSettlement(sale, applied.get(`${sale.productKey}:${sale.id}`)) }));
};
