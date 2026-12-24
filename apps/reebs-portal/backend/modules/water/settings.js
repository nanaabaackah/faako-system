// Water Settings (RW-10): credit terms, payment methods for new orders, and
// each product's display name and bulk threshold. Terms and methods are
// effective-dated commercial configuration, so a change applies from now and
// never rewrites an order; due dates and prices are already stored per order.
import {
  COMMERCIAL_BUSINESS_UNITS,
  COMMERCIAL_CONFIG_KEYS,
  resolveCommercialConfiguration,
  scheduleCommercialRule,
} from "../../functions/_shared/commercialConfig.js";
import { writeAuditLog } from "../../functions/_shared/auditLog.js";
import { WATER_PRODUCTS, getWaterProduct } from "@faako/water-domain/waterProducts";
import {
  WATER_DEFAULT_SETTINGS,
  WATER_MAX_BULK_THRESHOLD,
  WATER_MAX_CREDIT_TERMS_DAYS,
  WATER_PRODUCT_NAME_LENGTH,
} from "@faako/water-domain/waterSettings";
import { waterSettlementError } from "./settlement.js";

const DEFAULT_BULK_THRESHOLD = 10;
const SETTINGS = Object.freeze([
  { field: "creditTermsDays", key: COMMERCIAL_CONFIG_KEYS.WATER_CREDIT_TERMS_DAYS,
    fallback: WATER_DEFAULT_SETTINGS.creditTermsDays },
  { field: "momo", key: COMMERCIAL_CONFIG_KEYS.WATER_MOMO_ENABLED, fallback: true },
  { field: "credit", key: COMMERCIAL_CONFIG_KEYS.WATER_PAY_LATER_ENABLED, fallback: true },
]);

const resolveSetting = async (client, organizationId, key, fallback, at) => {
  try {
    return (await resolveCommercialConfiguration(client, {
      organizationId, businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER, key, at,
    })).value;
  } catch (error) {
    // Never set: the Water default. Overlapping or corrupt rows still fail closed.
    if (error?.code === "MISSING_COMMERCIAL_CONFIGURATION") return fallback;
    throw error;
  }
};

// One connection runs one query at a time, so settings are read in turn.
export const loadWaterSettings = async (client, organizationId, at = new Date()) => {
  const values = {};
  for (const setting of SETTINGS) {
    values[setting.field] = await resolveSetting(client, organizationId, setting.key, setting.fallback, at);
  }
  const configs = (await client.query(
    `SELECT "productKey", "productName", "bulkThreshold" FROM "waterProductConfig"
     WHERE "organizationId" = $1`,
    [organizationId]
  )).rows || [];
  const configByKey = new Map(configs.map((row) => [row.productKey, row]));
  return {
    currency: WATER_DEFAULT_SETTINGS.currency,
    timeZone: WATER_DEFAULT_SETTINGS.timeZone,
    creditTermsDays: values.creditTermsDays,
    paymentMethods: { cash: true, momo: values.momo, credit: values.credit },
    products: WATER_PRODUCTS.map((product) => {
      const config = configByKey.get(product.key);
      const name = String(config?.productName || "").trim();
      return {
        key: product.key, defaultName: product.name, name: name || product.name,
        bulkThreshold: Math.max(1, Math.round(Number(config?.bulkThreshold) || DEFAULT_BULK_THRESHOLD)),
      };
    }),
  };
};

// Product display names; keys, pack sizes and units stay in code.
export const withWaterProductNames = (products, settings) => (products || []).map((product) => ({
  ...product,
  name: settings?.products?.find((entry) => entry.key === product.key)?.name || product.name,
}));

const invalid = (message, code = "WATER_SETTINGS_INVALID") => waterSettlementError(message, code, 400);

const parseWholeNumber = (value, { min, max, message }) => {
  const text = typeof value === "number" ? String(value) : String(value ?? "").trim();
  if (!/^\d+$/.test(text)) throw invalid(message);
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) throw invalid(message);
  return parsed;
};

const parseFlag = (value, label) => {
  if (typeof value !== "boolean") throw invalid(`Choose whether ${label} is offered on new orders.`);
  return value;
};

const cleanName = (value) => Array.from(String(value ?? ""))
  .filter((character) => {
    const code = character.charCodeAt(0);
    return code >= 32 && code !== 127;
  })
  .join("").replace(/\s+/g, " ").trim();

