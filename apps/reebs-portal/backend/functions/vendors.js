import { createDatabaseClient } from "./_shared/databaseClient.js";
import { createLogger } from "./_shared/logger.js";
import { validationIssues, vendorFormSchema } from "@faako/validation";
import {
  getProductVendorIdsMap,
  getVendorProductSummaries,
  setProductVendorLinks,
} from "./_shared/productVendors.js";
import {
  hasPermission,
  requirePermission,
  respond,
} from "./_shared/internalApi.js";
import { getEventHeader, getEventIpAddress, writeAuditLog } from "./_shared/auditLog.js";

const VENDOR_METHODS = "GET,POST,PUT,PATCH,OPTIONS";
const logger = createLogger("vendors");

export const requiredVendorsPermission = (method) =>
  String(method || "").toUpperCase() === "GET"
    ? "vendors:read"
    : "vendors:write";

export const canAccessVendorsMethod = (user, method) =>
  hasPermission(user, requiredVendorsPermission(method));

const cleanText = (value) => (typeof value === "string" ? value.trim() : "");

export const VENDOR_FIELDS = Object.freeze([
  "name",
  "contactName",
  "email",
  "phone",
  "mobileMoneyNumber",
  "address",
  "bankName",
  "bankAccount",
  "leadTimeDays",
  "suppliedItems",
  "notes",
]);

const sameValue = (left, right) => {
  if (Array.isArray(left) || Array.isArray(right)) {
    return JSON.stringify(left || []) === JSON.stringify(right || []);
  }
  return (left ?? null) === (right ?? null)
    || (left != null && right != null && String(left) === String(right));
};

// One audit entry per vendor change (SU-02). It names the fields that changed and
// never their values, so bank and Mobile Money details stay out of the audit log.
const writeVendorAudit = (client, event, { authUser, organizationId, action, vendor, summary, metadata = {} }) =>
  writeAuditLog(client, {
    userId: authUser?.id ?? null,
    organizationId,
    action,
    targetType: "vendor",
    targetId: String(vendor?.id ?? ""),
    source: "api",
    category: "vendor",
    severity: "info",
    status: "ok",
    summary,
    actorLabel: authUser?.fullName || authUser?.email || "User",
    requestId: getEventHeader(event, "x-request-id"),
    ipAddress: getEventIpAddress(event),
    metadata,
  });

const sentValue = (value) => (Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== "");

const inTransaction = async (client, work) => {
  await client.query("BEGIN");
  try {
    const result = await work();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};

const hasField = (payload, field) => Object.prototype.hasOwnProperty.call(payload, field);

// The portal's form schema, checked again here at the boundary (SU-06). A create
// checks the whole form; an edit checks only the fields it sends (SU-03).
const vendorEditSchema = vendorFormSchema.partial();
const validateVendorPayload = (payload, { partial }) => {
  const candidate = Object.fromEntries(
    VENDOR_FIELDS.filter((field) => hasField(payload, field)).map((field) => [
      field,
      field === "suppliedItems" && typeof payload[field] === "string"
        ? parseSuppliedItems(payload[field])
        : payload[field],
    ])
  );
  const result = (partial ? vendorEditSchema : vendorFormSchema).safeParse(candidate);
  if (result.success) return null;
  const issues = validationIssues(result.error);
  return {
    code: "VALIDATION_FAILED",
    error: issues[0]?.field
      ? `Check ${issues[0].field}: ${issues[0].message}`
      : "Check the supplier details and try again.",
    issues,
  };
};

const VENDOR_RETURNING = `id, name, "contactName", email, phone, "mobileMoneyNumber", address, "bankName", "bankAccount", "leadTimeDays", "suppliedItems", notes, "archivedAt", "createdAt", "updatedAt"`;

// Archived suppliers are kept for history and existing product links (SU-04);
// lists show active ones unless asked otherwise.
const VENDOR_STATUS_FILTERS = {
  active: `AND v."archivedAt" IS NULL`,
  archived: `AND v."archivedAt" IS NOT NULL`,
  all: "",
};

// Likely duplicates (SU-04): the same name ignoring case, spaces and punctuation,
// the same email, or the same phone on its last nine digits. Archived suppliers
// count, so an old record is reactivated instead of created again.
const comparableName = (value) => cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, "");
const comparablePhone = (value) => cleanText(value).replace(/\D/g, "").slice(-9);
const findDuplicateVendors = async (client, organizationId, { id = 0, name, email, phone }) => {
  const nameKey = comparableName(name);
  const emailKey = cleanText(email).toLowerCase() || null;
  const phoneKey = comparablePhone(phone).length >= 7 ? comparablePhone(phone) : null;
  if (!nameKey && !emailKey && !phoneKey) return [];
  const result = await client.query(
    `SELECT id, name, "archivedAt"
     FROM "vendor"
     WHERE "organizationId" = $1
       AND id <> $2
       AND (
         ($3::text <> '' AND regexp_replace(lower(name), '[^a-z0-9]+', '', 'g') = $3)
         OR ($4::text IS NOT NULL AND lower(email) = $4)
         OR ($5::text IS NOT NULL AND right(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 9) = $5)
       )
     ORDER BY name ASC
     LIMIT 5`,
    [organizationId, id, nameKey, emailKey, phoneKey]
  );
  return (result.rows || []).map((row) => ({ id: row.id, name: row.name, archived: Boolean(row.archivedAt) }));
};

