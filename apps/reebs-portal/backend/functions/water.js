import { createDatabaseClient } from "./_shared/databaseClient.js";
import {
  getProductVendorIdsMap,
} from "./_shared/productVendors.js";
import { hasPermission, requireInternalUser, respond } from "./_shared/internalApi.js";
import { applyWindowRateLimit } from "./_shared/requestRateLimit.js";
import {
  COMMERCIAL_BUSINESS_UNITS,
  COMMERCIAL_CONFIG_KEYS,
  buildCommercialRuleLockKey,
  lockCommercialConfigurationKeys,
  resolveCommercialValue,
} from "./_shared/commercialConfig.js";
import {
  getEventHeader,
  getEventIpAddress,
  writeAuditLog,
} from "./_shared/auditLog.js";
import { withWaterBusinessContext } from "@faako/api-contracts/reebs";
import { buildWaterSummary } from "@faako/water-domain/waterReporting";
export { buildWaterSummary } from "@faako/water-domain/waterReporting";
import { normalizeWaterPaymentMethod as normalizePaymentMethod, resolveWaterDueDate } from "@faako/water-domain";
import { WATER_PAYMENT_METHODS, isWaterPaymentMethodEnabled } from "@faako/water-domain/waterSettings";
import { loadWaterSettings, updateWaterSettings, withWaterProductNames } from "../modules/water/settings.js";
import { buildWaterReport, getWaterReport, toWaterReportCsv } from "@faako/water-domain/waterReports";
import { loadWaterCorrectionHistory, loadWaterCustomerPhones, parseWaterReportPeriod } from "../modules/water/reports.js";
import { loadWaterActivity, parseWaterActivityQuery } from "../modules/water/activity.js";
import { loadWaterCollections, projectWaterSales } from "../modules/water/reporting.js";
import {
  buildWaterPricingPermissions,
  normalizeWaterPricing,
  resolveWaterUnitPrice,
} from "./_shared/waterPricing.js";
import { canWriteWaterAction, presentWaterDashboard } from "../modules/water/dashboardAccess.js";
import { createWaterCustomer } from "../modules/water/customerCreation.js";
import { getWaterActionError } from "../modules/water/actionErrors.js";
import { assertWaterRevision } from "../modules/water/revisions.js";
import { runWaterCommand, runWaterTransaction } from "../modules/water/commands.js";
import { recordManualWaterPayment } from "../modules/payments/manualPaymentService.js";
import { applyWaterCustomerCredit, loadWaterCreditNeedingReview, loadWaterCustomerCredit } from "../modules/water/customerCredit.js";
import { correctManualWaterPayment, reallocateWaterPayment, reconcileLegacyWaterPayment } from "../modules/water/paymentCorrections.js";
import { mergeWaterDashboards } from "@faako/water-domain/waterProductsView";
import { assertWaterCommercialEdit, loadWaterAppliedCollections, projectWaterSettlement, waterSettlementError } from "../modules/water/settlement.js";
import { deriveWaterSettlement } from "../../shared/waterSettlement.js";
import { createLogger } from "./_shared/logger.js";
import {
  DEFAULT_WATER_PRODUCT_KEY,
  getWaterProduct,
  WATER_PRODUCTS,
} from "@faako/water-domain/waterProducts";

const WATER_METHODS = "GET,POST,OPTIONS";
const logger = createLogger("water");
const WATER_ALLOWED_ROLES = ["owner", "admin", "manager", "water"];
const PRODUCT_NAME = "15pk Gwater";
const PRODUCT_KEY = DEFAULT_WATER_PRODUCT_KEY;
const PRODUCT_NAME_ALIASES = [PRODUCT_NAME, PRODUCT_KEY.replace(/-/g, " "), "15 pk Gwater"];
const MAX_WATER_BODY_BYTES = 16 * 1024;
const MAX_WATER_QUANTITY = 100000;
const MAX_WATER_AMOUNT_CENTS = 100000000;
const MAX_ACTION_LENGTH = 40;
const MAX_NAME_LENGTH = 160;
const MAX_REFERENCE_LENGTH = 120;
const MAX_REASON_LENGTH = 120;
const MAX_CATEGORY_LENGTH = 80;
const MAX_DESCRIPTION_LENGTH = 240;
const MAX_NOTES_LENGTH = 500;
const MAX_VENDOR_NAME_LENGTH = 160;
const WATER_READ_RATE_LIMIT = {
  limit: 180,
  windowMs: 60_000,
};
const WATER_WRITE_RATE_LIMIT = {
  limit: 45,
  windowMs: 60_000,
};
const WATER_ACTIONS = new Set([
  "apply_customer_credit",
  "record_collection",
  "correct_collection",
  "reallocate_payment",
  "reconcile_legacy_payment",
  "create_customer",
  "restock",
  "update_restock",
  "delete_restock",
  "sale",
  "create_order",
  "update_sale",
  "delete_sale",
  "expense",
  "update_expense",
  "delete_expense",
  "adjustment",
  "update_adjustment",
  "delete_adjustment",
  "update_product_pricing",
  "update_water_settings",
]);

// Water tables and columns are owned by Prisma migrations (applied before the
// API starts). Requests must never run DDL: an ALTER on the shared "product"
// table takes an ACCESS EXCLUSIVE lock that briefly blocks Portal inventory.

const stripControlCharacters = (value) =>
  Array.from(String(value || ""))
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("");

const cleanText = (value, maxLength = MAX_NOTES_LENGTH) => {
  if (typeof value !== "string") return "";
  return stripControlCharacters(value)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, Math.max(0, Number(maxLength) || 0))
    .trim();
};

export const normalizeWaterAction = (value) => {
  const cleaned = cleanText(value, MAX_ACTION_LENGTH).toLowerCase();
  if (!cleaned) return "";

  const normalized = cleaned.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const aliases = {
    update_retail_price: "update_product_pricing",
    retail_price: "update_product_pricing",
    set_retail_price: "update_product_pricing",
    update_product_price: "update_product_pricing",
    update_price: "update_product_pricing",
    product_pricing: "update_product_pricing",
  };

  if (WATER_ACTIONS.has(normalized)) return normalized;
  return aliases[normalized] || "";
};

const normalizeComparableText = (value) =>
  cleanText(value)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const parsePositiveInteger = (value, max = MAX_WATER_QUANTITY) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= max ? parsed : null;
};

const parseSignedInteger = (value, max = MAX_WATER_QUANTITY) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed !== 0 && Math.abs(parsed) <= max ? parsed : null;
};

const parseMoney = (value, maxCents = MAX_WATER_AMOUNT_CENTS) => {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    const cents = Math.round(value * 100);
    return cents > 0 && cents <= maxCents ? cents : null;
  }
  if (typeof value !== "string") return null;
  const normalized = value.replace(/,/g, "").trim();
  if (!normalized) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  const cents = Math.round(parsed * 100);
  return cents > 0 && cents <= maxCents ? cents : null;
};

export const parseWaterPriceCents = (value, maxCents = MAX_WATER_AMOUNT_CENTS) => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const normalized = String(value).trim();
  const match = normalized.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= maxCents ? cents : null;
};

export const resolveWaterPriceDecision = ({
  standardPriceCents,
  submittedPriceCents = null,
  hasSubmittedPrice = false,
  canOverride = false,
} = {}) => {
  const standardPrice = Math.round(Number(standardPriceCents));
  if (
    standardPriceCents === null
    || standardPriceCents === undefined
    || !Number.isFinite(standardPrice)
    || standardPrice < 0
  ) {
    return { error: "Required Water pricing is unavailable.", statusCode: 503 };
  }
  if (!hasSubmittedPrice) {
    return {
      unitPrice: standardPrice,
      standardUnitPrice: standardPrice,
      isOverride: false,
      overrideReason: null,
    };
  }

  const submittedPrice = Math.round(Number(submittedPriceCents));
  if (!Number.isFinite(submittedPrice) || submittedPrice < 0) {
    return { error: "Sale price must be zero or more.", statusCode: 400 };
  }
  if (submittedPrice === standardPrice) {
    return {
      unitPrice: standardPrice,
      standardUnitPrice: standardPrice,
      isOverride: false,
      overrideReason: null,
    };
  }
  if (!canOverride) {
    return {
      error: "Water price overrides require Water pricing management permission.",
      statusCode: 403,
    };
  }

  return {
    unitPrice: submittedPrice,
    standardUnitPrice: standardPrice,
    isOverride: true,
    overrideReason: null,
  };
};

export const resolveWaterRestockUnitCost = (payload = {}, fallbackUnitCost = null) => {
  if (Object.prototype.hasOwnProperty.call(payload, "unitCost")) {
    return parseMoney(payload.unitCost);
  }
  const parsedFallback = Math.round(Number(fallbackUnitCost));
  return Number.isFinite(parsedFallback) && parsedFallback > 0
    ? parsedFallback
    : null;
};

export const didWaterSalePricingBasisChange = (existingSale = {}, nextSale = {}) => {
  return Number(existingSale.quantity) !== Number(nextSale.quantity)
    || normalizeChannel(existingSale.saleChannel) !== normalizeChannel(nextSale.saleChannel);
};

const parseDate = (value) => {
  if (!value) return new Date().toISOString();
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
};

export const resolveRecordedWaterSaleDate = (requestedDate, recordedDate) => {
  const recorded = parseDate(recordedDate);
  // The editor exposes a calendar date, not a time. An unchanged day must not
  // erase the recorded timestamp and accidentally trigger historical repricing.
  if (typeof requestedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)
    && recorded?.slice(0, 10) === requestedDate) return recorded;
  return parseDate(requestedDate || recordedDate);
};

export const resolveWaterCommercialTimestamp = (saleDate, now = new Date()) => {
  const parsedSaleDate = new Date(saleDate);
  const parsedNow = new Date(now);
  if (!Number.isFinite(parsedSaleDate.getTime()) || !Number.isFinite(parsedNow.getTime())) {
    return saleDate;
  }
  const saleIso = parsedSaleDate.toISOString();
  const nowIso = parsedNow.toISOString();
  const isDateOnlyMidnight = saleIso.endsWith("T00:00:00.000Z");
  return isDateOnlyMidnight && saleIso.slice(0, 10) === nowIso.slice(0, 10)
    ? nowIso
    : saleIso;
};

const toAmount = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalizeChannel = (value) => {
  const normalized = cleanText(value).toLowerCase();
  return normalized === "company" ? "company" : "retail";
};

const normalizePaymentStatus = (value, paymentMethod = "cash") => {
  const normalized = cleanText(value).toLowerCase();
  if (
    normalized === "paid" ||
    normalized === "success" ||
    normalized === "successful" ||
    normalized === "completed" ||
    normalized === "confirmed"
  ) {
    return "paid";
  }
  if (normalized === "partially_paid") return "partially_paid";
  if (normalized === "pending" || normalized === "processing" || normalized === "awaiting") {
    return "pending";
  }
  if (
    normalized === "unpaid" ||
    normalized === "credit" ||
    normalized === "due" ||
    normalized === "failed" ||
    normalized === "cancelled" ||
    normalized === "canceled"
  ) {
    return "unpaid";
  }

  const method = normalizePaymentMethod(paymentMethod);
  if (method === "credit") return "unpaid";
  if (method === "momo") return "pending";
  return "paid";
};

const normalizeDiscountType = (value) => {
  const normalized = cleanText(value).toLowerCase();
  if (normalized === "amount") return "amount";
  if (normalized === "percent" || normalized === "percentage") return "percent";
  return "none";
};

const parsePercentValue = (value) => {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value * 100);
  }
  if (typeof value !== "string") return null;
  const normalized = value.replace(/,/g, "").trim();
  if (!normalized) return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.round(parsed * 100);
};

export const resolveSaleDiscount = (
  discountType,
  rawValue,
  subtotalAmount,
  maximumDiscountBps = null
) => {
  if (subtotalAmount <= 0 || discountType === "none") {
    return {
      discountType: "none",
      discountValue: 0,
      discountAmount: 0,
    };
  }

  if (discountType === "amount") {
    const discountValue = parseMoney(rawValue);
    if (!discountValue) {
      return { error: "Discount amount must be greater than zero." };
    }
    if (discountValue >= subtotalAmount) {
      return { error: "Discount amount must be less than the sale total." };
    }
    if (
      Number.isInteger(maximumDiscountBps)
      && discountValue * 10000 > subtotalAmount * maximumDiscountBps
    ) {
      return { error: "Discount exceeds the configured Water discount limit." };
    }
    return {
      discountType,
      discountValue,
      discountAmount: discountValue,
    };
  }

  const discountValue = parsePercentValue(rawValue);
  if (!discountValue) {
    return { error: "Discount percent must be greater than zero." };
  }
  if (discountValue >= 10000) {
    return { error: "Discount percent must be less than 100%." };
  }
  if (Number.isInteger(maximumDiscountBps) && discountValue > maximumDiscountBps) {
    return { error: "Discount exceeds the configured Water discount limit." };
  }

  const discountAmount = Math.round((subtotalAmount * discountValue) / 10000);
  if (discountAmount <= 0 || discountAmount >= subtotalAmount) {
    return { error: "Discount percent must leave a positive sale total." };
  }

  return {
    discountType,
    discountValue,
    discountAmount,
  };
};

const buildPaymentReference = (organizationId, saleId) => `WATER-${organizationId}-${saleId}`;

const getHeaderValue = (event, key) => {
  const headers = event?.headers;
  if (!headers || typeof headers !== "object") return "";
  return String(headers[key] || headers[key.toLowerCase()] || headers[key.toUpperCase()] || "").trim();
};

