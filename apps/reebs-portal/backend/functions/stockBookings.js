// GET  /api/stockBookings?productId=X
//   The booking windows that commit a rental item: open (pending or confirmed)
//   bookings, oldest first, with dates, status and quantity. Any Stock reader.
// POST /api/stockBookings { productId, bookingId, action: "complete" | "cancel" }
//   Owner decision D3 (23 Dec 2026): owners and admins may close ONE booking whose end
//   date has passed, so it stops holding the item. A confirmed booking is marked
//   completed and a pending one cancelled; nothing else, and never in bulk. Variant
//   reservations are released as the Bookings module does, and the change is audited.
//
// Bookings is inactive in v1.0.0, so this read lives under Stock (RB-16, RB-23). No
// customer details are returned.
import { createDatabaseClient } from "./_shared/databaseClient.js";
import { isCrossSiteBrowserRequest } from "./_shared/http.js";
import { requireInternalUser, respond } from "./_shared/internalApi.js";
import { hasAnyRole } from "./_shared/accessControl.js";
import { getEventHeader, getEventIpAddress, writeAuditLog } from "./_shared/auditLog.js";
import { createLogger } from "./_shared/logger.js";
import { normalizeBookingStatus } from "../modules/bookings/bookingPolicy.js";

const METHODS = "GET,POST,OPTIONS";
const MAX_WINDOWS = 100;
const logger = createLogger("stock-bookings");

const json = (event, statusCode, body) => respond(event, statusCode, body, { methods: METHODS });

