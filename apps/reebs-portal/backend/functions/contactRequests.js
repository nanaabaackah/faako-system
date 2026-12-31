/* eslint-disable no-undef */
import { createDatabaseClient } from "./_shared/databaseClient.js";
import { requireInternalUser, respond } from "./_shared/internalApi.js";
import { createLogger } from "./_shared/logger.js";

const logger = createLogger("contact-requests");

const CONTACT_REQUEST_METHODS = "GET,PATCH,OPTIONS";
const CONTACT_REQUEST_STATUSES = new Set([
  "new",
  "reviewing",
  "waiting_customer",
  "quoted",
  "converted",
  "closed",
  "spam",
]);

// A request in one of these states needs no more follow-up, so its open
// follow-up task is completed with it (CS-08).
const FINISHED_CONTACT_REQUEST_STATUSES = new Set(["converted", "closed", "spam"]);

const cleanText = (value, maxLength = 240) =>
  String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);

const normalizeStatus = (value) => {
  const normalized = cleanText(value, 80).toLowerCase().replace(/[\s-]+/g, "_");
  return CONTACT_REQUEST_STATUSES.has(normalized) ? normalized : "";
};

const parseJsonBody = (event) => {
  try {
    return JSON.parse(event.body || "{}");
  } catch {
    return null;
  }
};

const getRequestIdHeader = (event) =>
  String(event?.headers?.["x-request-id"] || event?.headers?.["X-Request-Id"] || "").trim();

const toInt = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
};

