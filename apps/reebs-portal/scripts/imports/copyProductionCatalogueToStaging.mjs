#!/usr/bin/env node

// Copies the production catalogue into the staging database so Stock can be
// tested against realistic items. The source is the production API's public
// catalogue (GET /api/inventory and the rental endpoints): it carries no
// customer data, no cost prices and no supplier details, and it needs no
// production credentials. Writes are insert-only and run only inside the
// Railway staging service with --apply --confirm-staging.

import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";

const APPLY_FLAG = "--apply";
const CONFIRM_FLAG = "--confirm-staging";
const CHECK_FLAG = "--check-staging";
const SOURCE_FLAG = "--source=";
const SOURCE_DIR_FLAG = "--source-dir=";

export const DEFAULT_SOURCE_URL = "https://api.reebspartythemes.com";
export const COPY_KEY_PREFIX = "production-catalogue-copy-v1";
export const COPY_SOURCE_TYPE = "PRODUCTION_CATALOGUE_COPY";

const SOURCE_FILES = {
  inventory: "inventory",
  bouncyCastles: "bouncy_castles",
  indoorGames: "indoor_games",
  machines: "machines",
};

const cleanText = (value) => String(value ?? "").trim();
const optionalText = (value) => cleanText(value) || null;
const toInteger = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
};
const optionalInteger = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
};
// The public catalogue returns prices in cedis ("120.00"); the database stores pesewas.
export const cedisToPesewas = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : null;
};
const slugify = (value) =>
  cleanText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const asArray = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.data)) return payload.data;
  return null;
};

