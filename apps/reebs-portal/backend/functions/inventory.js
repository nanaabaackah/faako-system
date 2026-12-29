// Filename: inventory.js (Now serving ALL Products from the unified 'product' table)

import { createDatabaseClient } from "./_shared/databaseClient.js";
import { buildResponseHeaders, isCrossSiteBrowserRequest, json } from "./_shared/http.js";
import { notifyManager } from "./_shared/managerPush.js";
import {
  getProductVendorIdsMap,
  parseVendorIdsInput,
  setProductVendorLinks,
} from "./_shared/productVendors.js";
import {
  applyRequestOrganizationContext,
  resolveConfiguredPublicOrganizationId,
} from "./_shared/organization.js";
import { requireInternalUser } from "./_shared/internalApi.js";
import { canViewCostPrices, redactCostFields } from "./_shared/accessControl.js";
import { isSuperuserRole } from "./_shared/superuser.js";
import { STOCK_UNIT_PATTERN, readStockDefaults } from "./_shared/stockUnits.js";
import {
  describeProductChanges,
  findStaleFields,
  hasProductChanges,
  parseExpectedValues,
  writeProductAudit,
} from "./_shared/productAudit.js";
import { requireUser } from "./_shared/userAuth.js";
import {
  cleanInventoryText,
  createSourceCategory,
  createSpecificCategory,
  findSourceCategoryById,
  findSourceCategoryByName,
  normalizeInventoryItemType,
  seedDefaultSourceCategories,
} from "./_shared/inventoryExtensions.js";

const INVENTORY_METHODS = "GET,POST,PATCH,DELETE,OPTIONS";

const getCorsHeaders = (event) => ({
  "Content-Type": "application/json",
  ...buildResponseHeaders(event, {
    methods: INVENTORY_METHODS,
  }),
});

// New errors use the shared envelope (apiError and meta.requestId) and keep the
// legacy error and code fields for current consumers.
const errorResponse = (event, statusCode, payload) =>
  json(event, statusCode, payload, { methods: INVENTORY_METHODS });

const DEFAULT_SOURCE_CATEGORY_CODE = "INVENTORY";
const CORE_INVENTORY_SCOPE_SQL = `NOT EXISTS (
  SELECT 1
  FROM "waterProductConfig" inventory_water_scope
  WHERE inventory_water_scope."organizationId" = p."organizationId"
    AND inventory_water_scope."inventoryProductId" = p.id
    AND inventory_water_scope."isActive" = TRUE
)`;
const INVENTORY_OPERATIONAL_STATE_SQL = `
  CASE
    WHEN UPPER(COALESCE(p."sourceCategoryCode", '')) = 'RENTAL' THEN NULL
    WHEN UPPER(COALESCE(p."itemType", 'STANDARD')) = 'VARIANT_PARENT' THEN COALESCE((
      SELECT SUM(GREATEST(v."stockQty" - v."reservedQty", 0))::int
      FROM "inventoryVariant" v
      WHERE v."organizationId" = p."organizationId"
        AND v."inventoryItemId" = p.id
        AND LOWER(COALESCE(v.status, 'active')) <> 'inactive'
    ), 0)
    WHEN COALESCE(p."isActive", true) = false THEN 0
    ELSE GREATEST(COALESCE(p.stock, 0), 0)
  END AS "availableQuantity",
  CASE
    WHEN UPPER(COALESCE(p."itemType", 'STANDARD')) = 'VARIANT_PARENT' THEN COALESCE((
      SELECT SUM(v."reservedQty")::int
      FROM "inventoryVariant" v
      WHERE v."organizationId" = p."organizationId"
        AND v."inventoryItemId" = p.id
        AND LOWER(COALESCE(v.status, 'active')) <> 'inactive'
    ), 0)
    WHEN UPPER(COALESCE(p."sourceCategoryCode", '')) = 'RENTAL' THEN COALESCE((
      SELECT SUM(bi.quantity)::int
      FROM "bookingItem" bi
      JOIN "booking" b
        ON b.id = bi."bookingId"
       AND b."organizationId" = bi."organizationId"
      WHERE bi."organizationId" = p."organizationId"
        AND bi."productId" = p.id
        AND LOWER(COALESCE(b.status, '')) IN ('pending', 'confirmed')
    ), 0)
    ELSE 0
  END AS "reservedQuantity",
  CASE
    WHEN UPPER(COALESCE(p."sourceCategoryCode", '')) = 'RENTAL' THEN COALESCE((
      SELECT SUM(bi.quantity)::int
      FROM "bookingItem" bi
      JOIN "booking" b
        ON b.id = bi."bookingId"
       AND b."organizationId" = bi."organizationId"
      WHERE bi."organizationId" = p."organizationId"
        AND bi."productId" = p.id
        AND CURRENT_DATE BETWEEN b."eventDate"::date AND b."eventEndDate"::date
        AND LOWER(COALESCE(b.status, '')) IN ('confirmed', 'active', 'in_use', 'in progress')
    ), 0)
    ELSE 0
  END AS "inUseQuantity",
  COALESCE((
    SELECT COUNT(*)::int
    FROM "maintenanceLog" m
    WHERE m."organizationId" = p."organizationId"
      AND m."productId" = p.id
      AND m."resolvedAt" IS NULL
      AND LOWER(COALESCE(m.status, 'open')) = 'open'
  ), 0) AS "maintenanceCount",
  CASE
    WHEN COALESCE(p."isActive", true) = false AND EXISTS (
      SELECT 1 FROM "maintenanceLog" m
      WHERE m."organizationId" = p."organizationId"
        AND m."productId" = p.id
        AND m."resolvedAt" IS NULL
        AND LOWER(COALESCE(m.status, 'open')) = 'open'
    ) THEN 'maintenance'
    WHEN COALESCE(p."isActive", true) = false THEN 'inactive'
    WHEN COALESCE(p.stock, 0) <= 0 THEN 'out_of_stock'
    WHEN COALESCE(p.stock, 0) <= GREATEST(COALESCE(p."reorderLevel", 2), 0) THEN 'low_stock'
    ELSE 'available'
  END AS "stockStatus",
  CASE
    WHEN UPPER(COALESCE(p."sourceCategoryCode", '')) = 'RENTAL' THEN 'DATE_BASED'
    ELSE 'ON_HAND'
  END AS "availabilityMode"`;
const EDITABLE_FIELDS_BY_MANAGER = new Set(["name", "description", "priceCents"]);

const parseNumber = (value, fallback = 0) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
};

const DEFAULT_REORDER_LEVEL = 2;
const DEFAULT_REORDER_QUANTITY = 0;

// Missing (undefined, null, blank) is "not provided"; anything else must be a
// finite number of zero or more, rounded to a whole number.
export const parseReorderInput = (value) => {
  if (value === undefined || value === null || String(value).trim() === "") {
    return { provided: false, invalid: false, value: null };
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { provided: true, invalid: true, value: null };
  }
  return { provided: true, invalid: false, value: Math.round(parsed) };
};

export const DEFAULT_STOCK_UNIT = "each";
const OWNERSHIP_VALUES = new Set(["owned", "outsourced"]);

// Each field is undefined when not sent, so an update keeps the stored value.
// Bulk "Show on website" (R4.3c). One request changes up to this many items.
export const BULK_VISIBILITY_MAX_ITEMS = 200;

export const parseBulkVisibilityInput = (payload = {}) => {
  if (typeof payload.showOnWebsite !== "boolean") {
    return { error: "showOnWebsite must be true or false." };
  }
  const rawIds = Array.isArray(payload.ids) ? payload.ids : [];
  if (rawIds.length === 0) return { error: "Choose at least one item." };
  if (rawIds.length > BULK_VISIBILITY_MAX_ITEMS) {
    return { error: `Change at most ${BULK_VISIBILITY_MAX_ITEMS} items at a time.` };
  }
  const ids = [...new Set(rawIds.map((id) => (typeof id === "number" || typeof id === "string" ? Number(id) : NaN)))];
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    return { error: "Item ids must be positive whole numbers." };
  }
  return { ids, showOnWebsite: payload.showOnWebsite, error: "" };
};

export const parseCatalogueFieldsInput = (payload = {}) => {
  const result = { showOnWebsite: undefined, unit: undefined, ownership: undefined, error: "" };
  if (hasOwn(payload, "showOnWebsite")) {
    if (typeof payload.showOnWebsite !== "boolean") {
      return { ...result, error: "Show on website must be true or false." };
    }
    result.showOnWebsite = payload.showOnWebsite;
  }
  if (hasOwn(payload, "unit")) {
    const unit = String(payload.unit ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!STOCK_UNIT_PATTERN.test(unit)) {
      return { ...result, error: "Unit must be a short word such as each, pack or set." };
    }
    result.unit = unit;
  }
  if (hasOwn(payload, "ownership")) {
    const ownership = String(payload.ownership ?? "").trim().toLowerCase();
    if (!OWNERSHIP_VALUES.has(ownership)) {
      return { ...result, error: "Ownership must be owned or outsourced." };
    }
    result.ownership = ownership;
  }
  return result;
};

// Money fields are whole minor units (pesewas or pence): every portal caller sends
// Math.round(amount * 100), under both the plain and the ...Cents keys. A decimal used to
// be read as a major amount and multiplied by 100, so 12 meant 0.12 while 12.5 meant
// 12.50 (RB-37). A decimal is now refused instead of guessed.
export const MONEY_FORMAT_ERROR =
  "Prices must be whole amounts in pesewas or pence, for example 1250 for 12.50.";

// Returns whole minor units, null when the field is absent, or NaN when it is a decimal.
export const toCents = (value) => {
  const num = parseNumber(value, Number.NaN);
  if (!Number.isFinite(num)) return null;
  if (!Number.isInteger(num)) return Number.NaN;
  return Math.max(0, num);
};

const sanitizeString = (value, max = 120) => {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
};

const normalizeCategoryName = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b([a-z])/gi, (match) => match.toUpperCase());

const normalizeSourceCategoryCodeValue = (value) =>
  String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

const getPayloadProductId = (payload = {}) =>
  payload.sourceCategoryId ?? payload.source_category_id
    ?? payload.inventoryProductId ?? payload.inventory_product_id
    ?? payload.productGroupId ?? payload.product_group_id;

const getPayloadProductName = (payload = {}) =>
  payload.sourceCategoryName ?? payload.source_category_name
    ?? payload.inventoryProductName ?? payload.inventory_product_name
    ?? payload.productGroupName ?? payload.product_group_name;

const getPayloadProductCode = (payload = {}) =>
  payload.sourceCategoryCode ?? payload.source_category_code ?? payload.sourcecategorycode
    ?? payload.inventoryProductCode ?? payload.inventory_product_code
    ?? payload.productGroupCode ?? payload.product_group_code;

const getPayloadCategoryName = (payload = {}) =>
  payload.specificCategory ?? payload.specificcategory ?? payload.specific_category
    ?? payload.category ?? payload.inventoryCategory ?? payload.inventory_category;

const hasPayloadCategoryInput = (payload = {}) =>
  [
    "specificCategory",
    "specificcategory",
    "specific_category",
    "category",
    "inventoryCategory",
    "inventory_category",
  ].some((key) => hasOwn(payload, key));