const duplicateWarning = (event, candidates) => respond(event, 409, {
  code: "VENDOR_DUPLICATE_WARNING",
  error: candidates.some((candidate) => candidate.archived)
    ? "A supplier with the same name, email or phone already exists (archived). Reactivate it instead, or confirm to add another."
    : "A supplier with the same name, email or phone already exists. Check it before adding another.",
  candidates,
}, { methods: VENDOR_METHODS });

// Bank and Mobile Money details (D3, SU-09): never in the list, masked in a
// supplier's detail, and shown in full only through an audited reveal.
const MASK = "\u2022\u2022\u2022\u2022";
const PAYMENT_FIELDS = ["bankAccount", "mobileMoneyNumber"];
const maskPaymentValue = (value) => {
  const compact = cleanText(value).replace(/\s+/g, "");
  if (!compact) return null;
  return compact.length > 4 ? `${MASK} ${compact.slice(-4)}` : MASK;
};
const hasPaymentDetails = (vendor) => PAYMENT_FIELDS.some((field) => Boolean(cleanText(vendor?.[field])));
const toMaskedVendor = (vendor) => vendor && {
  ...vendor,
  bankAccount: maskPaymentValue(vendor.bankAccount),
  mobileMoneyNumber: maskPaymentValue(vendor.mobileMoneyNumber),
  hasPaymentDetails: hasPaymentDetails(vendor),
  paymentDetailsMasked: true,
};

const uniqueTextList = (values = []) => {
  const seen = new Set();
  const list = [];
  for (const value of values) {
    const cleaned = cleanText(value);
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    list.push(cleaned);
  }
  return list;
};

const parseSuppliedItems = (value) => {
  if (Array.isArray(value)) return uniqueTextList(value);
  if (typeof value !== "string") return [];
  return uniqueTextList(
    value
      .split(/\r?\n|,/)
      .map((entry) => entry.trim())
      .filter(Boolean)
  );
};

const normalizeToken = (value) => {
  if (!value) return "";
  if (value.length > 3 && value.endsWith("ies")) return `${value.slice(0, -3)}y`;
  if (value.length > 3 && value.endsWith("es")) return value.slice(0, -2);
  if (value.length > 3 && value.endsWith("s") && !value.endsWith("ss")) return value.slice(0, -1);
  return value;
};

const normalizeComparable = (value) =>
  cleanText(value)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .map(normalizeToken)
    .filter(Boolean)
    .join(" ");