export const buildCatalogueCopyPlan = ({ inventory, bouncyCastles = [], indoorGames = [], machines = [] }) => {
  const rows = asArray(inventory);
  if (!rows) throw new Error("Catalogue copy refused: the source inventory is not a list.");

  const products = [];
  const skipped = [];
  const seenSkus = new Set();
  const skuBySourceId = new Map();
  const categories = new Map();

  for (const row of rows) {
    const sku = cleanText(row?.sku).toUpperCase();
    const name = cleanText(row?.name);
    const price = cedisToPesewas(row?.price);
    if (!sku || !name) {
      skipped.push({ sku: sku || null, reason: "missing sku or name" });
      continue;
    }
    if (seenSkus.has(sku)) {
      skipped.push({ sku, reason: "duplicate sku in source" });
      continue;
    }
    if (price === null || price < 0) {
      skipped.push({ sku, reason: "invalid price" });
      continue;
    }
    seenSkus.add(sku);
    skuBySourceId.set(Number(row.id), sku);

    const categoryName = cleanText(row.sourceCategoryName);
    const categorySlug = cleanText(row.sourceCategorySlug) || slugify(categoryName);
    if (categorySlug && categoryName) categories.set(categorySlug, { slug: categorySlug, name: categoryName });

    const variants = [];
    for (const variant of Array.isArray(row.variants) ? row.variants : []) {
      const variantSku = cleanText(variant?.sku).toUpperCase();
      if (!variantSku) {
        skipped.push({ sku: `${sku} (variant)`, reason: "variant missing sku" });
        continue;
      }
      variants.push({
        sku: variantSku,
        variantName: optionalText(variant.variantName),
        variantNumber: optionalText(variant.variantNumber),
        color: optionalText(variant.color),
        size: optionalText(variant.size),
        stockQty: Math.max(0, toInteger(variant.stockQty)),
        reorderLevel: Math.max(0, toInteger(variant.reorderLevel, 2)),
        priceOverride: cedisToPesewas(variant.priceOverride),
        status: cleanText(variant.status) || "active",
      });
    }

    products.push({
      sku,
      name,
      description: optionalText(row.description),
      itemType: cleanText(row.itemType) || "STANDARD",
      categorySlug: categorySlug || null,
      sourceCategoryCode: cleanText(row.sourceCategoryCode).toUpperCase() || "INVENTORY",
      specificCategory: optionalText(row.specificCategory),
      rate: optionalText(row.rate),
      page: optionalText(row.page),
      age: optionalText(row.age),
      price,
      currency: cleanText(row.currency) || "GHS",
      stock: Math.max(0, toInteger(row.quantity)),
      isActive: row.status !== false,
      imageUrl: optionalText(row.imageUrl ?? row.image),
      attendantsNeeded: optionalInteger(row.attendantsNeeded),
      variants,
      relationship: null,
    });
  }

  const productsBySku = new Map(products.map((product) => [product.sku, product]));
  const attach = (list, type, build) => {
    for (const entry of asArray(list) || []) {
      const sku = skuBySourceId.get(Number(entry?.productId));
      const product = sku ? productsBySku.get(sku) : null;
      if (!product) {
        skipped.push({ sku: null, reason: `${type} "${cleanText(entry?.name)}" has no matching catalogue item` });
        continue;
      }
      product.relationship = { type, ...build(entry) };
    }
  };
  attach(bouncyCastles, "bouncyCastle", (entry) => ({
    capacity: optionalText(entry.capacity),
    recommendedAge: optionalText(entry.recommendedAge),
    priceRange: optionalText(entry.priceRange),
    motorsToPump: optionalInteger(entry.motorsToPump),
    bestFor: optionalText(entry.bestFor),
    features: optionalText(entry.features),
    image: optionalText(entry.image),
    images: Array.isArray(entry.images) ? entry.images.map(cleanText).filter(Boolean) : [],
  }));
  attach(indoorGames, "indoorGame", (entry) => ({
    quantity: optionalInteger(entry.quantity),
    price: optionalInteger(entry.price),
    rate: optionalText(entry.rate),
    availability: optionalText(entry.availability),
    category: optionalText(entry.category),
    image: optionalText(entry.image),
    page: optionalText(entry.page),
    piecesTotal: optionalInteger(entry.piecesTotal),
    piecesMissing: optionalInteger(entry.piecesMissing),
  }));
  attach(machines, "machine", (entry) => ({
    quantity: optionalInteger(entry.quantity),
    price: optionalInteger(entry.price),
    rate: optionalText(entry.rate),
    availability: optionalText(entry.availability),
    category: optionalText(entry.category),
    image: optionalText(entry.image),
    page: optionalText(entry.page),
    power: optionalText(entry.power),
    notes: optionalText(entry.notes),
  }));

  return { products, categories: [...categories.values()], skipped };
};

export const summarizeCatalogueCopyPlan = (plan) => {
  const byCategory = {};
  const relationships = { bouncyCastle: 0, indoorGame: 0, machine: 0 };
  for (const product of plan.products) {
    byCategory[product.sourceCategoryCode] = (byCategory[product.sourceCategoryCode] || 0) + 1;
    if (product.relationship) relationships[product.relationship.type] += 1;
  }
  return {
    products: plan.products.length,
    activeProducts: plan.products.filter((product) => product.isActive).length,
    variants: plan.products.reduce((sum, product) => sum + product.variants.length, 0),
    stockUnits: plan.products.reduce((sum, product) => sum + product.stock, 0),
    categories: plan.categories.length,
    byCategory,
    relationships,
    skipped: plan.skipped.length,
    skippedExamples: plan.skipped.slice(0, 10),
  };
};

const resolveCategoryIds = async (client, organizationId, categories, { create }) => {
  const existing = await client.query(
    `SELECT id, slug FROM "sourceCategory" WHERE "organizationId" = $1`,
    [organizationId]
  );
  const ids = new Map(existing.rows.map((row) => [row.slug, Number(row.id)]));
  let created = 0;
  for (const category of categories) {
    if (ids.has(category.slug) || !create) continue;
    const inserted = await client.query(
      `INSERT INTO "sourceCategory" ("organizationId", name, slug, "isActive", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, TRUE, NOW(), NOW())
       RETURNING id`,
      [organizationId, category.name, category.slug]
    );
    ids.set(category.slug, Number(inserted.rows[0].id));
    created += 1;
  }
  return { ids, created };
};