const getRequesterIp = (event) => {
  const forwarded = String(
    getHeaderValue(event, "x-forwarded-for")
      || getHeaderValue(event, "client-ip")
      || getHeaderValue(event, "x-nf-client-connection-ip")
      || ""
  )
    .split(",")[0]
    .trim();
  return forwarded ? forwarded.slice(0, 64) : null;
};

const buildUserRateLimitIdentifier = (organizationId, authUser) => {
  const safeOrganizationId =
    Number.isInteger(Number(organizationId)) && Number(organizationId) > 0
      ? Number(organizationId)
      : "unknown";
  const safeUserId =
    Number.isInteger(Number(authUser?.id)) && Number(authUser?.id) > 0
      ? Number(authUser.id)
      : "anonymous";
  const safeRole = cleanText(authUser?.role, 32).toLowerCase() || "unknown";
  return `org:${safeOrganizationId}|user:${safeUserId}|role:${safeRole}`;
};

const buildIpRateLimitIdentifier = (event, organizationId) => {
  const safeOrganizationId =
    Number.isInteger(Number(organizationId)) && Number(organizationId) > 0
      ? Number(organizationId)
      : "unknown";
  const ipAddress = getRequesterIp(event) || "unknown";
  return `org:${safeOrganizationId}|ip:${ipAddress}`;
};

const enforceWaterRateLimit = async (
  client,
  event,
  { organizationId, authUser, method = "GET", action = "" } = {}
) => {
  const normalizedMethod = String(method || "GET").toUpperCase();
  const safeAction = cleanText(action, MAX_ACTION_LENGTH).toLowerCase() || "default";
  const scope = normalizedMethod === "GET" ? "water:read" : `water:write:${safeAction}`;
  const limitConfig = normalizedMethod === "GET" ? WATER_READ_RATE_LIMIT : WATER_WRITE_RATE_LIMIT;
  const [userLimit, ipLimit] = await Promise.all([
    applyWindowRateLimit(client, {
      scope,
      identifier: buildUserRateLimitIdentifier(organizationId, authUser),
      ...limitConfig,
    }),
    applyWindowRateLimit(client, {
      scope,
      identifier: buildIpRateLimitIdentifier(event, organizationId),
      ...limitConfig,
    }),
  ]);

  if (!userLimit.allowed) return userLimit;
  if (!ipLimit.allowed) return ipLimit;

  return {
    ...userLimit,
    remaining: Math.min(userLimit.remaining, ipLimit.remaining),
    retryAfterSeconds: Math.max(userLimit.retryAfterSeconds, ipLimit.retryAfterSeconds),
    resetAt: new Date(
      Math.max(Date.parse(userLimit.resetAt) || 0, Date.parse(ipLimit.resetAt) || 0)
    ).toISOString(),
  };
};




const loadCurrentWaterProductConfig = async (
  client,
  organizationId,
  productKey = PRODUCT_KEY,
  { forUpdate = false } = {}
) => {
  const result = await client.query(
    `SELECT id, "inventoryProductId", "retailPrice", "companyPrice",
            "bulkPrice", "bulkThreshold"
     FROM "waterProductConfig"
     WHERE "organizationId" = $1 AND "productKey" = $2
     ${forUpdate ? "FOR UPDATE" : ""}`,
    [organizationId, productKey]
  );
  return result.rows?.[0] || null;
};

const WATER_PRICE_FIELDS = Object.freeze([
  { requestKey: "retailPrice", column: "retailPrice", priceType: "retail" },
  { requestKey: "companyPrice", column: "companyPrice", priceType: "company" },
  { requestKey: "bulkPrice", column: "bulkPrice", priceType: "bulk" },
]);

const parseCurrentWaterPrices = (payload = {}, { allowBlank = false } = {}) => {
  const prices = {};
  for (const field of WATER_PRICE_FIELDS) {
    if (!Object.hasOwn(payload, field.requestKey)) continue;
    const value = payload[field.requestKey];
    if (allowBlank && String(value ?? "").trim() === "") continue;
    const cents = parseWaterPriceCents(value);
    if (cents === null) {
      return { error: `${field.requestKey} must be a non-negative amount with up to two decimal places.` };
    }
    prices[field.column] = cents;
  }
  return { prices };
};