const withInventoryAliases = (item = {}) => {
  const productId =
    item.inventoryProductId ?? item.inventory_product_id ?? item.productGroupId ?? item.product_group_id
    ?? item.sourceCategoryId ?? item.source_category_id ?? null;

  const productName =
    item.inventoryProductName ?? item.inventory_product_name ?? item.productGroupName ?? item.product_group_name
    ?? item.productName ?? item.product_name ?? item.sourceCategoryName ?? item.source_category_name ?? null;

  const productCode =
    item.inventoryProductCode ?? item.inventory_product_code ?? item.productGroupCode ?? item.product_group_code
    ?? item.productCode ?? item.product_code ?? item.sourceCategoryCode ?? item.sourcecategorycode
    ?? item.source_category_code ?? null;

  const sourceCategory =
    item.sourceCategory
    ?? item.sourcecategory
    ?? item.source_category
    ?? item.sourceCategoryName
    ?? item.source_category_name
    ?? null;

  const category =
    item.category ?? item.inventoryCategory ?? item.inventory_category ?? item.specificCategory
    ?? item.specificcategory ?? item.specific_category ?? null;

  return {
    ...item,
    inventoryProductId: productId,
    inventoryProductName: productName,
    inventoryProductCode: productCode,
    productGroupId: productId,
    productGroupName: productName,
    productGroupCode: productCode,

    sourceCategory,
    sourcecategory: sourceCategory,
    source_category: sourceCategory,

    category,
    inventoryCategory: category,
  };
};

// The public catalogue's allow-list (owner decision, 27 Dec 2026). Anything not named here
// never leaves the API for an anonymous request, even if the query above gains a column.
export const PUBLIC_CATALOGUE_FIELDS = Object.freeze([
  "id",
  "name",
  "description",
  "itemType",
  "sourceCategoryId",
  "sourceCategoryName",
  "sourceCategorySlug",
  "sourceCategoryCode",
  "specificCategory",
  "rate",
  "page",
  "age",
  "price",
  "image",
  "imageUrl",
  "stockStatus",
  "availability",
  "attendantsNeeded",
  "currency",
  "variants",
  // Category aliases the website already reads (withInventoryAliases).
  "inventoryProductId",
  "inventoryProductName",
  "inventoryProductCode",
  "productGroupId",
  "productGroupName",
  "productGroupCode",
  "sourceCategory",
  "sourcecategory",
  "source_category",
  "category",
  "inventoryCategory",
]);
const PUBLIC_VARIANT_FIELDS = Object.freeze([
  "id",
  "variantName",
  "variantNumber",
  "color",
  "size",
  "inStock",
  "priceOverride",
]);
const pickFields = (source, fields) =>
  Object.fromEntries(fields.filter((field) => Object.hasOwn(source, field)).map((field) => [field, source[field]]));

export const toPublicCatalogueItem = (row = {}) => {
  const item = pickFields(withInventoryAliases(row), PUBLIC_CATALOGUE_FIELDS);
  item.variants = (Array.isArray(row.variants) ? row.variants : []).map((variant) =>
    pickFields(variant || {}, PUBLIC_VARIANT_FIELDS)
  );
  return item;
};

const INVENTORY_IMAGE_FALLBACK_SQL = `COALESCE(
  NULLIF(p."imageUrl", ''),
  NULLIF(si.image, ''),
  NULLIF(m.image, ''),
  NULLIF(ig.image, ''),
  NULLIF(bc.image, ''),
  NULLIF(bc.images[1], '')
)`;

const INVENTORY_IMAGE_FALLBACK_JOINS = `
  LEFT JOIN "shop_items" si
    ON si."productId" = p.id
   AND si."organizationId" = p."organizationId"
  LEFT JOIN "machines" m
    ON m."productId" = p.id
   AND m."organizationId" = p."organizationId"
  LEFT JOIN "indoor_games" ig
    ON ig."productId" = p.id
   AND ig."organizationId" = p."organizationId"
  LEFT JOIN "bouncy_castles" bc
    ON bc."productId" = p.id
   AND bc."organizationId" = p."organizationId"
`;

const resolveSourceCategoryForSpecificCategory = (_value, fallbackSourceCode = "") => ({
  sourceName: "",
  sourceCode: normalizeSourceCategoryCodeValue(fallbackSourceCode) || DEFAULT_SOURCE_CATEGORY_CODE,
  matched: false,
});

const resolveSourceCategoryCodeForCategory = (category) => {
  return normalizeSourceCategoryCodeValue(
    category?.sourceCategoryCode || category?.slug || category?.name
  ) || DEFAULT_SOURCE_CATEGORY_CODE;
};

const isSystemAdmin = async (client, userId, organizationId = null) => {
  const parsedId = Number(userId);
  if (!Number.isFinite(parsedId)) return false;
  const hasOrg = Number.isFinite(Number(organizationId));
  const result = await client.query(
    `SELECT role FROM "user" WHERE id = $1${hasOrg ? ` AND "organizationId" = $2` : ""} LIMIT 1`,
    hasOrg ? [parsedId, organizationId] : [parsedId]
  );
  const role = result.rows[0]?.role || "";
  // This reads the stored role, so a Superuser (RB-28) must be named here too.
  return isSuperuserRole(role) || ["owner", "admin"].includes(role.toLowerCase());
};

const normalizeRole = (value) => String(value || "").trim().toLowerCase();

const isAdminRole = (role) => ["owner", "admin"].includes(normalizeRole(role));

// Archive, restore and delete: the change and its audit entry commit together (RB-11).
// No matching row means nothing changed and nothing is recorded.
const runProductLifecycleChange = async (client, { event, user, organizationId, action, sql, params }) => {
  await client.query("BEGIN");
  try {
    const result = await client.query(sql, params);
    if (result.rows[0]) {
      await writeProductAudit(client, { event, user, organizationId, action, product: result.rows[0] });
    }
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};

const canApproveInventoryEditRequests = (role) => {
  const normalized = normalizeRole(role);
  return normalized === "owner" || normalized === "admin";
};

const canEditInventoryDirectly = (role) => {
  const normalized = normalizeRole(role);
  return normalized === "owner" || normalized === "admin";
};

const canRequestInventoryEdit = (role) => normalizeRole(role) === "staff";

const buildActorFromUser = (user) => ({
  userId: user?.id ?? null,
  userName: user?.fullName || user?.email || "Admin",
  userEmail: user?.email || null,
});

const slugify = (value, max = 10) => {
  if (!value) return "ITEM";
  return value
    .toString()
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "")
    .slice(0, max) || "ITEM";
};

const generateSku = (name, source) => {
  const prefix = (source || "GEN").slice(0, 3).toUpperCase();
  const nameSlug = slugify(name, 8);
  const random = Math.random().toString(36).slice(-3).toUpperCase();
  return `${prefix}-${nameSlug}-${random}`;
};

const recordInventoryStockAdjustment = async (
  client,
  {
    organizationId,
    productId,
    previousStock,
    nextStock,
    actor,
    reference = "Inventory edit",
    sourceType = "INVENTORY_EDIT",
    idempotencyKey = null,
  }
) => {
  const before = Number(previousStock);
  const after = Number(nextStock);
  if (!Number.isFinite(before) || !Number.isFinite(after) || before === after) return;

  const delta = after - before;
  const type = delta > 0 ? "StockIn" : "StockOut";
  const quantity = Math.abs(delta);

  await client.query(
    `INSERT INTO "stockMovement" (
       "organizationId",
       "productId",
       "type",
       "quantity",
       "notes",
       "reference",
       "date",
       "performedByUserId",
       "performedByName",
       "performedByEmail",
       "idempotencyKey",
       "sourceType",
       "previousStock",
       "resultingStock",
       "createdAt"
     )
     VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7, $8, $9, $10, $11, $12, $13, NOW())`,
    [
      organizationId,
      productId,
      type,
      quantity,
      `${type === "StockIn" ? "Increased" : "Reduced"} by inventory edit (${before} -> ${after})`,
      reference,
      actor?.userId || null,
      actor?.userName || "Admin",
      actor?.userEmail || null,
      idempotencyKey,
      sourceType,
      before,
      after,
    ]
  );
};

const isWaterScopedInventoryProduct = async (client, organizationId, productId) => {
  const result = await client.query(
    `SELECT 1
     FROM "waterProductConfig"
     WHERE "organizationId" = $1
       AND "inventoryProductId" = $2
       AND "isActive" = TRUE
     LIMIT 1`,
    [organizationId, productId]
  );
  return result.rowCount > 0;
};

const hasWaterScopedInventoryProducts = async (client, organizationId, productIds) => {
  if (!Array.isArray(productIds) || productIds.length === 0) return false;
  const result = await client.query(
    `SELECT 1
     FROM "waterProductConfig"
     WHERE "organizationId" = $1
       AND "inventoryProductId" = ANY($2::int[])
       AND "isActive" = TRUE
     LIMIT 1`,
    [organizationId, productIds]
  );
  return result.rowCount > 0;
};

const waterScopeConflictResponse = (event) => ({
  statusCode: 409,
  headers: getCorsHeaders(event),
  body: JSON.stringify({
    error: "Water products and stock must be managed from the Water Business module.",
    code: "INVENTORY_SCOPE_CONFLICT",
  }),
});