const insertProduct = async (client, organizationId, product, sourceCategoryId) => {
  const result = await client.query(
    `INSERT INTO "product" (
       "organizationId", sku, name, description, "itemType", "sourceCategoryId",
       "sourceCategoryCode", "specificCategory", rate, page, age, price, currency, stock,
       "isActive", "imageUrl", "attendantsNeeded", "lastUpdatedAt", "createdAt", "updatedAt"
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,NOW(),NOW(),NOW())
     ON CONFLICT ("organizationId", sku) DO NOTHING
     RETURNING id`,
    [
      organizationId, product.sku, product.name, product.description, product.itemType,
      sourceCategoryId, product.sourceCategoryCode, product.specificCategory, product.rate,
      product.page, product.age, product.price, product.currency, product.stock,
      product.isActive, product.imageUrl, product.attendantsNeeded,
    ]
  );
  return result.rowCount > 0 ? Number(result.rows[0].id) : null;
};

const insertOpeningMovement = async (client, organizationId, productId, product) => {
  if (product.stock <= 0) return false;
  const result = await client.query(
    `INSERT INTO "stockMovement" (
       "organizationId", "productId", type, quantity, notes, reference, date,
       "performedByName", "idempotencyKey", "sourceType", "sourceId",
       "previousStock", "resultingStock", "createdAt"
     ) VALUES ($1,$2,'StockIn',$3,$4,'Production catalogue copy',NOW(),'Staging catalogue copy',$5,$6,$7,0,$3,NOW())
     ON CONFLICT ("organizationId", "idempotencyKey") DO NOTHING`,
    [
      organizationId, productId, product.stock,
      `Opening balance copied from the production public catalogue for ${product.sku}.`,
      `${COPY_KEY_PREFIX}:${product.sku}`, COPY_SOURCE_TYPE, product.sku,
    ]
  );
  return result.rowCount > 0;
};

const insertVariant = async (client, organizationId, productId, variant) => {
  const result = await client.query(
    `INSERT INTO "inventoryVariant" (
       "organizationId", "inventoryItemId", sku, "variantName", "variantNumber", color, size,
       "stockQty", "reservedQty", "reorderLevel", "priceOverride", status, "createdAt", "updatedAt"
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,$11,NOW(),NOW())
     ON CONFLICT ("organizationId", sku) DO NOTHING`,
    [
      organizationId, productId, variant.sku, variant.variantName, variant.variantNumber,
      variant.color, variant.size, variant.stockQty, variant.reorderLevel, variant.priceOverride,
      variant.status,
    ]
  );
  return result.rowCount > 0;
};

const insertRelationship = async (client, organizationId, productId, product) => {
  const relation = product.relationship;
  if (!relation) return false;
  if (relation.type === "bouncyCastle") {
    const result = await client.query(
      `INSERT INTO bouncy_castles (
         "organizationId", "bouncerId", name, "productId", capacity, "recommendedAge",
         "priceRange", "motorsToPump", "bestFor", features, image, images, "createdAt", "updatedAt"
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW(),NOW())
       ON CONFLICT ("productId") DO NOTHING`,
      [
        organizationId, `BOUN-${String(productId).padStart(6, "0")}`, product.name, productId,
        relation.capacity, relation.recommendedAge, relation.priceRange, relation.motorsToPump,
        relation.bestFor, relation.features, relation.image, relation.images,
      ]
    );
    return result.rowCount > 0;
  }
  const table = relation.type === "indoorGame" ? "indoor_games" : "machines";
  const extraColumns = relation.type === "indoorGame"
    ? ['"piecesTotal"', '"piecesMissing"']
    : ["power", "notes"];
  const extraValues = relation.type === "indoorGame"
    ? [relation.piecesTotal, relation.piecesMissing]
    : [relation.power, relation.notes];
  const result = await client.query(
    `INSERT INTO ${table} (
       "organizationId", name, "productId", quantity, price, rate, availability,
       category, image, page, ${extraColumns.join(", ")}, "createdAt", "updatedAt"
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW(),NOW())
     ON CONFLICT ("productId") DO NOTHING`,
    [
      organizationId, product.name, productId, relation.quantity ?? product.stock,
      relation.price, relation.rate, relation.availability, relation.category, relation.image,
      relation.page, ...extraValues,
    ]
  );
  return result.rowCount > 0;
};