const updateCurrentWaterPrices = async (
  client,
  {
    organizationId,
    productKey,
    productName,
    prices,
    actorId,
    actorName,
    source,
  }
) => {
  await client.query(
    `INSERT INTO "waterProductConfig" ("organizationId", "productKey", "productName")
     VALUES ($1, $2, $3)
     ON CONFLICT ("organizationId", "productKey") DO NOTHING`,
    [organizationId, productKey, productName]
  );
  const config = await loadCurrentWaterProductConfig(client, organizationId, productKey, {
    forUpdate: true,
  });
  if (!config) throw new Error("Water product pricing configuration could not be loaded.");

  const changes = WATER_PRICE_FIELDS
    .filter(({ column }) => Object.hasOwn(prices, column))
    .filter(({ column }) => prices[column] !== (config[column] === null ? null : Number(config[column])))
    .map(({ column, priceType }) => ({
      column,
      priceType,
      previousPriceCents: config[column] === null ? null : Number(config[column]),
      newPriceCents: prices[column],
    }));
  if (!changes.length) return [];

  const assignments = changes.map(({ column }, index) => `"${column}" = $${index + 3}`);
  const values = [
    organizationId,
    productKey,
    ...changes.map(({ newPriceCents }) => newPriceCents),
    actorId,
    actorName,
  ];
  const actorIdParameter = changes.length + 3;
  const actorNameParameter = changes.length + 4;
  await client.query(
    `UPDATE "waterProductConfig"
     SET ${assignments.join(", ")},
         "updatedByUserId" = $${actorIdParameter},
         "updatedByName" = $${actorNameParameter},
         "updatedAt" = NOW()
     WHERE "organizationId" = $1 AND "productKey" = $2`,
    values
  );

  for (const change of changes) {
    await client.query(
      `INSERT INTO "waterPriceChange" (
         "organizationId", "productId", "productKey", "priceType",
         "previousPriceCents", "newPriceCents", "changedByUserId",
         "changedByName", source
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        organizationId,
        config.inventoryProductId || null,
        productKey,
        change.priceType,
        change.previousPriceCents,
        change.newPriceCents,
        actorId,
        actorName,
        source,
      ]
    );
  }
  await writeAuditLog(client, {
    organizationId, userId: actorId, actorLabel: actorName, action: "WATER_PRICES_UPDATED",
    targetType: "waterProductConfig", targetId: productKey, category: "finance", status: "ok",
    summary: "Water selling prices changed.",
    metadata: { businessUnit: "WATER", productKey, source,
      changes: changes.map(({ priceType, previousPriceCents, newPriceCents }) => ({ priceType, previousPriceCents, newPriceCents })) },
  });
  return changes;
};

export const loadWaterCommercialPricing = async (
  client,
  organizationId,
  productKey = PRODUCT_KEY
) => {
  const [config, discountLimitBps] = await Promise.all([
    loadCurrentWaterProductConfig(client, organizationId, productKey),
    resolveCommercialValue(client, {
      organizationId,
      businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER,
      key: COMMERCIAL_CONFIG_KEYS.WATER_DISCOUNT_LIMIT_BPS,
      at: new Date(),
    }),
  ]);
  const pricing = normalizeWaterPricing(config);
  const configured = [pricing.retailPrice, pricing.bulkPrice, pricing.companyPrice]
    .every((price) => price !== null);
  return {
    currency: "GHS",
    retailPrice: pricing.retailPrice,
    bulkPrice: pricing.bulkPrice,
    companyPrice: pricing.companyPrice,
    bulkThreshold: pricing.bulkThreshold,
    configurationErrorCode: configured ? null : "MISSING_WATER_PRICE",
    configurationError: configured ? null : "One or more current Water prices are not configured.",
    discountLimitBps,
  };
};

const loadWaterDashboardPricing = async (client, organizationId, productKey = PRODUCT_KEY) => {
  try {
    return await loadWaterCommercialPricing(client, organizationId, productKey);
  } catch (error) {
    if (Number(error?.statusCode) !== 503) throw error;
    return {
      currency: "GHS",
      retailPrice: null,
      bulkPrice: null,
      companyPrice: null,
      bulkThreshold: 10,
      discountLimitBps: null,
      configurationError: error.message,
      configurationErrorCode: error.code || "MISSING_WATER_PRICING",
    };
  }
};

const resolveCurrentWaterSalePrice = async (
  client,
  { organizationId, productKey = PRODUCT_KEY, saleChannel = "retail", quantity = 1, forUpdate = false }
) => {
  const config = await loadCurrentWaterProductConfig(client, organizationId, productKey, { forUpdate });
  const pricing = normalizeWaterPricing(config);
  const priceCents = resolveWaterUnitPrice({ pricing, quantity, saleChannel });
  if (priceCents === null) {
    const error = new Error(`A current ${saleChannel} Water price is not configured for ${productKey}.`);
    error.statusCode = 503;
    error.code = "MISSING_WATER_PRICE";
    throw error;
  }
  return {
    priceCents,
    priceType: saleChannel === "company"
      ? "company"
      : Number(quantity) >= pricing.bulkThreshold ? "bulk" : "retail",
  };
};

const resolveWaterUnitCostAtSale = async (
  client,
  organizationId,
  at,
  productKey = PRODUCT_KEY
) => {
  const result = await client.query(
    `SELECT "unitCost"
     FROM "waterRestock"
     WHERE "organizationId" = $1
       AND "productKey" = $2
       AND "archivedAt" IS NULL
       AND date <= $3
       AND "unitCost" > 0
     ORDER BY date DESC, "createdAt" DESC, id DESC
     LIMIT 1`,
    [organizationId, productKey, new Date(at).toISOString()]
  );
  const unitCost = Math.round(Number(result.rows?.[0]?.unitCost));
  if (!Number.isFinite(unitCost) || unitCost <= 0) {
    const error = new Error(
      "A valid Water restock cost is required before this sale can be recorded."
    );
    error.statusCode = 503;
    error.code = "MISSING_WATER_COST_BASIS";
    throw error;
  }
  return unitCost;
};

export const restateWaterSaleCostSnapshots = async (
  client,
  { organizationId, productKey = PRODUCT_KEY, userId = null, userName = null }
) => {
  const unresolvedResult = await client.query(
    `SELECT COUNT(*)::int AS count
     FROM "waterSale" AS sale
     WHERE sale."organizationId" = $1
       AND sale."productKey" = $2
       AND sale."archivedAt" IS NULL
       AND sale."unitCostAtSaleCents" > 0
       AND NOT EXISTS (
         SELECT 1
         FROM "waterRestock" AS restock
         WHERE restock."organizationId" = sale."organizationId"
           AND restock."productKey" = sale."productKey"
           AND restock."archivedAt" IS NULL
           AND restock.date <= sale.date
           AND restock."unitCost" > 0
       )`,
    [organizationId, productKey]
  );
  if (Number(unresolvedResult.rows?.[0]?.count) > 0) {
    const error = new Error(
      "This restock change would remove the recorded cost basis from an existing Water sale."
    );
    error.statusCode = 409;
    error.code = "WATER_COST_BASIS_REQUIRED";
    throw error;
  }

  const restatedSales = await client.query(
    `WITH resolved_cost AS (
       SELECT
         sale.id,
         (
           SELECT restock."unitCost"
           FROM "waterRestock" AS restock
           WHERE restock."organizationId" = sale."organizationId"
             AND restock."productKey" = sale."productKey"
             AND restock."archivedAt" IS NULL
           AND restock.date <= sale.date
             AND restock."unitCost" > 0
           ORDER BY restock.date DESC, restock."createdAt" DESC, restock.id DESC
           LIMIT 1
         ) AS "unitCost"
       FROM "waterSale" AS sale
       WHERE sale."organizationId" = $1
         AND sale."productKey" = $2
         AND sale."archivedAt" IS NULL
     )
     UPDATE "waterSale" AS sale
     SET "unitCostAtSaleCents" = resolved_cost."unitCost",
         "updatedAt" = NOW(),
         "updatedByUserId" = $3,
         "updatedByName" = $4
     FROM resolved_cost
     WHERE sale.id = resolved_cost.id
       AND resolved_cost."unitCost" > 0
       AND sale."unitCostAtSaleCents" IS DISTINCT FROM resolved_cost."unitCost"
     RETURNING sale.id`,
    [organizationId, productKey, userId, userName]
  );
  return restatedSales.rowCount || 0;
};

const lockWaterInventory = (client, organizationId, productKey = PRODUCT_KEY) => client.query(
  `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
  [`water-inventory:${organizationId}:${productKey}`]
);

const lockWaterSaleCommercialTerms = (
  client,
  { organizationId, includeDiscount = true }
) => {
  const lockKeys = includeDiscount
    ? [buildCommercialRuleLockKey(
      organizationId,
      COMMERCIAL_BUSINESS_UNITS.WATER,
      COMMERCIAL_CONFIG_KEYS.WATER_DISCOUNT_LIMIT_BPS
    )]
    : [];
  return lockCommercialConfigurationKeys(client, lockKeys);
};

// Orders link only to a customer chosen by id. New customers are created through
// `create_customer` (duplicate-checked, normalised and audited); the order form
// never creates customers by name or edits a customer's contact details.
const findOrderCustomer = async (client, organizationId, customerId) => {
  const result = await client.query(
    `SELECT id, name, "deletedAt"
     FROM "customer"
     WHERE id = $1 AND "organizationId" = $2
     LIMIT 1`,
    [customerId, organizationId]
  );
  return result.rows?.[0] || null;
};

const CUSTOMER_REQUIRED_ERROR = {
  error: "Choose or create the customer before saving the order.",
  code: "WATER_CUSTOMER_REQUIRED",
};
// Settings turn a method off for new orders only; existing orders keep theirs.
const paymentMethodDisabledError = (method) => ({
  error: `${WATER_PAYMENT_METHODS.find((option) => option.value === method)?.label || "This payment method"} is turned off in Water settings. Choose another payment method.`,
  code: "WATER_PAYMENT_METHOD_DISABLED",
});

const CUSTOMER_ARCHIVED_ERROR = {
  error: "This customer is archived. Choose an active customer for the order.",
  code: "WATER_CUSTOMER_ARCHIVED",
};

const selectRows = async (client, queryRef, columns, organizationId, extraWhere = "", productKey = PRODUCT_KEY) => {
  const result = await client.query(
    `SELECT ${columns.join(", ")}
     FROM ${queryRef}
     WHERE "organizationId" = $1
       AND "productKey" = $2
     ${extraWhere ? `AND ${extraWhere}` : ""}
     ORDER BY date DESC, id DESC`,
    [organizationId, productKey]
  );
  return result.rows || [];
};

const hasTable = async (client, tableName) => {
  const result = await client.query(`SELECT to_regclass($1) AS table_ref`, [tableName]);
  return Boolean(result.rows?.[0]?.table_ref);
};

const scoreWaterProductCandidate = (candidateName) => {
  const normalizedCandidate = normalizeComparableText(candidateName);
  if (!normalizedCandidate) return 0;
  // Legacy bottle vendor matching must never link the sachet pack by "water" alone.
  if (/sachet|\b30\b|30pk|30pcs/.test(normalizedCandidate)) return 0;

  let bestScore = normalizedCandidate.includes("gwater") ? 300 : normalizedCandidate.includes("water") ? 100 : 0;

  for (const alias of PRODUCT_NAME_ALIASES) {
    const normalizedAlias = normalizeComparableText(alias);
    if (!normalizedAlias) continue;

    if (normalizedCandidate === normalizedAlias) {
      bestScore = Math.max(bestScore, 1000 + normalizedAlias.length);
      continue;
    }

    if (
      normalizedCandidate.includes(normalizedAlias) ||
      normalizedAlias.includes(normalizedCandidate)
    ) {
      bestScore = Math.max(
        bestScore,
        700 + Math.min(normalizedCandidate.length, normalizedAlias.length)
      );
      continue;
    }

    const candidateTokens = normalizedCandidate.split(" ");
    const aliasTokens = normalizedAlias.split(" ");
    const aliasTokenSet = new Set(aliasTokens);
    const sharedTokens = candidateTokens.filter((token) => aliasTokenSet.has(token));
    if (sharedTokens.length >= 2) {
      bestScore = Math.max(bestScore, 400 + sharedTokens.length * 25);
    }
  }

  return bestScore;
};

const resolveLinkedWaterVendors = async (client, organizationId, productKey = PRODUCT_KEY) => {
  // Do not fuzzy-link the sachet pack to the legacy bottled-water inventory.
  if (productKey !== PRODUCT_KEY) return { inventoryProductId: null, linkedVendorIds: [] };
  const productTableExists = await hasTable(client, "product");
  if (!productTableExists) {
    return {
      inventoryProductId: null,
      linkedVendorIds: [],
    };
  }

  // Read only. The vendor-link table is created and backfilled by the Portal
  // vendors module, so treat a missing table as "no links" and fall back to the
  // product's own primary vendor.
  const productResult = await client.query(
    `SELECT id, name, "vendorId"
     FROM "product"
     WHERE "organizationId" = $1
       AND COALESCE("isDeleted", false) = false
       AND COALESCE("isArchived", false) = false
       AND LOWER(COALESCE(name, '')) LIKE '%water%'
     ORDER BY id ASC
     LIMIT 100`,
    [organizationId]
  );

  const candidates = Array.isArray(productResult.rows) ? productResult.rows : [];
  let matchedProduct = null;
  let matchedScore = 0;

  for (const candidate of candidates) {
    const score = scoreWaterProductCandidate(candidate?.name);
    if (score <= 0) continue;
    if (!matchedProduct || score > matchedScore) {
      matchedProduct = candidate;
      matchedScore = score;
    }
  }

  if (!matchedProduct) {
    return {
      inventoryProductId: null,
      linkedVendorIds: [],
    };
  }

  const vendorIdsByProduct = (await hasTable(client, "productVendorLink"))
    ? await getProductVendorIdsMap(client, {
      organizationId,
      productIds: [matchedProduct.id],
    })
    : new Map();
  const primaryVendorId = Number(matchedProduct.vendorId);
  const linkedVendorIds = [
    ...(Number.isInteger(primaryVendorId) && primaryVendorId > 0 ? [primaryVendorId] : []),
    ...(vendorIdsByProduct.get(Number(matchedProduct.id)) || []),
  ].filter((vendorId, index, list) => list.indexOf(vendorId) === index);

  return {
    inventoryProductId: Number(matchedProduct.id) || null,
    linkedVendorIds,
  };
};

const toDashboardPricing = (pricing) => ({
  currency: pricing?.currency || null,
  retailPrice: pricing?.retailPrice ?? null,
  bulkPrice: pricing?.bulkPrice ?? null,
  companyPrice: pricing?.companyPrice ?? null,
  bulkThreshold: pricing?.bulkThreshold ?? null,
  discountLimitBps: pricing?.discountLimitBps ?? null,
  configurationError: pricing?.configurationError || null,
  configurationErrorCode: pricing?.configurationErrorCode || null,
});

const buildDashboard = async (client, organizationId, options = {}) => {
  const product = getWaterProduct(options.productKey);
  const includeLinkedProduct = options.includeLinkedProduct !== false;
  const includePricing = options.includePricing !== false;
  const [
    restocks,
    saleRows,
    expenses,
    adjustments,
    linkedProduct,
    commercialPricing,
    collections,
    priceHistory,
  ] = await Promise.all([
    selectRows(
      client,
      `"waterRestock"`,
      [
        "id",
        "\"productKey\"",
        "\"productName\"",
        "quantity",
        "\"unitCost\"",
        "\"vendorId\"",
        "\"vendorName\"",
        "notes",
        "date",
        "\"createdByUserId\"",
        "\"createdByName\"",
        "\"createdAt\"",
        "\"updatedAt\"",
      ],
      organizationId, `"archivedAt" IS NULL`, product.key
    ),
    selectRows(
      client,
      `"waterSale"`,
      [
        "id",
        // The due date belongs to the order (RW-08); NULL for legacy orders.
        `(SELECT o."dueDate"::text FROM "waterOrder" o WHERE o.id = "waterSale"."orderId"
          AND o."organizationId" = "waterSale"."organizationId") AS "dueDate"`,
        "\"productKey\"",
        "\"productName\"",
        "quantity",
        "\"saleChannel\"",
        "\"paymentMethod\"",
        "\"paymentStatus\"",
        "\"paymentReference\"",
        "\"providerReference\"",
        "\"discountType\"",
        "\"discountValue\"",
        "\"discountAmount\"",
        "\"unitPrice\"",
        "\"standardUnitPrice\"",
        "\"priceOverrideReason\"",
        "\"priceOverriddenByUserId\"",
        "\"priceOverriddenAt\"",
        "\"unitCostAtSaleCents\"",
        "\"totalAmount\"",
        "\"customerId\"",
        "\"customerName\"",
        "COALESCE(\"orderId\", id) AS \"orderId\"",
        "notes",
        "date",
        "\"paidAt\"",
        "\"createdByUserId\"",
        "\"createdByName\"",
        "\"createdAt\"",
        "\"updatedAt\"",
        "\"updatedByUserId\"",
        "\"updatedByName\"",
      ],
      organizationId,
      `"archivedAt" IS NULL`, product.key
    ),
    selectRows(
      client,
      `"waterExpense"`,
      [
        "id",
        "category",
        "amount",
        "description",
        "notes",
        "date",
        "\"createdByUserId\"",
        "\"createdByName\"",
        "\"createdAt\"",
        "\"updatedAt\"",
      ],
      organizationId,
      `"archivedAt" IS NULL`, product.key
    ),
    selectRows(
      client,
      `"waterAdjustment"`,
      [
        "id",
        "\"productKey\"",
        "\"productName\"",
        "\"quantityDelta\"",
        "reason",
        "notes",
        "date",
        "\"createdByUserId\"",
        "\"createdByName\"",
        "\"createdAt\"",
        "\"updatedAt\"",
      ],
      organizationId, `"archivedAt" IS NULL`, product.key
    ),
    includeLinkedProduct
      ? resolveLinkedWaterVendors(client, organizationId, product.key)
      : Promise.resolve({
          inventoryProductId: null,
          linkedVendorIds: [],
        }),
    includePricing
      ? loadWaterDashboardPricing(client, organizationId, product.key)
      : Promise.resolve(null),

    loadWaterCollections(client, organizationId, product.key),
    includePricing
      ? client.query(
        `SELECT id, "productId", "productKey", "priceType",
                "previousPriceCents", "newPriceCents", "changedAt",
                "changedByUserId", "changedByName", source
        FROM "waterPriceChange"
        WHERE "organizationId" = $1 AND "productKey" = $2
        ORDER BY "changedAt" DESC, id DESC
        LIMIT 50`,
        [organizationId, product.key]
      ).then((result) => result.rows || [])
      : Promise.resolve([]),
  ]);
  const sales = projectWaterSales(saleRows, collections);
  const settings = includePricing ? await loadWaterSettings(client, organizationId) : null;

  const latestRecordedUnitCost = Number(restocks[0]?.unitCost);
  // An order can hold every Water product, so the order form needs each
  // product's current selling prices (never costs) alongside the selected one.
  // One connection runs one query at a time, so products are read in turn.
  let productPricing = null;
  if (includePricing) {
    productPricing = {};
    for (const entry of WATER_PRODUCTS) {
      productPricing[entry.key] = toDashboardPricing(entry.key === product.key
        ? commercialPricing
        : await loadWaterDashboardPricing(client, organizationId, entry.key));
    }
  }

  return withWaterBusinessContext({
    permissions: buildWaterPricingPermissions(options.role),
    products: withWaterProductNames(WATER_PRODUCTS, settings),
    ...(settings ? { settings } : {}),
    product: {
      ...withWaterProductNames([product], settings)[0],
      pricingConfigured: [
        commercialPricing?.retailPrice,
        commercialPricing?.bulkPrice,
        commercialPricing?.companyPrice,
      ].every((price) => price !== null && price !== undefined),
      inventoryProductId: linkedProduct.inventoryProductId,
      linkedVendorIds: linkedProduct.linkedVendorIds,
      purchaseCost:
        Number.isFinite(latestRecordedUnitCost) && latestRecordedUnitCost > 0
          ? Math.round(latestRecordedUnitCost)
          : null,
      pricing: toDashboardPricing(commercialPricing),
    },
    ...(productPricing ? { productPricing } : {}),
    summary: buildWaterSummary({ restocks, sales, expenses, adjustments, collections }),
    collections,
    restocks,
    sales,
    expenses,
    adjustments,
    priceHistory,
  });
};

const getStoredDiscountInputValue = (discountType, discountValue) => {
  const storedValue = Number(discountValue) || 0;
  if (discountType === "amount") return storedValue / 100;
  if (discountType === "percent") return storedValue / 100;
  return "";
};

const MAX_WATER_ORDER_LINES = 10;

const waterLineError = (message, statusCode = 400, code) =>
  Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });

const insertWaterOrderHeader = async (client, header) => {
  const result = await client.query(
    `INSERT INTO "waterOrder" (
       "organizationId", "customerId", "customerName", "saleChannel", "paymentMethod",
       "notes", "date", "createdByUserId", "createdByName", "dueDate"
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id`,
    [
      header.organizationId, header.customerId, header.customerName, header.saleChannel,
      header.paymentMethod, header.notes, header.date, header.createdByUserId, header.createdByName,
      // Pay-later orders are due after the credit terms in effect when the
      // order is recorded (D5, RW-10); others have none. Stored, never recomputed.
      resolveWaterDueDate(header.date, header.paymentMethod, header.creditTermsDays),
    ]
  );
  const orderId = Number(result.rows?.[0]?.id);
  if (!Number.isSafeInteger(orderId) || orderId <= 0) throw new Error("Water order could not be recorded.");
  return orderId;
};

