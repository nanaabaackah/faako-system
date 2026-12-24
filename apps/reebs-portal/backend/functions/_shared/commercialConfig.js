/* eslint-disable no-undef */

export const COMMERCIAL_BUSINESS_UNITS = Object.freeze({
  REEBS_CORE: "REEBS_CORE",
  WATER: "WATER",
  SHARED: "SHARED",
});

export const COMMERCIAL_VALUE_TYPES = Object.freeze({
  INTEGER: "INTEGER",
  MONEY_CENTS: "MONEY_CENTS",
  BASIS_POINTS: "BASIS_POINTS",
  BOOLEAN: "BOOLEAN",
  STRING: "STRING",
});

export const COMMERCIAL_CONFIG_KEYS = Object.freeze({
  BOOKING_BUNDLE_MIN_ITEMS: "booking_bundle_min_items",
  BOOKING_BUNDLE_DISCOUNT_BPS: "booking_bundle_discount_bps",
  BOOKING_ATTENDANT_UNIT_FEE_CENTS: "booking_attendant_unit_fee_cents",
  DELIVERY_PER_KM_FEE_CENTS: "delivery_per_km_fee_cents",
  SERVICE_DEPOSIT_BPS: "service_deposit_bps",
  SERVICE_DEPOSIT_DUE_DAYS: "service_deposit_due_days",
  WATER_DISCOUNT_LIMIT_BPS: "water_discount_limit_bps",
  // Water Settings (RW-10). Unset keys use the Water defaults.
  WATER_CREDIT_TERMS_DAYS: "water_credit_terms_days",
  WATER_MOMO_ENABLED: "water_momo_enabled",
  WATER_PAY_LATER_ENABLED: "water_pay_later_enabled",
});

export const buildCommercialRuleLockKey = (organizationId, businessUnit, key) =>
  [organizationId, "commercial-rule", businessUnit, key].join(":");

export const lockCommercialConfigurationKeys = async (client, lockKeys = []) => {
  const keys = [...new Set(lockKeys.map((key) => String(key || "").trim()).filter(Boolean))].sort();
  for (const lockKey of keys) {
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
      [lockKey]
    );
  }
};

const definitionList = [
  {
    businessUnit: COMMERCIAL_BUSINESS_UNITS.REEBS_CORE,
    key: COMMERCIAL_CONFIG_KEYS.BOOKING_BUNDLE_MIN_ITEMS,
    valueType: COMMERCIAL_VALUE_TYPES.INTEGER,
    unit: "items",
    min: 1,
    max: 100,
  },
  {
    businessUnit: COMMERCIAL_BUSINESS_UNITS.REEBS_CORE,
    key: COMMERCIAL_CONFIG_KEYS.BOOKING_BUNDLE_DISCOUNT_BPS,
    valueType: COMMERCIAL_VALUE_TYPES.BASIS_POINTS,
    unit: "basis_points",
    min: 0,
    max: 10000,
  },
  {
    businessUnit: COMMERCIAL_BUSINESS_UNITS.REEBS_CORE,
    key: COMMERCIAL_CONFIG_KEYS.BOOKING_ATTENDANT_UNIT_FEE_CENTS,
    valueType: COMMERCIAL_VALUE_TYPES.MONEY_CENTS,
    unit: "pesewas",
    min: 0,
    max: 100000000,
  },
  {
    businessUnit: COMMERCIAL_BUSINESS_UNITS.REEBS_CORE,
    key: COMMERCIAL_CONFIG_KEYS.DELIVERY_PER_KM_FEE_CENTS,
    valueType: COMMERCIAL_VALUE_TYPES.MONEY_CENTS,
    unit: "pesewas_per_kilometre",
    min: 0,
    max: 10000000,
  },
  {
    businessUnit: COMMERCIAL_BUSINESS_UNITS.REEBS_CORE,
    key: COMMERCIAL_CONFIG_KEYS.SERVICE_DEPOSIT_BPS,
    valueType: COMMERCIAL_VALUE_TYPES.BASIS_POINTS,
    unit: "basis_points",
    min: 0,
    max: 10000,
  },
  {
    businessUnit: COMMERCIAL_BUSINESS_UNITS.REEBS_CORE,
    key: COMMERCIAL_CONFIG_KEYS.SERVICE_DEPOSIT_DUE_DAYS,
    valueType: COMMERCIAL_VALUE_TYPES.INTEGER,
    unit: "days",
    min: 0,
    max: 365,
  },
  {
    businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER,
    key: COMMERCIAL_CONFIG_KEYS.WATER_DISCOUNT_LIMIT_BPS,
    valueType: COMMERCIAL_VALUE_TYPES.BASIS_POINTS,
    unit: "basis_points",
    min: 0,
    // 9,999 preserves the existing rule that a Water discount must be below 100%.
    max: 9999,
  },
  {
    businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER,
    key: COMMERCIAL_CONFIG_KEYS.WATER_CREDIT_TERMS_DAYS,
    valueType: COMMERCIAL_VALUE_TYPES.INTEGER,
    unit: "days",
    min: 0,
    max: 365,
  },
  {
    businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER,
    key: COMMERCIAL_CONFIG_KEYS.WATER_MOMO_ENABLED,
    valueType: COMMERCIAL_VALUE_TYPES.BOOLEAN,
    unit: "flag",
  },
  {
    businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER,
    key: COMMERCIAL_CONFIG_KEYS.WATER_PAY_LATER_ENABLED,
    valueType: COMMERCIAL_VALUE_TYPES.BOOLEAN,
    unit: "flag",
  },
];