const scoreProductMatch = (productName, suppliedItem) => {
  const normalizedProduct = normalizeComparable(productName);
  const normalizedItem = normalizeComparable(suppliedItem);
  if (!normalizedProduct || !normalizedItem) return 0;
  if (normalizedProduct === normalizedItem) return 1000 + normalizedItem.length;
  if (
    normalizedProduct.startsWith(`${normalizedItem} `) ||
    normalizedProduct.endsWith(` ${normalizedItem}`) ||
    normalizedProduct.includes(` ${normalizedItem} `)
  ) {
    return 800 + normalizedItem.length;
  }
  if (
    normalizedItem.startsWith(`${normalizedProduct} `) ||
    normalizedItem.endsWith(` ${normalizedProduct}`) ||
    normalizedItem.includes(` ${normalizedProduct} `)
  ) {
    return 500 + normalizedProduct.length;
  }

  const productTokens = normalizedProduct.split(" ");
  const itemTokens = normalizedItem.split(" ");
  if (!itemTokens.length) return 0;
  const productTokenSet = new Set(productTokens);
  const matchingTokens = itemTokens.filter((token) => productTokenSet.has(token));
  if (matchingTokens.length === itemTokens.length) {
    return 650 + itemTokens.length * 12 + normalizedItem.length;
  }
  if (matchingTokens.length >= 2 && matchingTokens.length === Math.min(itemTokens.length, productTokens.length)) {
    return 350 + matchingTokens.length * 10 + normalizedItem.length;
  }
  return 0;
};

const collectVendorMatches = (productName, vendors = []) => {
  const matchesByVendor = new Map();
  for (const vendor of vendors) {
    const vendorId = Number(vendor.id);
    if (!Number.isFinite(vendorId) || vendorId <= 0) continue;
    const suppliedItems = Array.isArray(vendor.suppliedItems) ? vendor.suppliedItems : [];
    for (const suppliedItem of suppliedItems) {
      const score = scoreProductMatch(productName, suppliedItem);
      if (!score) continue;
      const existingMatch = matchesByVendor.get(vendorId);
      if (!existingMatch || score > existingMatch.score) {
        matchesByVendor.set(vendorId, {
          vendorId,
          vendorName: vendor.name || "Vendor",
          suppliedItem,
          score,
        });
      }
    }
  }

  return Array.from(matchesByVendor.values()).sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return left.vendorName.localeCompare(right.vendorName);
  });
};

const AUTO_LINK_LIMIT = 500;
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// Proposes product links from each active supplier's "supplied items" (D4, SU-05).
// It is a word-matching rule, not AI, and it writes nothing: staff tick the links
// they want and apply them with autolink-apply.
const buildAutoLinkProposals = async (client, organizationId, vendorIdInput) => {
  const vendorIdFilter = Number(vendorIdInput);
  const forOneVendor = Number.isInteger(vendorIdFilter) && vendorIdFilter > 0;
  const params = [organizationId];
  let vendorWhere = `WHERE COALESCE(array_length(v."suppliedItems", 1), 0) > 0 AND v."organizationId" = $1 AND v."archivedAt" IS NULL`;
  if (forOneVendor) {
    params.push(vendorIdFilter);
    vendorWhere += ` AND v.id = $2`;
  }
  const vendorRes = await client.query(
    `SELECT
       v.id,
       v.name,
       COALESCE(v."suppliedItems", '{}'::text[]) AS "suppliedItems"
     FROM "vendor" v
     ${vendorWhere}
     ORDER BY v.name ASC`,
    params
  );
  const vendors = (vendorRes.rows || []).map((row) => ({ ...row, suppliedItems: parseSuppliedItems(row.suppliedItems) }));
  if (!vendors.length) {
    return { proposals: [], proposalCount: 0, skippedCount: 0, truncated: false, message: "No active suppliers with supplied items to match." };
  }

  const productRes = await client.query(
    `SELECT id, name, stock
     FROM "product"
     WHERE COALESCE(stock, 0) > 0
       AND "organizationId" = $1
       AND COALESCE("isDeleted", false) = false
       AND COALESCE("isArchived", false) = false
     ORDER BY id ASC`,
    [organizationId]
  );
  const productRows = Array.isArray(productRes.rows) ? productRes.rows : [];
  const linkedVendorIdsByProduct = await getProductVendorIdsMap(client, {
    organizationId,
    productIds: productRows.map((product) => product.id),
  });

  const proposals = [];
  let skippedCount = 0;
  for (const product of productRows) {
    const currentVendorIds = linkedVendorIdsByProduct.get(Number(product.id)) || [];
    // Across all suppliers, products that already have a supplier are left alone.
    if (!forOneVendor && currentVendorIds.length) {
      skippedCount += 1;
      continue;
    }
    const matches = collectVendorMatches(product.name, vendors)
      .filter((match) => !currentVendorIds.includes(match.vendorId));
    if (!matches.length) continue;
    proposals.push({
      productId: Number(product.id),
      productName: product.name || "Untitled product",
      stock: Number(product.stock || 0),
      matches: matches.map((match) => ({
        vendorId: match.vendorId,
        vendorName: match.vendorName,
        matchedOn: match.suppliedItem,
      })),
    });
  }
  return {
    proposals: proposals.slice(0, AUTO_LINK_LIMIT),
    proposalCount: proposals.length,
    skippedCount,
    truncated: proposals.length > AUTO_LINK_LIMIT,
    message: proposals.length
      ? `${plural(proposals.length, "product")} could be linked. Tick the links to apply.`
      : "No in-stock products matched a supplier's supplied items.",
  };
};