// One product line of an order. Runs inside the caller's transaction and keeps
// every single-product sale rule: locked current price, permissioned override,
// capped discount, dated cost snapshot, locked stock check and cash collection.
const insertWaterSaleLine = async (client, line) => {
  const { organizationId, product, quantity, saleChannel, discountType } = line;
  await lockWaterSaleCommercialTerms(client, {
    organizationId,
    productKey: product.key,
    saleChannel,
    includeDiscount: discountType !== "none",
  });
  await lockWaterInventory(client, organizationId, product.key);
  const [standardPriceRecord, maximumDiscountBps, lockedUnitCostAtSaleCents] = await Promise.all([
    resolveCurrentWaterSalePrice(client, {
      organizationId,
      productKey: product.key,
      saleChannel,
      quantity,
      forUpdate: true,
    }),
    discountType !== "none"
      ? resolveCommercialValue(client, {
          organizationId,
          businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER,
          key: COMMERCIAL_CONFIG_KEYS.WATER_DISCOUNT_LIMIT_BPS,
          at: line.commercialAt,
        })
      : Promise.resolve(null),
    resolveWaterUnitCostAtSale(client, organizationId, line.date, product.key),
  ]);
  const priceDecision = resolveWaterPriceDecision({
    standardPriceCents: standardPriceRecord.priceCents,
    submittedPriceCents: line.submittedUnitPrice,
    hasSubmittedPrice: line.hasSubmittedUnitPrice,
    canOverride: hasPermission(line.authUser, "water-pricing:manage"),
  });
  if (priceDecision.error) {
    throw waterLineError(
      priceDecision.error,
      priceDecision.statusCode || 400,
      priceDecision.statusCode === 403 ? "WATER_PRICE_OVERRIDE_FORBIDDEN" : undefined
    );
  }
  const unitPrice = priceDecision.unitPrice;
  const subtotalAmount = unitPrice * quantity;
  const discountDetails = resolveSaleDiscount(discountType, line.discountValue, subtotalAmount, maximumDiscountBps);
  if (discountDetails.error) throw waterLineError(discountDetails.error);
  const totalAmount = subtotalAmount - discountDetails.discountAmount;
  const lockedDashboard = await buildDashboard(client, organizationId, {
    productKey: product.key,
    role: line.authUser.role,
    includeLinkedProduct: false,
    includePricing: false,
  });
  if (quantity > lockedDashboard.summary.stockOnHand) {
    throw waterLineError(`Not enough ${product.name} in stock for this sale.`, 400, "INSUFFICIENT_WATER_STOCK");
  }
  const insertResult = await client.query(
    `INSERT INTO "waterSale" (
      "organizationId",
      "productKey",
      "productName",
      "quantity",
      "saleChannel",
      "paymentMethod",
      "paymentStatus",
      "discountType",
      "discountValue",
      "discountAmount",
      "unitPrice",
      "standardUnitPrice",
      "priceOverrideReason",
      "priceOverriddenByUserId",
      "priceOverriddenAt",
      "unitCostAtSaleCents",
      "totalAmount",
      "customerId",
      "customerName",
      "providerReference",
      "notes",
      "date",
      "paidAt",
      "createdByUserId",
      "createdByName",
      "orderId"
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
      $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
      $21, $22, $23, $24, $25, $26
    )
    RETURNING id`,
    [
      organizationId,
      product.key,
      product.name,
      quantity,
      saleChannel,
      line.paymentMethod,
      line.paymentStatus,
      discountDetails.discountType,
      discountDetails.discountValue,
      discountDetails.discountAmount,
      unitPrice,
      priceDecision.standardUnitPrice,
      priceDecision.overrideReason,
      priceDecision.isOverride ? line.createdByUserId : null,
      priceDecision.isOverride ? new Date().toISOString() : null,
      lockedUnitCostAtSaleCents,
      totalAmount,
      line.customerId,
      line.customerName,
      line.providerReference,
      line.notes,
      line.date,
      null,
      line.createdByUserId,
      line.createdByName,
      line.orderId,
    ]
  );
  const saleId = Number(insertResult.rows?.[0]?.id);
  if (!Number.isSafeInteger(saleId) || saleId <= 0) throw new Error("Water sale could not be recorded.");
  await client.query(
    `UPDATE "waterSale"
     SET "paymentReference" = $2
     WHERE id = $1 AND "organizationId" = $3 AND "productKey" = $4`,
    [saleId, buildPaymentReference(organizationId, saleId), organizationId, product.key]
  );
  if (line.collectCash) {
    await recordManualWaterPayment(client, {
      organizationId, saleId, productKey: product.key,
      amountCents: totalAmount, method: "cash", paidAt: line.paidAt,
      idempotencyKey: line.cashIdempotencyKey, actor: { userId: line.createdByUserId },
      requestId: line.requestId,
    });
  }
  await writeAuditLog(client, {
    organizationId, userId: line.createdByUserId, action: "WATER_SALE_CREATED",
    targetType: "waterSale", targetId: String(saleId), category: "finance",
    summary: "Water sale recorded.", requestId: line.requestId,
    metadata: {
      businessUnit: "WATER", productKey: product.key, orderId: line.orderId, quantity, totalAmount,
      waterProductPriceId: Number(standardPriceRecord.id),
    },
  });
  return { saleId, totalAmount };
};

// The all-products view (RW-03): each product is presented (and filtered for
// staff) before merging; owners and admins also get org-wide customer credit.
const loadAllProductsView = async (client, organizationId, role) => {
  const presented = [];
  for (const entry of WATER_PRODUCTS) {
    presented.push(presentWaterDashboard(await buildDashboard(client, organizationId, {
      productKey: entry.key,
      role,
      includeLinkedProduct: false,
      includePricing: entry.key === WATER_PRODUCTS[0].key,
    }), role));
  }
  const merged = mergeWaterDashboards(presented);
  // Payments › Credits (owner and admin): every customer's spendable
  // credit and the credit needing review (RW-06). Staff never get it.
  if (merged.permissions?.canViewFinance && merged.permissions?.canViewCost) {
    const available = await loadWaterCustomerCredit(client, organizationId, null);
    const review = await loadWaterCreditNeedingReview(client, organizationId, null);
    merged.credits = {
      availableCents: available.availableCents,
      available: available.credits.map((row) => ({ id: Number(row.id), reference: row.reference, paidAt: row.paidAt,
        customerId: Number(row.customerId), customerName: row.customerName || null, availableCents: row.availableCents })),
      needingReviewCents: review.heldCents,
      needingReview: review.receipts,
    };
  }
  return merged;
};