const definitionId = (businessUnit, key) => `${businessUnit}:${key}`;

export const COMMERCIAL_CONFIG_DEFINITIONS = Object.freeze(
  Object.fromEntries(
    definitionList.map((definition) => [
      definitionId(definition.businessUnit, definition.key),
      Object.freeze({ ...definition }),
    ])
  )
);

const BUSINESS_UNIT_VALUES = new Set(Object.values(COMMERCIAL_BUSINESS_UNITS));
const VALUE_TYPE_VALUES = new Set(Object.values(COMMERCIAL_VALUE_TYPES));
const MAX_DESCRIPTION_LENGTH = 500;

export class CommercialConfigurationError extends Error {
  constructor(message, { code = "COMMERCIAL_CONFIGURATION_ERROR", statusCode = 400 } = {}) {
    super(message);
    this.name = "CommercialConfigurationError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

const configurationError = (message, code, statusCode = 400) =>
  new CommercialConfigurationError(message, { code, statusCode });

const normalizeString = (value) => String(value ?? "").trim();

const normalizeDescription = (value) => {
  const description = normalizeString(value).replace(/\s+/g, " ");
  return description ? description.slice(0, MAX_DESCRIPTION_LENGTH) : null;
};

const parsePositiveOrganizationId = (value) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw configurationError(
      "A valid organization is required for commercial configuration.",
      "INVALID_COMMERCIAL_ORGANIZATION"
    );
  }
  return parsed;
};

export const normalizeCommercialBusinessUnit = (value) => {
  const normalized = normalizeString(value).toUpperCase();
  if (!BUSINESS_UNIT_VALUES.has(normalized)) {
    throw configurationError(
      "Business unit must be REEBS_CORE, WATER, or SHARED.",
      "INVALID_COMMERCIAL_BUSINESS_UNIT"
    );
  }
  return normalized;
};

const parseExactInteger = (value) => {
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== "string" || !/^-?\d+$/.test(value.trim())) return null;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) ? parsed : null;
};

const parseBoolean = (value) => {
  if (typeof value === "boolean") return value;
  const normalized = normalizeString(value).toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  return null;
};

