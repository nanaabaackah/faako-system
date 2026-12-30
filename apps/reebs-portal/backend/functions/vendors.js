/* eslint-disable no-undef */
import { resolvePgSslConfig } from "../../runtimeEnv.js";
import { Client } from "pg";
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

export const requiredVendorsPermission = (method) =>
  String(method || "").toUpperCase() === "GET"
    ? "vendors:read"
    : "vendors:write";

export const canAccessVendorsMethod = (user, method) =>
  hasPermission(user, requiredVendorsPermission(method));

const hasColumn = async (client, tableName, columnName) => {
  const result = await client.query(
    `SELECT 1
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = $1
       AND column_name = $2
     LIMIT 1`,
    [tableName, columnName]
  );
  return result.rowCount > 0;
};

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

export async function handler(event = {}) {
  if (event.httpMethod === "OPTIONS") {
    return respond(event, 204, {}, { methods: VENDOR_METHODS });
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: resolvePgSslConfig(),
  });

  try {
    await client.connect();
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
    const hasVendorOrganizationId = await hasColumn(client, "vendor", "organizationId");
    const hasProductOrganizationId = await hasColumn(client, "product", "organizationId");
    const hasProductIsDeleted = await hasColumn(client, "product", "isDeleted");
    const hasProductIsArchived = await hasColumn(client, "product", "isArchived");

    if (event.httpMethod === "GET") {
      const params = hasVendorOrganizationId ? [organizationId] : [];
      const whereClause = hasVendorOrganizationId ? `WHERE v."organizationId" = $1` : "";
      const result = await client.query(
        `SELECT
          v.id,
          v.name,
          v."contactName",
          v.email,
          v.phone,
          v."mobileMoneyNumber",
          v.address,
          v."bankName",
          v."bankAccount",
          v."leadTimeDays",
          COALESCE(v."suppliedItems", '{}'::text[]) AS "suppliedItems",
          v.notes,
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

      return respond(event, 200, vendorRows.map((vendor) => {
        const summary = vendorSummaries.get(Number(vendor.id)) || {};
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
      if (action !== "autolink-products") {
        return respond(event, 400, { error: "Unsupported vendor action." }, { methods: VENDOR_METHODS });
      }

      const vendorIdFilter = Number(payload.vendorId);
      const params = [];
      let vendorWhere = `WHERE COALESCE(array_length(v."suppliedItems", 1), 0) > 0`;
      if (hasVendorOrganizationId) {
        params.push(organizationId);
        vendorWhere += ` AND v."organizationId" = $${params.length}`;
      }
      if (Number.isFinite(vendorIdFilter) && vendorIdFilter > 0) {
        params.push(vendorIdFilter);
        vendorWhere += ` AND v.id = $${params.length}`;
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

      const vendors = (vendorRes.rows || []).map((row) => ({
        ...row,
        suppliedItems: parseSuppliedItems(row.suppliedItems),
      }));
      if (!vendors.length) {
        return respond(event, 200, {
          linkedCount: 0,
          skippedCount: 0,
          ambiguousCount: 0,
          items: [],
          message: "No vendors with supplied items were available to match.",
        }, { methods: VENDOR_METHODS });
      }

      const productParams = [];
      const productWhere = [`COALESCE(stock, 0) > 0`];
      if (hasProductOrganizationId) {
        productParams.push(organizationId);
        productWhere.push(`"organizationId" = $${productParams.length}`);
      }
      if (hasProductIsDeleted) {
        productWhere.push(`COALESCE("isDeleted", false) = false`);
      }
      if (hasProductIsArchived) {
        productWhere.push(`COALESCE("isArchived", false) = false`);
      }

      const productRes = await client.query(
        `SELECT id, name, stock
         FROM "product"
         WHERE ${productWhere.join(" AND ")}
         ORDER BY id ASC`,
        productParams
      );

      const productRows = Array.isArray(productRes.rows) ? productRes.rows : [];
      const linkedVendorIdsByProduct = await getProductVendorIdsMap(client, {
        organizationId,
        productIds: productRows.map((product) => product.id),
      });

      let linkedCount = 0;
      let linkedProductCount = 0;
      let skippedCount = 0;
      let ambiguousCount = 0;
      const linkedItems = [];
      // All links and their audit entry are saved together, or none are.
      await client.query("BEGIN");
      try {
        for (const product of productRows) {
          const currentVendorIds = linkedVendorIdsByProduct.get(Number(product.id)) || [];
          if (!(Number.isFinite(vendorIdFilter) && vendorIdFilter > 0) && currentVendorIds.length) {
            skippedCount += 1;
            continue;
          }

          const matches = collectVendorMatches(product.name, vendors);
          if (!matches.length) continue;

          const newMatches = matches.filter((match) => !currentVendorIds.includes(match.vendorId));
          if (!newMatches.length) {
            skippedCount += 1;
            continue;
          }

          const nextVendorIds = currentVendorIds.length
            ? [...currentVendorIds, ...newMatches.map((match) => match.vendorId)]
            : newMatches.map((match) => match.vendorId);
          await setProductVendorLinks(client, {
            organizationId,
            productId: product.id,
            vendorIds: nextVendorIds,
          });
          linkedVendorIdsByProduct.set(Number(product.id), nextVendorIds);

          linkedCount += newMatches.length;
          linkedProductCount += 1;
          linkedItems.push({
            productId: Number(product.id),
            productName: product.name || "Untitled product",
            linkedVendors: newMatches.map((match) => ({
              vendorId: match.vendorId,
              vendorName: match.vendorName,
              matchedOn: match.suppliedItem,
            })),
          });
        }
        if (linkedCount) {
          await writeVendorAudit(client, event, {
            authUser,
            organizationId,
            action: "VENDOR_PRODUCTS_LINKED",
            vendor: { id: Number.isFinite(vendorIdFilter) && vendorIdFilter > 0 ? vendorIdFilter : "all" },
            summary: `Auto-linked ${linkedCount} vendor link${linkedCount === 1 ? "" : "s"} across ${linkedProductCount} product${linkedProductCount === 1 ? "" : "s"}.`,
            metadata: {
              linkedCount,
              linkedProductCount,
              links: linkedItems.slice(0, 200).map((item) => ({
                productId: item.productId,
                vendorIds: item.linkedVendors.map((vendor) => vendor.vendorId),
              })),
            },
          });
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      }

      return respond(event, 200, {
        linkedCount,
        linkedProductCount,
        skippedCount,
        ambiguousCount,
        items: linkedItems,
        message: linkedCount
          ? `Created ${linkedCount} vendor link${linkedCount === 1 ? "" : "s"} across ${linkedProductCount} product${linkedProductCount === 1 ? "" : "s"}.`
          : "No matching in-stock products were linked.",
      }, { methods: VENDOR_METHODS });
    }

    const name = cleanText(payload.name);
    const contactName = cleanText(payload.contactName) || null;
    const email = cleanText(payload.email) || null;
    const phone = cleanText(payload.phone) || null;
    const mobileMoneyNumber = cleanText(payload.mobileMoneyNumber) || null;
    const address = cleanText(payload.address) || null;
    const bankName = cleanText(payload.bankName) || null;
    const bankAccount = cleanText(payload.bankAccount) || null;
    const leadTimeDays = Number.isFinite(Number(payload.leadTimeDays))
      ? Math.max(0, Number(payload.leadTimeDays))
      : null;
    const suppliedItems = parseSuppliedItems(payload.suppliedItems);
    const notes = cleanText(payload.notes) || null;

    if (event.httpMethod === "POST") {
      if (!name) return respond(event, 400, { error: "Vendor name is required." }, { methods: VENDOR_METHODS });

      const created = await inTransaction(client, async () => {
        const result = await client.query(
          `INSERT INTO "vendor"
            (${hasVendorOrganizationId ? `"organizationId", ` : ""}name, "contactName", email, phone, "mobileMoneyNumber", address, "bankName", "bankAccount", "leadTimeDays", "suppliedItems", notes, "createdAt", "updatedAt")
           VALUES (${hasVendorOrganizationId ? `$1, ` : ""}$${hasVendorOrganizationId ? 2 : 1}, $${hasVendorOrganizationId ? 3 : 2}, $${hasVendorOrganizationId ? 4 : 3}, $${hasVendorOrganizationId ? 5 : 4}, $${hasVendorOrganizationId ? 6 : 5}, $${hasVendorOrganizationId ? 7 : 6}, $${hasVendorOrganizationId ? 8 : 7}, $${hasVendorOrganizationId ? 9 : 8}, $${hasVendorOrganizationId ? 10 : 9}, $${hasVendorOrganizationId ? 11 : 10}, $${hasVendorOrganizationId ? 12 : 11}, NOW(), NOW())
           RETURNING id, name, "contactName", email, phone, "mobileMoneyNumber", address, "bankName", "bankAccount", "leadTimeDays", "suppliedItems", notes, "createdAt", "updatedAt"`,
          hasVendorOrganizationId
            ? [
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
            : [name, contactName, email, phone, mobileMoneyNumber, address, bankName, bankAccount, leadTimeDays, suppliedItems, notes]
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
      return respond(event, 200, created, { methods: VENDOR_METHODS });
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
    if (hasVendorOrganizationId) {
      values.push(organizationId);
      where.push(`"organizationId" = $${values.length}`);
    }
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
        `SELECT * FROM "vendor" WHERE id = $1${hasVendorOrganizationId ? ` AND "organizationId" = $2` : ""} FOR UPDATE`,
        hasVendorOrganizationId ? [id, organizationId] : [id]
      );
      const current = currentResult.rows?.[0];
      if (!current) return { status: 404 };

      const result = await client.query(
        `UPDATE "vendor"
         SET ${updates.join(", ")}
         WHERE ${where.join(" AND ")}
         RETURNING id, name, "contactName", email, phone, "mobileMoneyNumber", address, "bankName", "bankAccount", "leadTimeDays", "suppliedItems", notes, "createdAt", "updatedAt"`,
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
    if (outcome.status === 409) {
      return respond(event, 409, {
        code: "VENDOR_CHANGED",
        error: "This vendor was changed by someone else. Reload it and try again.",
      }, { methods: VENDOR_METHODS });
    }
    return respond(event, 200, outcome.vendor, { methods: VENDOR_METHODS });
  } catch (err) {
    console.error("❌ Vendors error:", err);
    return respond(event, 500, { error: "Failed to process vendors." }, { methods: VENDOR_METHODS });
  } finally {
    await client.end().catch(() => {});
  }
}
