// Shared helpers for tagging records with a user and keeping audit columns in sync.
// ensureAuditColumns runs defensive DDL until these columns move into a reviewed migration.
import "../../runtimeEnv.js";

const addColumnStatements = [
  `ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "assignedUserId" INTEGER`,
  `ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "createdByUserId" INTEGER`,
  `ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "updatedByUserId" INTEGER`,
  `ALTER TABLE "order" ADD COLUMN IF NOT EXISTS "lastModifiedAt" TIMESTAMPTZ DEFAULT NOW()`,
  `ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "assignedUserId" INTEGER`,
  `ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "createdByUserId" INTEGER`,
  `ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "updatedByUserId" INTEGER`,
  `ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "lastModifiedAt" TIMESTAMPTZ DEFAULT NOW()`,
  `ALTER TABLE "booking" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMPTZ DEFAULT NOW()`,
  `ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "lastUpdatedByUserId" INTEGER`,
  `ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "lastUpdatedAt" TIMESTAMPTZ DEFAULT NOW()`,
  `ALTER TABLE "stockMovement" ADD COLUMN IF NOT EXISTS "performedByUserId" INTEGER`,
  `ALTER TABLE "stockMovement" ADD COLUMN IF NOT EXISTS "performedByName" TEXT`,
  `ALTER TABLE "stockMovement" ADD COLUMN IF NOT EXISTS "performedByEmail" TEXT`,
  `ALTER TABLE "stockMovement" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMPTZ DEFAULT NOW()`,
  `ALTER TABLE "stockMovement" ADD COLUMN IF NOT EXISTS "soldMonth" DATE`,
];

export const ensureAuditColumns = async (client) => {
  // Run sequentially to avoid lock errors on some Postgres providers.
  for (const statement of addColumnStatements) {
    try {
      await client.query(statement);
    } catch (err) {
      // Keep going if a provider doesn't allow IF NOT EXISTS on a given column.
      console.warn("Audit column check failed:", err?.message || err);
    }
  }
};

export const findDefaultAdmin = async (client, organizationId = null) => {
  const hasOrg = Number.isFinite(Number(organizationId));
  const orgClause = hasOrg ? ` AND "organizationId" = $1` : "";
  const orgValues = hasOrg ? [organizationId] : [];
  const admin = await client.query(
    `SELECT id, "fullName", email
     FROM "user"
     WHERE role ILIKE 'admin'${orgClause}
     ORDER BY id ASC
     LIMIT 1`,
    orgValues
  );
  if (admin.rowCount > 0) return admin.rows[0];

  const anyUser = await client.query(
    `SELECT id, "fullName", email
     FROM "user"
     ${hasOrg ? `WHERE "organizationId" = $1` : ""}
     ORDER BY id ASC
     LIMIT 1`,
    orgValues
  );
  return anyUser.rows[0] || null;
};

export const normalizeActor = (raw) => {
  const parsedId = Number(raw?.userId);
  return {
    userId: Number.isFinite(parsedId) ? parsedId : null,
    userName: typeof raw?.userName === "string" ? raw.userName : null,
    userEmail: typeof raw?.userEmail === "string" ? raw.userEmail : null,
  };
};

export const resolveActor = async (client, rawActor, organizationId = null) => {
  const actor = normalizeActor(rawActor);
  const fallback = await findDefaultAdmin(client, organizationId);
  return {
    userId: actor.userId ?? fallback?.id ?? null,
    userName: actor.userName || fallback?.fullName || "Admin",
    userEmail: actor.userEmail || fallback?.email || null,
  };
};

// Historical attribution is never inferred from whoever happens to read a page.
// Missing createdBy/assigned/performedBy values stay missing: a backfilled value
// would be indistinguishable from a genuine one (RB-01).