const parseTypedValue = (value, definition) => {
  if (definition.valueType === COMMERCIAL_VALUE_TYPES.BOOLEAN) {
    const parsed = parseBoolean(value);
    return parsed === null ? null : parsed;
  }

  if (definition.valueType === COMMERCIAL_VALUE_TYPES.STRING) {
    const parsed = normalizeString(value);
    return parsed ? parsed.slice(0, 500) : null;
  }

  return parseExactInteger(value);
};

const toStoredValue = (value, valueType) => {
  if (valueType === COMMERCIAL_VALUE_TYPES.BOOLEAN) return value ? "true" : "false";
  return String(value);
};

export const getCommercialConfigDefinition = (businessUnit, key) => {
  const normalizedBusinessUnit = normalizeCommercialBusinessUnit(businessUnit);
  const normalizedKey = normalizeString(key).toLowerCase();
  const definition = COMMERCIAL_CONFIG_DEFINITIONS[
    definitionId(normalizedBusinessUnit, normalizedKey)
  ];
  if (!definition) {
    throw configurationError(
      `Unsupported commercial configuration key for ${normalizedBusinessUnit}.`,
      "UNKNOWN_COMMERCIAL_CONFIGURATION"
    );
  }
  return definition;
};

export const normalizeCommercialConfigValue = (
  { businessUnit, key, value, valueType } = {},
  { persisted = false } = {}
) => {
  const fail = (message) => {
    throw configurationError(
      message,
      persisted ? "CORRUPT_COMMERCIAL_CONFIGURATION" : "INVALID_COMMERCIAL_CONFIGURATION",
      persisted ? 503 : 400
    );
  };

  let definition;
  try {
    definition = getCommercialConfigDefinition(businessUnit, key);
  } catch (error) {
    if (!persisted) throw error;
    fail("Stored commercial configuration uses an unsupported business unit or key.");
  }

  const suppliedType = normalizeString(valueType).toUpperCase();
  if (suppliedType && !VALUE_TYPE_VALUES.has(suppliedType)) {
    fail("Commercial configuration has an unsupported value type.");
  }
  if (suppliedType && suppliedType !== definition.valueType) {
    fail(`Commercial configuration ${definition.key} must use ${definition.valueType}.`);
  }

  const parsedValue = parseTypedValue(value, definition);
  if (parsedValue === null) {
    fail(`Commercial configuration ${definition.key} has an invalid value.`);
  }
  if (typeof parsedValue === "number") {
    if (Number.isFinite(definition.min) && parsedValue < definition.min) {
      fail(`Commercial configuration ${definition.key} must be at least ${definition.min}.`);
    }
    if (Number.isFinite(definition.max) && parsedValue > definition.max) {
      fail(`Commercial configuration ${definition.key} must be no more than ${definition.max}.`);
    }
  }

  return {
    ...definition,
    value: parsedValue,
    storedValue: toStoredValue(parsedValue, definition.valueType),
  };
};

const parseDate = (value, field, { required = true } = {}) => {
  if ((value === undefined || value === null || value === "") && !required) return null;
  const parsed = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw configurationError(`${field} must be a valid date.`, "INVALID_EFFECTIVE_DATE");
  }
  return parsed;
};

export const normalizeEffectiveWindow = (
  { effectiveFrom, effectiveTo } = {},
  { now = new Date(), allowPast = false } = {}
) => {
  const referenceNow = parseDate(now, "now");
  const from = effectiveFrom ? parseDate(effectiveFrom, "effectiveFrom") : referenceNow;
  const to = parseDate(effectiveTo, "effectiveTo", { required: false });

  if (!allowPast && from.getTime() < referenceNow.getTime() - 1000) {
    throw configurationError(
      "effectiveFrom must be current or future; historical records are immutable.",
      "PAST_EFFECTIVE_DATE"
    );
  }
  if (to && to.getTime() <= from.getTime()) {
    throw configurationError(
      "effectiveTo must be later than effectiveFrom.",
      "INVALID_EFFECTIVE_WINDOW"
    );
  }

  return { effectiveFrom: from, effectiveTo: to };
};