const parsePositiveInt = (value) => {
  const parsed = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

const toDateOnly = (value) => {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
};

// The one housekeeping step allowed for a booking, or why there is none.
export const resolveHousekeepingAction = ({ status, eventEndDate, today }) => {
  const current = normalizeBookingStatus(status, "");
  const endDate = toDateOnly(eventEndDate);
  if (current !== "pending" && current !== "confirmed") {
    return { code: "BOOKING_LOCKED", error: "This booking is already closed." };
  }
  if (!endDate || endDate >= today) {
    return { code: "BOOKING_NOT_PAST", error: "Only bookings whose end date has passed can be closed here." };
  }
  return current === "confirmed"
    ? { action: "complete", nextStatus: "completed", auditAction: "BOOKING_COMPLETED" }
    : { action: "cancel", nextStatus: "cancelled", auditAction: "BOOKING_CANCELLED" };
};

export const summarizeBookingWindows = (windows = [], today) => {
  let committedToday = 0;
  let past = 0;
  let upcoming = 0;
  for (const window of windows) {
    if (window.eventEndDate < today) past += 1;
    else upcoming += 1;
    if (window.eventDate <= today && window.eventEndDate >= today) committedToday += window.quantity;
  }
  return { open: windows.length, past, upcoming, committedToday };
};

const todayInAccra = () => new Date().toISOString().slice(0, 10); // Africa/Accra is UTC+0.

const loadWindows = async (client, organizationId, productId) => {
  const result = await client.query(
    `SELECT
       b.id AS "bookingId",
       b.reference,
       b."eventDate",
       b."eventEndDate",
       b."startTime",
       b."endTime",
       LOWER(b.status) AS status,
       SUM(bi.quantity)::int AS quantity,
       STRING_AGG(DISTINCT v.sku, ', ') AS "variantSkus"
     FROM "bookingItem" bi
     JOIN "booking" b
       ON b.id = bi."bookingId"
      AND b."organizationId" = bi."organizationId"
     LEFT JOIN "inventoryVariant" v
       ON v.id = bi."variantId"
      AND v."organizationId" = bi."organizationId"
     WHERE bi."organizationId" = $1
       AND bi."productId" = $2
       AND LOWER(COALESCE(b.status, '')) IN ('pending', 'confirmed')
     GROUP BY b.id
     ORDER BY b."eventDate" ASC, b.id ASC
     LIMIT ${MAX_WINDOWS + 1}`,
    [organizationId, productId]
  );
  return result.rows.map((row) => ({
    bookingId: Number(row.bookingId),
    reference: row.reference,
    eventDate: toDateOnly(row.eventDate),
    eventEndDate: toDateOnly(row.eventEndDate || row.eventDate),
    startTime: row.startTime || null,
    endTime: row.endTime || null,
    status: normalizeBookingStatus(row.status),
    quantity: Number(row.quantity) || 0,
    variantSkus: row.variantSkus || null,
  }));
};

export async function handler(event = {}) {
  const method = String(event.httpMethod || "GET").toUpperCase();
  if (method === "OPTIONS") return json(event, 204, {});
  if (method !== "GET" && method !== "POST") return json(event, 405, { error: "Method not allowed." });
  if (method === "POST" && isCrossSiteBrowserRequest(event)) {
    return json(event, 403, { error: "Cross-site requests are not allowed." });
  }

  let payload = {};
  if (method === "POST") {
    try {
      payload = event.body ? JSON.parse(event.body) : {};
    } catch {
      return json(event, 400, { error: "Request body must be JSON.", code: "VALIDATION_ERROR" });
    }
  }

  const client = createDatabaseClient({ component: "stock-bookings" });
  try {
    await client.connect();
    const access = await requireInternalUser(client, event, {
      methods: METHODS,
      body: payload,
      permission: "inventory:read",
      permissionError: "You do not have permission to view Stock.",
    });
    if (access.errorResponse) return access.errorResponse;
    const { authUser, organizationId } = access;
    const canClose = hasAnyRole(authUser, ["owner", "admin"]);

    const productId = parsePositiveInt(method === "GET" ? event.queryStringParameters?.productId : payload.productId);
    if (!productId) return json(event, 400, { error: "Choose a stock item.", code: "VALIDATION_ERROR" });

    const productRes = await client.query(
      `SELECT id, name, sku, stock FROM "product" WHERE id = $1 AND "organizationId" = $2`,
      [productId, organizationId]
    );
    if (!productRes.rows[0]) return json(event, 404, { error: "Stock item not found." });
    const product = productRes.rows[0];
    const today = todayInAccra();

    if (method === "GET") {
      const rows = await loadWindows(client, organizationId, productId);
      const windows = rows.slice(0, MAX_WINDOWS);
      return json(event, 200, {
        product: { id: Number(product.id), name: product.name, sku: product.sku, capacity: Number(product.stock) || 0 },
        today,
        windows,
        truncated: rows.length > MAX_WINDOWS,
        summary: summarizeBookingWindows(windows, today),
        canClose,
      });
    }

    if (!canClose) {
      return json(event, 403, { error: "Only owners and admins can close a booking from Stock." });
    }
    const bookingId = parsePositiveInt(payload.bookingId);
    const requestedAction = String(payload.action || "").trim().toLowerCase();
    if (!bookingId || !["complete", "cancel"].includes(requestedAction)) {
      return json(event, 400, { error: "Choose a booking and whether to complete or cancel it.", code: "VALIDATION_ERROR" });
    }

    await client.query("BEGIN");
    try {
      const bookingRes = await client.query(
        `SELECT b.id, b.reference, b.status, b."eventDate", b."eventEndDate"
         FROM "booking" b
         WHERE b.id = $1
           AND b."organizationId" = $2
           AND EXISTS (
             SELECT 1 FROM "bookingItem" bi
             WHERE bi."bookingId" = b.id AND bi."organizationId" = b."organizationId" AND bi."productId" = $3
           )
         FOR UPDATE`,
        [bookingId, organizationId, productId]
      );
      const booking = bookingRes.rows[0];
      if (!booking) {
        await client.query("ROLLBACK");
        return json(event, 404, { error: "That booking does not hold this item." });
      }
      const step = resolveHousekeepingAction({ status: booking.status, eventEndDate: booking.eventEndDate || booking.eventDate, today });
      if (step.error) {
        await client.query("ROLLBACK");
        return json(event, 409, { error: step.error, code: step.code });
      }
      if (step.action !== requestedAction) {
        await client.query("ROLLBACK");
        return json(event, 409, {
          error: step.action === "complete"
            ? "A confirmed booking can only be marked completed here."
            : "A pending booking can only be cancelled here.",
          code: "BOOKING_ACTION_NOT_ALLOWED",
        });
      }

      // Release what an open booking holds on variants, as the Bookings module does.
      const variantItems = await client.query(
        `SELECT "variantId", quantity FROM "bookingItem"
         WHERE "bookingId" = $1 AND "organizationId" = $2 AND "variantId" IS NOT NULL
         FOR UPDATE`,
        [bookingId, organizationId]
      );
      for (const row of variantItems.rows) {
        await client.query(
          `UPDATE "inventoryVariant"
           SET "reservedQty" = GREATEST("reservedQty" - $1, 0), "updatedAt" = NOW()
           WHERE id = $2 AND "organizationId" = $3`,
          [row.quantity, row.variantId, organizationId]
        );
      }
      await client.query(
        `UPDATE "booking"
         SET status = $1, "updatedByUserId" = $2, "updatedAt" = NOW(), "lastModifiedAt" = NOW()
         WHERE id = $3 AND "organizationId" = $4`,
        [step.nextStatus, authUser.id ?? null, bookingId, organizationId]
      );
      await writeAuditLog(client, {
        userId: authUser.id,
        organizationId,
        action: step.auditAction,
        targetType: "booking",
        targetId: String(booking.reference || bookingId),
        source: "api",
        category: "booking",
        severity: "warning",
        status: "ok",
        summary: `${step.nextStatus === "completed" ? "Marked completed" : "Cancelled"} past booking ${booking.reference || bookingId} from Stock so it stops holding ${product.name}.`,
        actorLabel: authUser.fullName || authUser.email || null,
        requestId: getEventHeader(event, "x-request-id"),
        ipAddress: getEventIpAddress(event),
        metadata: {
          source: "stock_housekeeping",
          productId,
          previousStatus: normalizeBookingStatus(booking.status),
          status: step.nextStatus,
          eventEndDate: toDateOnly(booking.eventEndDate || booking.eventDate),
          variantReservationsReleased: variantItems.rowCount,
        },
      });
      await client.query("COMMIT");
      return json(event, 200, { bookingId, reference: booking.reference, status: step.nextStatus });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  } catch (error) {
    logger.child({ requestId: getEventHeader(event, "x-request-id") || undefined }).error(
      { err: error, eventName: "stock_bookings.failed", method },
      "Stock booking windows request failed"
    );
    return json(event, 500, { error: "The booking request could not be completed." });
  } finally {
    await client.end().catch(() => {});
  }
}