export async function handler(event = {}) {
  const method = String(event.httpMethod || "GET").toUpperCase();
  const json = (statusCode, body, options = {}) =>
    respond(event, statusCode, body, { methods: WATER_METHODS, ...options });

  if (method === "OPTIONS") {
    return json(204, {});
  }

  if (method !== "GET" && method !== "POST") {
    return json(405, { error: "Method Not Allowed" });
  }

  if (
    method === "POST"
    && Buffer.byteLength(typeof event.body === "string" ? event.body : "", "utf8")
      > MAX_WATER_BODY_BYTES
  ) {
    return json(413, { error: "Water request body exceeds the 16 KB limit." });
  }

  const client = createDatabaseClient({ component: "water" });

  try {
    await client.connect();
    const authResult = await requireInternalUser(client, event, {
      methods: WATER_METHODS,
      roles: WATER_ALLOWED_ROLES,
      permission: method === "GET" ? "water:read" : "water:write",
      roleError: "Only explicitly authorized Water operators, owners, and admins can access the Water module.",
      permissionError: "Explicit Water Business permission is required.",
    });
    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }
    const { authUser, organizationId } = authResult;
    let product = getWaterProduct(event.queryStringParameters?.productKey);
    if (!product) return json(400, { error: "Unknown Water product.", code: "INVALID_WATER_PRODUCT" });
    const buildAuthorizedDashboard = (options = {}) =>
      buildDashboard(client, organizationId, {
        ...options,
        productKey: product.key,
        role: authUser.role,
      });
    const respondWithDashboard = async () =>
      json(200, presentWaterDashboard(await buildAuthorizedDashboard(), authUser.role));

    if (method === "GET") {
      const readRateLimit = await enforceWaterRateLimit(client, event, {
        organizationId,
        authUser,
        method,
      });
      if (!readRateLimit.allowed) {
        return json(
          429,
          { error: "Too many water requests. Try again shortly." },
          { extraHeaders: { "Retry-After": String(readRateLimit.retryAfterSeconds) } }
        );
      }

      const query = event.queryStringParameters || {};
      if (query.activity !== undefined) {
        // Activity (RW-12): owner and admin only, Water audit events, read only.
        if (!buildWaterPricingPermissions(authUser.role).canViewFinance) {
          return json(403, { error: "The Water activity log is available to owners and admins.", code: "WATER_ACTIVITY_FORBIDDEN" });
        }
        const parsed = parseWaterActivityQuery(query);
        if (parsed.error) return json(400, { error: parsed.error, code: "WATER_ACTIVITY_QUERY_INVALID" });
        return json(200, withWaterBusinessContext(await loadWaterActivity(client, organizationId, parsed)));
      }

      if (query.report !== undefined) {
        // Reports (RW-09): owner and admin only, built from the all-products
        // read with the dashboard's own definitions. Exports are audited.
        if (!buildWaterPricingPermissions(authUser.role).canViewFinance) {
          return json(403, { error: "Water reports are available to owners and admins.", code: "WATER_REPORTS_FORBIDDEN" });
        }
        const definition = getWaterReport(String(query.report));
        if (!definition) return json(400, { error: "Unknown Water report.", code: "WATER_REPORT_UNKNOWN" });
        const period = parseWaterReportPeriod(query);
        if (period.error) return json(400, { error: period.error, code: "WATER_REPORT_PERIOD_INVALID" });
        const includePhone = definition.phones === true && query.includePhone === "1";
        const view = await loadAllProductsView(client, organizationId, authUser.role);
        const corrections = definition.value === "reconciliation"
          ? await loadWaterCorrectionHistory(client, organizationId, period) : [];
        const customerIds = [...new Set([...(view.sales || []).map((row) => row.customerId),
          ...(view.credits?.available || []).map((row) => row.customerId),
          ...(view.credits?.needingReview || []).map((row) => row.customerId)].map(Number).filter((id) => id > 0))];
        const phones = includePhone ? await loadWaterCustomerPhones(client, organizationId, customerIds) : null;
        const report = buildWaterReport(definition.value, { ...view, corrections }, { ...period, phones });
        if (query.format !== "csv") return json(200, withWaterBusinessContext({ report }));
        await writeAuditLog(client, {
          organizationId, userId: authUser.id, actorLabel: authUser.fullName || authUser.email,
          action: "WATER_REPORT_EXPORTED", targetType: "waterReport", targetId: definition.value,
          category: "finance", status: "ok", requestId: getEventHeader(event, "x-request-id"),
          ipAddress: getEventIpAddress(event), summary: `Water report exported: ${definition.label}.`,
          metadata: { businessUnit: "WATER", report: definition.value, from: period.from, to: period.to,
            includePhone, rowCount: report.rows.length },
        });
        const filename = `reebs-water-${definition.value}-${period.from || "start"}-to-${period.to || report.period.asOf || "today"}.csv`;
        return json(200, withWaterBusinessContext({ filename, csv: toWaterReportCsv(report), rowCount: report.rows.length }));
      }

      if (String(query.scope || "").toLowerCase() === "all") {
        const merged = await loadAllProductsView(client, organizationId, authUser.role);
        return json(200, withWaterBusinessContext(merged));
      }
      return await respondWithDashboard();
    }

    let payload = {};
    try {
      payload = JSON.parse(event.body || "{}");
    } catch {
      return json(400, { error: "Invalid JSON body." });
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return json(400, { error: "A Water request object is required." });
    }
    product = getWaterProduct(payload.productKey ?? product.key);
    if (!product) return json(400, { error: "Unknown Water product.", code: "INVALID_WATER_PRODUCT" });

    const rawAction = cleanText(payload.action, MAX_ACTION_LENGTH).toLowerCase();
    const action = normalizeWaterAction(rawAction);
    const normalizedAction = action || "unknown";
    const writeRateLimit = await enforceWaterRateLimit(client, event, {
      organizationId,
      authUser,
      method,
      action: normalizedAction,
    });
    if (!writeRateLimit.allowed) {
      return json(
        429,
        { error: "Too many water updates. Try again shortly." },
        { extraHeaders: { "Retry-After": String(writeRateLimit.retryAfterSeconds) } }
      );
    }

    if (!action) {
      return json(400, { error: "Action is required." });
    }
    if (!WATER_ACTIONS.has(action)) {
      return json(400, { error: "Unsupported action." });
    }
    if (!canWriteWaterAction(authUser.role, action)) {
      return json(403, {
        error: "Only an owner or admin can manage Water stock, costs and expenses. Water staff can manage sales.",
        code: "WATER_ACTION_FORBIDDEN",
      });
    }

    if (action === "create_customer") {
      const result = await runWaterTransaction(client, async () => {
        const created = await createWaterCustomer(client, organizationId, payload);
        if (created.created) {
          await writeAuditLog(client, {
            organizationId, userId: authUser.id, action: "WATER_CUSTOMER_CREATED",
            targetType: "customer", targetId: String(created.customer.id),
            requestId: getEventHeader(event, "x-request-id"),
            summary: "Customer created from Water customer search.",
          });
        }
        return created;
      });
      return json(result.created ? 201 : 200, withWaterBusinessContext(result));
    }

    const createdByUserId = Number.isFinite(Number(authUser.id)) ? Number(authUser.id) : null;
    const createdByName =
      cleanText(authUser.fullName, MAX_NAME_LENGTH)
      || cleanText(authUser.email, MAX_NAME_LENGTH)
      || "Water user";

    const idempotencyKey = getEventHeader(event, "idempotency-key");
    return await runWaterCommand(client, {
      organizationId, productKey: product.key, actorId: createdByUserId,
      action, payload, idempotencyKey, actorName: createdByName, requestId: getEventHeader(event, "x-request-id"),
    }, async (command) => {
    if (action === "record_collection") {
      // allocations: [{ saleId, amount }] lets one receipt pay several order
      // lines of one customer, across products (RW-07). Without it, saleId.
      const allocations = Array.isArray(payload.allocations)
        ? payload.allocations.map((allocation) => ({
          saleId: parsePositiveInteger(allocation?.saleId), amountCents: parseMoney(allocation?.amount),
        }))
        : null;
      const saleId = allocations ? allocations[0]?.saleId : parsePositiveInteger(payload.saleId);
      if (!saleId) return json(400, { error: "A valid Water sale is required." });
      await recordManualWaterPayment(client, {
        organizationId, saleId, productKey: product.key, ...(allocations ? { allocations } : {}),
        amountCents: parseMoney(payload.amount), method: payload.method,
        providerReference: payload.transactionReference, paidAt: payload.paidAt,
        idempotencyKey, notes: payload.notes,
        retainCustomerCredit: payload.retainCustomerCredit === true,
        actor: { userId: createdByUserId }, requestId: getEventHeader(event, "x-request-id"),
      });
      return { statusCode: 200 };
    }

    if (action === "correct_collection" || action === "reconcile_legacy_payment") {
      const saleId = parsePositiveInteger(payload.saleId);
      if (!saleId) return json(400, { error: "A valid Water order is required." });
      const details = {
        organizationId, productKey: product.key, saleId,
        paymentId: payload.paymentId,
        mode: payload.mode,
        reason: payload.reason,
        amountCents: parseMoney(payload.amount),
        method: payload.method,
        providerReference: payload.transactionReference,
        paidAt: payload.paidAt,
        notes: payload.notes,
        retainCustomerCredit: payload.retainCustomerCredit === true,
        idempotencyKey,
        actor: { userId: createdByUserId },
        actorId: createdByUserId,
        requestId: getEventHeader(event, "x-request-id"),
      };
      if (action === "correct_collection") await correctManualWaterPayment(client, details);
      else await reconcileLegacyWaterPayment(client, details);
      return { statusCode: 200 };
    }

    // Move a receipt's money between one customer's order lines (RW-02). The
    // receipt is unchanged; owner and admin only, with a reason.
    if (action === "reallocate_payment") {
      const paymentId = parsePositiveInteger(payload.paymentId);
      if (!paymentId) return json(400, { error: "A valid Water payment is required." });
      if (!Array.isArray(payload.allocations)) return json(400, { error: "List the order lines this payment should pay." });
      await reallocateWaterPayment(client, {
        organizationId, productKey: product.key, paymentId,
        allocations: payload.allocations.map((allocation) => ({
          saleId: parsePositiveInteger(allocation?.saleId), amountCents: parseMoney(allocation?.amount),
        })),
        reason: payload.reason, retainCustomerCredit: payload.retainCustomerCredit === true,
        idempotencyKey, actorId: createdByUserId, requestId: getEventHeader(event, "x-request-id"),
      });
      return { statusCode: 200 };
    }

    if (action === "apply_customer_credit") {
      const saleId = parsePositiveInteger(payload.saleId);
      if (!saleId) return json(400, { error: "A valid Water order is required." });
      await applyWaterCustomerCredit(client, {
        organizationId, saleId, productKey: product.key, amountCents: parseMoney(payload.amount),
        actor: { userId: createdByUserId }, requestId: getEventHeader(event, "x-request-id"),
      });
      return { statusCode: 200 };
    }

    if (action === "restock") {
      const quantity = parsePositiveInteger(payload.quantity);
      const unitCost = resolveWaterRestockUnitCost(payload);
      const date = parseDate(payload.date);
      const vendorIdCandidate = Number(payload.vendorId);
      const vendorId =
        Number.isFinite(vendorIdCandidate) && vendorIdCandidate > 0 ? vendorIdCandidate : null;
      const vendorName = cleanText(payload.vendorName, MAX_VENDOR_NAME_LENGTH) || null;
      const notes = cleanText(payload.notes, MAX_NOTES_LENGTH) || null;
      const parsedPrices = parseCurrentWaterPrices(payload, { allowBlank: true });

      if (!quantity) return json(400, { error: "Restock quantity must be greater than zero." });
      if (!unitCost) return json(400, { error: "Restock cost price must be greater than zero." });
      if (!date) return json(400, { error: "A valid restock date is required." });
      if (parsedPrices.error) return json(400, { error: parsedPrices.error });

      await runWaterTransaction(client, async () => {
        await lockWaterInventory(client, organizationId, product.key);
        const inserted = await client.query(
          `INSERT INTO "waterRestock" (
          "organizationId",
          "productKey",
          "productName",
          "quantity",
          "unitCost",
          "vendorId",
          "vendorName",
          "notes",
          "date",
          "createdByUserId",
          "createdByName"
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
          [
            organizationId,
            product.key,
            product.name,
            quantity,
            unitCost,
            vendorId,
            vendorName,
            notes,
            date,
            createdByUserId,
            createdByName,
          ]
        );
        command.recordId = Number(inserted.rows[0].id);
        await updateCurrentWaterPrices(client, {
          organizationId,
          productKey: product.key,
          productName: product.name,
          prices: parsedPrices.prices,
          actorId: createdByUserId,
          actorName: createdByName,
          source: "restock",
        });
        await restateWaterSaleCostSnapshots(client, {
          organizationId,
          productKey: product.key,
          userId: createdByUserId,
          userName: createdByName,
        });
      });

      return { statusCode: 200 };
    }

    if (action === "update_restock") {
      const restockId = Number(payload.restockId ?? payload.id);
      if (!Number.isFinite(restockId) || restockId <= 0) {
        return json(400, { error: "Valid restock id is required." });
      }

      const existingRes = await client.query(
        `SELECT
           id,
           "productKey",
           quantity,
           "unitCost",
           "vendorId",
           "vendorName",
           notes,
           date
         FROM "waterRestock"
         WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
         LIMIT 1`,
        [restockId, organizationId, product.key]
      );

      if (existingRes.rowCount === 0) {
        return json(404, { error: "Water restock not found." });
      }

      const existingRestock = existingRes.rows?.[0] || null;
      const quantity = parsePositiveInteger(payload.quantity ?? existingRestock.quantity);
      const unitCost = resolveWaterRestockUnitCost(payload, existingRestock.unitCost);
      const requestedVendorId = Object.prototype.hasOwnProperty.call(payload, "vendorId")
        ? Number(payload.vendorId)
        : Number(existingRestock.vendorId);
      const vendorId =
        Number.isFinite(requestedVendorId) && requestedVendorId > 0 ? requestedVendorId : null;
      const vendorName = cleanText(
        Object.prototype.hasOwnProperty.call(payload, "vendorName")
          ? payload.vendorName
          : existingRestock.vendorName,
        MAX_VENDOR_NAME_LENGTH
      ) || null;
      const notes = Object.prototype.hasOwnProperty.call(payload, "notes")
        ? cleanText(payload.notes, MAX_NOTES_LENGTH) || null
        : cleanText(existingRestock.notes, MAX_NOTES_LENGTH) || null;
      const date = parseDate(payload.date || existingRestock.date);

      if (!quantity) return json(400, { error: "Restock quantity must be greater than zero." });
      if (!unitCost) return json(400, { error: "Restock cost price must be greater than zero." });
      if (!date) return json(400, { error: "A valid restock date is required." });

      const dashboard = await buildAuthorizedDashboard({
        includeLinkedProduct: false,
        includePricing: false,
      });
      const stockWithoutExisting = dashboard.summary.stockOnHand - toAmount(existingRestock.quantity);
      if (stockWithoutExisting + quantity < 0) {
        return json(400, { error: "Restock update would push stock below zero." });
      }

      await runWaterTransaction(client, async () => {
        await lockWaterInventory(client, organizationId, product.key);
        const lockedRestockRes = await client.query(
          `SELECT "productKey", quantity, "unitCost", "vendorId", "vendorName", notes, date, "updatedAt", "createdAt"
           FROM "waterRestock"
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
           FOR UPDATE`,
          [restockId, organizationId, product.key]
        );
        if (lockedRestockRes.rowCount === 0) {
          const missingError = new Error("Water restock not found.");
          missingError.statusCode = 404;
          throw missingError;
        }
        const lockedRestock = lockedRestockRes.rows[0];
        assertWaterRevision(lockedRestock, payload);
        if (
          String(lockedRestock.productKey || "") !== String(existingRestock.productKey || "")
          || Number(lockedRestock.quantity) !== Number(existingRestock.quantity)
          || Number(lockedRestock.unitCost) !== Number(existingRestock.unitCost)
          || Number(lockedRestock.vendorId || 0) !== Number(existingRestock.vendorId || 0)
          || String(lockedRestock.vendorName || "") !== String(existingRestock.vendorName || "")
          || String(lockedRestock.notes || "") !== String(existingRestock.notes || "")
          || new Date(lockedRestock.date).getTime() !== new Date(existingRestock.date).getTime()
        ) {
          const conflictError = new Error("This Water restock changed. Refresh it before saving again.");
          conflictError.statusCode = 409;
          conflictError.code = "WATER_RECORD_CHANGED";
          throw conflictError;
        }
        const lockedDashboard = await buildAuthorizedDashboard({
          includeLinkedProduct: false,
          includePricing: false,
        });
        const lockedStockWithoutExisting =
          lockedDashboard.summary.stockOnHand - toAmount(existingRestock.quantity);
        if (lockedStockWithoutExisting + quantity < 0) {
          const stockError = new Error("Restock update would push stock below zero.");
          stockError.statusCode = 400;
          stockError.code = "INVALID_WATER_STOCK";
          throw stockError;
        }
        await client.query(
          `UPDATE "waterRestock"
           SET "quantity" = $3,
               "unitCost" = $4,
               "vendorId" = $5,
               "vendorName" = $6,
               "notes" = $7,
               "date" = $8
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $9`,
          [restockId, organizationId, quantity, unitCost, vendorId, vendorName, notes, date, product.key]
        );

        const costBasisChanged = unitCost !== Number(existingRestock.unitCost)
          || new Date(date).getTime() !== new Date(existingRestock.date).getTime();
        if (costBasisChanged) {
          const restatedSaleCostCount = await restateWaterSaleCostSnapshots(client, {
            organizationId,
            productKey: existingRestock.productKey,
            userId: createdByUserId,
            userName: createdByName,
          });
          await writeAuditLog(client, {
            organizationId,
            userId: createdByUserId,
            action: "WATER_RESTOCK_COST_BASIS_CORRECTED",
            targetType: "waterRestock",
            targetId: String(restockId),
            category: "finance",
            severity: "warning",
            status: "ok",
            summary: "A historical Water restock cost basis was corrected.",
            actorLabel: createdByName,
            requestId: getEventHeader(event, "x-request-id"),
            ipAddress: getEventIpAddress(event),
            metadata: {
              businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER,
              productKey: existingRestock.productKey,
              previousUnitCost: Number(existingRestock.unitCost),
              newUnitCost: unitCost,
              previousDate: existingRestock.date,
              newDate: date,
              quantity,
              restatedSaleCostCount,
            },
          });
        }
      });

      return { statusCode: 200 };
    }

    if (action === "update_water_settings") {
      // Owner and admin only (canWriteWaterAction); validated and audited in the module.
      await updateWaterSettings(client, {
        organizationId, actorId: createdByUserId, actorName: createdByName,
        requestId: getEventHeader(event, "x-request-id"), payload,
      });
      return { statusCode: 200 };
    }

    if (action === "update_product_pricing") {
      const parsedPrices = parseCurrentWaterPrices(payload);
      if (parsedPrices.error) return json(400, { error: parsedPrices.error });
      if (Object.keys(parsedPrices.prices).length === 0) {
        return json(400, { error: "At least one current Water price is required." });
      }

      await runWaterTransaction(client, async () => {
        await lockWaterInventory(client, organizationId, product.key);
        await updateCurrentWaterPrices(client, {
          organizationId,
          productKey: product.key,
          productName: product.name,
          prices: parsedPrices.prices,
          actorId: createdByUserId,
          actorName: createdByName,
          source: "pricing-section",
        });
      });
      return await respondWithDashboard();
    }

    if (action === "delete_restock") {
      const restockId = Number(payload.restockId ?? payload.id);
      if (!Number.isFinite(restockId) || restockId <= 0) {
        return json(400, { error: "Valid restock id is required." });
      }

      await runWaterTransaction(client, async () => {
        await lockWaterInventory(client, organizationId, product.key);
        const existingRes = await client.query(
          `SELECT id, "productKey", quantity, "updatedAt", "createdAt"
           FROM "waterRestock"
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
           FOR UPDATE`,
          [restockId, organizationId, product.key]
        );
        if (existingRes.rowCount === 0) {
          const missingError = new Error("Water restock not found.");
          missingError.statusCode = 404;
          throw missingError;
        }
        const existingRestock = existingRes.rows[0];
        assertWaterRevision(existingRestock, payload);
        const dashboard = await buildAuthorizedDashboard({
          includeLinkedProduct: false,
          includePricing: false,
        });
        const stockWithoutExisting = dashboard.summary.stockOnHand - toAmount(existingRestock.quantity);
        if (stockWithoutExisting < 0) {
          const stockError = new Error("Undoing this restock would push stock below zero.");
          stockError.statusCode = 400;
          stockError.code = "INVALID_WATER_STOCK";
          throw stockError;
        }
        await client.query(
          `UPDATE "waterRestock" SET "archivedAt" = NOW(), "archivedByUserId" = $4, "archivedByName" = $5
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL`,
          [restockId, organizationId, product.key, createdByUserId, createdByName]
        );
        await restateWaterSaleCostSnapshots(client, {
          organizationId,
          productKey: existingRestock.productKey,
          userId: createdByUserId,
          userName: createdByName,
        });
      });

      return { statusCode: 200 };
    }

    if (action === "sale") {
      const quantity = parsePositiveInteger(payload.quantity);
      const saleChannel = normalizeChannel(payload.saleChannel);
      const paymentMethod = normalizePaymentMethod(payload.paymentMethod);
      const waterSettings = await loadWaterSettings(client, organizationId);
      if (!isWaterPaymentMethodEnabled(waterSettings, paymentMethod)) {
        return json(400, paymentMethodDisabledError(paymentMethod));
      }
      const requestedPaymentStatus = normalizePaymentStatus(payload.paymentStatus, paymentMethod);
      if (paymentMethod !== "cash" && requestedPaymentStatus === "paid") {
        return json(400, { error: "Record the sale first, then use Record Collection for confirmed electronic payments." });
      }
      const collectCash = paymentMethod === "cash" && requestedPaymentStatus === "paid";
      const paymentStatus = paymentMethod === "momo" ? "pending" : "unpaid";
      const discountType = normalizeDiscountType(payload.discountType);
      const hasSubmittedUnitPrice = Object.prototype.hasOwnProperty.call(payload, "unitPrice");
      const submittedUnitPrice = hasSubmittedUnitPrice
        ? parseWaterPriceCents(payload.unitPrice)
        : null;
      const requestedCustomerId = Number(payload.customerId);
      let customerId =
        Number.isFinite(requestedCustomerId) && requestedCustomerId > 0 ? requestedCustomerId : null;
      let customerName = cleanText(payload.customerName, MAX_NAME_LENGTH) || null;
      const notes = cleanText(payload.notes, MAX_NOTES_LENGTH) || null;
      const providerReference = cleanText(payload.providerReference, MAX_REFERENCE_LENGTH) || null;
      const date = parseDate(payload.date);

      if (!quantity) return json(400, { error: "Sale quantity must be greater than zero." });
      if (!date) return json(400, { error: "A valid sale date is required." });
      const commercialAt = resolveWaterCommercialTimestamp(date);
      if (hasSubmittedUnitPrice && submittedUnitPrice === null) {
        return json(400, { error: "Sale price must be zero or more with up to two decimal places." });
      }
      if (!customerId) return json(400, CUSTOMER_REQUIRED_ERROR);
      const linkedCustomer = await findOrderCustomer(client, organizationId, customerId);
      if (!linkedCustomer) {
        return json(404, { error: "Linked REEBS customer not found." });
      }
      if (linkedCustomer.deletedAt) return json(409, CUSTOMER_ARCHIVED_ERROR);
      customerName = cleanText(linkedCustomer.name, MAX_NAME_LENGTH) || customerName;

      const dashboard = await buildAuthorizedDashboard({
        includeLinkedProduct: false,
        includePricing: false,
      });
      if (quantity > dashboard.summary.stockOnHand) {
        return json(400, { error: `Not enough ${product.name} in stock for this sale.` });
      }

      const saleId = await runWaterTransaction(client, async () => {
        const orderId = await insertWaterOrderHeader(client, {
          organizationId, customerId, customerName, saleChannel, paymentMethod, notes, date,
          createdByUserId, createdByName, creditTermsDays: waterSettings.creditTermsDays,
        });
        const line = await insertWaterSaleLine(client, {
          organizationId, orderId, product, authUser, createdByUserId, createdByName,
          customerId, customerName, saleChannel, paymentMethod, paymentStatus, collectCash,
          providerReference, notes, date, commercialAt, paidAt: parseDate(payload.paidAt || payload.date),
          quantity, discountType, discountValue: payload.discountValue,
          hasSubmittedUnitPrice, submittedUnitPrice,
          cashIdempotencyKey: `cash-sale:${idempotencyKey}`,
          requestId: getEventHeader(event, "x-request-id"),
        });
        return line.saleId;
      });

      if (!Number.isFinite(saleId) || saleId <= 0) {
        throw new Error("Water sale could not be recorded.");
      }

      command.recordId = Number(saleId);
      return { statusCode: 200 };
    }

    if (action === "create_order") {
      // One order, one customer, one payment method, one or more product lines.
      // Every line keeps the single-product rules; all lines save or none do.
      const saleChannel = normalizeChannel(payload.saleChannel);
      const paymentMethod = normalizePaymentMethod(payload.paymentMethod);
      const waterSettings = await loadWaterSettings(client, organizationId);
      if (!isWaterPaymentMethodEnabled(waterSettings, paymentMethod)) {
        return json(400, paymentMethodDisabledError(paymentMethod));
      }
      const requestedPaymentStatus = normalizePaymentStatus(payload.paymentStatus, paymentMethod);
      if (paymentMethod !== "cash" && requestedPaymentStatus === "paid") {
        return json(400, { error: "Record the order first, then use Record Collection for confirmed electronic payments." });
      }
      const collectCash = paymentMethod === "cash" && requestedPaymentStatus === "paid";
      const paymentStatus = paymentMethod === "momo" ? "pending" : "unpaid";
      const requestedCustomerId = Number(payload.customerId);
      const customerId = Number.isSafeInteger(requestedCustomerId) && requestedCustomerId > 0 ? requestedCustomerId : null;
      const notes = cleanText(payload.notes, MAX_NOTES_LENGTH) || null;
      const providerReference = cleanText(payload.providerReference, MAX_REFERENCE_LENGTH) || null;
      const date = parseDate(payload.date);
      if (!date) return json(400, { error: "A valid order date is required." });
      if (!customerId) return json(400, CUSTOMER_REQUIRED_ERROR);

      const rawLines = Array.isArray(payload.lines) ? payload.lines : [];
      if (!rawLines.length) {
        return json(400, { error: "Add at least one product to the order.", code: "WATER_ORDER_LINES_REQUIRED" });
      }
      if (rawLines.length > MAX_WATER_ORDER_LINES) {
        return json(400, { error: `An order can have at most ${MAX_WATER_ORDER_LINES} products.`, code: "WATER_ORDER_TOO_MANY_LINES" });
      }
      const lines = [];
      for (const [index, rawLine] of rawLines.entries()) {
        if (!rawLine || typeof rawLine !== "object" || Array.isArray(rawLine)) {
          return json(400, { error: "Each order line must be an object.", code: "WATER_ORDER_LINE_INVALID", lineIndex: index });
        }
        const lineProduct = getWaterProduct(rawLine.productKey);
        if (!lineProduct || !rawLine.productKey) {
          return json(400, { error: "Unknown Water product.", code: "INVALID_WATER_PRODUCT", lineIndex: index });
        }
        if (lines.some((existing) => existing.product.key === lineProduct.key)) {
          return json(400, {
            error: `${lineProduct.name} appears twice. Combine it into one line.`,
            code: "WATER_ORDER_DUPLICATE_PRODUCT", lineIndex: index,
          });
        }
        const quantity = parsePositiveInteger(rawLine.quantity);
        if (!quantity) {
          return json(400, { error: `Enter a quantity for ${lineProduct.name}.`, code: "WATER_ORDER_LINE_INVALID", lineIndex: index });
        }
        const hasSubmittedUnitPrice = Object.prototype.hasOwnProperty.call(rawLine, "unitPrice")
          && rawLine.unitPrice !== "" && rawLine.unitPrice !== null;
        const submittedUnitPrice = hasSubmittedUnitPrice ? parseWaterPriceCents(rawLine.unitPrice) : null;
        if (hasSubmittedUnitPrice && submittedUnitPrice === null) {
          return json(400, {
            error: "Sale price must be zero or more with up to two decimal places.",
            code: "WATER_ORDER_LINE_INVALID", lineIndex: index,
          });
        }
        lines.push({
          index,
          product: lineProduct,
          quantity,
          discountType: normalizeDiscountType(rawLine.discountType),
          discountValue: rawLine.discountValue,
          hasSubmittedUnitPrice,
          submittedUnitPrice,
        });
      }

      const linkedCustomer = await findOrderCustomer(client, organizationId, customerId);
      if (!linkedCustomer) return json(404, { error: "Linked REEBS customer not found." });
      if (linkedCustomer.deletedAt) return json(409, CUSTOMER_ARCHIVED_ERROR);
      const customerName = cleanText(linkedCustomer.name, MAX_NAME_LENGTH) || null;
      const commercialAt = resolveWaterCommercialTimestamp(date);
      const requestId = getEventHeader(event, "x-request-id");

      const order = await runWaterTransaction(client, async () => {
        // Take every product's locks in one fixed order so two mixed orders can
        // never wait on each other's products in opposite order.
        const lockOrder = [...lines].sort((left, right) => left.product.key.localeCompare(right.product.key));
        for (const line of lockOrder) {
          await lockWaterSaleCommercialTerms(client, {
            organizationId, productKey: line.product.key, saleChannel,
            includeDiscount: line.discountType !== "none",
          });
          await lockWaterInventory(client, organizationId, line.product.key);
        }
        const orderId = await insertWaterOrderHeader(client, {
          organizationId, customerId, customerName, saleChannel, paymentMethod, notes, date,
          createdByUserId, createdByName, creditTermsDays: waterSettings.creditTermsDays,
        });
        let totalAmount = 0;
        const saleIds = [];
        for (const line of lines) {
          const saved = await insertWaterSaleLine(client, {
            organizationId, orderId, product: line.product, authUser, createdByUserId, createdByName,
            customerId, customerName, saleChannel, paymentMethod, paymentStatus, collectCash,
            providerReference, notes, date, commercialAt, paidAt: parseDate(payload.paidAt || payload.date),
            quantity: line.quantity, discountType: line.discountType, discountValue: line.discountValue,
            hasSubmittedUnitPrice: line.hasSubmittedUnitPrice, submittedUnitPrice: line.submittedUnitPrice,
            cashIdempotencyKey: `cash-order:${idempotencyKey}:${line.product.key}`,
            requestId,
          }).catch((error) => {
            throw Object.assign(error, { lineIndex: line.index });
          });
          totalAmount += saved.totalAmount;
          saleIds.push(saved.saleId);
        }
        await writeAuditLog(client, {
          organizationId, userId: createdByUserId, actorLabel: createdByName, action: "WATER_ORDER_CREATED",
          targetType: "waterOrder", targetId: String(orderId), category: "finance", status: "ok",
          summary: `Water order recorded with ${lines.length} product${lines.length === 1 ? "" : "s"}.`,
          requestId,
          metadata: {
            businessUnit: "WATER", saleIds, totalAmount, paymentMethod,
            lines: lines.map((line) => ({ productKey: line.product.key, quantity: line.quantity })),
          },
        });
        return { orderId, saleIds, totalAmount };
      });

      command.recordId = order.orderId;
      command.order = order;
      return { statusCode: 200 };
    }

    if (action === "update_sale") {
      const saleId = Number(payload.saleId ?? payload.id);
      if (!Number.isFinite(saleId) || saleId <= 0) {
        return json(400, { error: "Valid sale id is required." });
      }

      const existingRes = await client.query(
        `SELECT
           id,
           quantity,
           "saleChannel",
           "paymentMethod",
           "paymentStatus",
           "discountType",
           "discountValue",
           "unitPrice",
           "totalAmount",
           "standardUnitPrice",
           "priceOverrideReason",
           "priceOverriddenByUserId",
           "priceOverriddenAt",
           "unitCostAtSaleCents",
           "customerId",
           "customerName",
           "paymentReference",
           "providerReference",
           notes,
           date,
           "paidAt",
           "updatedAt",
           COALESCE("orderId", id) AS "orderId"
         FROM "waterSale"
         WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
         LIMIT 1`,
        [saleId, organizationId, product.key]
      );

      if (existingRes.rowCount === 0) {
        return json(404, { error: "Water order not found." });
      }

      const existingSale = existingRes.rows?.[0] || null;
      const quantity = parsePositiveInteger(payload.quantity ?? existingSale.quantity);
      const saleChannel = normalizeChannel(payload.saleChannel ?? existingSale.saleChannel);
      const paymentMethod = normalizePaymentMethod(existingSale.paymentMethod);
      const paymentStatus = normalizePaymentStatus(
        existingSale.paymentStatus,
        paymentMethod
      );
      const discountType = normalizeDiscountType(payload.discountType ?? existingSale.discountType);
      const discountInput = Object.prototype.hasOwnProperty.call(payload, "discountValue")
        ? payload.discountValue
        : getStoredDiscountInputValue(discountType, existingSale.discountValue);
      const hasSubmittedUnitPrice = Object.prototype.hasOwnProperty.call(payload, "unitPrice");
      const submittedUnitPrice = hasSubmittedUnitPrice
        ? parseWaterPriceCents(payload.unitPrice)
        : null;
      if (hasSubmittedUnitPrice && submittedUnitPrice === null) {
        return json(400, { error: "Sale price must be zero or more with up to two decimal places." });
      }
      const existingUnitPrice = Math.max(0, Math.round(Number(existingSale.unitPrice) || 0));
      const submittedPriceChanged = hasSubmittedUnitPrice && submittedUnitPrice !== existingUnitPrice;
      if (submittedPriceChanged && !hasPermission(authUser, "water-pricing:manage")) {
        return json(403, {
          error: "Only an owner or admin can correct a recorded Water sale price.",
          code: "WATER_PRICE_OVERRIDE_FORBIDDEN",
        });
      }
      let standardUnitPrice = Math.max(
        0,
        Math.round(Number(existingSale.standardUnitPrice) || existingUnitPrice)
      );
      let unitPrice = existingUnitPrice;
      let unitCostAtSaleCents = Number(existingSale.unitCostAtSaleCents) || null;
      let priceOverrideReason = null;
      let priceOverriddenByUserId = Number(existingSale.priceOverriddenByUserId) || null;
      let priceOverriddenAt = existingSale.priceOverriddenAt || null;
      const requestedCustomerId = Object.prototype.hasOwnProperty.call(payload, "customerId")
        ? Number(payload.customerId)
        : Number(existingSale.customerId);
      let customerId =
        Number.isFinite(requestedCustomerId) && requestedCustomerId > 0 ? requestedCustomerId : null;
      let customerName = cleanText(
        Object.prototype.hasOwnProperty.call(payload, "customerName")
          ? payload.customerName
          : existingSale.customerName,
        MAX_NAME_LENGTH
      ) || null;
      const providerReference = cleanText(
        Object.prototype.hasOwnProperty.call(payload, "providerReference")
          ? payload.providerReference
          : existingSale.providerReference,
        MAX_REFERENCE_LENGTH
      ) || null;
      const notes = Object.prototype.hasOwnProperty.call(payload, "notes")
        ? cleanText(payload.notes, MAX_NOTES_LENGTH) || null
        : cleanText(existingSale.notes, MAX_NOTES_LENGTH) || null;
      const date = resolveRecordedWaterSaleDate(payload.date, existingSale.date);
      const paidAt = existingSale.paidAt || null;

      if (!quantity) return json(400, { error: "Sale quantity must be greater than zero." });
      if (!date) return json(400, { error: "A valid sale date is required." });
      const commercialAt = resolveWaterCommercialTimestamp(date);
      // Orders saved before customers were required may carry only a name; they
      // can still be edited as long as that name is left unchanged.
      const keepsLegacyCustomerName = !customerId
        && !Number(existingSale.customerId)
        && Boolean(customerName)
        && customerName === (cleanText(existingSale.customerName, MAX_NAME_LENGTH) || null);
      if (!customerId && !keepsLegacyCustomerName) return json(400, CUSTOMER_REQUIRED_ERROR);

      if (customerId) {
        const linkedCustomer = await findOrderCustomer(client, organizationId, customerId);
        if (!linkedCustomer) {
          return json(404, { error: "Linked REEBS customer not found." });
        }
        if (linkedCustomer.deletedAt && customerId !== Number(existingSale.customerId)) {
          return json(409, CUSTOMER_ARCHIVED_ERROR);
        }
        customerName = cleanText(linkedCustomer.name, MAX_NAME_LENGTH) || customerName;
      }

      const dashboard = await buildAuthorizedDashboard({
        includeLinkedProduct: false,
        includePricing: false,
      });
      const availableStock = dashboard.summary.stockOnHand + toAmount(existingSale.quantity);
      if (quantity > availableStock) {
        return json(400, { error: `Not enough ${product.name} in stock for this order.` });
      }

      const pricingBasisChanged = didWaterSalePricingBasisChange(existingSale, {
        quantity,
        saleChannel,
        date,
      });
      const pricingResolutionRequired = pricingBasisChanged;
      if (unitPrice === null || unitPrice === undefined) {
        return json(400, { error: "Sale price is required." });
      }

      const commercialTermsChanged = pricingResolutionRequired || submittedPriceChanged
        || Object.prototype.hasOwnProperty.call(payload, "discountType")
        || Object.prototype.hasOwnProperty.call(payload, "discountValue");
      let discountDetails = null;
      let totalAmount = null;

      await runWaterTransaction(client, async () => {
        await lockWaterSaleCommercialTerms(client, {
          organizationId,
          productKey: product.key,
          saleChannel,
          includePricing: pricingResolutionRequired,
          includeDiscount: commercialTermsChanged,
        });
        await lockWaterInventory(client, organizationId, product.key);
        const lockedSaleRes = await client.query(
          `SELECT quantity, "unitPrice", "saleChannel", date, "updatedAt", "createdAt"
           FROM "waterSale"
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
           FOR UPDATE`,
          [saleId, organizationId, product.key]
        );
        if (lockedSaleRes.rowCount === 0) {
          const missingError = new Error("Water order not found.");
          missingError.statusCode = 404;
          throw missingError;
        }
        const lockedSale = lockedSaleRes.rows[0];
        assertWaterRevision(lockedSale, payload);
        if (
          Number(lockedSale.quantity) !== Number(existingSale.quantity)
          || Number(lockedSale.unitPrice) !== Number(existingSale.unitPrice)
          || normalizeChannel(lockedSale.saleChannel) !== normalizeChannel(existingSale.saleChannel)
          || new Date(lockedSale.date).getTime() !== new Date(existingSale.date).getTime()
          || new Date(lockedSale.updatedAt || 0).getTime()
            !== new Date(existingSale.updatedAt || 0).getTime()
        ) {
          const conflictError = new Error("This Water order changed. Refresh it before saving again.");
          conflictError.statusCode = 409;
          conflictError.code = "WATER_RECORD_CHANGED";
          throw conflictError;
        }
        if (pricingResolutionRequired) {
          const [standardPriceRecord, resolvedUnitCostAtSaleCents] = await Promise.all([
              resolveCurrentWaterSalePrice(client, {
              organizationId,
              productKey: product.key,
              saleChannel,
              quantity,
                forUpdate: true,
            }),
            resolveWaterUnitCostAtSale(client, organizationId, date, product.key),
          ]);
          const priceDecision = resolveWaterPriceDecision({
            standardPriceCents: standardPriceRecord.priceCents,
            submittedPriceCents: submittedUnitPrice,
            hasSubmittedPrice: submittedPriceChanged,
            canOverride: hasPermission(authUser, "water-pricing:manage"),
          });
          if (priceDecision.error) {
            const priceError = new Error(priceDecision.error);
            priceError.statusCode = priceDecision.statusCode || 400;
            if (priceDecision.statusCode === 403) {
              priceError.code = "WATER_PRICE_OVERRIDE_FORBIDDEN";
            }
            throw priceError;
          }
          unitPrice = priceDecision.unitPrice;
          standardUnitPrice = priceDecision.standardUnitPrice;
          unitCostAtSaleCents = resolvedUnitCostAtSaleCents;
          priceOverrideReason = priceDecision.overrideReason;
          priceOverriddenByUserId = priceDecision.isOverride ? createdByUserId : null;
          priceOverriddenAt = priceDecision.isOverride ? new Date().toISOString() : null;
        } else if (submittedPriceChanged) {
          // Correct this record only while retaining its recorded standard and cost snapshot.
          unitPrice = submittedUnitPrice;
          priceOverriddenByUserId = unitPrice !== standardUnitPrice ? createdByUserId : null;
          priceOverriddenAt = unitPrice !== standardUnitPrice ? new Date().toISOString() : null;
        }
        const maximumDiscountBps = commercialTermsChanged && discountType !== "none"
          ? await resolveCommercialValue(client, {
            organizationId,
            businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER,
            key: COMMERCIAL_CONFIG_KEYS.WATER_DISCOUNT_LIMIT_BPS,
            at: commercialAt,
          })
          : null;
        const subtotalAmount = unitPrice * quantity;
        discountDetails = resolveSaleDiscount(
          discountType,
          discountInput,
          subtotalAmount,
          maximumDiscountBps
        );
        if (discountDetails.error) {
          const discountError = new Error(discountDetails.error);
          discountError.statusCode = 400;
          throw discountError;
        }
        totalAmount = subtotalAmount - discountDetails.discountAmount;
        const applications = await loadWaterAppliedCollections(client, organizationId, saleId);
        const settlement = deriveWaterSettlement(existingSale, applications);
        assertWaterCommercialEdit(existingSale, payload, settlement, totalAmount, customerId);
        const lockedDashboard = await buildAuthorizedDashboard({
          includeLinkedProduct: false,
          includePricing: false,
        });
        const lockedAvailableStock =
          lockedDashboard.summary.stockOnHand + toAmount(existingSale.quantity);
        if (quantity > lockedAvailableStock) {
          const stockError = new Error(`Not enough ${product.name} in stock for this order.`);
          stockError.statusCode = 400;
          stockError.code = "INSUFFICIENT_WATER_STOCK";
          throw stockError;
        }
        // Customer, date and payment method belong to the whole order. A line of
        // an order with other active lines cannot change them on its own.
        const orderId = Number(existingSale.orderId) || saleId;
        const siblingLines = await client.query(
          `SELECT COUNT(*)::int AS count
           FROM "waterSale"
           WHERE "organizationId" = $1 AND COALESCE("orderId", id) = $2 AND id <> $3 AND "archivedAt" IS NULL`,
          [organizationId, orderId, saleId]
        );
        const sharesOrder = Number(siblingLines.rows?.[0]?.count) > 0;
        const changesOrderFields = (customerId || null) !== (Number(existingSale.customerId) || null)
          || (customerName || null) !== (cleanText(existingSale.customerName, MAX_NAME_LENGTH) || null)
          || new Date(date).getTime() !== new Date(existingSale.date).getTime()
          || paymentMethod !== normalizePaymentMethod(existingSale.paymentMethod);
        if (sharesOrder && changesOrderFields) {
          throw waterSettlementError(
            "This product is part of an order with other products. Change the customer, date or payment method for the whole order.",
            "WATER_ORDER_SHARED_FIELDS"
          );
        }
        await client.query(
          `UPDATE "waterSale"
         SET "quantity" = $3,
             "saleChannel" = $4,
             "paymentMethod" = $5,
             "paymentStatus" = $6,
             "discountType" = $7,
             "discountValue" = $8,
             "discountAmount" = $9,
             "unitPrice" = $10,
             "standardUnitPrice" = $11,
             "unitCostAtSaleCents" = $12,
             "priceOverrideReason" = $13,
             "priceOverriddenByUserId" = $14,
             "priceOverriddenAt" = $15,
             "totalAmount" = $16,
             "customerId" = $17,
             "customerName" = $18,
             "providerReference" = $19,
             "notes" = $20,
             "date" = $21,
             "paidAt" = $22,
             "updatedAt" = NOW(),
             "updatedByUserId" = $23,
             "updatedByName" = $24
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $25 AND "archivedAt" IS NULL`,
          [
          saleId,
          organizationId,
          quantity,
          saleChannel,
          paymentMethod,
          paymentStatus,
          discountDetails.discountType,
          discountDetails.discountValue,
          discountDetails.discountAmount,
          unitPrice,
          standardUnitPrice,
          unitCostAtSaleCents,
          priceOverrideReason,
          priceOverriddenByUserId,
          priceOverriddenAt,
          totalAmount,
          customerId,
          customerName,
          providerReference,
          notes,
          date,
          paidAt,
          createdByUserId,
            createdByName, product.key,
          ]
        );
        if (!sharesOrder) {
          await client.query(
            `UPDATE "waterOrder"
             SET "customerId" = $3, "customerName" = $4, "saleChannel" = $5, "paymentMethod" = $6,
                 "notes" = $7, "date" = $8, "updatedAt" = NOW(), "updatedByUserId" = $9, "updatedByName" = $10,
                 -- A corrected order date moves the due date by the same terms.
                 "dueDate" = CASE WHEN "dueDate" IS NULL THEN NULL
                   ELSE ($8::timestamptz AT TIME ZONE 'UTC')::date + ("dueDate" - ("date" AT TIME ZONE 'UTC')::date) END
             WHERE id = $1 AND "organizationId" = $2`,
            [orderId, organizationId, customerId, customerName, saleChannel, paymentMethod, notes, date,
              createdByUserId, createdByName]
          );
        }

        if (
          (pricingResolutionRequired || submittedPriceChanged)
          && (
            unitPrice !== existingUnitPrice
            || standardUnitPrice !== Number(existingSale.standardUnitPrice)
          )
        ) {
          await writeAuditLog(client, {
            organizationId,
            userId: createdByUserId,
            action: "WATER_SALE_PRICE_RECALCULATED",
            targetType: "waterSale",
            targetId: String(saleId),
            category: "finance",
            severity: "info",
            status: "ok",
            summary: pricingBasisChanged
              ? "Water sale pricing was recalculated after its pricing basis changed."
              : "Recorded Water sale price was corrected by an owner or admin.",
            actorLabel: createdByName,
            requestId: getEventHeader(event, "x-request-id"),
            ipAddress: getEventIpAddress(event),
            metadata: {
              businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER,
              previousUnitPrice: existingUnitPrice,
              newUnitPrice: unitPrice,
              previousStandardUnitPrice: Number(existingSale.standardUnitPrice) || existingUnitPrice,
              newStandardUnitPrice: standardUnitPrice,
              previousQuantity: Number(existingSale.quantity),
              newQuantity: quantity,
              previousSaleChannel: normalizeChannel(existingSale.saleChannel),
              newSaleChannel: saleChannel,
              previousDate: existingSale.date,
              newDate: date,
            },
          });
        }

        if (!cleanText(existingSale.paymentReference, MAX_REFERENCE_LENGTH)) {
          await client.query(
            `UPDATE "waterSale"
             SET "paymentReference" = $2
             WHERE id = $1 AND "organizationId" = $3 AND "productKey" = $4`,
            [saleId, buildPaymentReference(organizationId, saleId), organizationId, product.key]
          );
        }
        await projectWaterSettlement(client, {
          ...existingSale, id: saleId, organizationId, productKey: product.key, totalAmount,
        }, applications);
      });

      return { statusCode: 200 };
    }

    if (action === "delete_sale") {
      const saleId = Number(payload.saleId ?? payload.id);
      if (!Number.isFinite(saleId) || saleId <= 0) {
        return json(400, { error: "Valid sale id is required." });
      }

      await runWaterTransaction(client, async () => {
        await lockWaterInventory(client, organizationId, product.key);
        const existingRes = await client.query(
          `SELECT id, "totalAmount", "paymentStatus", "updatedAt", "createdAt"
           FROM "waterSale"
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
           FOR UPDATE`,
          [saleId, organizationId, product.key]
        );
        if (existingRes.rowCount === 0) {
          const missingError = new Error("Water order not found.");
          missingError.statusCode = 404;
          throw missingError;
        }
        assertWaterRevision(existingRes.rows[0], payload);
        const settled = deriveWaterSettlement(existingRes.rows[0], await loadWaterAppliedCollections(client, organizationId, saleId));
        if (settled.amountPaidCents > 0) throw waterSettlementError("A collected sale requires reviewed reversal/refund before archival.", "WATER_REFUND_REQUIRED");
        await client.query(
          `UPDATE "waterSale"
           SET "archivedAt" = NOW(),
               "archivedByUserId" = $3,
               "archivedByName" = $4,
               "updatedAt" = NOW(),
               "updatedByUserId" = $3,
               "updatedByName" = $4
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $5 AND "archivedAt" IS NULL`,
          [saleId, organizationId, createdByUserId, createdByName, product.key]
        );
        await client.query(
          `UPDATE "waterOrder" o
           SET "archivedAt" = NOW(), "archivedByUserId" = $3, "archivedByName" = $4,
               "updatedAt" = NOW(), "updatedByUserId" = $3, "updatedByName" = $4
           WHERE o."organizationId" = $1 AND o."archivedAt" IS NULL
             AND o.id = (SELECT COALESCE(s."orderId", s.id) FROM "waterSale" s WHERE s.id = $2 AND s."organizationId" = $1)
             AND NOT EXISTS (
               SELECT 1 FROM "waterSale" line
               WHERE line."organizationId" = $1 AND COALESCE(line."orderId", line.id) = o.id AND line."archivedAt" IS NULL
             )`,
          [organizationId, saleId, createdByUserId, createdByName]
        );
      });

      return { statusCode: 200 };
    }

    if (action === "expense") {
      const category = cleanText(payload.category, MAX_CATEGORY_LENGTH);
      const description = cleanText(payload.description, MAX_DESCRIPTION_LENGTH);
      const amount = parseMoney(payload.amount);
      const notes = cleanText(payload.notes, MAX_NOTES_LENGTH) || null;
      const date = parseDate(payload.date);

      if (!category) return json(400, { error: "Expense category is required." });
      if (!description) return json(400, { error: "Expense description is required." });
      if (!amount) return json(400, { error: "Expense amount must be greater than zero." });
      if (!date) return json(400, { error: "A valid expense date is required." });

      const inserted = await client.query(
        `INSERT INTO "waterExpense" (
          "organizationId",
          "productKey",
          "category",
          "amount",
          "description",
          "notes",
          "date",
          "createdByUserId",
          "createdByName"
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [organizationId, product.key, category, amount, description, notes, date, createdByUserId, createdByName]
      );
        command.recordId = Number(inserted.rows[0].id);

      return { statusCode: 200 };
    }

    if (action === "update_expense") {
      const expenseId = Number(payload.expenseId ?? payload.id);
      if (!Number.isFinite(expenseId) || expenseId <= 0) {
        return json(400, { error: "Valid expense id is required." });
      }

      const existingRes = await client.query(
        `SELECT
           id,
           category,
           amount,
           description,
           notes,
           date, "updatedAt", "createdAt"
         FROM "waterExpense"
         WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
         FOR UPDATE`,
        [expenseId, organizationId, product.key]
      );

      if (existingRes.rowCount === 0) {
        return json(404, { error: "Water expense not found." });
      }

      const existingExpense = existingRes.rows?.[0] || null;
      assertWaterRevision(existingExpense, payload);
      const category = cleanText(
        Object.prototype.hasOwnProperty.call(payload, "category")
          ? payload.category
          : existingExpense.category,
        MAX_CATEGORY_LENGTH
      );
      const description = cleanText(
        Object.prototype.hasOwnProperty.call(payload, "description")
          ? payload.description
          : existingExpense.description,
        MAX_DESCRIPTION_LENGTH
      );
      const amount = Object.prototype.hasOwnProperty.call(payload, "amount")
        ? parseMoney(payload.amount)
        : Math.max(0, Number(existingExpense.amount) || 0);
      const notes = Object.prototype.hasOwnProperty.call(payload, "notes")
        ? cleanText(payload.notes, MAX_NOTES_LENGTH) || null
        : cleanText(existingExpense.notes, MAX_NOTES_LENGTH) || null;
      const date = parseDate(payload.date || existingExpense.date);

      if (!category) return json(400, { error: "Expense category is required." });
      if (!description) return json(400, { error: "Expense description is required." });
      if (!amount) return json(400, { error: "Expense amount must be greater than zero." });
      if (!date) return json(400, { error: "A valid expense date is required." });

      await client.query(
        `UPDATE "waterExpense"
         SET "category" = $3,
             "amount" = $4,
             "description" = $5,
             "notes" = $6,
             "date" = $7
         WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $8 AND "archivedAt" IS NULL`,
        [expenseId, organizationId, category, amount, description, notes, date, product.key]
      );

      return { statusCode: 200 };
    }

    if (action === "delete_expense") {
      const expenseId = Number(payload.expenseId ?? payload.id);
      if (!Number.isFinite(expenseId) || expenseId <= 0) {
        return json(400, { error: "Valid expense id is required." });
      }

      const existingRes = await client.query(
        `SELECT id, "updatedAt", "createdAt"
         FROM "waterExpense"
         WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
         FOR UPDATE`,
        [expenseId, organizationId, product.key]
      );

      if (existingRes.rowCount === 0) {
        return json(404, { error: "Water expense not found." });
      }

      assertWaterRevision(existingRes.rows[0], payload);
      await client.query(
        `UPDATE "waterExpense"
         SET "archivedAt" = NOW(),
             "archivedByUserId" = $3,
             "archivedByName" = $4
         WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $5 AND "archivedAt" IS NULL`,
        [expenseId, organizationId, createdByUserId, createdByName, product.key]
      );

      return { statusCode: 200 };
    }

    if (action === "adjustment") {
      const quantityDelta = parseSignedInteger(payload.quantityDelta);
      const reason = cleanText(payload.reason, MAX_REASON_LENGTH);
      const notes = cleanText(payload.notes, MAX_NOTES_LENGTH) || null;
      const date = parseDate(payload.date);

      if (!quantityDelta) return json(400, { error: "Stock correction cannot be zero." });
      if (!reason) return json(400, { error: "A reason is required for stock corrections." });
      if (!date) return json(400, { error: "A valid correction date is required." });

      await runWaterTransaction(client, async () => {
        await lockWaterInventory(client, organizationId, product.key);
        const dashboard = await buildAuthorizedDashboard({
          includeLinkedProduct: false,
          includePricing: false,
        });
        if (quantityDelta < 0 && Math.abs(quantityDelta) > dashboard.summary.stockOnHand) {
          const stockError = new Error("Stock correction would push quantity below zero.");
          stockError.statusCode = 400;
          stockError.code = "INVALID_WATER_STOCK";
          throw stockError;
        }
        const inserted = await client.query(
          `INSERT INTO "waterAdjustment" (
          "organizationId",
          "productKey",
          "productName",
          "quantityDelta",
          "reason",
          "notes",
          "date",
          "createdByUserId",
          "createdByName"
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [
            organizationId,
            product.key,
            product.name,
            quantityDelta,
            reason,
            notes,
            date,
            createdByUserId,
            createdByName,
          ]
        );
        command.recordId = Number(inserted.rows[0].id);
      });

      return { statusCode: 200 };
    }

    if (action === "update_adjustment") {
      const adjustmentId = Number(payload.adjustmentId ?? payload.id);
      if (!Number.isFinite(adjustmentId) || adjustmentId <= 0) {
        return json(400, { error: "Valid correction id is required." });
      }

      const existingRes = await client.query(
        `SELECT
           id,
           "quantityDelta",
           reason,
           notes,
           date
         FROM "waterAdjustment"
         WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
         LIMIT 1`,
        [adjustmentId, organizationId, product.key]
      );

      if (existingRes.rowCount === 0) {
        return json(404, { error: "Water correction not found." });
      }

      const existingAdjustment = existingRes.rows?.[0] || null;
      const quantityDelta = Object.prototype.hasOwnProperty.call(payload, "quantityDelta")
        ? parseSignedInteger(payload.quantityDelta)
        : parseSignedInteger(existingAdjustment.quantityDelta);
      const reason = cleanText(
        Object.prototype.hasOwnProperty.call(payload, "reason")
          ? payload.reason
          : existingAdjustment.reason,
        MAX_REASON_LENGTH
      );
      const notes = Object.prototype.hasOwnProperty.call(payload, "notes")
        ? cleanText(payload.notes, MAX_NOTES_LENGTH) || null
        : cleanText(existingAdjustment.notes, MAX_NOTES_LENGTH) || null;
      const date = parseDate(payload.date || existingAdjustment.date);

      if (!quantityDelta) return json(400, { error: "Stock correction cannot be zero." });
      if (!reason) return json(400, { error: "A reason is required for stock corrections." });
      if (!date) return json(400, { error: "A valid correction date is required." });

      await runWaterTransaction(client, async () => {
        await lockWaterInventory(client, organizationId, product.key);
        const lockedAdjustmentRes = await client.query(
          `SELECT "quantityDelta", reason, notes, date, "updatedAt", "createdAt"
           FROM "waterAdjustment"
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
           FOR UPDATE`,
          [adjustmentId, organizationId, product.key]
        );
        if (lockedAdjustmentRes.rowCount === 0) {
          const missingError = new Error("Water correction not found.");
          missingError.statusCode = 404;
          throw missingError;
        }
        const lockedAdjustment = lockedAdjustmentRes.rows[0];
        assertWaterRevision(lockedAdjustment, payload);
        if (
          Number(lockedAdjustment.quantityDelta) !== Number(existingAdjustment.quantityDelta)
          || String(lockedAdjustment.reason || "") !== String(existingAdjustment.reason || "")
          || String(lockedAdjustment.notes || "") !== String(existingAdjustment.notes || "")
          || new Date(lockedAdjustment.date).getTime() !== new Date(existingAdjustment.date).getTime()
        ) {
          const conflictError = new Error("This Water correction changed. Refresh it before saving again.");
          conflictError.statusCode = 409;
          conflictError.code = "WATER_RECORD_CHANGED";
          throw conflictError;
        }
        const dashboard = await buildAuthorizedDashboard({
          includeLinkedProduct: false,
          includePricing: false,
        });
        const stockWithoutExisting =
          dashboard.summary.stockOnHand - toAmount(existingAdjustment.quantityDelta);
        if (stockWithoutExisting + quantityDelta < 0) {
          const stockError = new Error("Stock correction would push quantity below zero.");
          stockError.statusCode = 400;
          stockError.code = "INVALID_WATER_STOCK";
          throw stockError;
        }
        await client.query(
          `UPDATE "waterAdjustment"
           SET "quantityDelta" = $3,
               "reason" = $4,
               "notes" = $5,
               "date" = $6
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $7`,
          [adjustmentId, organizationId, quantityDelta, reason, notes, date, product.key]
        );
      });

      return { statusCode: 200 };
    }

    if (action === "delete_adjustment") {
      const adjustmentId = Number(payload.adjustmentId ?? payload.id);
      if (!Number.isFinite(adjustmentId) || adjustmentId <= 0) {
        return json(400, { error: "Valid correction id is required." });
      }

      await runWaterTransaction(client, async () => {
        await lockWaterInventory(client, organizationId, product.key);
        const existingRes = await client.query(
          `SELECT id, "quantityDelta", "updatedAt", "createdAt"
           FROM "waterAdjustment"
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL
           FOR UPDATE`,
          [adjustmentId, organizationId, product.key]
        );
        if (existingRes.rowCount === 0) {
          const missingError = new Error("Water correction not found.");
          missingError.statusCode = 404;
          throw missingError;
        }
        const existingAdjustment = existingRes.rows[0];
        assertWaterRevision(existingAdjustment, payload);
        const dashboard = await buildAuthorizedDashboard({
          includeLinkedProduct: false,
          includePricing: false,
        });
        const stockWithoutExisting =
          dashboard.summary.stockOnHand - toAmount(existingAdjustment.quantityDelta);
        if (stockWithoutExisting < 0) {
          const stockError = new Error("Undoing this correction would push stock below zero.");
          stockError.statusCode = 400;
          stockError.code = "INVALID_WATER_STOCK";
          throw stockError;
        }
        await client.query(
          `UPDATE "waterAdjustment" SET "archivedAt" = NOW(), "archivedByUserId" = $4, "archivedByName" = $5
           WHERE id = $1 AND "organizationId" = $2 AND "productKey" = $3 AND "archivedAt" IS NULL`,
          [adjustmentId, organizationId, product.key, createdByUserId, createdByName]
        );
      });

      return { statusCode: 200 };
    }

    return json(400, { error: "Unsupported Water action." });
    }, respondWithDashboard);
  } catch (err) {
    const failure = getWaterActionError(err);
    logger.error({
      requestId: getEventHeader(event, "x-request-id") || event.requestId,
      code: err?.code,
      statusCode: failure.statusCode,
      eventName: "water.action.failed",
    }, "Water request failed");
    return json(failure.statusCode, failure.payload, failure.options);
  } finally {
    await client.end().catch(() => {});
  }
}
