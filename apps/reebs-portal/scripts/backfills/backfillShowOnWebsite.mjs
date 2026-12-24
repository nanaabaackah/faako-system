#!/usr/bin/env node

// Owner decision D1 (RB-09): sets product."showOnWebsite" for the items the
// public website lists today, so nothing changes on the day the public
// catalogue starts filtering on the flag. New items start hidden.
//
// "Listed today" is the union of:
//   - the website's committed snapshot (apps/reebs-website/src/content/public-catalogue.json),
//     which builds the shop and rental pages; and
//   - the environment's live public catalogue (GET /api/inventory) put through
//     the website's own selection rules (frontendInventoryFilters.js and
//     rentalCatalog.js), which feed the Shop grid and search.
// Rental availability (maintenance, inactive) is not a publication decision:
// the website shows such rentals as "Unavailable" and keeps applying that rule
// itself, so they are marked visible here.
//
// Only "showOnWebsite" changes, and only from false to true, for items that
// are neither archived nor deleted. Nothing is hidden. A run that marks items
// writes one audit entry; a re-run marks nothing and writes none.
//
// Run it after the 20261224180000_stock_catalogue_fields migration and BEFORE
// deploying code that filters the public catalogue on the flag: after that,
// the live feed would only return items already marked.
//
//   node scripts/backfills/backfillShowOnWebsite.mjs                     plan (read-only)
//   node scripts/backfills/backfillShowOnWebsite.mjs --apply --confirm-<APP_ENV>

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SNAPSHOT_URL = new URL("../../../reebs-website/src/content/public-catalogue.json", import.meta.url);
const FILTERS_URL = new URL("../../../reebs-website/src/utils/frontendInventoryFilters.js", import.meta.url);
const RENTAL_RULES_URL = new URL("../../../reebs-website/src/utils/rentalCatalog.js", import.meta.url);
const DEFAULT_SOURCES = Object.freeze({
  production: "https://api.reebspartythemes.com",
  staging: "https://staging-api.reebspartythemes.com",
});
const DEPLOYED = new Set(["production", "staging"]);
const APPLY_FLAG = "--apply";
const SOURCE_FLAG = "--source=";
const SOURCE_FILE_FLAG = "--source-file=";
const AUDIT_ACTION = "CATALOGUE_VISIBILITY_BACKFILL";

const cleanText = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
const cleanSku = (value) => cleanText(value).toUpperCase();

export const loadWebsiteRules = async () => {
  const filters = await import(FILTERS_URL.href);
  const rentals = await import(RENTAL_RULES_URL.href);
  return {
    isTestCategoryItem: filters.isTestCategoryItem,
    isOnlineShopItem: filters.isOnlineShopItem,
    isFrontendRentalItem: rentals.isFrontendRentalItem,
    shouldExcludeFrontendRental: rentals.shouldExcludeFrontendRental,
  };
};

export const loadSnapshot = (url = SNAPSHOT_URL) => JSON.parse(fs.readFileSync(url, "utf8"));

// Returns the SKUs the website lists today, from each source and combined.
export const selectWebsiteSkus = ({ feed = [], snapshot = {}, rules }) => {
  const ruleSkus = new Set();
  for (const item of feed) {
    const sku = cleanSku(item?.sku);
    if (!sku || rules.isTestCategoryItem(item)) continue;
    const listedAsRental = rules.isFrontendRentalItem(item) && !rules.shouldExcludeFrontendRental(item);
    if (listedAsRental || rules.isOnlineShopItem(item)) ruleSkus.add(sku);
  }
  const snapshotSkus = new Set(
    [...(snapshot.rentals || []), ...(snapshot.shop || [])].map((item) => cleanSku(item?.sku)).filter(Boolean)
  );
  const union = new Set([...ruleSkus, ...snapshotSkus]);
  return {
    ruleSkus: [...ruleSkus].sort(),
    snapshotSkus: [...snapshotSkus].sort(),
    skus: [...union].sort(),
    onlyInFeed: [...ruleSkus].filter((sku) => !snapshotSkus.has(sku)).sort(),
    onlyInSnapshot: [...snapshotSkus].filter((sku) => !ruleSkus.has(sku)).sort(),
  };
};

export const resolveTarget = (env = process.env) => {
  const environment = cleanText(env.APP_ENV).toLowerCase();
  if (!["production", "staging", "development"].includes(environment)) {
    throw new Error("Visibility backfill refused: APP_ENV must be production, staging or development.");
  }
  if (DEPLOYED.has(environment) && cleanText(env.RAILWAY_ENVIRONMENT_NAME).toLowerCase() !== environment) {
    throw new Error(`Visibility backfill refused: run it inside the Railway ${environment} service (RAILWAY_ENVIRONMENT_NAME must be ${environment}).`);
  }
  const organizationId = Number(env.REEBS_PUBLIC_ORGANIZATION_ID || env.PUBLIC_ORGANIZATION_ID);
  if (!Number.isSafeInteger(organizationId) || organizationId <= 0) {
    throw new Error("Visibility backfill refused: REEBS_PUBLIC_ORGANIZATION_ID or PUBLIC_ORGANIZATION_ID must be a positive integer.");
  }
  return { environment, organizationId };
};