export async function handler(event = {}) {
  const method = (event.httpMethod || "GET").toUpperCase();
  if (method === "OPTIONS") {
    return { statusCode: 200, headers: getCorsHeaders(event), body: "" };
  }

  if (isCrossSiteBrowserRequest(event)) {
    return {
      statusCode: 403,
      headers: getCorsHeaders(event),
      body: JSON.stringify({ error: "Cross-site requests are not allowed" }),
    };
  }

  const client = createDatabaseClient({ component: "inventory-database" });

  try {
    await client.connect();
    let payload = null;
    if (["PATCH", "DELETE", "POST"].includes(method)) {
      try {
        payload = JSON.parse(event.body || "{}");
      } catch {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Invalid JSON body" }),
        };
      }
    }
    const previewUser = await requireUser(client, event);
    const requestedView = (event.queryStringParameters?.view || "").toLowerCase();

    if (method === "GET" && !previewUser) {
      if (requestedView && requestedView !== "default") {
        return {
          statusCode: 403,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Authentication is required for that inventory view." }),
        };
      }

      // Intentionally public: storefront inventory reads for the configured public organization only.
      // Only active items staff marked "Show on website" (owner decisions D1 and R7, 27 Dec 2026).
      // The response is an allow-list (PUBLIC_CATALOGUE_FIELDS): no SKU, no stock or variant
      // quantities, no reservations, cost or internal settings. Stock is a status only:
      // "in-stock" or "out-of-stock" for shop items, "check-date" for rentals.
      const organizationId = await resolveConfiguredPublicOrganizationId(client);
      await applyRequestOrganizationContext(client, organizationId);
      await seedDefaultSourceCategories(client, organizationId);
      const result = await client.query(
        `SELECT
           p.id,
           p.name,
           p.description,
           p."itemType" AS "itemType",
           p."sourceCategoryId" AS "sourceCategoryId",
           sc.name AS "sourceCategoryName",
           sc.slug AS "sourceCategorySlug",
           p."sourceCategoryCode" AS "sourceCategoryCode",
           p."specificCategory" AS "specificCategory",
           p.rate,
           p.page,
           p.age,
           (p."price"::numeric / 100) AS price,
           ${INVENTORY_IMAGE_FALLBACK_SQL} AS image,
           ${INVENTORY_IMAGE_FALLBACK_SQL} AS "imageUrl",
           CASE
             WHEN UPPER(COALESCE(p."sourceCategoryCode", '')) = 'RENTAL' THEN 'check-date'
             WHEN p.stock IS NOT NULL AND p.stock <= 0 THEN 'out-of-stock'
             ELSE 'in-stock'
           END AS "stockStatus",
           CASE
             WHEN UPPER(COALESCE(p."sourceCategoryCode", '')) = 'RENTAL' THEN 'Available'
             WHEN p.stock IS NOT NULL AND p.stock <= 0 THEN 'Unavailable'
             ELSE 'Available'
           END AS availability,
           p."attendantsNeeded" AS "attendantsNeeded",
           p.currency,
           COALESCE((
             SELECT json_agg(
               json_build_object(
                 'id', v.id,
                 'variantName', v."variantName",
                 'variantNumber', v."variantNumber",
                 'color', v.color,
                 'size', v.size,
                 'inStock', (v."stockQty" - v."reservedQty") > 0,
                 'priceOverride', CASE WHEN v."priceOverride" IS NULL THEN NULL ELSE (v."priceOverride"::numeric / 100) END
               )
               ORDER BY v.id
             )
             FROM "inventoryVariant" v
             WHERE v."organizationId" = p."organizationId"
               AND v."inventoryItemId" = p.id
               AND LOWER(COALESCE(v.status, 'active')) = 'active'
           ), '[]'::json) AS variants
         FROM "product" p
         ${INVENTORY_IMAGE_FALLBACK_JOINS}
         LEFT JOIN "sourceCategory" sc
           ON sc.id = p."sourceCategoryId"
          AND sc."organizationId" = p."organizationId"
         WHERE p."organizationId" = $1
           AND ${CORE_INVENTORY_SCOPE_SQL}
           AND COALESCE(p."isDeleted", false) = false
           AND COALESCE(p."isArchived", false) = false
           AND COALESCE(p."isActive", true) = true
           AND p."showOnWebsite" = true
         ORDER BY p.id ASC`,
        [organizationId]
      );

      return {
        statusCode: 200,
        headers: getCorsHeaders(event),
        body: JSON.stringify(
          (Array.isArray(result.rows) ? result.rows : []).map(toPublicCatalogueItem)
        ),
      };
    }

    if (!previewUser) {
      return {
        statusCode: 401,
        headers: getCorsHeaders(event),
        body: JSON.stringify({ error: "Unauthorized" }),
      };
    }

    const access = await requireInternalUser(client, event, {
      methods: "GET,POST,PATCH,DELETE,OPTIONS",
      body: payload,
      permission: method === "GET" ? "inventory:read" : "",
      permissionError: "You do not have permission to view Inventory.",
    });
    if (access.errorResponse) {
      return access.errorResponse;
    }
    const { authUser: authenticatedUser, organizationId } = access;
    await seedDefaultSourceCategories(client, organizationId);

    if (
      method !== "GET" &&
      !(
        canApproveInventoryEditRequests(authenticatedUser.role) ||
        canEditInventoryDirectly(authenticatedUser.role) ||
        canRequestInventoryEdit(authenticatedUser.role)
      )
    ) {
      return {
        statusCode: 403,
        headers: getCorsHeaders(event),
        body: JSON.stringify({ error: "You do not have permission to edit inventory." }),
      };
    }

    if (method === "GET") {
      const view = requestedView;

      // Single-item lookup: GET /inventory?id=123
      const singleId = event.queryStringParameters?.id
        ? Number(event.queryStringParameters.id)
        : null;
      if (singleId && Number.isFinite(singleId)) {
        const singleResult = await client.query(`
          SELECT
            p.id,
            p.sku,
            p."barcode" AS "barcode",
            p.name,
            p.description,
            p."vendorId" AS "vendorId",
            p."itemType" AS "itemType",
            p."sourceCategoryId" AS "sourceCategoryId",
            sc.name AS "sourceCategoryName",
            sc.slug AS "sourceCategorySlug",
            p."sourceCategoryCode" AS "sourceCategoryCode",
            p."specificCategory"   AS "specificCategory",
            p.rate,
            p.page,
            p.age,
            (p."price"::numeric / 100) AS price,
            (p."purchasePriceGbp"::numeric / 100) AS "purchasePriceGbp",
            (p."purchasePriceGhs"::numeric / 100) AS "purchasePriceGhs",
            (p."purchasePriceCad"::numeric / 100) AS "purchasePriceCad",
            (p."stockValue"::numeric / 100) AS "stockValue",
            (p."saleValue"::numeric / 100) AS "saleValue",
            p.stock AS quantity,
            ${INVENTORY_OPERATIONAL_STATE_SQL},
            ${INVENTORY_IMAGE_FALLBACK_SQL} AS image,
            ${INVENTORY_IMAGE_FALLBACK_SQL} AS "imageUrl",
            p."isActive" AS status,
            CASE
              WHEN COALESCE(p."isActive", true) = false THEN 'Unavailable'
              WHEN UPPER(COALESCE(p."sourceCategoryCode", '')) = 'RENTAL' THEN 'Available'
              WHEN p.stock IS NOT NULL AND p.stock <= 0 THEN 'Unavailable'
              ELSE 'Available'
            END AS availability,
            p."attendantsNeeded" AS "attendantsNeeded",
            p."isArchived" AS "isArchived",
            p."archivedAt" AS "archivedAt",
            p."isDeleted" AS "isDeleted",
            p."deletedAt" AS "deletedAt",
            p."reorderLevel" AS "reorderLevel",
            p."reorderQuantity" AS "reorderQuantity",
            p."showOnWebsite" AS "showOnWebsite",
            p.unit,
            p.ownership,
            p.currency,
            p."lastUpdatedAt",
            p."lastUpdatedByUserId",
            updater."fullName" AS "lastUpdatedByName",
            updater.email AS "lastUpdatedByEmail",
            COALESCE((
              SELECT json_agg(
                json_build_object(
                  'id', v.id,
                  'inventoryItemId', v."inventoryItemId",
                  'sku', v.sku,
                  'variantName', v."variantName",
                  'variantNumber', v."variantNumber",
                  'color', v.color,
                  'size', v.size,
                  'stockQty', v."stockQty",
                  'reservedQty', v."reservedQty",
                  'availableQty', GREATEST(v."stockQty" - v."reservedQty", 0),
                  'reorderLevel', v."reorderLevel",
                  'priceOverride', CASE WHEN v."priceOverride" IS NULL THEN NULL ELSE (v."priceOverride"::numeric / 100) END,
                  'status', v.status
                )
                ORDER BY v.id
              )
              FROM "inventoryVariant" v
              WHERE v."organizationId" = p."organizationId"
                AND v."inventoryItemId" = p.id
            ), '[]'::json) AS variants
          FROM "product" p
          LEFT JOIN "user" updater ON updater.id = p."lastUpdatedByUserId"
          ${INVENTORY_IMAGE_FALLBACK_JOINS}
          LEFT JOIN "sourceCategory" sc
            ON sc.id = p."sourceCategoryId"
           AND sc."organizationId" = p."organizationId"
          WHERE p.id = $1
            AND p."organizationId" = $2
            AND ${CORE_INVENTORY_SCOPE_SQL}
            AND COALESCE(p."isDeleted", false) = false
        `, [singleId, organizationId]);

        if (singleResult.rowCount === 0) {
          return {
            statusCode: 404,
            headers: getCorsHeaders(event),
            body: JSON.stringify({ error: "Item not found." }),
          };
        }

        const singleRow = singleResult.rows[0];
        const vendorMap = await getProductVendorIdsMap(client, {
          organizationId,
          productIds: [singleRow.id],
        });
        const linkedVendorIds = vendorMap.get(Number(singleRow.id)) || [];
        const primaryVendorId = linkedVendorIds[0]
          ?? (Number.isFinite(Number(singleRow.vendorId)) ? Number(singleRow.vendorId) : null);
        return {
          statusCode: 200,
          headers: getCorsHeaders(event),
          body: JSON.stringify(redactCostFields(withInventoryAliases({
            ...singleRow,
            vendorId: primaryVendorId,
            vendorIds: primaryVendorId && !linkedVendorIds.length ? [primaryVendorId] : linkedVendorIds,
          }), canViewCostPrices(authenticatedUser))),
        };
      }

      if (view === "edit-requests") {
        const authUser = authenticatedUser;
        if (!authUser || !canApproveInventoryEditRequests(authUser.role)) {
          return {
            statusCode: 403,
            headers: getCorsHeaders(event),
            body: JSON.stringify({ error: "Only owners and admins can view edit approvals." }),
          };
        }

        const result = await client.query(
          `SELECT
             r.id,
             r."productId" AS "productId",
             r."requestedFields" AS "requestedFields",
             r."submittedByUserId" AS "submittedByUserId",
             r."submittedByName" AS "submittedByName",
             r."submittedByEmail" AS "submittedByEmail",
             r."submittedByRole" AS "submittedByRole",
             r."createdAt" AS "createdAt",
             p.name AS "productName",
             p.sku AS "productSku"
           FROM "inventoryEditRequest" r
           JOIN "product" p
             ON p.id = r."productId"
            AND p."organizationId" = r."organizationId"
           WHERE r."organizationId" = $1
             AND LOWER(COALESCE(r.status, 'pending')) = 'pending'
           ORDER BY r."createdAt" ASC`,
          [organizationId]
        );

        return {
          statusCode: 200,
          headers: getCorsHeaders(event),
          body: JSON.stringify(result.rows),
        };
      }

      let whereClause = `WHERE p."organizationId" = $1
        AND ${CORE_INVENTORY_SCOPE_SQL}
        AND COALESCE(p."isDeleted", false) = false
        AND COALESCE(p."isArchived", false) = false`;
      if (view === "archived") {
        whereClause = `WHERE p."organizationId" = $1
          AND ${CORE_INVENTORY_SCOPE_SQL}
          AND COALESCE(p."isArchived", false) = true
          AND COALESCE(p."isDeleted", false) = false`;
      } else if (view === "deleted") {
        whereClause = `WHERE p."organizationId" = $1
          AND ${CORE_INVENTORY_SCOPE_SQL}
          AND COALESCE(p."isDeleted", false) = true`;
      }
      const result = await client.query(`
        SELECT 
          p.id,
          p.sku,
          p."barcode" AS "barcode",
          p.name, 
          p.description, 
          p."vendorId" AS "vendorId",
          p."itemType" AS "itemType",
          p."sourceCategoryId" AS "sourceCategoryId",
          sc.name AS "sourceCategoryName",
          sc.slug AS "sourceCategorySlug",
          p."sourceCategoryCode" AS "sourceCategoryCode",
          p."specificCategory"   AS "specificCategory",
          p.rate,
          p.page,
          p.age,
          (p."price"::numeric / 100) AS price,
          (p."purchasePriceGbp"::numeric / 100) AS "purchasePriceGbp",
          (p."purchasePriceGhs"::numeric / 100) AS "purchasePriceGhs",
          (p."purchasePriceCad"::numeric / 100) AS "purchasePriceCad",
          (p."stockValue"::numeric / 100) AS "stockValue",
          (p."saleValue"::numeric / 100) AS "saleValue",
          p.stock AS quantity,
          ${INVENTORY_OPERATIONAL_STATE_SQL},
          ${INVENTORY_IMAGE_FALLBACK_SQL} AS image,
          ${INVENTORY_IMAGE_FALLBACK_SQL} AS "imageUrl",
          p."isActive" AS status,
          CASE
            WHEN COALESCE(p."isActive", true) = false THEN 'Unavailable'
            WHEN UPPER(COALESCE(p."sourceCategoryCode", '')) = 'RENTAL' THEN 'Available'
            WHEN p.stock IS NOT NULL AND p.stock <= 0 THEN 'Unavailable'
            ELSE 'Available'
          END AS availability,
          p."attendantsNeeded" AS "attendantsNeeded",
          p."isArchived" AS "isArchived",
          p."archivedAt" AS "archivedAt",
          p."isDeleted" AS "isDeleted",
          p."deletedAt" AS "deletedAt",
          p."reorderLevel" AS "reorderLevel",
          p."reorderQuantity" AS "reorderQuantity",
          p."showOnWebsite" AS "showOnWebsite",
          p.unit,
          p.ownership,
          p.currency,
          p."lastUpdatedAt",
          p."lastUpdatedByUserId",
          updater."fullName" AS "lastUpdatedByName",
          updater.email AS "lastUpdatedByEmail",
          COALESCE((
            SELECT json_agg(
              json_build_object(
                'id', v.id,
                'inventoryItemId', v."inventoryItemId",
                'sku', v.sku,
                'variantName', v."variantName",
                'variantNumber', v."variantNumber",
                'color', v.color,
                'size', v.size,
                'stockQty', v."stockQty",
                'reservedQty', v."reservedQty",
                'availableQty', GREATEST(v."stockQty" - v."reservedQty", 0),
                'reorderLevel', v."reorderLevel",
                'priceOverride', CASE WHEN v."priceOverride" IS NULL THEN NULL ELSE (v."priceOverride"::numeric / 100) END,
                'status', v.status
              )
              ORDER BY v.id
            )
            FROM "inventoryVariant" v
            WHERE v."organizationId" = p."organizationId"
              AND v."inventoryItemId" = p.id
          ), '[]'::json) AS variants
        FROM "product" p
        LEFT JOIN "user" updater ON updater.id = p."lastUpdatedByUserId"
        ${INVENTORY_IMAGE_FALLBACK_JOINS}
        LEFT JOIN "sourceCategory" sc
          ON sc.id = p."sourceCategoryId"
         AND sc."organizationId" = p."organizationId"
        ${whereClause}
        ORDER BY p.id ASC
      `, [organizationId]);

      const rows = Array.isArray(result.rows) ? result.rows : [];
      const vendorIdsByProduct = await getProductVendorIdsMap(client, {
        organizationId,
        productIds: rows.map((row) => row.id),
      });
      const canViewCost = canViewCostPrices(authenticatedUser);
      const items = rows.map((row) => {
        const linkedVendorIds = vendorIdsByProduct.get(Number(row.id)) || [];
        const primaryVendorId = linkedVendorIds[0]
          ?? (Number.isFinite(Number(row.vendorId)) ? Number(row.vendorId) : null);
        return redactCostFields(withInventoryAliases({
          ...row,
          vendorId: primaryVendorId,
          vendorIds: primaryVendorId && !linkedVendorIds.length ? [primaryVendorId] : linkedVendorIds,
        }), canViewCost);
      });

      return {
        statusCode: 200,
        headers: getCorsHeaders(event),
        body: JSON.stringify(items),
      };
    }

    if (method === "PATCH") {
      const action = String(payload.action || "").toLowerCase();
      if (action === "approve-edit-request" || action === "reject-edit-request") {
        const authUser = authenticatedUser;
        if (!authUser || !canApproveInventoryEditRequests(authUser.role)) {
          return {
            statusCode: 403,
            headers: getCorsHeaders(event),
            body: JSON.stringify({ error: "Only owners and admins can review edit requests." }),
          };
        }

        const requestId = Number(payload.requestId);
        if (!Number.isFinite(requestId)) {
          return {
            statusCode: 400,
            headers: getCorsHeaders(event),
            body: JSON.stringify({ error: "Request id is required." }),
          };
        }

        const reviewer = buildActorFromUser(authUser);

        if (action === "reject-edit-request") {
          const result = await client.query(
            `UPDATE "inventoryEditRequest"
             SET status = 'rejected',
                 "reviewedByUserId" = $2,
                 "reviewedByName" = $3,
                 "reviewedByEmail" = $4,
                 "reviewedAt" = NOW(),
                 "updatedAt" = NOW()
             WHERE id = $1
               AND "organizationId" = $5
               AND LOWER(COALESCE(status, 'pending')) = 'pending'
             RETURNING id, status`,
            [requestId, reviewer.userId, reviewer.userName, reviewer.userEmail, organizationId]
          );

          if (result.rowCount === 0) {
            return {
              statusCode: 404,
              headers: getCorsHeaders(event),
              body: JSON.stringify({ error: "Pending edit request not found." }),
            };
          }

          return {
            statusCode: 200,
            headers: getCorsHeaders(event),
            body: JSON.stringify(result.rows[0]),
          };
        }

        await client.query("BEGIN");
        try {
          const requestRes = await client.query(
            `SELECT
               r.id,
               r."productId" AS "productId",
               r."requestedFields" AS "requestedFields"
             FROM "inventoryEditRequest" r
             WHERE r.id = $1
               AND r."organizationId" = $2
               AND LOWER(COALESCE(r.status, 'pending')) = 'pending'
             FOR UPDATE`,
            [requestId, organizationId]
          );

          if (requestRes.rowCount === 0) {
            await client.query("ROLLBACK");
            return {
              statusCode: 404,
              headers: getCorsHeaders(event),
              body: JSON.stringify({ error: "Pending edit request not found." }),
            };
          }

          const requestRow = requestRes.rows[0];
          const requestedFields =
            requestRow.requestedFields && typeof requestRow.requestedFields === "object"
              ? requestRow.requestedFields
              : {};

          const productRes = await client.query(
            `SELECT
               id,
               name,
               "itemType",
               description,
               price,
               stock
             FROM "product"
             WHERE id = $1
               AND "organizationId" = $2
             LIMIT 1`,
            [requestRow.productId, organizationId]
          );

          if (productRes.rowCount === 0) {
            await client.query("ROLLBACK");
            return {
              statusCode: 404,
              headers: getCorsHeaders(event),
              body: JSON.stringify({ error: "Product not found for this request." }),
            };
          }

          const currentProduct = productRes.rows[0];
          const nextName = Object.prototype.hasOwnProperty.call(requestedFields, "name")
            ? sanitizeString(requestedFields.name, 160) || currentProduct.name
            : currentProduct.name;
          const nextDescription = Object.prototype.hasOwnProperty.call(requestedFields, "description")
            ? sanitizeString(requestedFields.description || "", 400) || null
            : currentProduct.description;
          const nextPriceCents = Object.prototype.hasOwnProperty.call(requestedFields, "priceCents")
            ? Math.max(0, Math.round(parseNumber(requestedFields.priceCents)))
            : Number(currentProduct.price || 0);
          const nextStock = Object.prototype.hasOwnProperty.call(requestedFields, "stock")
            ? Math.max(0, Math.round(parseNumber(requestedFields.stock)))
            : Number(currentProduct.stock || 0);
          if (nextStock !== Number(currentProduct.stock || 0)) {
            await client.query("ROLLBACK");
            return {
              statusCode: 409,
              headers: getCorsHeaders(event),
              body: JSON.stringify({
                error: "Stock changes must use the audited Adjust stock action.",
                code: "INVALID_STOCK_ADJUSTMENT",
              }),
            };
          }
          const nextStockValue = nextPriceCents * nextStock;

          const productUpdateRes = await client.query(
            `UPDATE "product"
             SET name = $2,
                 description = $3,
                 price = $4,
                 stock = $5,
                 "stockValue" = $6,
                 "lastUpdatedByUserId" = $7,
                 "lastUpdatedAt" = NOW(),
                 "updatedAt" = NOW()
             WHERE id = $1
               AND "organizationId" = $8
             RETURNING
               id,
               name,
               description,
               (price::numeric / 100) AS price,
               stock AS quantity,
               "lastUpdatedAt",
               "lastUpdatedByUserId"`,
            [
              requestRow.productId,
              nextName,
              nextDescription,
              nextPriceCents,
              nextStock,
              nextStockValue,
              reviewer.userId,
              organizationId,
            ]
          );

          await client.query(
            `UPDATE "inventoryEditRequest"
             SET status = 'approved',
                 "reviewedByUserId" = $2,
                 "reviewedByName" = $3,
                 "reviewedByEmail" = $4,
                 "reviewedAt" = NOW(),
                 "updatedAt" = NOW()
             WHERE id = $1`,
            [requestId, reviewer.userId, reviewer.userName, reviewer.userEmail]
          );

          await recordInventoryStockAdjustment(client, {
            organizationId,
            productId: requestRow.productId,
            previousStock: currentProduct.stock,
            nextStock,
            actor: reviewer,
            reference: `Inventory edit request #${requestId}`,
          });

          const approvalDiff = describeProductChanges(currentProduct, productUpdateRes.rows[0]);
          if (hasProductChanges(approvalDiff)) {
            await writeProductAudit(client, {
              event,
              user: authenticatedUser,
              organizationId,
              action: "PRODUCT_UPDATED",
              product: { ...currentProduct, ...productUpdateRes.rows[0] },
              diff: approvalDiff,
              metadata: { editRequestId: requestId },
            });
          }

          await client.query("COMMIT");

          return {
            statusCode: 200,
            headers: getCorsHeaders(event),
            body: JSON.stringify({
              requestId,
              status: "approved",
              item: {
                ...productUpdateRes.rows[0],
                lastUpdatedByName: reviewer.userName,
                lastUpdatedByEmail: reviewer.userEmail,
              },
            }),
          };
        } catch (approvalError) {
          await client.query("ROLLBACK").catch(() => {});
          throw approvalError;
        }
      }

      if (action === "set-website-visibility") {
        // Same roles that may tick Show on website in the editor (decision #3: not staff).
        if (!canEditInventoryDirectly(authenticatedUser.role)) {
          return errorResponse(event, 403, {
            error: "Only owners and admins can change what the website shows.",
          });
        }
        const visibilityInput = parseBulkVisibilityInput(payload);
        if (visibilityInput.error) {
          return errorResponse(event, 400, { error: visibilityInput.error, code: "VALIDATION_ERROR" });
        }
        const visibilityActor = buildActorFromUser(authenticatedUser);
        await client.query("BEGIN");
        try {
          // Only live, non-Water items in this organisation that actually change are
          // updated, and each one gets its own audit entry in the same transaction.
          const visibilityRes = await client.query(
            `UPDATE "product" p
             SET "showOnWebsite" = $2,
                 "lastUpdatedByUserId" = $3,
                 "lastUpdatedAt" = NOW(),
                 "updatedAt" = NOW()
             WHERE p."organizationId" = $1
               AND p.id = ANY($4::int[])
               AND COALESCE(p."isArchived", false) = false
               AND COALESCE(p."isDeleted", false) = false
               AND p."showOnWebsite" IS DISTINCT FROM $2
               AND ${CORE_INVENTORY_SCOPE_SQL}
             RETURNING p.id, p.sku, p.name`,
            [organizationId, visibilityInput.showOnWebsite, visibilityActor.userId, visibilityInput.ids]
          );
          for (const row of visibilityRes.rows) {
            await writeProductAudit(client, {
              event,
              user: authenticatedUser,
              organizationId,
              action: "PRODUCT_UPDATED",
              product: row,
              diff: {
                changes: { showOnWebsite: { from: !visibilityInput.showOnWebsite, to: visibilityInput.showOnWebsite } },
                costFieldsChanged: [],
              },
              metadata: { bulk: true, requestedCount: visibilityInput.ids.length },
            });
          }
          await client.query("COMMIT");
          const updatedIds = visibilityRes.rows.map((row) => Number(row.id));
          return json(event, 200, {
            showOnWebsite: visibilityInput.showOnWebsite,
            updatedIds,
            unchangedCount: visibilityInput.ids.length - updatedIds.length,
          }, { methods: INVENTORY_METHODS });
        } catch (visibilityError) {
          await client.query("ROLLBACK").catch(() => {});
          throw visibilityError;
        }
      }

      const parsedId = Number(payload.id);
      if (!Number.isFinite(parsedId)) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Product id is required." }),
        };
      }

      if (await isWaterScopedInventoryProduct(client, organizationId, parsedId)) {
        return waterScopeConflictResponse(event);
      }

      const actor = buildActorFromUser(authenticatedUser);
      if (action === "archive") {
        if (!isAdminRole(authenticatedUser.role)) {
          return {
            statusCode: 403,
            headers: getCorsHeaders(event),
            body: JSON.stringify({ error: "Only owners and admins can archive inventory items." }),
          };
        }
        const result = await runProductLifecycleChange(client, {
          event,
          user: authenticatedUser,
          organizationId,
          action: "PRODUCT_ARCHIVED",
          sql: `UPDATE "product"
           SET "isArchived" = true,
               "isActive" = false,
               "archivedAt" = NOW(),
               "archivedByUserId" = $2,
               "lastUpdatedByUserId" = $2,
               "lastUpdatedAt" = NOW(),
               "updatedAt" = NOW()
           WHERE id = $1 AND "organizationId" = $3
           RETURNING id, sku, name, stock, "isArchived" AS "isArchived", "archivedAt" AS "archivedAt"`,
          params: [parsedId, actor.userId, organizationId],
        });
        return {
          statusCode: 200,
          headers: getCorsHeaders(event),
          body: JSON.stringify(result.rows[0] || {}),
        };
      }

      if (action === "unarchive") {
        if (!isAdminRole(authenticatedUser.role)) {
          return {
            statusCode: 403,
            headers: getCorsHeaders(event),
            body: JSON.stringify({ error: "Only owners and admins can restore archived inventory items." }),
          };
        }
        const result = await runProductLifecycleChange(client, {
          event,
          user: authenticatedUser,
          organizationId,
          action: "PRODUCT_RESTORED",
          sql: `UPDATE "product"
           SET "isArchived" = false,
               "isActive" = true,
               "archivedAt" = NULL,
               "archivedByUserId" = NULL,
               "lastUpdatedByUserId" = $2,
               "lastUpdatedAt" = NOW(),
               "updatedAt" = NOW()
           WHERE id = $1 AND "organizationId" = $3
           RETURNING id, sku, name, stock, "isArchived" AS "isArchived"`,
          params: [parsedId, actor.userId, organizationId],
        });
        return {
          statusCode: 200,
          headers: getCorsHeaders(event),
          body: JSON.stringify(result.rows[0] || {}),
        };
      }

      return {
        statusCode: 400,
        headers: getCorsHeaders(event),
        body: JSON.stringify({ error: "Unsupported action." }),
      };
    }

    if (method === "DELETE") {
      const parsedId = Number(payload.id);
      if (!Number.isFinite(parsedId)) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Product id is required." }),
        };
      }

      if (await isWaterScopedInventoryProduct(client, organizationId, parsedId)) {
        return waterScopeConflictResponse(event);
      }

      const canDelete = await isSystemAdmin(client, authenticatedUser.id, organizationId);
      if (!canDelete) {
        return {
          statusCode: 403,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Only owners and admins can delete items." }),
        };
      }

      const actor = buildActorFromUser(authenticatedUser);

      // Block deletion if the item has active (pending/confirmed) bookings or open orders.
      const activeBookingCheck = await client.query(
        `SELECT 1 FROM "bookingItem" bi
         JOIN "booking" b ON b.id = bi."bookingId"
         WHERE bi."productId" = $1
           AND bi."organizationId" = $2
           AND LOWER(b.status) IN ('pending', 'confirmed')
         LIMIT 1`,
        [parsedId, organizationId]
      );
      if (activeBookingCheck.rowCount > 0) {
        return {
          statusCode: 409,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Cannot delete this item — it has active bookings. Cancel or complete all bookings first." }),
        };
      }

      const activeOrderCheck = await client.query(
        `SELECT 1 FROM "orderItem" oi
         JOIN "order" o ON o.id = oi."orderId"
         WHERE oi."productId" = $1
           AND oi."organizationId" = $2
           AND LOWER(o.status) NOT IN ('cancelled', 'canceled', 'completed', 'delivered')
         LIMIT 1`,
        [parsedId, organizationId]
      );
      if (activeOrderCheck.rowCount > 0) {
        return {
          statusCode: 409,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Cannot delete this item — it has open orders. Close all orders first." }),
        };
      }

      const result = await runProductLifecycleChange(client, {
        event,
        user: authenticatedUser,
        organizationId,
        action: "PRODUCT_DELETED",
        sql: `UPDATE "product"
         SET "isDeleted" = true,
             "isArchived" = false,
             "isActive" = false,
             "deletedAt" = NOW(),
             "deletedByUserId" = $2,
             "archivedAt" = NULL,
             "archivedByUserId" = NULL,
             "lastUpdatedByUserId" = $2,
             "lastUpdatedAt" = NOW(),
             "updatedAt" = NOW()
         WHERE id = $1 AND "organizationId" = $3
         RETURNING id, sku, name, stock, "deletedAt" AS "deletedAt"`,
        params: [parsedId, actor.userId, organizationId],
      });
      return {
        statusCode: 200,
        headers: getCorsHeaders(event),
        body: JSON.stringify(result.rows[0] || {}),
      };
    }

    if (method !== "POST") {
      return {
        statusCode: 405,
        headers: getCorsHeaders(event),
        body: JSON.stringify({ error: "Method not allowed" }),
      };
    }

    const postAction = String(payload.action || "").trim().toLowerCase();
    if (postAction === "reassign-categories") {
      const authUser = authenticatedUser;
      if (!authUser || !isAdminRole(authUser.role)) {
        return {
          statusCode: 410,
          headers: getCorsHeaders(event),
          body: JSON.stringify({
            error: "Category reassignment actions have been retired.",
        }),
        };

      }

      const productIds = Array.isArray(payload.productIds)
        ? payload.productIds
          .map((value) => Number(value))
          .filter((value) => Number.isFinite(value) && value > 0)
        : [];

      if (!productIds.length) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Select at least one inventory item." }),
        };
      }
      if (await hasWaterScopedInventoryProducts(client, organizationId, productIds)) {
        return waterScopeConflictResponse(event);
      }

      const hasSourceCategoryInput = Boolean(
        getPayloadProductId(payload)
        || sanitizeString(getPayloadProductName(payload) || "", 120)
      );
      const hasSpecificCategoryInput = hasPayloadCategoryInput(payload);
      const specificCategory = hasSpecificCategoryInput
        ? normalizeCategoryName(
          sanitizeString(getPayloadCategoryName(payload) || "", 120)
        )
        : null;

      if (!hasSourceCategoryInput && !specificCategory) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Choose a product, a category, or both." }),
        };
      }

      if (hasSpecificCategoryInput && !specificCategory) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Category cannot be blank." }),
        };
      }

      let sourceCategory = null;
      let sourceCategoryCode = null;
      if (hasSourceCategoryInput) {
        sourceCategory = await findSourceCategoryById(client, organizationId, getPayloadProductId(payload));
        const sourceCategoryName = sanitizeString(
          getPayloadProductName(payload) || "",
          120
        );
        if (!sourceCategory && sourceCategoryName) {
          sourceCategory = await findSourceCategoryByName(client, organizationId, sourceCategoryName);
        }
        if (!sourceCategory && payload.createIfMissing && sourceCategoryName) {
          sourceCategory = await createSourceCategory(client, organizationId, sourceCategoryName);
        }
        if (!sourceCategory) {
          return {
            statusCode: 400,
            headers: getCorsHeaders(event),
            body: JSON.stringify({ error: "Choose a valid product." }),
          };
        }
        const requestedSourceCategoryCode = normalizeSourceCategoryCodeValue(
          getPayloadProductCode(payload)
        );
        sourceCategoryCode = requestedSourceCategoryCode || resolveSourceCategoryCodeForCategory(sourceCategory);
      }

      if (specificCategory) {
        const resolvedSpecificSource = resolveSourceCategoryForSpecificCategory(
          specificCategory,
          sourceCategoryCode || getPayloadProductCode(payload) || DEFAULT_SOURCE_CATEGORY_CODE
        );
        if (resolvedSpecificSource.sourceName && (!sourceCategory || resolvedSpecificSource.matched)) {
          const linkedSourceCategory = await findSourceCategoryByName(
            client,
            organizationId,
            resolvedSpecificSource.sourceName
          ) || await createSourceCategory(client, organizationId, resolvedSpecificSource.sourceName);
          sourceCategory = linkedSourceCategory;
          sourceCategoryCode = resolvedSpecificSource.sourceCode;
        }
        if (sourceCategory && !sourceCategoryCode) {
          sourceCategoryCode = resolveSourceCategoryCodeForCategory(sourceCategory);
        }
        if (sourceCategory) {
          await createSpecificCategory(client, organizationId, {
            name: specificCategory,
            sourceCategoryId: sourceCategory.id,
            sourceCategoryCode,
          }).catch((err) => {
            console.warn("Category persistence failed:", err?.message || err);
          });
        }
      }

      const actor = buildActorFromUser(authUser);
      const beforeRes = await client.query(
        `SELECT
           p.id,
           COALESCE(sc.name, NULLIF(p."specificCategory", ''), NULLIF(p."sourceCategoryCode", ''), 'Unassigned') AS "previousCategory"
         FROM "product" p
         LEFT JOIN "sourceCategory" sc
           ON sc.id = p."sourceCategoryId"
          AND sc."organizationId" = p."organizationId"
         WHERE p."organizationId" = $1
           AND p.id = ANY($2::int[])
           AND COALESCE(p."isDeleted", false) = false`,
        [organizationId, productIds]
      );

      if (beforeRes.rowCount === 0) {
        return {
          statusCode: 404,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "No matching inventory items found." }),
        };
      }

      const movedByPreviousCategory = beforeRes.rows.reduce((accumulator, row) => {
        const key = row.previousCategory || "Unassigned";
        accumulator[key] = (accumulator[key] || 0) + 1;
        return accumulator;
      }, {});

      const updateParts = [];
      const updateParams = [];
      if (sourceCategory) {
        updateParams.push(sourceCategory.id);
        updateParts.push(`"sourceCategoryId" = $${updateParams.length}`);
        updateParams.push(sourceCategoryCode);
        updateParts.push(`"sourceCategoryCode" = $${updateParams.length}`);
      }
      if (specificCategory) {
        updateParams.push(specificCategory);
        updateParts.push(`"specificCategory" = $${updateParams.length}`);
      }
      updateParams.push(actor.userId);
      updateParts.push(`"lastUpdatedByUserId" = COALESCE($${updateParams.length}, "lastUpdatedByUserId")`);
      updateParts.push(`"lastUpdatedAt" = NOW()`);
      updateParts.push(`"updatedAt" = NOW()`);
      updateParams.push(organizationId, productIds);

      const updateRes = await client.query(
        `UPDATE "product"
         SET ${updateParts.join(", ")}
         WHERE "organizationId" = $${updateParams.length - 1}
           AND id = ANY($${updateParams.length}::int[])
           AND COALESCE("isDeleted", false) = false
         RETURNING id, name, "sourceCategoryId", "sourceCategoryCode", "specificCategory", "lastUpdatedAt", "lastUpdatedByUserId"`,
        updateParams
      );

      return {
        statusCode: 200,
        headers: getCorsHeaders(event),
        body: JSON.stringify({
          movedCount: updateRes.rowCount,
          sourceCategory,
          specificCategory,
          movedByPreviousCategory,
          items: updateRes.rows.map((row) => withInventoryAliases({
            ...row,
            sourceCategoryName: sourceCategory?.name,
            sourceCategorySlug: sourceCategory?.slug,
            lastUpdatedByName: actor.userName,
            lastUpdatedByEmail: actor.userEmail,
          })),
        }),
      };
    }

    if (postAction === "reassign-specific-category") {
      const authUser = authenticatedUser;
      if (!authUser || !isAdminRole(authUser.role)) {
        return {
        statusCode: 410,
        headers: getCorsHeaders(event),
        body: JSON.stringify({
          error: "Category reassignment actions have been retired.",
        }),
        };
      }

      const productIds = Array.isArray(payload.productIds)
        ? payload.productIds
          .map((value) => Number(value))
          .filter((value) => Number.isFinite(value) && value > 0)
        : [];

      if (!productIds.length) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Select at least one inventory item." }),
        };
      }
      if (await hasWaterScopedInventoryProducts(client, organizationId, productIds)) {
        return waterScopeConflictResponse(event);
      }

      const specificCategory = normalizeCategoryName(sanitizeString(getPayloadCategoryName(payload) || "", 120));
      if (!specificCategory) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Choose a category." }),
        };
      }

      const requestedSourceCategoryId = Number(getPayloadProductId(payload));
      const requestedSourceCategoryName = cleanInventoryText(
        getPayloadProductName(payload) || "",
        120
      );
      let category = Number.isFinite(requestedSourceCategoryId) && requestedSourceCategoryId > 0
        ? await findSourceCategoryById(client, organizationId, requestedSourceCategoryId)
        : null;
      if (!category && requestedSourceCategoryName) {
        category = await findSourceCategoryByName(client, organizationId, requestedSourceCategoryName);
      }
      if (!category && payload.createIfMissing && requestedSourceCategoryName) {
        category = await createSourceCategory(client, organizationId, requestedSourceCategoryName);
      }
      if (!category) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Choose a valid product." }),
        };
      }
      const resolvedSourceCode = normalizeSourceCategoryCodeValue(
        getPayloadProductCode(payload)
      ) || resolveSourceCategoryCodeForCategory(category);
      await createSpecificCategory(client, organizationId, {
        name: specificCategory,
        sourceCategoryId: category.id,
        sourceCategoryCode: resolvedSourceCode,
      }).catch((err) => {
        console.warn("Category persistence failed:", err?.message || err);
      });

      const actor = buildActorFromUser(authUser);
      const beforeRes = await client.query(
        `SELECT
           p.id,
           COALESCE(NULLIF(p."specificCategory", ''), sc.name, NULLIF(p."sourceCategoryCode", ''), 'Unassigned') AS "previousCategory"
         FROM "product" p
         LEFT JOIN "sourceCategory" sc
           ON sc.id = p."sourceCategoryId"
          AND sc."organizationId" = p."organizationId"
         WHERE p."organizationId" = $1
           AND p.id = ANY($2::int[])
           AND COALESCE(p."isDeleted", false) = false`,
        [organizationId, productIds]
      );

      if (beforeRes.rowCount === 0) {
        return {
          statusCode: 404,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "No matching inventory items found." }),
        };
      }

      const movedByPreviousCategory = beforeRes.rows.reduce((accumulator, row) => {
        const key = row.previousCategory || "Unassigned";
        accumulator[key] = (accumulator[key] || 0) + 1;
        return accumulator;
      }, {});

      const updateRes = await client.query(
        `UPDATE "product"
         SET "sourceCategoryId" = $1,
             "sourceCategoryCode" = $2,
             "specificCategory" = $3,
             "lastUpdatedByUserId" = COALESCE($4, "lastUpdatedByUserId"),
             "lastUpdatedAt" = NOW(),
             "updatedAt" = NOW()
         WHERE "organizationId" = $5
           AND id = ANY($6::int[])
           AND COALESCE("isDeleted", false) = false
         RETURNING id, name, "sourceCategoryId", "sourceCategoryCode", "specificCategory", "lastUpdatedAt", "lastUpdatedByUserId"`,
        [category.id, resolvedSourceCode, specificCategory, actor.userId, organizationId, productIds]
      );

      return {
        statusCode: 200,
        headers: getCorsHeaders(event),
        body: JSON.stringify({
          movedCount: updateRes.rowCount,
          sourceCategory: category,
          specificCategory,
          movedByPreviousCategory,
          items: updateRes.rows.map((row) => withInventoryAliases({
            ...row,
            sourceCategoryName: category.name,
            sourceCategorySlug: category.slug,
            lastUpdatedByName: actor.userName,
            lastUpdatedByEmail: actor.userEmail,
          })),
        }),
      };
    }

    if (postAction === "reassign-source-category") {
      const authUser = authenticatedUser;
      if (!authUser || !isAdminRole(authUser.role)) {
          return {
          statusCode: 410,
          headers: getCorsHeaders(event),
          body: JSON.stringify({
            error: "Category reassignment actions have been retired.",
          }),
        };
      }

      const productIds = Array.isArray(payload.productIds)
        ? payload.productIds
          .map((value) => Number(value))
          .filter((value) => Number.isFinite(value) && value > 0)
        : [];

      if (!productIds.length) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Select at least one inventory item." }),
        };
      }
      if (await hasWaterScopedInventoryProducts(client, organizationId, productIds)) {
        return waterScopeConflictResponse(event);
      }

      const requestedProductName = getPayloadProductName(payload);
      let category = await findSourceCategoryById(client, organizationId, getPayloadProductId(payload));
      if (!category && requestedProductName) {
        category = await findSourceCategoryByName(client, organizationId, requestedProductName);
      }
      if (!category && payload.createIfMissing && requestedProductName) {
        category = await createSourceCategory(client, organizationId, requestedProductName);
      }
      if (!category) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Choose a valid product." }),
        };
      }
      const sourceCategoryCode = resolveSourceCategoryCodeForCategory(category);

      const actor = buildActorFromUser(authUser);
      const beforeRes = await client.query(
        `SELECT
           p.id,
           COALESCE(sc.name, NULLIF(p."specificCategory", ''), NULLIF(p."sourceCategoryCode", ''), 'Unassigned') AS "previousCategory"
         FROM "product" p
         LEFT JOIN "sourceCategory" sc
           ON sc.id = p."sourceCategoryId"
          AND sc."organizationId" = p."organizationId"
         WHERE p."organizationId" = $1
           AND p.id = ANY($2::int[])
           AND COALESCE(p."isDeleted", false) = false`,
        [organizationId, productIds]
      );

      if (beforeRes.rowCount === 0) {
        return {
          statusCode: 404,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "No matching inventory items found." }),
        };
      }

      const movedByPreviousCategory = beforeRes.rows.reduce((accumulator, row) => {
        const key = row.previousCategory || "Unassigned";
        accumulator[key] = (accumulator[key] || 0) + 1;
        return accumulator;
      }, {});

      const updateRes = await client.query(
        `UPDATE "product"
         SET "sourceCategoryId" = $1,
             "sourceCategoryCode" = $2,
             "specificCategory" = $3,
             "lastUpdatedByUserId" = COALESCE($4, "lastUpdatedByUserId"),
             "lastUpdatedAt" = NOW(),
             "updatedAt" = NOW()
         WHERE "organizationId" = $5
           AND id = ANY($6::int[])
           AND COALESCE("isDeleted", false) = false
         RETURNING id, name, "sourceCategoryId", "sourceCategoryCode", "specificCategory", "lastUpdatedAt", "lastUpdatedByUserId"`,
        [category.id, sourceCategoryCode, category.name, actor.userId, organizationId, productIds]
      );

      return {
        statusCode: 200,
        headers: getCorsHeaders(event),
        body: JSON.stringify({
          movedCount: updateRes.rowCount,
          sourceCategory: category,
          movedByPreviousCategory,
          items: updateRes.rows.map((row) => withInventoryAliases({
            ...row,
            sourceCategoryName: category.name,
            sourceCategorySlug: category.slug,
            lastUpdatedByName: actor.userName,
            lastUpdatedByEmail: actor.userEmail,
          })),
        }),
      };
    }

    const name = sanitizeString(payload.name, 160);
    const sourceCategoryCode = sanitizeString(
      getPayloadProductCode(payload) || "",
      30
    ).toUpperCase();
    const hasItemTypeInput =
      Object.prototype.hasOwnProperty.call(payload, "itemType")
      || Object.prototype.hasOwnProperty.call(payload, "inventoryItemType");
    const requestedItemType = hasItemTypeInput
      ? normalizeInventoryItemType(payload.itemType || payload.inventoryItemType)
      : null;
    const requestedSourceCategoryId = Number(getPayloadProductId(payload));
    const requestedSourceCategoryName = cleanInventoryText(
      getPayloadProductName(payload) || "",
      120
    );
    const specificCategory = sanitizeString(getPayloadCategoryName(payload) || "", 120);
    const description = sanitizeString(payload.description || "", 400);
    const barcodeInput = sanitizeString(payload.barcode || payload.scanCode || "", 120);
    const barcode = barcodeInput || null;
    const currency = sanitizeString(payload.currency || "GHS", 8) || "GHS";
    const rate = sanitizeString(payload.rate || "", 80);
    const age = sanitizeString(payload.age || "", 80);
    const imageUrl = sanitizeString(payload.imageUrl || payload.image || "", 400);
    const attendantsNeededRaw = Number(payload.attendantsNeeded);
    const attendantsNeeded = Number.isFinite(attendantsNeededRaw)
      ? Math.max(0, Math.round(attendantsNeededRaw))
      : null;

    if (!name) {
      return {
        statusCode: 400,
        headers: getCorsHeaders(event),
        body: JSON.stringify({ error: "Name is required." }),
      };
    }

    let selectedSourceCategory = null;
    if (Number.isFinite(requestedSourceCategoryId) && requestedSourceCategoryId > 0) {
      selectedSourceCategory = await findSourceCategoryById(
        client,
        organizationId,
        requestedSourceCategoryId
      );
      if (!selectedSourceCategory) {
        return {
          statusCode: 400,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Selected product was not found." }),
        };
      }
    } else if (requestedSourceCategoryName) {
      selectedSourceCategory = await findSourceCategoryByName(
        client,
        organizationId,
        requestedSourceCategoryName
      );
      if (!selectedSourceCategory && isAdminRole(authenticatedUser?.role)) {
        selectedSourceCategory = await createSourceCategory(
          client,
          organizationId,
          requestedSourceCategoryName
        );
      }
    }
    const safeSource = sourceCategoryCode
      || (selectedSourceCategory ? resolveSourceCategoryCodeForCategory(selectedSourceCategory) : "")
      || DEFAULT_SOURCE_CATEGORY_CODE;
    if (safeSource === "WATER") {
      return {
        statusCode: 409,
        headers: getCorsHeaders(event),
        body: JSON.stringify({
          error: "Water products and stock must be managed from the Water Business module.",
          code: "INVENTORY_SCOPE_CONFLICT",
        }),
      };
    }

    const priceInput = payload.price ?? payload.priceCents ?? payload.price_cents;
    const priceCentsInput = toCents(priceInput);
    const priceCents = priceCentsInput ?? 0;

    const hasStockInput = Object.prototype.hasOwnProperty.call(payload, "stock")
      || Object.prototype.hasOwnProperty.call(payload, "quantity");
    const stockInput = payload.stock ?? payload.quantity ?? 0;
    const stock = Math.max(0, Math.round(parseNumber(stockInput)));
    const purchasePriceGbpInput =
      payload.purchasePriceGbp ?? payload.purchasePriceGbpCents ?? payload.purchase_price_gbp;
    const purchasePriceGhsInput =
      payload.purchasePriceGhs ?? payload.purchasePriceGhsCents ?? payload.purchase_price_ghs;
    const purchasePriceCadInput =
      payload.purchasePriceCad ??
      payload.purchasePriceCadCents ??
      payload.purchasePriceGbpFromCad ??
      payload.purchase_price_gbp_from_cad;
    const purchasePriceGbp = toCents(purchasePriceGbpInput);
    const purchasePriceGhs = toCents(purchasePriceGhsInput);
    const purchasePriceCad = toCents(purchasePriceCadInput);
    const saleValueInput = payload.saleValue ?? payload.saleValueCents ?? payload.sale_value;
    const saleValue = toCents(saleValueInput);
    if (
      [priceCentsInput, purchasePriceGbp, purchasePriceGhs, purchasePriceCad, saleValue].some(Number.isNaN)
    ) {
      return errorResponse(event, 400, { error: MONEY_FORMAT_ERROR, code: "VALIDATION_ERROR" });
    }
    const parsedId = Number(payload.id);
    const reorderLevelInput = parseReorderInput(payload.reorderLevel ?? payload.reorder_level);
    const reorderQuantityInput = parseReorderInput(payload.reorderQuantity ?? payload.reorder_quantity);
    const hasVendorIdsInput = Object.prototype.hasOwnProperty.call(payload, "vendorIds");
    const hasVendorIdInput = Object.prototype.hasOwnProperty.call(payload, "vendorId");
    const hasVendorLinkInput = hasVendorIdsInput || hasVendorIdInput;
    const vendorLinkInput = hasVendorIdsInput
      ? payload.vendorIds
      : hasVendorIdInput
        ? [payload.vendorId]
        : undefined;
    const { vendorIds: requestedVendorIds, invalid: hasInvalidVendorIds } =
      parseVendorIdsInput(vendorLinkInput);
    const isUpdate = Number.isFinite(parsedId) && parsedId > 0;
    // A missing reorder value keeps the stored one on update (RB-40); NULL would
    // violate the NOT NULL columns before the upsert's COALESCE could apply.
    // A new item without a level takes the default from Settings (RB-17).
    const reorderLevel = reorderLevelInput.provided
      ? reorderLevelInput.value
      : isUpdate
        ? null
        : (await readStockDefaults(client, organizationId)).lowStockLevel;
    const reorderQuantity = reorderQuantityInput.provided
      ? reorderQuantityInput.value
      : isUpdate
        ? null
        : DEFAULT_REORDER_QUANTITY;

    const authUser = authenticatedUser;
    const actor = buildActorFromUser(authUser);
    const actorRole = normalizeRole(authUser?.role);

    if (!isUpdate && !canEditInventoryDirectly(actorRole)) {
      return {
        statusCode: 403,
        headers: getCorsHeaders(event),
        body: JSON.stringify({ error: "Only owners and admins can create inventory items." }),
      };
    }

    const resolvedSpecificSource = specificCategory
      ? resolveSourceCategoryForSpecificCategory(specificCategory, safeSource)
      : null;
    if (
      specificCategory
      && resolvedSpecificSource?.sourceName
      && (resolvedSpecificSource.matched || !selectedSourceCategory)
    ) {
      const linkedSourceCategory = await findSourceCategoryByName(
        client,
        organizationId,
        resolvedSpecificSource.sourceName
      ) || (
        isAdminRole(actorRole)
          ? await createSourceCategory(client, organizationId, resolvedSpecificSource.sourceName)
          : null
      );
      if (linkedSourceCategory) {
        selectedSourceCategory = linkedSourceCategory;
      }
    }
    const selectedSourceCategoryCode = selectedSourceCategory
      ? resolveSourceCategoryCodeForCategory(selectedSourceCategory)
      : safeSource;

    // If updating an existing product, retain its SKU and current field values.
    let sku = null;
    let nextBarcode = barcode;
    let nextDescription = description || null;
    let nextItemType = requestedItemType || "STANDARD";
    let nextSourceCategoryId = selectedSourceCategory?.id || null;
    let nextSourceCategoryCode = selectedSourceCategoryCode;
    let nextSpecificCategory = specificCategory || null;
    let nextRate = rate || null;
    let nextAge = age || null;
    let nextPriceCents = priceCents;
    let nextCurrency = currency;
    let nextStock = stock;
    let nextPurchasePriceGbp = purchasePriceGbp;
    let nextPurchasePriceGhs = purchasePriceGhs;
    let nextPurchasePriceCad = purchasePriceCad;
    let nextSaleValue = saleValue;
    let nextAttendantsNeeded = attendantsNeeded;
    let nextImageUrl = imageUrl || null;
    let nextVendorIds = hasVendorLinkInput ? requestedVendorIds : [];
    let nextReorderLevel = reorderLevel;
    let nextReorderQuantity = reorderQuantity;
    let previousStock = null;
    let previousProduct = null;
    let previousVendorIds = [];
    // Website visibility (D1), unit (RB-12) and ownership (owner decision #5).
    // New items start hidden and counted in "each"; without an explicit choice,
    // an item saved with a supplier is outsourced, as the Stock page inferred.
    const catalogueFieldsInput = parseCatalogueFieldsInput(payload);
    if (catalogueFieldsInput.error) {
      return errorResponse(event, 400, { error: catalogueFieldsInput.error, code: "VALIDATION_ERROR" });
    }
    const expectedInput = parseExpectedValues(payload, { includeCost: canViewCostPrices(authUser) });
    if (expectedInput.error) {
      return errorResponse(event, 400, { error: expectedInput.error, code: "VALIDATION_ERROR" });
    }
    let nextShowOnWebsite = catalogueFieldsInput.showOnWebsite ?? false;
    let nextUnit = catalogueFieldsInput.unit ?? DEFAULT_STOCK_UNIT;
    let nextOwnership = catalogueFieldsInput.ownership
      ?? (hasVendorLinkInput && requestedVendorIds.length ? "outsourced" : "owned");

    if (reorderLevelInput.invalid || reorderQuantityInput.invalid) {
      return {
        statusCode: 400,
        headers: getCorsHeaders(event),
        body: JSON.stringify({
          error: "Reorder level and reorder quantity must be zero or more.",
          code: "VALIDATION_ERROR",
        }),
      };
    }

    if (hasVendorLinkInput && hasInvalidVendorIds) {
      return {
        statusCode: 400,
        headers: getCorsHeaders(event),
        body: JSON.stringify({ error: "Each vendor must be empty or a valid vendor id." }),
      };
    }

    if (isUpdate) {
      if (!authUser) {
        return {
          statusCode: 401,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "Unauthorized" }),
        };
      }

      const existing = await client.query(
        `SELECT
           id,
           sku,
           barcode,
           name,
           description,
           "vendorId",
           "itemType",
           "sourceCategoryId",
           "sourceCategoryCode",
           "specificCategory",
           rate,
           age,
           price,
           currency,
           stock,
           "purchasePriceGbp",
           "purchasePriceGhs",
           "purchasePriceCad",
           "saleValue",
           "attendantsNeeded",
           "imageUrl",
           "reorderLevel",
           "reorderQuantity",
           "showOnWebsite",
           unit,
           ownership
         FROM "product"
         WHERE id = $1 AND "organizationId" = $2
           AND NOT EXISTS (
             SELECT 1
             FROM "waterProductConfig" inventory_water_scope
             WHERE inventory_water_scope."organizationId" = "product"."organizationId"
               AND inventory_water_scope."inventoryProductId" = "product".id
               AND inventory_water_scope."isActive" = TRUE
           )
         LIMIT 1`,
        [parsedId, organizationId]
      );
      if (existing.rowCount === 0) {
        return {
          statusCode: 404,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: `Product with id ${parsedId} not found.` }),
        };
      }

      const currentProduct = existing.rows[0];
      if (nextReorderLevel === null) {
        nextReorderLevel = Number(currentProduct.reorderLevel ?? DEFAULT_REORDER_LEVEL);
      }
      if (nextReorderQuantity === null) {
        nextReorderQuantity = Number(currentProduct.reorderQuantity ?? DEFAULT_REORDER_QUANTITY);
      }
      previousStock = Number(currentProduct.stock || 0);
      if (!hasStockInput) nextStock = previousStock;
      if (nextStock !== previousStock) {
        return {
          statusCode: 409,
          headers: getCorsHeaders(event),
          body: JSON.stringify({
            error: "Stock changes must use the audited Adjust stock action.",
            code: "INVALID_STOCK_ADJUSTMENT",
          }),
        };
      }
      const currentVendorLinkMap = await getProductVendorIdsMap(client, {
        organizationId,
        productIds: [parsedId],
      });
      const currentVendorIds = currentVendorLinkMap.get(parsedId)
        || (
          Number.isFinite(Number(currentProduct.vendorId))
            ? [Number(currentProduct.vendorId)]
            : []
      );
      if (expectedInput.expected) {
        const stale = findStaleFields(currentProduct, expectedInput.expected, { vendorIds: currentVendorIds });
        if (stale.fields.length) {
          return errorResponse(event, 409, {
            error: "Someone else changed this item since you opened it. Review their changes, then save again.",
            code: "STALE_EDIT",
            fields: stale.fields,
            current: stale.current,
          });
        }
      }
      previousProduct = currentProduct;
      previousVendorIds = currentVendorIds;
      sku = currentProduct.sku;
      nextVendorIds = hasVendorLinkInput ? requestedVendorIds : currentVendorIds;
      nextItemType = requestedItemType || currentProduct.itemType || "STANDARD";
      nextSourceCategoryId = selectedSourceCategory
        ? selectedSourceCategory.id
        : currentProduct.sourceCategoryId || null;
      nextSpecificCategory = nextSpecificCategory || currentProduct.specificCategory || null;

      if (!canEditInventoryDirectly(actorRole) && !canRequestInventoryEdit(actorRole)) {
        return {
          statusCode: 403,
          headers: getCorsHeaders(event),
          body: JSON.stringify({ error: "You do not have permission to edit inventory items." }),
        };
      }

      if (canRequestInventoryEdit(actorRole)) {
        const requestedFields = {};
        if (name !== currentProduct.name) requestedFields.name = name;
        if (nextDescription !== (currentProduct.description || null)) {
          requestedFields.description = nextDescription;
        }
        if (nextPriceCents !== Number(currentProduct.price || 0)) {
          requestedFields.priceCents = nextPriceCents;
        }
        const changedFieldKeys = Object.keys(requestedFields).filter((field) =>
          EDITABLE_FIELDS_BY_MANAGER.has(field)
        );
        if (!changedFieldKeys.length) {
          return {
            statusCode: 400,
            headers: getCorsHeaders(event),
            body: JSON.stringify({ error: "No editable changes were submitted." }),
          };
        }

        const requestResult = await client.query(
          `INSERT INTO "inventoryEditRequest" (
             "organizationId",
             "productId",
             "status",
             "requestedFields",
             "submittedByUserId",
             "submittedByName",
             "submittedByEmail",
             "submittedByRole",
             "createdAt",
             "updatedAt"
           )
           VALUES ($1, $2, 'pending', $3::jsonb, $4, $5, $6, $7, NOW(), NOW())
           RETURNING
             id,
             "productId" AS "productId",
             "requestedFields" AS "requestedFields",
             "submittedByName" AS "submittedByName",
             "submittedByEmail" AS "submittedByEmail",
             "submittedByRole" AS "submittedByRole",
             "createdAt" AS "createdAt"`,
          [
            organizationId,
            parsedId,
            JSON.stringify(requestedFields),
            actor.userId,
            actor.userName,
            actor.userEmail,
            actorRole || "staff",
          ]
        );

        try {
          await notifyManager(
            client,
            {
              title: "Inventory edit approval",
              body: `${actor.userName || "Staff"} requested changes for ${currentProduct.name || `Item #${parsedId}`}.`,
              data: {
                type: "inventory-edit-request",
                requestId: requestResult.rows[0]?.id,
                productId: parsedId,
              },
            },
            { organizationId }
          );
        } catch (notifyError) {
          console.warn("Inventory edit approval notification failed:", notifyError?.message || notifyError);
        }

        return {
          statusCode: 202,
          headers: getCorsHeaders(event),
          body: JSON.stringify({
            status: "pending_approval",
            message: "Changes sent for owner or admin approval.",
            request: requestResult.rows[0],
          }),
        };
      }

      if (!isAdminRole(actorRole)) {
        nextBarcode = currentProduct.barcode;
        nextItemType = currentProduct.itemType || nextItemType;
        nextSourceCategoryId = currentProduct.sourceCategoryId || null;
        nextSourceCategoryCode = currentProduct.sourceCategoryCode || nextSourceCategoryCode;
        nextSpecificCategory = currentProduct.specificCategory || null;
        nextRate = currentProduct.rate || null;
        nextAge = currentProduct.age || null;
        nextCurrency = currentProduct.currency || nextCurrency;
        nextPurchasePriceGbp = currentProduct.purchasePriceGbp;
        nextPurchasePriceGhs = currentProduct.purchasePriceGhs;
        nextPurchasePriceCad = currentProduct.purchasePriceCad;
        nextSaleValue = currentProduct.saleValue;
        nextAttendantsNeeded = currentProduct.attendantsNeeded;
        nextImageUrl = currentProduct.imageUrl || null;
        nextVendorIds = currentVendorIds;
        nextReorderLevel = currentProduct.reorderLevel;
        nextReorderQuantity = currentProduct.reorderQuantity;
      }
      if (!canEditInventoryDirectly(actorRole) || catalogueFieldsInput.showOnWebsite === undefined) {
        nextShowOnWebsite = currentProduct.showOnWebsite === true;
      }
      if (!canEditInventoryDirectly(actorRole) || catalogueFieldsInput.unit === undefined) {
        nextUnit = currentProduct.unit || DEFAULT_STOCK_UNIT;
      }
      if (!canEditInventoryDirectly(actorRole) || catalogueFieldsInput.ownership === undefined) {
        nextOwnership = currentProduct.ownership || "owned";
      }
    } else {
      sku = generateSku(name, nextSourceCategoryCode);
      if (!canViewCostPrices(authUser)) {
        // Someone who cannot see cost prices cannot set them either (RB-08).
        nextPurchasePriceGbp = null;
        nextPurchasePriceGhs = null;
        nextPurchasePriceCad = null;
        nextSaleValue = null;
      }
    }

    if (nextSpecificCategory) {
      await createSpecificCategory(client, organizationId, {
        name: nextSpecificCategory,
        sourceCategoryId: nextSourceCategoryId,
        sourceCategoryCode: nextSourceCategoryCode,
      }).catch((err) => {
        console.warn("Category persistence failed:", err?.message || err);
      });
    }

    const nextVendorId = nextVendorIds[0] || null;
    const stockValue = nextPriceCents * nextStock;

    const insertQuery = `
      INSERT INTO "product" (
        "organizationId",
        "sku",
        "barcode",
        "name",
        "description",
        "vendorId",
        "itemType",
        "sourceCategoryId",
        "sourceCategoryCode",
        "specificCategory",
        "rate",
        "age",
        "price",
        "currency",
        "stock",
        "purchasePriceGbp",
        "purchasePriceGhs",
        "purchasePriceCad",
        "stockValue",
        "saleValue",
        "attendantsNeeded",
        "imageUrl",
        "reorderLevel",
        "reorderQuantity",
        "showOnWebsite",
        "unit",
        "ownership",
        "isActive",
        "lastUpdatedByUserId",
        "lastUpdatedAt",
        "createdAt",
        "updatedAt"
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,true,$28,NOW(),NOW(),NOW())
      ON CONFLICT ("organizationId", "sku") DO UPDATE
      SET "barcode" = EXCLUDED."barcode",
          "name" = EXCLUDED."name",
          "description" = EXCLUDED."description",
          "vendorId" = EXCLUDED."vendorId",
          "itemType" = EXCLUDED."itemType",
          "sourceCategoryId" = EXCLUDED."sourceCategoryId",
          "sourceCategoryCode" = EXCLUDED."sourceCategoryCode",
          "specificCategory" = EXCLUDED."specificCategory",
          "rate" = EXCLUDED."rate",
          "age" = EXCLUDED."age",
          "price" = EXCLUDED."price",
          "currency" = EXCLUDED."currency",
          "stock" = EXCLUDED."stock",
          "purchasePriceGbp" = COALESCE(EXCLUDED."purchasePriceGbp", "product"."purchasePriceGbp"),
          "purchasePriceGhs" = COALESCE(EXCLUDED."purchasePriceGhs", "product"."purchasePriceGhs"),
          "purchasePriceCad" = COALESCE(EXCLUDED."purchasePriceCad", "product"."purchasePriceCad"),
          "stockValue" = COALESCE(EXCLUDED."stockValue", "product"."stockValue"),
          "saleValue" = COALESCE(EXCLUDED."saleValue", "product"."saleValue"),
          "attendantsNeeded" = COALESCE(EXCLUDED."attendantsNeeded", "product"."attendantsNeeded"),
          "imageUrl" = COALESCE(EXCLUDED."imageUrl", "product"."imageUrl"),
          "reorderLevel" = COALESCE(EXCLUDED."reorderLevel", "product"."reorderLevel"),
          "reorderQuantity" = COALESCE(EXCLUDED."reorderQuantity", "product"."reorderQuantity"),
          "showOnWebsite" = EXCLUDED."showOnWebsite",
          "unit" = EXCLUDED."unit",
          "ownership" = EXCLUDED."ownership",
          "isActive" = true,
          "lastUpdatedByUserId" = EXCLUDED."lastUpdatedByUserId",
          "lastUpdatedAt" = NOW(),
          "updatedAt" = NOW()
      RETURNING 
        id,
        sku,
        barcode,
        name,
        description,
        "vendorId" AS "vendorId",
        "itemType" AS "itemType",
        "sourceCategoryId" AS "sourceCategoryId",
        "sourceCategoryCode",
        "specificCategory",
        rate,
        age,
        (price::numeric / 100) AS price,
        ("purchasePriceGbp"::numeric / 100) AS "purchasePriceGbp",
        ("purchasePriceGhs"::numeric / 100) AS "purchasePriceGhs",
        ("purchasePriceCad"::numeric / 100) AS "purchasePriceCad",
        ("stockValue"::numeric / 100) AS "stockValue",
        ("saleValue"::numeric / 100) AS "saleValue",
        stock AS quantity,
        "imageUrl" AS image,
        "imageUrl" AS "imageUrl",
        "attendantsNeeded" AS "attendantsNeeded",
        "reorderLevel",
        "reorderQuantity",
        "showOnWebsite",
        unit,
        ownership,
        "isActive" AS status,
        CASE
          WHEN COALESCE("isActive", true) = false THEN 'Unavailable'
          WHEN UPPER(COALESCE("sourceCategoryCode", '')) = 'RENTAL' THEN 'Available'
          WHEN stock IS NOT NULL AND stock <= 0 THEN 'Unavailable'
          ELSE 'Available'
        END AS availability,
        currency,
        "lastUpdatedAt",
        "lastUpdatedByUserId"
    `;

    let created = null;
    let syncedVendorIds = [];
    await client.query("BEGIN");
    try {
      const result = await client.query(insertQuery, [
        organizationId,
        sku,
        nextBarcode,
        name,
        nextDescription,
        nextVendorId,
        nextItemType,
        nextSourceCategoryId,
        nextSourceCategoryCode,
        nextSpecificCategory,
        nextRate,
        nextAge,
        nextPriceCents,
        nextCurrency,
        nextStock,
        nextPurchasePriceGbp,
        nextPurchasePriceGhs,
        nextPurchasePriceCad,
        stockValue,
        nextSaleValue,
        nextAttendantsNeeded,
        nextImageUrl,
        nextReorderLevel,
        nextReorderQuantity,
        nextShowOnWebsite,
        nextUnit,
        nextOwnership,
        actor.userId,
      ]);

      created = result.rows[0];
      syncedVendorIds = await setProductVendorLinks(client, {
        organizationId,
        productId: created?.id,
        vendorIds: nextVendorIds,
      });

      if (isUpdate) {
        await recordInventoryStockAdjustment(client, {
          organizationId,
          productId: created?.id,
          previousStock,
          nextStock,
          actor,
        });
      } else if (nextStock > 0) {
        await recordInventoryStockAdjustment(client, {
          organizationId,
          productId: created?.id,
          previousStock: 0,
          nextStock,
          actor,
          reference: "Opening stock",
          sourceType: "OPENING_STOCK",
          idempotencyKey: `opening-stock-${created?.id}`,
        });
      }

      if (isUpdate) {
        const diff = describeProductChanges(previousProduct, created, {
          vendorIds: { from: previousVendorIds, to: syncedVendorIds },
        });
        if (hasProductChanges(diff)) {
          await writeProductAudit(client, {
            event,
            user: authUser,
            organizationId,
            action: "PRODUCT_UPDATED",
            product: created,
            diff,
          });
        }
      } else if (created) {
        await writeProductAudit(client, {
          event,
          user: authUser,
          organizationId,
          action: "PRODUCT_CREATED",
          product: created,
          metadata: {
            showOnWebsite: created.showOnWebsite === true,
            unit: created.unit,
            ownership: created.ownership,
            openingStock: nextStock,
          },
        });
      }

      await client.query("COMMIT");
    } catch (transactionError) {
      await client.query("ROLLBACK").catch(() => {});
      throw transactionError;
    }

    return {
      statusCode: isUpdate ? 200 : 201,
      headers: getCorsHeaders(event),
      body: JSON.stringify(redactCostFields(withInventoryAliases({
        ...created,
        sourceCategoryName: selectedSourceCategory?.name || null,
        sourceCategorySlug: selectedSourceCategory?.slug || null,
        variants: [],
        vendorId: syncedVendorIds[0] || null,
        vendorIds: syncedVendorIds,
        lastUpdatedByName: actor.userName,
        lastUpdatedByEmail: actor.userEmail,
      }), canViewCostPrices(authUser))),
    };
  } catch (err) {
    console.error("❌ Database error:", err);

    const isUniqueViolation = err?.code === "23505";
    const detail = err?.detail || err?.message || null;
    return {
      statusCode: isUniqueViolation ? 409 : 500,
      headers: getCorsHeaders(event),
      body: JSON.stringify({
        error: isUniqueViolation ? "A product with that SKU or barcode already exists." : "Failed to process request.",
        detail,
        code: err?.code || null,
      }),
    };
  } finally {
    await client.end().catch(() => {});
  }
}
