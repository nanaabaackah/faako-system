// Data the Water reports need beyond the all-products read (RW-09). Reports
// themselves are built by @faako/water-domain/waterReports.
import { WATER_TIME_ZONE } from "@faako/water-domain/waterSettings";

const MAX_REPORT_DAYS = 3660;
const MAX_CORRECTION_ROWS = 2000;

const isCalendarDay = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

// from/to are inclusive Ghana calendar days (YYYY-MM-DD); either may be left
// out for an open period.
export const parseWaterReportPeriod = (query = {}) => {
  const from = String(query.from || "").trim() || null;
  const to = String(query.to || "").trim() || null;
  if ((from && !isCalendarDay(from)) || (to && !isCalendarDay(to))) {
    return { error: "Report dates must be calendar days (YYYY-MM-DD)." };
  }
  if (from && to && from > to) return { error: "The report's start date is after its end date." };
  if (from && to && (Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_REPORT_DAYS) {
    return { error: "A report period can cover at most ten years." };
  }
  return { from, to };
};

// Every payment correction and move, newest first, with who made it.
export const loadWaterCorrectionHistory = async (client, organizationId, { from = null, to = null } = {}) => (await client.query(
  `SELECT wc.id, wc."createdAt", wc."correctionType", wc.reason, wc."saleId", wc."productKey",
          COALESCE(op."providerReference", op.reference) AS "originalReference",
          COALESCE(rp."providerReference", rp.reference) AS "replacementReference",
          COALESCE(s."orderId", s.id) AS "orderId",
          u."fullName" AS "actorName"
   FROM "waterPaymentCorrection" wc
   LEFT JOIN "paymentRecord" op ON op.id = wc."originalPaymentId" AND op."organizationId" = wc."organizationId"
   LEFT JOIN "paymentRecord" rp ON rp.id = wc."replacementPaymentId" AND rp."organizationId" = wc."organizationId"
   LEFT JOIN "waterSale" s ON s.id = wc."saleId" AND s."organizationId" = wc."organizationId"
   LEFT JOIN "user" u ON u.id = wc."actorId" AND u."organizationId" = wc."organizationId"
   WHERE wc."organizationId" = $1
     AND ($2::date IS NULL OR (wc."createdAt" AT TIME ZONE $4)::date >= $2::date)
     AND ($3::date IS NULL OR (wc."createdAt" AT TIME ZONE $4)::date <= $3::date)
   ORDER BY wc."createdAt" DESC, wc.id DESC
   LIMIT ${MAX_CORRECTION_ROWS}`,
  [organizationId, from, to, WATER_TIME_ZONE]
)).rows || [];

// Phone numbers only when the person exporting asks for them.
export const loadWaterCustomerPhones = async (client, organizationId, customerIds = []) => {
  if (!customerIds.length) return new Map();
  const result = await client.query(
    `SELECT id, phone FROM "customer" WHERE "organizationId" = $1 AND id = ANY($2::int[])`,
    [organizationId, customerIds]
  );
  return new Map((result.rows || []).map((row) => [Number(row.id), row.phone || ""]));
};
