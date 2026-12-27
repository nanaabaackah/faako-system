// Aggregate counts (products, open bookings, orders) for the signed-in Owner or Admin's
// organisation. It used to be public for the old storefront, which exposed order and
// booking volumes to anyone (RB-26). Nothing public calls it now, and it sits behind the
// Reports module gate as well.
import { createDatabaseClient } from "./_shared/databaseClient.js";
import { buildResponseHeaders } from "./_shared/http.js";
import { requireAdmin } from "./_shared/internalApi.js";
import { createLogger } from "./_shared/logger.js";

const METHODS = "GET,OPTIONS";
const logger = createLogger("public-stats");

const responseHeaders = (event) => ({
  "Content-Type": "application/json",
  ...buildResponseHeaders(event, {
    methods: METHODS,
  }),
});

const json = (event, statusCode, body) => ({
  statusCode,
  headers: responseHeaders(event),
  body: JSON.stringify(body),
});

export async function handler(event = {}) {
  const method = (event.httpMethod || "GET").toUpperCase();
  if (method === "OPTIONS") {
    return { statusCode: 200, headers: responseHeaders(event), body: "" };
  }
  if (method !== "GET") {
    return json(event, 405, { error: "Method not allowed" });
  }

  const client = createDatabaseClient({ component: "public-stats" });

  try {
    await client.connect();
    const authResult = await requireAdmin(client, event, { methods: METHODS });
    if (authResult.errorResponse) return authResult.errorResponse;
    const { organizationId } = authResult;

    // One connection runs one query at a time (pg 9 refuses overlapping queries).
    const inventoryRes = await client.query(
      `SELECT COUNT(*)::int AS count
       FROM "product"
       WHERE "organizationId" = $1
         AND COALESCE("isDeleted", false) = false
         AND COALESCE("isArchived", false) = false`,
      [organizationId]
    );
    const bookingsRes = await client.query(
      `SELECT COUNT(*)::int AS count
       FROM "booking"
       WHERE "organizationId" = $1
         AND COALESCE(status, '') NOT ILIKE 'cancelled'
         AND COALESCE(status, '') NOT ILIKE 'canceled'`,
      [organizationId]
    );
    const ordersRes = await client.query(
      `SELECT COUNT(*)::int AS count
       FROM "order"
       WHERE "organizationId" = $1`,
      [organizationId]
    );

    return json(event, 200, {
      inventoryCount: Number(inventoryRes.rows[0]?.count || 0),
      bookingCount: Number(bookingsRes.rows[0]?.count || 0),
      orderCount: Number(ordersRes.rows[0]?.count || 0),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    logger.error({ error: err instanceof Error ? err.message : String(err) }, "Public stats failed.");
    return json(event, 500, { error: "Failed to load public stats" });
  } finally {
    await client.end().catch(() => {});
  }
}