// The whole form is sent each time; every field is checked before anything is saved.
export const parseWaterSettingsUpdate = (payload = {}) => {
  const methods = payload.paymentMethods && typeof payload.paymentMethods === "object" ? payload.paymentMethods : {};
  const creditTermsDays = parseWholeNumber(payload.creditTermsDays, {
    min: 0, max: WATER_MAX_CREDIT_TERMS_DAYS,
    message: `Credit terms must be a whole number of days from 0 to ${WATER_MAX_CREDIT_TERMS_DAYS}.`,
  });
  const momo = parseFlag(methods.momo, "MoMo");
  const credit = parseFlag(methods.credit, "pay later");
  const submitted = Array.isArray(payload.products) ? payload.products : [];
  if (submitted.length !== WATER_PRODUCTS.length) throw invalid("Send the settings for every Water product.");
  const seenKeys = new Set();
  const seenNames = new Set();
  const products = submitted.map((entry) => {
    const product = getWaterProduct(entry?.key);
    if (!product || seenKeys.has(product.key)) throw invalid("Unknown Water product.", "INVALID_WATER_PRODUCT");
    seenKeys.add(product.key);
    const name = cleanName(entry.name) || product.name;
    if (name.length < WATER_PRODUCT_NAME_LENGTH.min || name.length > WATER_PRODUCT_NAME_LENGTH.max) {
      throw invalid(`Product names must be ${WATER_PRODUCT_NAME_LENGTH.min} to ${WATER_PRODUCT_NAME_LENGTH.max} characters.`);
    }
    if (seenNames.has(name.toLowerCase())) throw invalid("Give each product a different name.");
    seenNames.add(name.toLowerCase());
    const bulkThreshold = parseWholeNumber(entry.bulkThreshold, {
      min: 1, max: WATER_MAX_BULK_THRESHOLD,
      message: `The bulk price starts at a whole number of packs from 1 to ${WATER_MAX_BULK_THRESHOLD}.`,
    });
    return { key: product.key, name, bulkThreshold };
  });
  return { creditTermsDays, paymentMethods: { momo, credit }, products };
};

// Runs inside runWaterCommand's transaction. Only changed values are written,
// and one audit event records every change with its old and new value.
export const updateWaterSettings = async (client, { organizationId, actorId, actorName, requestId, payload, now = new Date() }) => {
  const next = parseWaterSettingsUpdate(payload);
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`water-settings:${organizationId}`]);
  const current = await loadWaterSettings(client, organizationId, now);
  const changes = [];
  const scheduled = [
    ["creditTermsDays", COMMERCIAL_CONFIG_KEYS.WATER_CREDIT_TERMS_DAYS, current.creditTermsDays, next.creditTermsDays],
    ["paymentMethods.momo", COMMERCIAL_CONFIG_KEYS.WATER_MOMO_ENABLED, current.paymentMethods.momo, next.paymentMethods.momo],
    ["paymentMethods.credit", COMMERCIAL_CONFIG_KEYS.WATER_PAY_LATER_ENABLED, current.paymentMethods.credit, next.paymentMethods.credit],
  ];
  for (const [setting, key, from, to] of scheduled) {
    if (from === to) continue;
    const { record } = await scheduleCommercialRule(client, {
      organizationId, actorId, now,
      payload: { businessUnit: COMMERCIAL_BUSINESS_UNITS.WATER, key, value: to, description: "Changed in Water Settings." },
    });
    changes.push({ setting, from, to, configurationId: record.id });
  }
  for (const product of next.products) {
    const before = current.products.find((entry) => entry.key === product.key);
    const nameChanged = before.name !== product.name;
    const thresholdChanged = before.bulkThreshold !== product.bulkThreshold;
    if (!nameChanged && !thresholdChanged) continue;
    await client.query(
      `INSERT INTO "waterProductConfig" ("organizationId", "productKey", "productName", "bulkThreshold",
         "updatedByUserId", "updatedByName", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT ("organizationId", "productKey") DO UPDATE
         SET "productName" = EXCLUDED."productName", "bulkThreshold" = EXCLUDED."bulkThreshold",
             "updatedByUserId" = EXCLUDED."updatedByUserId", "updatedByName" = EXCLUDED."updatedByName",
             "updatedAt" = NOW()`,
      [organizationId, product.key, product.name, product.bulkThreshold, actorId, actorName || null]
    );
    if (nameChanged) changes.push({ setting: `products.${product.key}.name`, from: before.name, to: product.name });
    if (thresholdChanged) {
      changes.push({ setting: `products.${product.key}.bulkThreshold`, from: before.bulkThreshold, to: product.bulkThreshold });
    }
  }
  if (!changes.length) throw invalid("Nothing changed.", "WATER_SETTINGS_UNCHANGED");
  await writeAuditLog(client, {
    organizationId, userId: actorId, actorLabel: actorName, requestId,
    action: "WATER_SETTINGS_UPDATED", targetType: "waterSettings", targetId: String(organizationId),
    category: "admin", status: "ok", summary: "Water settings changed.",
    metadata: { businessUnit: "WATER", effectiveFrom: now.toISOString(), changes },
  });
  return { changes, settings: await loadWaterSettings(client, organizationId, now) };
};
