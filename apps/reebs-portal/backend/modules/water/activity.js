// Water activity log (RW-12): a read-only, Water-only view of the audit log
// for owners and admins. Pages run newest first by id.
import { getWaterActivityGroup, presentWaterActivity } from "@faako/water-domain/waterActivity";

export const WATER_ACTIVITY_PAGE_SIZE = 50;

export const parseWaterActivityQuery = (query = {}) => {
  const group = getWaterActivityGroup(String(query.type || "all"));
  if (!group) return { error: "Unknown activity type." };
  const before = query.before === undefined || query.before === "" ? null : Number(query.before);
  if (before !== null && (!Number.isSafeInteger(before) || before <= 0)) return { error: "Invalid activity page." };
  return { group, before };
};

export const loadWaterActivity = async (client, organizationId, { group, before = null, limit = WATER_ACTIVITY_PAGE_SIZE }) => {
  const result = await client.query(
    `SELECT a.id, a.action, a."targetType", a."targetId", a."userId", a."actorLabel", a.metadata, a."createdAt",
            u."fullName" AS "userName"
     FROM "auditLog" a
     LEFT JOIN "user" u ON u.id = a."userId" AND u."organizationId" = a."organizationId"
     WHERE a."organizationId" = $1
       AND a.action LIKE ANY($2::text[])
       AND ($3::int IS NULL OR a.id < $3)
     ORDER BY a.id DESC
     LIMIT $4`,
    [organizationId, group.patterns, before, limit + 1]
  );
  const rows = result.rows || [];
  const entries = rows.slice(0, limit).map(presentWaterActivity);
  return { entries, nextBefore: rows.length > limit ? entries.at(-1).id : null };
};
