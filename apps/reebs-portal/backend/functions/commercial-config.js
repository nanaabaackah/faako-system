/* eslint-disable no-undef */
import { Client } from "pg";
import { resolvePgSslConfig } from "../../runtimeEnv.js";
import {
  COMMERCIAL_BUSINESS_UNITS,
  COMMERCIAL_CONFIG_DEFINITIONS,
  CommercialConfigurationError,
  getCommercialConfigDefinition,
  normalizeCommercialBusinessUnit,
  scheduleCommercialRule,
  selectSingleEffectiveRecord,
  serializeCommercialConfiguration,
} from "./_shared/commercialConfig.js";
import {
  hasPermission,
  normalizeRole,
  requireInternalUser,
  respond,
} from "./_shared/internalApi.js";
import {
  getEventHeader,
  getEventIpAddress,
  writeAuditLog,
} from "./_shared/auditLog.js";

const METHODS = "GET,POST,OPTIONS";
const RESOURCE_TYPES = Object.freeze({ COMMERCIAL_RULE: "commercial_rule" });
const MAX_LIST_ROWS = 1000;

const json = (event, statusCode, payload = {}) =>
  respond(event, statusCode, payload, { methods: METHODS });

const parseBody = (event) => {
  try {
    const parsed = JSON.parse(event.body || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const normalizeResourceType = (value) => {
  const normalized = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (normalized === "configuration" || normalized === "commercial_config") {
    return RESOURCE_TYPES.COMMERCIAL_RULE;
  }
  if (Object.values(RESOURCE_TYPES).includes(normalized)) return normalized;
  const error = new Error("resourceType must be commercial_rule.");
  error.statusCode = 400;
  throw error;
};

export const canAccessCommercialConfigMethod = (user, method) => {
  const normalizedMethod = String(method || "GET").toUpperCase();
  if (normalizedMethod === "GET") {
    return hasPermission(user, "commercial-config:view")
      || hasPermission(user, "water-pricing:view");
  }
  if (!["owner", "admin"].includes(normalizeRole(user?.role))) return false;
  return hasPermission(user, "commercial-config:manage");
};

export const readableCommercialBusinessUnits = (user) => {
  const units = new Set();
  if (hasPermission(user, "commercial-config:view")) {
    units.add(COMMERCIAL_BUSINESS_UNITS.REEBS_CORE);
    units.add(COMMERCIAL_BUSINESS_UNITS.SHARED);
  }
  if (hasPermission(user, "water-pricing:view")) {
    units.add(COMMERCIAL_BUSINESS_UNITS.WATER);
  }
  return [
    COMMERCIAL_BUSINESS_UNITS.REEBS_CORE,
    COMMERCIAL_BUSINESS_UNITS.WATER,
    COMMERCIAL_BUSINESS_UNITS.SHARED,
  ].filter((businessUnit) => units.has(businessUnit));
};

const parseQueryDate = (value, fallback = new Date()) => {
  if (!value) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    const error = new Error("asOf must be a valid date.");
    error.statusCode = 400;
    throw error;
  }
  return parsed;
};

const normalizeView = (value) => {
  const normalized = String(value || "current").trim().toLowerCase();
  if (["current", "schedule", "history"].includes(normalized)) return normalized;
  const error = new Error("view must be current, schedule, or history.");
  error.statusCode = 400;
  throw error;
};

const groupRows = (rows, getKey) => {
  const grouped = new Map();
  for (const row of rows) {
    const key = getKey(row);
    const group = grouped.get(key) || [];
    group.push(row);
    grouped.set(key, group);
  }
  return grouped;
};

export const listCommercialRules = async (
  client,
  organizationId,
  { businessUnits, businessUnit = null, key = null, view, asOf }
) => {
  const unitFilter = businessUnit ? [businessUnit] : businessUnits;
  const params = [organizationId, unitFilter];
  let temporalClause = "";
  if (view !== "history") {
    params.push(asOf.toISOString());
    const asOfParameter = `$${params.length}`;
    temporalClause = view === "schedule"
      ? `AND active = true AND ("effectiveTo" IS NULL OR "effectiveTo" > ${asOfParameter})`
      : `AND active = true
         AND "effectiveFrom" <= ${asOfParameter}
         AND ("effectiveTo" IS NULL OR "effectiveTo" > ${asOfParameter})`;
  }
  let keyClause = "";
  if (key) {
    params.push(key);
    keyClause = `AND "key" = $${params.length}`;
  }
  const result = await client.query(
    `SELECT id, "organizationId", "businessUnit", "key", value, "valueType",
            "effectiveFrom", "effectiveTo", active, description,
            "createdByUserId", "updatedByUserId", "createdAt", "updatedAt"
     FROM "commercialConfiguration"
     WHERE "organizationId" = $1
       AND "businessUnit" = ANY($2::text[])
       ${temporalClause}
       ${keyClause}
     ORDER BY "businessUnit", "key", "effectiveFrom" DESC, id DESC
     LIMIT ${MAX_LIST_ROWS}`,
    params
  );

  if (view !== "current") {
    return (result.rows || []).map(serializeCommercialConfiguration);
  }
  const grouped = groupRows(
    result.rows || [],
    (row) => `${row.businessUnit}:${row.key}`
  );
  return [...grouped.values()].map((rows) =>
    serializeCommercialConfiguration(
      selectSingleEffectiveRecord(rows, {
        at: asOf,
        missingMessage: "Required commercial configuration is missing.",
      })
    )
  );
};

const auditCreatedRecord = async (
  client,
  event,
  { organizationId, authUser, result }
) => {
  const record = result.record;
  await writeAuditLog(client, {
    organizationId,
    userId: Number(authUser.id),
    action: "COMMERCIAL_CONFIGURATION_CREATED",
    targetType: "commercialConfiguration",
    targetId: String(record.id),
    category: "finance",
    severity: "info",
    status: "ok",
    summary: `Scheduled ${record.businessUnit} commercial rule ${record.key}.`,
    actorLabel: authUser.fullName || authUser.email,
    requestId: getEventHeader(event, "x-request-id"),
    ipAddress: getEventIpAddress(event),
    metadata: {
      businessUnit: record.businessUnit,
      setting: record.key,
      oldValues: result.previousRecords.map((previous) => ({
        id: Number(previous.id),
        value: previous.value,
        effectiveFrom: previous.effectiveFrom,
        effectiveTo: previous.effectiveTo || null,
      })),
      newValue: record.value,
      valueType: record.valueType,
      effectiveFrom: record.effectiveFrom,
      effectiveTo: record.effectiveTo,
      overlapActions: result.plan.map(({ id, operation }) => ({ id, operation })),
    },
  });
};

const handleGet = async (client, event, { organizationId, authUser }) => {
  const query = event.queryStringParameters || {};
  const view = normalizeView(query.view);
  const asOf = parseQueryDate(query.asOf);
  const readableUnits = readableCommercialBusinessUnits(authUser);
  const requestedUnit = query.businessUnit
    ? normalizeCommercialBusinessUnit(query.businessUnit)
    : null;
  if (requestedUnit && !readableUnits.includes(requestedUnit)) {
    return json(event, 403, { error: "You cannot view configuration for that business unit." });
  }

  const requestedKey = String(query.key || "").trim().toLowerCase() || null;
  if (requestedKey && !requestedUnit) {
    return json(event, 400, { error: "businessUnit is required when filtering by key." });
  }
  if (requestedKey) {
    getCommercialConfigDefinition(requestedUnit, requestedKey);
  }

  const rules = await listCommercialRules(client, organizationId, {
    businessUnits: readableUnits,
    businessUnit: requestedUnit,
    key: requestedKey,
    view,
    asOf,
  });
  const definitions = Object.values(COMMERCIAL_CONFIG_DEFINITIONS)
    .filter((definition) => readableUnits.includes(definition.businessUnit));
  return json(event, 200, {
    asOf: asOf.toISOString(),
    view,
    businessUnits: readableUnits,
    definitions,
    rules,
  });
};

const handlePost = async (client, event, { organizationId, authUser, payload }) => {
  const resourceType = normalizeResourceType(payload.resourceType || payload.type);
  const now = new Date();
  await client.query("BEGIN");
  try {
    const result = await scheduleCommercialRule(client, {
      organizationId,
      actorId: Number(authUser.id),
      payload,
      now,
    });
    await auditCreatedRecord(client, event, {
      organizationId,
      authUser,
      result,
      now,
    });
    await client.query("COMMIT");
    return json(event, 201, { resourceType, record: result.record });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};

export async function handler(event = {}) {
  const method = String(event.httpMethod || "GET").toUpperCase();
  if (method === "OPTIONS") return json(event, 204, {});
  if (!["GET", "POST"].includes(method)) {
    return json(event, 405, { error: "Method Not Allowed" });
  }

  const payload = method === "POST" ? parseBody(event) : null;
  if (method === "POST" && !payload) {
    return json(event, 400, { error: "Invalid JSON body." });
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: resolvePgSslConfig(),
  });
  try {
    await client.connect();
    const authResult = await requireInternalUser(client, event, {
      methods: METHODS,
      roles: method === "POST" ? ["owner", "admin"] : [],
      roleError: "Only owners and admins can change commercial configuration.",
      body: payload,
    });
    if (authResult.errorResponse) return authResult.errorResponse;
    if (method === "POST") normalizeResourceType(payload.resourceType || payload.type);
    if (!canAccessCommercialConfigMethod(authResult.authUser, method)) {
      return json(event, 403, { error: "You cannot access commercial configuration." });
    }

    if (method === "GET") {
      return await handleGet(client, event, authResult);
    }
    return await handlePost(client, event, { ...authResult, payload });
  } catch (error) {
    const statusCode = error?.statusCode
      || (error?.code === "23505" ? 409 : null)
      || (error?.code === "42P01" ? 503 : null)
      || 500;
    if (statusCode >= 500) {
      console.error("Commercial configuration request failed:", error?.message || error);
    }
    return json(event, statusCode, {
      error: statusCode >= 500
        ? "Commercial configuration is unavailable."
        : error?.message || "Commercial configuration request failed.",
      ...(error instanceof CommercialConfigurationError ? { code: error.code } : {}),
    });
  } finally {
    await client.end().catch(() => {});
  }
}