// Water price history is editable policy, not a rewrite of sale snapshots.
// Keep the generic commercial-rule date restriction unchanged.
export const normalizeWaterPriceWindow = (payload = {}, { now = new Date(), rows = [] } = {}) => {
  for (const field of ["effectiveFrom", "effectiveTo"]) {
    const value = payload[field];
    if (value === undefined || value === null || value === "" || value instanceof Date) continue;
    const calendarDate = String(value).match(/^(\d{4}-\d{2}-\d{2})(?:T|$)/)?.[1];
    const parsed = calendarDate && new Date(`${calendarDate}T00:00:00.000Z`);
    if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== calendarDate) {
      throw configurationError(`${field} must be a valid ISO date.`, "INVALID_EFFECTIVE_DATE");
    }
  }
  const window = normalizeEffectiveWindow(payload, { now, allowPast: true });
  const nextStart = rows
    .filter((row) => row.active !== false)
    .map((row) => parseDate(row.effectiveFrom, "effectiveFrom"))
    .filter((date) => date > window.effectiveFrom)
    .sort((a, b) => a - b)[0];
  if (nextStart && window.effectiveTo && window.effectiveTo > nextStart) {
    throw configurationError(
      `This period crosses an existing Water price schedule. End it on or before ${nextStart.toISOString()}.`,
      "WATER_PRICE_SCHEDULE_CONFLICT",
      409
    );
  }
  // An omitted end means until the next schedule, not replacement of all later prices.
  if (nextStart && !window.effectiveTo) window.effectiveTo = nextStart;
  return window;
};

export const classifyWaterPriceSchedule = (effectiveFrom, now = new Date()) => {
  const from = parseDate(effectiveFrom, "effectiveFrom");
  const reference = parseDate(now, "now");
  if (from.toISOString().slice(0, 10) < reference.toISOString().slice(0, 10)) return "historical";
  return from > reference ? "future" : "current";
};

const parseStoredEffectiveWindow = (row) => {
  try {
    if (!row?.effectiveFrom) throw new TypeError("effectiveFrom is required");
    return normalizeEffectiveWindow(row, { allowPast: true });
  } catch {
    throw configurationError(
      "Stored commercial configuration has an invalid effective period.",
      "CORRUPT_COMMERCIAL_CONFIGURATION",
      503
    );
  }
};

const toIsoOrNull = (value) => (value ? new Date(value).toISOString() : null);

export const serializeCommercialConfiguration = (row = {}) => {
  const normalized = normalizeCommercialConfigValue(row, { persisted: true });
  const window = parseStoredEffectiveWindow(row);
  return {
    id: Number(row.id),
    organizationId: Number(row.organizationId),
    businessUnit: normalized.businessUnit,
    key: normalized.key,
    value: normalized.value,
    valueType: normalized.valueType,
    unit: normalized.unit,
    effectiveFrom: window.effectiveFrom.toISOString(),
    effectiveTo: toIsoOrNull(window.effectiveTo),
    active: row.active !== false,
    description: normalizeDescription(row.description),
    createdByUserId: row.createdByUserId ? Number(row.createdByUserId) : null,
    updatedByUserId: row.updatedByUserId ? Number(row.updatedByUserId) : null,
    createdAt: toIsoOrNull(row.createdAt),
    updatedAt: toIsoOrNull(row.updatedAt),
  };
};

export const isEffectiveAt = (row = {}, at = new Date()) => {
  if (row.active === false) return false;
  const instant = parseDate(at, "asOf").getTime();
  const { effectiveFrom, effectiveTo } = parseStoredEffectiveWindow(row);
  return effectiveFrom.getTime() <= instant
    && (!effectiveTo || effectiveTo.getTime() > instant);
};

const integrityError = (message, code) =>
  configurationError(message, code, 503);