// Applies only the links staff ticked, all together with one audit entry, or none.
const applyAutoLinks = async (client, event, { authUser, organizationId, links }) => {
  if (!Array.isArray(links) || !links.length) {
    return { status: 400, body: { error: "Choose at least one link to apply." } };
  }
  if (links.length > AUTO_LINK_LIMIT) {
    return { status: 400, body: { error: `Apply at most ${AUTO_LINK_LIMIT} links at a time.` } };
  }
  const pairs = new Map();
  for (const link of links) {
    const productId = Number(link?.productId);
    const vendorId = Number(link?.vendorId);
    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(vendorId) || vendorId <= 0) {
      return { status: 400, body: { error: "Each link needs a product and a supplier." } };
    }
    pairs.set(`${productId}:${vendorId}`, { productId, vendorId });
  }
  const chosen = Array.from(pairs.values());
  const productIds = Array.from(new Set(chosen.map((pair) => pair.productId)));
  const vendorIds = Array.from(new Set(chosen.map((pair) => pair.vendorId)));

  try {
    return await inTransaction(client, async () => {
      const productRes = await client.query(
        `SELECT id FROM "product"
         WHERE "organizationId" = $1 AND id = ANY($2::int[])
           AND COALESCE("isDeleted", false) = false AND COALESCE("isArchived", false) = false
         FOR UPDATE`,
        [organizationId, productIds]
      );
      const vendorRes = await client.query(
        `SELECT id FROM "vendor"
         WHERE "organizationId" = $1 AND id = ANY($2::int[]) AND "archivedAt" IS NULL`,
        [organizationId, vendorIds]
      );
      const foundProducts = new Set((productRes.rows || []).map((row) => Number(row.id)));
      const foundVendors = new Set((vendorRes.rows || []).map((row) => Number(row.id)));
      if (productIds.some((id) => !foundProducts.has(id)) || vendorIds.some((id) => !foundVendors.has(id))) {
        throw Object.assign(new Error("Auto-link target missing."), { code: "AUTO_LINK_INVALID" });
      }

      const currentByProduct = await getProductVendorIdsMap(client, { organizationId, productIds });
      let linkedCount = 0;
      let alreadyLinkedCount = 0;
      const applied = [];
      for (const productId of productIds) {
        const current = currentByProduct.get(productId) || [];
        const added = chosen
          .filter((pair) => pair.productId === productId && !current.includes(pair.vendorId))
          .map((pair) => pair.vendorId);
        alreadyLinkedCount += chosen.filter((pair) => pair.productId === productId).length - added.length;
        if (!added.length) continue;
        // Existing links (and the primary supplier) stay first.
        await setProductVendorLinks(client, { organizationId, productId, vendorIds: [...current, ...added] });
        linkedCount += added.length;
        applied.push({ productId, vendorIds: added });
      }
      if (linkedCount) {
        await writeVendorAudit(client, event, {
          authUser,
          organizationId,
          action: "VENDOR_PRODUCTS_LINKED",
          vendor: { id: vendorIds.length === 1 ? vendorIds[0] : "several" },
          summary: `Linked ${plural(linkedCount, "supplier link")} across ${plural(applied.length, "product")} from the auto-link preview.`,
          metadata: { linkedCount, linkedProductCount: applied.length, links: applied.slice(0, 200) },
        });
      }
      return {
        status: 200,
        body: {
          linkedCount,
          linkedProductCount: applied.length,
          alreadyLinkedCount,
          message: linkedCount
            ? `Linked ${plural(linkedCount, "supplier link")} across ${plural(applied.length, "product")}.`
            : "Those links were already in place.",
        },
      };
    });
  } catch (error) {
    if (error?.code === "AUTO_LINK_INVALID") {
      return {
        status: 409,
        body: {
          code: "AUTO_LINK_STALE",
          error: "A product or supplier in this list was removed or archived. Preview again before applying.",
        },
      };
    }
    throw error;
  }
};