const assertOrganization = async (client, organizationId) => {
  const organization = await client.query(`SELECT id FROM organization WHERE id = $1 LIMIT 1`, [organizationId]);
  if (organization.rowCount !== 1) {
    throw new Error("Catalogue copy refused: the configured staging organization was not found.");
  }
};

export const checkCatalogueCopy = async (client, organizationId, plan) => {
  await client.query("BEGIN READ ONLY");
  try {
    await assertOrganization(client, organizationId);
    const existing = await client.query(
      `SELECT sku FROM "product" WHERE "organizationId" = $1 AND sku = ANY($2::text[])`,
      [organizationId, plan.products.map((product) => product.sku)]
    );
    const totals = await client.query(
      `SELECT COUNT(*)::int AS products FROM "product" WHERE "organizationId" = $1`,
      [organizationId]
    );
    const { ids } = await resolveCategoryIds(client, organizationId, plan.categories, { create: false });
    await client.query("COMMIT");
    const existingSkus = new Set(existing.rows.map((row) => row.sku));
    const missing = plan.products.filter((product) => !existingSkus.has(product.sku));
    return {
      readOnly: true,
      organizationId,
      stagingProductsNow: totals.rows[0].products,
      alreadyPresent: existingSkus.size,
      toInsert: missing.length,
      stockUnitsToInsert: missing.reduce((sum, product) => sum + product.stock, 0),
      categoriesToCreate: plan.categories.filter((category) => !ids.has(category.slug)).length,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};

export const applyCatalogueCopy = async (client, organizationId, plan) => {
  const result = {
    createdProducts: 0,
    existingProducts: 0,
    createdCategories: 0,
    variants: 0,
    openingMovements: 0,
    relationships: 0,
  };
  // The portal's own variant schema check: adds "variantName" and the unique index
  // that includes it, exactly as the running API does. It runs before BEGIN because
  // it logs and skips failed statements, which would abort an open transaction.
  const { ensureInventoryVariantSchema } = await import("../../backend/functions/_shared/inventoryExtensions.js");
  await ensureInventoryVariantSchema(client);
  await client.query("BEGIN");
  try {
    await assertOrganization(client, organizationId);
    const { ids, created } = await resolveCategoryIds(client, organizationId, plan.categories, { create: true });
    result.createdCategories = created;
    for (const product of plan.products) {
      const productId = await insertProduct(
        client, organizationId, product, product.categorySlug ? ids.get(product.categorySlug) ?? null : null
      );
      // Existing items are left exactly as they are: no stock, price or variant changes.
      if (!productId) {
        result.existingProducts += 1;
        continue;
      }
      result.createdProducts += 1;
      if (await insertOpeningMovement(client, organizationId, productId, product)) result.openingMovements += 1;
      for (const variant of product.variants) {
        if (await insertVariant(client, organizationId, productId, variant)) result.variants += 1;
      }
      if (await insertRelationship(client, organizationId, productId, product)) result.relationships += 1;
    }
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};

export const requireStagingTarget = (env = process.env) => {
  const appEnvironment = cleanText(env.APP_ENV).toLowerCase();
  const railwayEnvironment = cleanText(env.RAILWAY_ENVIRONMENT_NAME).toLowerCase();
  if (appEnvironment !== "staging" || railwayEnvironment !== "staging") {
    throw new Error("Catalogue copy refused: APP_ENV and RAILWAY_ENVIRONMENT_NAME must both be staging.");
  }
  const organizationId = Number(env.REEBS_PUBLIC_ORGANIZATION_ID || env.PUBLIC_ORGANIZATION_ID);
  if (!Number.isSafeInteger(organizationId) || organizationId <= 0) {
    throw new Error("Catalogue copy refused: REEBS_PUBLIC_ORGANIZATION_ID or PUBLIC_ORGANIZATION_ID must be a positive integer.");
  }
  return organizationId;
};

const readFlag = (prefix) => {
  const match = process.argv.find((argument) => argument.startsWith(prefix));
  return match ? match.slice(prefix.length) : "";
};

const loadSource = async () => {
  const sourceDir = readFlag(SOURCE_DIR_FLAG);
  const source = {};
  if (sourceDir) {
    for (const [key, name] of Object.entries(SOURCE_FILES)) {
      const filePath = path.join(sourceDir, `${name}.json`);
      source[key] = fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, "utf8")) : [];
    }
    return { origin: `file:${sourceDir}`, source };
  }
  const baseUrl = new URL(readFlag(SOURCE_FLAG) || process.env.REEBS_CATALOGUE_SOURCE_URL || DEFAULT_SOURCE_URL).origin;
  for (const [key, name] of Object.entries(SOURCE_FILES)) {
    const response = await fetch(`${baseUrl}/api/${name}`, {
      headers: { Accept: "application/json", "User-Agent": "reebs-staging-catalogue-copy" },
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`Catalogue copy refused: ${baseUrl}/api/${name} answered ${response.status}.`);
    source[key] = await response.json();
  }
  return { origin: baseUrl, source };
};

const createStagingClient = async () => {
  const { DATABASE_URL, resolvePgSslConfig } = await import("../../runtimeEnv.js");
  if (!DATABASE_URL) throw new Error("Catalogue copy refused: the staging DATABASE_URL is unavailable.");
  const { Client } = await import("pg");
  return new Client({
    connectionString: DATABASE_URL,
    ssl: resolvePgSslConfig(),
    connectionTimeoutMillis: 10_000,
    statement_timeout: 120_000,
    application_name: "reebs-staging-catalogue-copy",
  });
};

const main = async () => {
  if (process.argv.includes(CHECK_FLAG) && process.argv.includes(APPLY_FLAG)) {
    throw new Error(`Use either ${CHECK_FLAG} or ${APPLY_FLAG}, not both.`);
  }
  if (process.argv.includes(APPLY_FLAG) && !process.argv.includes(CONFIRM_FLAG)) {
    throw new Error(`Catalogue copy refused: ${CONFIRM_FLAG} is required with ${APPLY_FLAG}.`);
  }
  const { origin, source } = await loadSource();
  const plan = buildCatalogueCopyPlan(source);
  const mode = process.argv.includes(CHECK_FLAG) ? "check" : process.argv.includes(APPLY_FLAG) ? "apply" : "plan";
  console.log(JSON.stringify({ mode, source: origin, ...summarizeCatalogueCopyPlan(plan) }, null, 2));
  if (mode === "plan") {
    console.log(`Dry run only. Run ${CHECK_FLAG}, then ${APPLY_FLAG} ${CONFIRM_FLAG}, inside the Railway staging API service.`);
    return;
  }
  const organizationId = requireStagingTarget();
  const client = await createStagingClient();
  try {
    await client.connect();
    const output = mode === "check"
      ? await checkCatalogueCopy(client, organizationId, plan)
      : { applied: true, organizationId, ...(await applyCatalogueCopy(client, organizationId, plan)) };
    console.log(JSON.stringify(output, null, 2));
  } finally {
    await client.end().catch(() => {});
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