export const selectSingleEffectiveRecord = (
  rows = [],
  { at = new Date(), missingMessage = "Required commercial configuration is missing." } = {}
) => {
  const effectiveRows = rows.filter((row) => isEffectiveAt(row, at));
  if (effectiveRows.length === 0) {
    throw integrityError(missingMessage, "MISSING_COMMERCIAL_CONFIGURATION");
  }
  if (effectiveRows.length > 1) {
    throw integrityError(
      "Overlapping commercial configuration records require administrator reconciliation.",
      "AMBIGUOUS_COMMERCIAL_CONFIGURATION"
    );
  }
  return effectiveRows[0];
};

export const buildEffectiveDatedOverlapPlan = (
  rows = [],
  { effectiveFrom, effectiveTo } = {}
) => {
  const nextWindow = normalizeEffectiveWindow(
    { effectiveFrom, effectiveTo },
    { allowPast: true }
  );
  const nextStart = nextWindow.effectiveFrom.getTime();
  const nextEnd = nextWindow.effectiveTo?.getTime() ?? Number.POSITIVE_INFINITY;
  const actions = [];

  for (const row of rows) {
    if (row.active === false) continue;
    const existingWindow = parseStoredEffectiveWindow(row);
    const existingStart = existingWindow.effectiveFrom.getTime();
    const existingEnd = existingWindow.effectiveTo?.getTime() ?? Number.POSITIVE_INFINITY;
    const overlaps = existingStart < nextEnd && nextStart < existingEnd;
    if (!overlaps) continue;

    const hasTail = Number.isFinite(nextEnd) && existingEnd > nextEnd;
    if (existingStart < nextStart) {
      actions.push({
        id: Number(row.id),
        operation: hasTail ? "close_and_clone_tail" : "close",
        effectiveTo: nextWindow.effectiveFrom.toISOString(),
        tailEffectiveFrom: hasTail ? nextWindow.effectiveTo.toISOString() : null,
        tailEffectiveTo: hasTail ? toIsoOrNull(existingWindow.effectiveTo) : null,
        source: row,
      });
    } else {
      actions.push({
        id: Number(row.id),
        operation: hasTail ? "deactivate_and_clone_tail" : "deactivate",
        effectiveTo: null,
        tailEffectiveFrom: hasTail ? nextWindow.effectiveTo.toISOString() : null,
        tailEffectiveTo: hasTail ? toIsoOrNull(existingWindow.effectiveTo) : null,
        source: row,
      });
    }
  }

  return actions;
};

const requireClient = (client) => {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("A database client is required.");
  }
  return client;
};

const parseAsOf = (value) => parseDate(value || new Date(), "asOf");

export const resolveCommercialConfiguration = async (
  client,
  { organizationId, businessUnit, key, at = new Date() } = {}
) => {
  requireClient(client);
  const scopedOrganizationId = parsePositiveOrganizationId(organizationId);
  const definition = getCommercialConfigDefinition(businessUnit, key);
  const asOf = parseAsOf(at);
  const result = await client.query(
    `SELECT id, "organizationId", "businessUnit", "key", value, "valueType",
            "effectiveFrom", "effectiveTo", active, description,
            "createdByUserId", "updatedByUserId", "createdAt", "updatedAt"
     FROM "commercialConfiguration"
     WHERE "organizationId" = $1
       AND "businessUnit" = $2
       AND "key" = $3
       AND active = true
       AND "effectiveFrom" <= $4
       AND ("effectiveTo" IS NULL OR "effectiveTo" > $4)
     ORDER BY "effectiveFrom" DESC, id DESC
     LIMIT 2`,
    [scopedOrganizationId, definition.businessUnit, definition.key, asOf.toISOString()]
  );
  const selected = selectSingleEffectiveRecord(result.rows || [], {
    at: asOf,
    missingMessage: `Required commercial configuration ${definition.key} is missing.`,
  });
  return serializeCommercialConfiguration(selected);
};

export const resolveCommercialValue = async (client, options = {}) =>
  (await resolveCommercialConfiguration(client, options)).value;