export async function handler(event = {}) {
  if (event.httpMethod === "OPTIONS") {
    return respond(event, 204, {}, { methods: VENDOR_METHODS });
  }

  // The shared client (pool, tenant context, structured errors) replaces a pg.Client
  // per request (SU-07).
  const client = createDatabaseClient({ component: "vendors-database" });
  const requestLogger = logger.child({ requestId: getEventHeader(event, "x-request-id") || undefined });

  try {
    const authResult = await requirePermission(
      client,
      event,
      requiredVendorsPermission(event.httpMethod),
      {
        methods: VENDOR_METHODS,
        permissionError: "You do not have permission to access vendors.",
      },
    );
    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }
    const { authUser, organizationId } = authResult;
    // No write here: every path that sets product."vendorId" also writes its
    // productVendorLink row (setProductVendorLinks), so reads stay reads (SU-01).
    // The vendor and product columns are all in reviewed migrations (RB-05), so the
    // per-request information_schema checks are gone (SU-07).

    if (event.httpMethod === "GET") {
      const detailId = Number(event.queryStringParameters?.id);
      if (event.queryStringParameters?.id !== undefined) {
        if (!Number.isInteger(detailId) || detailId <= 0) {
          return respond(event, 400, { error: "Enter a valid supplier id." }, { methods: VENDOR_METHODS });
        }
        const vendorResult = await client.query(
          `SELECT ${VENDOR_RETURNING} FROM "vendor" WHERE id = $1 AND "organizationId" = $2`,
          [detailId, organizationId]
        );
        const vendor = vendorResult.rows?.[0];
        if (!vendor) return respond(event, 404, { error: "Vendor not found." }, { methods: VENDOR_METHODS });
        // The supplier's linked products, for its detail (SU-08). Deleted products are left out.
        const productsResult = await client.query(
          `SELECT p.id, p.name, p.sku, p.stock, COALESCE(p."isArchived", false) AS "isArchived"
           FROM "productVendorLink" l
           JOIN "product" p ON p.id = l."productId" AND p."organizationId" = l."organizationId"
           WHERE l."organizationId" = $1
             AND l."vendorId" = $2
             AND COALESCE(p."isDeleted", false) = false
           ORDER BY p.name ASC
           LIMIT 200`,
          [organizationId, detailId]
        );
        return respond(event, 200, {
          ...toMaskedVendor(vendor),
          linkedProducts: productsResult.rows || [],
        }, { methods: VENDOR_METHODS });
      }

      const params = [organizationId];
      const status = cleanText(event.queryStringParameters?.status).toLowerCase() || "active";
      if (!Object.prototype.hasOwnProperty.call(VENDOR_STATUS_FILTERS, status)) {
        return respond(event, 400, { error: "status must be active, archived or all." }, { methods: VENDOR_METHODS });
      }
      const whereClause = `WHERE v."organizationId" = $1 ${VENDOR_STATUS_FILTERS[status]}`;
      const result = await client.query(
        `SELECT
          v.id,
          v.name,
          v."contactName",
          v.email,
          v.phone,
          v.address,
          v."leadTimeDays",
          (NULLIF(BTRIM(COALESCE(v."bankAccount", '')), '') IS NOT NULL
            OR NULLIF(BTRIM(COALESCE(v."mobileMoneyNumber", '')), '') IS NOT NULL) AS "hasPaymentDetails",
          COALESCE(v."suppliedItems", '{}'::text[]) AS "suppliedItems",
          v.notes,
          v."archivedAt",
          v."createdAt",
          v."updatedAt"
        FROM "vendor" v
        ${whereClause}
        ORDER BY v.name ASC`,
        params
      );
      const vendorRows = Array.isArray(result.rows) ? result.rows : [];
      const vendorSummaries = await getVendorProductSummaries(client, {
        organizationId,
        vendorIds: vendorRows.map((vendor) => vendor.id),
      });

      return respond(event, 200, vendorRows.map((row) => {
        const summary = vendorSummaries.get(Number(row.id)) || {};
        // Belt and braces: payment fields never leave in a list row.
        const { bankName: _bankName, bankAccount: _bankAccount, mobileMoneyNumber: _mobileMoney, ...vendor } = row;
        return {
          ...vendor,
          products: Number(summary.products || 0),
          productNames: Array.isArray(summary.productNames) ? summary.productNames : [],
        };
      }), { methods: VENDOR_METHODS });
    }

    if (event.httpMethod !== "POST" && event.httpMethod !== "PUT" && event.httpMethod !== "PATCH") {
      return respond(event, 405, { error: "Method Not Allowed" }, { methods: VENDOR_METHODS });
    }

    let payload = {};
    try {
      payload = JSON.parse(event.body || "{}");
    } catch {
      return respond(event, 400, { error: "Invalid JSON body." }, { methods: VENDOR_METHODS });
    }

    if (event.httpMethod === "PATCH") {
      const action = cleanText(payload.action).toLowerCase();
      if (action === "reveal-payment") {
        const id = Number(payload.id);
        if (!Number.isInteger(id) || id <= 0) {
          return respond(event, 400, { error: "Vendor id is required." }, { methods: VENDOR_METHODS });
        }
        // The audit entry is written first; if it fails, nothing is revealed.
        const revealed = await inTransaction(client, async () => {
          const result = await client.query(
            `SELECT id, name, "bankName", "bankAccount", "mobileMoneyNumber"
             FROM "vendor" WHERE id = $1 AND "organizationId" = $2`,
            [id, organizationId]
          );
          const vendor = result.rows?.[0];
          if (!vendor) return null;
          await writeVendorAudit(client, event, {
            authUser,
            organizationId,
            action: "VENDOR_PAYMENT_VIEWED",
            vendor,
            summary: `Viewed payment details for vendor ${vendor.name}.`,
          });
          return vendor;
        });
        if (!revealed) return respond(event, 404, { error: "Vendor not found." }, { methods: VENDOR_METHODS });
        return respond(event, 200, {
          id: revealed.id,
          bankName: revealed.bankName,
          bankAccount: revealed.bankAccount,
          mobileMoneyNumber: revealed.mobileMoneyNumber,
        }, { methods: VENDOR_METHODS });
      }
      if (action === "archive" || action === "reactivate") {
        const id = Number(payload.id);
        if (!Number.isInteger(id) || id <= 0) {
          return respond(event, 400, { error: "Vendor id is required." }, { methods: VENDOR_METHODS });
        }
        const archiving = action === "archive";
        const outcome = await inTransaction(client, async () => {
          const result = await client.query(
            archiving
              ? `UPDATE "vendor"
                 SET "archivedAt" = NOW(), "archivedByUserId" = $3, "updatedAt" = NOW()
                 WHERE id = $1 AND "organizationId" = $2 AND "archivedAt" IS NULL
                 RETURNING ${VENDOR_RETURNING}`
              : `UPDATE "vendor"
                 SET "archivedAt" = NULL, "archivedByUserId" = NULL, "updatedAt" = NOW()
                 WHERE id = $1 AND "organizationId" = $2 AND "archivedAt" IS NOT NULL
                 RETURNING ${VENDOR_RETURNING}`,
            archiving ? [id, organizationId, authUser?.id ?? null] : [id, organizationId]
          );
          const vendor = result.rows?.[0];
          if (!vendor) {
            const exists = await client.query(
              `SELECT id FROM "vendor" WHERE id = $1 AND "organizationId" = $2`,
              [id, organizationId]
            );
            return { status: exists.rowCount ? 409 : 404 };
          }
          await writeVendorAudit(client, event, {
            authUser,
            organizationId,
            action: archiving ? "VENDOR_ARCHIVED" : "VENDOR_REACTIVATED",
            vendor,
            summary: `${archiving ? "Archived" : "Reactivated"} vendor ${vendor.name}.`,
          });
          return { status: 200, vendor };
        });
        if (outcome.status === 404) {
          return respond(event, 404, { error: "Vendor not found." }, { methods: VENDOR_METHODS });
        }
        if (outcome.status === 409) {
          return respond(event, 409, {
            error: archiving ? "This supplier is already archived." : "This supplier is already active.",
          }, { methods: VENDOR_METHODS });
        }
        return respond(event, 200, toMaskedVendor(outcome.vendor), { methods: VENDOR_METHODS });
      }
      if (action === "autolink-preview") {
        const preview = await buildAutoLinkProposals(client, organizationId, payload.vendorId);
        return respond(event, 200, preview, { methods: VENDOR_METHODS });
      }
      if (action === "autolink-apply") {
        const outcome = await applyAutoLinks(client, event, { authUser, organizationId, links: payload.links });
        return respond(event, outcome.status, outcome.body, { methods: VENDOR_METHODS });
      }
      return respond(event, 400, {
        error: "Unsupported vendor action. Preview links with autolink-preview, then apply the chosen ones with autolink-apply.",
      }, { methods: VENDOR_METHODS });
    }

    // A masked value sent back would overwrite the real one.
    if (PAYMENT_FIELDS.some((field) => typeof payload[field] === "string" && payload[field].includes("\u2022"))) {
      return respond(event, 400, {
        code: "VALIDATION_FAILED",
        error: "Reveal the payment details before changing them.",
      }, { methods: VENDOR_METHODS });
    }
    const invalid = validateVendorPayload(payload, { partial: event.httpMethod === "PUT" });
    if (invalid) return respond(event, 400, invalid, { methods: VENDOR_METHODS });

    const name = cleanText(payload.name);
    const contactName = cleanText(payload.contactName) || null;
    const email = cleanText(payload.email) || null;
    const phone = cleanText(payload.phone) || null;
    const mobileMoneyNumber = cleanText(payload.mobileMoneyNumber) || null;
    const address = cleanText(payload.address) || null;
    const bankName = cleanText(payload.bankName) || null;
    const bankAccount = cleanText(payload.bankAccount) || null;
    // Blank means "not known", not zero days.
    const leadTimeDays = payload.leadTimeDays === null || String(payload.leadTimeDays ?? "").trim() === ""
      ? null
      : Number(payload.leadTimeDays);
    const suppliedItems = parseSuppliedItems(payload.suppliedItems);
    const notes = cleanText(payload.notes) || null;

    if (event.httpMethod === "POST") {
      if (!name) return respond(event, 400, { error: "Vendor name is required." }, { methods: VENDOR_METHODS });
      if (!payload.confirmPossibleDuplicate) {
        const candidates = await findDuplicateVendors(client, organizationId, { name, email, phone });
        if (candidates.length) return duplicateWarning(event, candidates);
      }

      const created = await inTransaction(client, async () => {
        const result = await client.query(
          `INSERT INTO "vendor"
            ("organizationId", name, "contactName", email, phone, "mobileMoneyNumber", address, "bankName", "bankAccount", "leadTimeDays", "suppliedItems", notes, "createdAt", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())
           RETURNING ${VENDOR_RETURNING}`,
          [
            organizationId,
            name,
            contactName,
            email,
            phone,
            mobileMoneyNumber,
            address,
            bankName,
            bankAccount,
            leadTimeDays,
            suppliedItems,
            notes,
          ]
        );

        const vendor = result.rows[0];
        await writeVendorAudit(client, event, {
          authUser,
          organizationId,
          action: "VENDOR_CREATED",
          vendor,
          summary: `Created vendor ${vendor.name}.`,
          metadata: { fields: VENDOR_FIELDS.filter((field) => sentValue(vendor[field])) },
        });
        return vendor;
      });
      return respond(event, 200, toMaskedVendor(created), { methods: VENDOR_METHODS });
    }

    const id = Number(payload.id);
    if (!Number.isInteger(id) || id <= 0) {
      return respond(event, 400, { error: "Vendor id is required." }, { methods: VENDOR_METHODS });
    }

    // Only the fields the request sends change (SU-03). A missing field keeps its
    // value; an empty one clears it, except the name, which is required.
    const sentFields = {
      name,
      contactName,
      email,
      phone,
      mobileMoneyNumber,
      address,
      bankName,
      bankAccount,
      leadTimeDays,
      suppliedItems,
      notes,
    };
    const updates = [];
    const values = [];
    for (const [field, value] of Object.entries(sentFields)) {
      if (!Object.prototype.hasOwnProperty.call(payload, field)) continue;
      if (field === "name" && !value) {
        return respond(event, 400, { error: "Vendor name is required." }, { methods: VENDOR_METHODS });
      }
      values.push(value);
      updates.push(`"${field}" = $${values.length}`);
    }
    if (!updates.length) {
      return respond(event, 400, { error: "Send at least one vendor field to change." }, { methods: VENDOR_METHODS });
    }
    updates.push(`"updatedAt" = NOW()`);

    values.push(id);
    const where = [`id = $${values.length}`];
    values.push(organizationId);
    where.push(`"organizationId" = $${values.length}`);
    // Optional version token: a stale editor gets a conflict instead of
    // overwriting a newer save.
    const expectedUpdatedAt = cleanText(payload.expectedUpdatedAt);
    if (expectedUpdatedAt) {
      const expected = new Date(expectedUpdatedAt);
      if (Number.isNaN(expected.getTime())) {
        return respond(event, 400, { error: "expectedUpdatedAt must be a date." }, { methods: VENDOR_METHODS });
      }
      values.push(expected.toISOString());
      where.push(`date_trunc('milliseconds', "updatedAt") = $${values.length}::timestamptz`);
    }

    const outcome = await inTransaction(client, async () => {
      const currentResult = await client.query(
        `SELECT * FROM "vendor" WHERE id = $1 AND "organizationId" = $2 FOR UPDATE`,
        [id, organizationId]
      );
      const current = currentResult.rows?.[0];
      if (!current) return { status: 404 };
      // An archived supplier is read-only until it is reactivated (SU-04).
      if (current.archivedAt) return { status: 423 };
      const identityChanged = ["name", "email", "phone"].some(
        (field) => hasField(payload, field) && !sameValue(current[field], sentFields[field])
      );
      if (identityChanged && !payload.confirmPossibleDuplicate) {
        const candidates = await findDuplicateVendors(client, organizationId, {
          id,
          name: hasField(payload, "name") ? name : current.name,
          email: hasField(payload, "email") ? email : current.email,
          phone: hasField(payload, "phone") ? phone : current.phone,
        });
        if (candidates.length) return { status: "duplicate", candidates };
      }

      const result = await client.query(
        `UPDATE "vendor"
         SET ${updates.join(", ")}
         WHERE ${where.join(" AND ")}
         RETURNING ${VENDOR_RETURNING}`,
        values
      );
      // The row is locked, so no match here means the version token is stale.
      if (result.rowCount === 0) return { status: 409 };

      const vendor = result.rows[0];
      const changedFields = VENDOR_FIELDS.filter(
        (field) => Object.prototype.hasOwnProperty.call(payload, field) && !sameValue(current[field], vendor[field])
      );
      if (changedFields.length) {
        await writeVendorAudit(client, event, {
          authUser,
          organizationId,
          action: "VENDOR_UPDATED",
          vendor,
          summary: `Updated vendor ${vendor.name} (${changedFields.join(", ")}).`,
          metadata: { fields: changedFields },
        });
      }
      return { status: 200, vendor };
    });
    if (outcome.status === 404) {
      return respond(event, 404, { error: "Vendor not found." }, { methods: VENDOR_METHODS });
    }
    if (outcome.status === 423) {
      return respond(event, 409, {
        code: "VENDOR_ARCHIVED",
        error: "This supplier is archived. Reactivate it before making changes.",
      }, { methods: VENDOR_METHODS });
    }
    if (outcome.status === "duplicate") return duplicateWarning(event, outcome.candidates);
    if (outcome.status === 409) {
      return respond(event, 409, {
        code: "VENDOR_CHANGED",
        error: "This vendor was changed by someone else. Reload it and try again.",
      }, { methods: VENDOR_METHODS });
    }
    return respond(event, 200, toMaskedVendor(outcome.vendor), { methods: VENDOR_METHODS });
  } catch (error) {
    requestLogger.error({ err: error, eventName: "vendors.request.failed", method: event.httpMethod }, "Vendor request failed");
    return respond(event, 500, { error: "Failed to process vendors." }, { methods: VENDOR_METHODS });
  } finally {
    await client.end().catch(() => {});
  }
}