const assertColumn = async (client) => {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = 'product' AND column_name = 'showOnWebsite'`
  );
  if (!rows.length) {
    throw new Error('product."showOnWebsite" does not exist yet: deploy the 20261224180000_stock_catalogue_fields migration first.');
  }
};

// Active (not archived, not deleted) products in the organisation with a listed SKU.
const MATCH_WHERE = `
  WHERE p."organizationId" = $1
    AND UPPER(p.sku) = ANY($2::text[])
    AND COALESCE(p."isArchived", false) = false
    AND COALESCE(p."isDeleted", false) = false`;

// Read-only: what an apply would change.
export const planVisibility = async (client, organizationId, skus) => {
  await client.query("BEGIN READ ONLY");
  try {
    await assertColumn(client);
    const matched = await client.query(
      `SELECT UPPER(p.sku) AS sku, p."showOnWebsite" FROM "product" p ${MATCH_WHERE}`,
      [organizationId, skus]
    );
    const visibleOutside = await client.query(
      `SELECT count(*)::int AS n FROM "product" p
       WHERE p."organizationId" = $1 AND p."showOnWebsite" = true AND NOT (UPPER(p.sku) = ANY($2::text[]))`,
      [organizationId, skus]
    );
    const found = new Set(matched.rows.map((row) => row.sku));
    return {
      listed: skus.length,
      matchedActiveProducts: matched.rowCount,
      alreadyVisible: matched.rows.filter((row) => row.showOnWebsite).length,
      toMark: matched.rows.filter((row) => !row.showOnWebsite).length,
      notMatched: skus.filter((sku) => !found.has(sku)),
      visibleButNotListed: visibleOutside.rows[0].n,
    };
  } finally {
    await client.query("ROLLBACK");
  }
};

export const applyVisibility = async (client, organizationId, skus, { writeAuditLog, environment }) => {
  await client.query("BEGIN");
  try {
    await assertColumn(client);
    const updated = await client.query(
      `UPDATE "product" p SET "showOnWebsite" = true
       ${MATCH_WHERE}
         AND p."showOnWebsite" = false
       RETURNING p.id`,
      [organizationId, skus]
    );
    if (updated.rowCount === 0) {
      await client.query("COMMIT");
      return { marked: 0 };
    }
    await writeAuditLog(client, {
      organizationId,
      action: AUDIT_ACTION,
      targetType: "product",
      source: "script",
      category: "inventory",
      severity: "info",
      status: "success",
      actorType: "system",
      actorLabel: "backfillShowOnWebsite",
      environment,
      summary: `Marked ${updated.rowCount} items "Show on website" from the website's current catalogue (owner decision D1).`,
      metadata: { listed: skus.length, marked: updated.rowCount },
    });
    await client.query("COMMIT");
    return { marked: updated.rowCount };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};

const readFlag = (argv, prefix) => {
  const match = argv.find((argument) => argument.startsWith(prefix));
  return match ? match.slice(prefix.length) : "";
};

const loadFeed = async (argv, environment) => {
  const file = readFlag(argv, SOURCE_FILE_FLAG);
  if (file) return { origin: path.resolve(file), feed: JSON.parse(fs.readFileSync(file, "utf8")) };
  const base = (readFlag(argv, SOURCE_FLAG) || DEFAULT_SOURCES[environment] || "").replace(/\/+$/, "");
  if (!base) throw new Error(`Give ${SOURCE_FLAG}<api base URL> or ${SOURCE_FILE_FLAG}<inventory.json> outside staging and production.`);
  const response = await fetch(`${base}/api/inventory`, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`Public catalogue request failed: ${response.status}`);
  const feed = await response.json();
  if (!Array.isArray(feed)) throw new TypeError("The public catalogue must be an array.");
  return { origin: `${base}/api/inventory`, feed };
};

const main = async (argv = process.argv.slice(2)) => {
  const { environment, organizationId } = resolveTarget();
  const apply = argv.includes(APPLY_FLAG);
  const confirmFlag = `--confirm-${environment}`;
  if (apply && !argv.includes(confirmFlag)) {
    throw new Error(`Visibility backfill refused: ${confirmFlag} is required with ${APPLY_FLAG}.`);
  }
  const { origin, feed } = await loadFeed(argv, environment);
  const selection = selectWebsiteSkus({ feed, snapshot: loadSnapshot(), rules: await loadWebsiteRules() });
  console.log(JSON.stringify({
    mode: apply ? "apply" : "plan",
    environment,
    organizationId,
    source: origin,
    feedItems: feed.length,
    listedByRules: selection.ruleSkus.length,
    inSnapshot: selection.snapshotSkus.length,
    listed: selection.skus.length,
    addedSinceSnapshot: selection.onlyInFeed.length,
    snapshotOnly: selection.onlyInSnapshot.length,
  }, null, 2));

  const { DATABASE_URL, resolvePgSslConfig } = await import("../../runtimeEnv.js");
  const { Client } = (await import("pg")).default;
  console.error("Database host:", new URL(DATABASE_URL).host);
  const client = new Client({
    connectionString: DATABASE_URL,
    ssl: resolvePgSslConfig(),
    application_name: "reebs-visibility-backfill",
  });
  await client.connect();
  try {
    const plan = await planVisibility(client, organizationId, selection.skus);
    console.log(JSON.stringify({ plan: { ...plan, notMatched: plan.notMatched.slice(0, 50), notMatchedCount: plan.notMatched.length } }, null, 2));
    if (!apply) {
      console.log(`Read-only plan. To apply: ${APPLY_FLAG} ${confirmFlag}`);
      return;
    }
    const { writeAuditLog } = await import("../../backend/functions/_shared/auditLog.js");
    const result = await applyVisibility(client, organizationId, selection.skus, { writeAuditLog, environment });
    console.log(JSON.stringify({ applied: true, ...result }, null, 2));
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