const toContactRequest = (row) => ({
  id: row.id,
  customerId: row.customerId,
  customerName: row.customerName || row.name,
  customerEmail: row.customerEmail || row.email,
  customerPhone: row.customerPhone || row.phone,
  ...(row.customerArchived === undefined ? {} : { customerArchived: Boolean(row.customerArchived) }),
  source: row.source,
  status: row.status,
  priority: row.priority,
  topic: row.topic,
  eventDate: row.eventDate,
  location: row.location,
  message: row.message,
  followUpDueAt: row.followUpDueAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

export async function handler(event = {}) {
  if (event.httpMethod === "OPTIONS") {
    return respond(event, 204, {}, { methods: CONTACT_REQUEST_METHODS });
  }

  // The shared client and structured logger, with the request ID (CS-11).
  const client = createDatabaseClient({ component: "contact-requests-database" });
  const requestLogger = logger.child({ requestId: getRequestIdHeader(event) || undefined });

  try {
    const body = event.httpMethod === "PATCH" ? parseJsonBody(event) : null;
    if (event.httpMethod === "PATCH" && !body) {
      return respond(event, 400, { error: "Invalid JSON body." }, { methods: CONTACT_REQUEST_METHODS });
    }

    const authResult = await requireInternalUser(client, event, {
      methods: CONTACT_REQUEST_METHODS,
      permission: event.httpMethod === "GET" ? "customers:read" : "customers:write",
      permissionError: "Customer access is required for contact requests.",
      body,
    });
    if (authResult.errorResponse) return authResult.errorResponse;
    const { authUser, organizationId } = authResult;

    if (event.httpMethod === "GET") {
      const status = normalizeStatus(event.queryStringParameters?.status || "");
      const customerId = toInt(event.queryStringParameters?.customerId);
      const openOnly = String(event.queryStringParameters?.open || "").trim() === "1";

      const where = [`r."organizationId" = $1`];
      const values = [organizationId];
      let index = 2;

      if (status) {
        where.push(`r.status = $${index++}`);
        values.push(status);
      } else if (openOnly) {
        where.push(`r.status NOT IN ('closed', 'converted', 'spam')`);
      }

      if (customerId) {
        where.push(`r."customerId" = $${index++}`);
        values.push(customerId);
      }

      const result = await client.query(
        `SELECT
           r.id,
           r."customerId" AS "customerId",
           r.source,
           r.status,
           r.priority,
           r.name,
           r.email,
           r.phone,
           r.topic,
           r."eventDate" AS "eventDate",
           r.location,
           r.message,
           r."followUpDueAt" AS "followUpDueAt",
           r."createdAt" AS "createdAt",
           r."updatedAt" AS "updatedAt",
           c.name AS "customerName",
           c.email AS "customerEmail",
           c.phone AS "customerPhone",
           (c."deletedAt" IS NOT NULL) AS "customerArchived"
         FROM "contactRequest" r
         LEFT JOIN "customer" c ON c.id = r."customerId" AND c."organizationId" = r."organizationId"
         WHERE ${where.join(" AND ")}
         ORDER BY r."createdAt" DESC
         LIMIT 100`,
        values
      );

      return respond(event, 200, {
        requests: result.rows.map(toContactRequest),
      }, { methods: CONTACT_REQUEST_METHODS });
    }

    if (event.httpMethod !== "PATCH") {
      return respond(event, 405, { error: "Method Not Allowed" }, { methods: CONTACT_REQUEST_METHODS });
    }

    // Mark one open follow-up task done (CS-08). Scoped to the organisation; a task
    // that is already done, or belongs elsewhere, is "not found".
    const taskId = toInt(body.taskId);
    if (taskId) {
      const taskRes = await client.query(
        `UPDATE "customerActivity"
         SET status = 'done', "completedAt" = NOW(), "updatedAt" = NOW()
         WHERE id = $1
           AND "organizationId" = $2
           AND type = 'follow_up_task'
           AND status = 'open'
         RETURNING id, "customerId", "contactRequestId", type, title, description, status,
                   "dueAt", "completedAt", "createdAt", "updatedAt"`,
        [taskId, organizationId]
      );
      if (taskRes.rowCount === 0) {
        return respond(event, 404, { error: "Open follow-up task not found." }, { methods: CONTACT_REQUEST_METHODS });
      }
      return respond(event, 200, { task: taskRes.rows[0] }, { methods: CONTACT_REQUEST_METHODS });
    }

    const id = toInt(body.id);
    const status = normalizeStatus(body.status);
    const note = cleanText(body.note, 500);
    if (!id || !status) {
      return respond(event, 400, {
        error: "Contact request id and valid status are required.",
      }, { methods: CONTACT_REQUEST_METHODS });
    }

    await client.query("BEGIN");
    try {
      const updatedRes = await client.query(
        `UPDATE "contactRequest"
         SET status = $1,
             "updatedAt" = NOW()
         WHERE id = $2
           AND "organizationId" = $3
         RETURNING id, "customerId", source, status, priority, name, email, phone, topic,
                   "eventDate", location, message, "followUpDueAt", "createdAt", "updatedAt"`,
        [status, id, organizationId]
      );

      if (updatedRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return respond(event, 404, { error: "Contact request not found." }, { methods: CONTACT_REQUEST_METHODS });
      }

      const updated = updatedRes.rows[0];
      if (FINISHED_CONTACT_REQUEST_STATUSES.has(status)) {
        await client.query(
          `UPDATE "customerActivity"
           SET status = 'done', "completedAt" = NOW(), "updatedAt" = NOW()
           WHERE "organizationId" = $1
             AND "contactRequestId" = $2
             AND type = 'follow_up_task'
             AND status = 'open'`,
          [organizationId, updated.id]
        );
      }
      await client.query(
        `INSERT INTO "customerActivity" (
          "organizationId",
          "customerId",
          "contactRequestId",
          type,
          title,
          description,
          status,
          metadata,
          "createdAt",
          "updatedAt"
        ) VALUES ($1, $2, $3, 'contact_request_status', $4, $5, 'done', $6::jsonb, NOW(), NOW())`,
        [
          organizationId,
          updated.customerId,
          updated.id,
          `Contact request marked ${status.replace(/_/g, " ")}`,
          note || `Status changed to ${status.replace(/_/g, " ")}.`,
          JSON.stringify({
            status,
            actorUserId: authUser?.id || null,
          }),
        ]
      );

      await client.query("COMMIT");
      return respond(event, 200, {
        request: toContactRequest(updated),
      }, { methods: CONTACT_REQUEST_METHODS });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  } catch (error) {
    requestLogger.error({ err: error, eventName: "contact_requests.request.failed", method: event.httpMethod }, "Contact requests error");
    // Only errors raised on purpose with a status (organisation checks) carry a message
    // meant for staff. Anything else is answered generically: a database error's text
    // must not reach the browser (CS-11).
    const statusCode = Number(error?.statusCode);
    if (Number.isInteger(statusCode) && statusCode >= 400 && statusCode < 600 && statusCode !== 500) {
      return respond(event, statusCode, {
        error: error?.message || "Unable to process contact requests.",
      }, { methods: CONTACT_REQUEST_METHODS });
    }
    return respond(event, 500, {
      error: "Unable to process contact requests.",
    }, { methods: CONTACT_REQUEST_METHODS });
  } finally {
    await client.end().catch(() => {});
  }
}
