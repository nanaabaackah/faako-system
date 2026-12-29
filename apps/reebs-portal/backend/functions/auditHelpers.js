// Shared helpers for tagging records with a user. The audit columns themselves
// are owned by Prisma migrations (RB-05).
import "../../runtimeEnv.js";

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