const cloneCommercialRuleTail = async (client, source, effectiveFrom, effectiveTo, actorId) => {
  await client.query(
    `INSERT INTO "commercialConfiguration" (
       "organizationId", "businessUnit", "key", value, "valueType",
       "effectiveFrom", "effectiveTo", active, description,
       "createdByUserId", "updatedByUserId", "createdAt", "updatedAt"
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, $9, $9, NOW(), NOW())`,
    [
      source.organizationId,
      source.businessUnit,
      source.key,
      source.value,
      source.valueType,
      effectiveFrom,
      effectiveTo,
      source.description || null,
      actorId,
    ]
  );
};

const applyCommercialRulePlan = async (client, plan, actorId) => {
  for (const action of plan) {
    if (action.operation === "close" || action.operation === "close_and_clone_tail") {
      await client.query(
        `UPDATE "commercialConfiguration"
         SET "effectiveTo" = $2, "updatedByUserId" = $3, "updatedAt" = NOW()
         WHERE id = $1`,
        [action.id, action.effectiveTo, actorId]
      );
    } else {
      await client.query(
        `UPDATE "commercialConfiguration"
         SET active = false, "updatedByUserId" = $2, "updatedAt" = NOW()
         WHERE id = $1`,
        [action.id, actorId]
      );
    }
    if (action.tailEffectiveFrom) {
      await cloneCommercialRuleTail(
        client,
        action.source,
        action.tailEffectiveFrom,
        action.tailEffectiveTo,
        actorId
      );
    }
  }
};

// Schedules a value from effectiveFrom (now when omitted, never in the past):
// overlapping rows are closed or split, never rewritten, so history stays as it
// was. Shared by the Portal commercial settings and Water Settings.
export const scheduleCommercialRule = async (
  client,
  { organizationId, actorId, payload, now }
) => {
  const normalized = normalizeCommercialConfigValue(payload);
  const window = normalizeEffectiveWindow(payload, { now });
  const lockKey = buildCommercialRuleLockKey(
    organizationId,
    normalized.businessUnit,
    normalized.key
  );
  await lockCommercialConfigurationKeys(client, [lockKey]);
  const existingResult = await client.query(
    `SELECT id, "organizationId", "businessUnit", "key", value, "valueType",
            "effectiveFrom", "effectiveTo", active, description,
            "createdByUserId", "updatedByUserId", "createdAt", "updatedAt"
     FROM "commercialConfiguration"
     WHERE "organizationId" = $1
       AND "businessUnit" = $2
       AND "key" = $3
       AND active = true
     ORDER BY "effectiveFrom", id
     FOR UPDATE`,
    [organizationId, normalized.businessUnit, normalized.key]
  );
  const existingRows = existingResult.rows || [];
  existingRows.forEach(serializeCommercialConfiguration);
  const plan = buildEffectiveDatedOverlapPlan(existingRows, window);
  await applyCommercialRulePlan(client, plan, actorId);
  const inserted = await client.query(
    `INSERT INTO "commercialConfiguration" (
       "organizationId", "businessUnit", "key", value, "valueType",
       "effectiveFrom", "effectiveTo", active, description,
       "createdByUserId", "updatedByUserId", "createdAt", "updatedAt"
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, $9, $9, NOW(), NOW())
     RETURNING id, "organizationId", "businessUnit", "key", value, "valueType",
               "effectiveFrom", "effectiveTo", active, description,
               "createdByUserId", "updatedByUserId", "createdAt", "updatedAt"`,
    [
      organizationId,
      normalized.businessUnit,
      normalized.key,
      normalized.storedValue,
      normalized.valueType,
      window.effectiveFrom.toISOString(),
      window.effectiveTo?.toISOString() || null,
      String(payload.description || "").trim().slice(0, 500) || null,
      actorId,
    ]
  );
  return {
    record: serializeCommercialConfiguration(inserted.rows[0]),
    plan,
    previousRecords: existingRows.filter((row) => plan.some((action) => action.id === Number(row.id))),
  };
};
