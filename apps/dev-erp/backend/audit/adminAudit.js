const plain = (value) => {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && typeof value.toFixed === "function") return value.toString();
  return value;
};

/** The named fields that differ, as `{ field: { from, to } }`. */
export const describeChanges = (before, after, fields) => {
  const changes = {};
  for (const field of fields) {
    const from = plain(before?.[field]);
    const to = plain(after?.[field]);
    if (JSON.stringify(from) !== JSON.stringify(to)) changes[field] = { from, to };
  }
  return changes;
};

/**
 * Records who made an administrative change. Callers choose the metadata, so
 * never pass passwords, tokens or recipient lists.
 */
export const createAdminAudit = ({ writeAuditLog, prisma, environment }) =>
  (req, { organizationId, ...event }) =>
    writeAuditLog(
      prisma,
      {
        source: "api",
        category: "admin",
        severity: "info",
        status: "ok",
        ...event,
        organizationId: organizationId ?? req.user?.organizationId,
        userId: req.user?.userId,
        actorLabel: req.user?.fullName || req.user?.email || null,
        requestId: String(req.headers?.["x-request-id"] || ""),
        ipAddress: req.ip,
      },
      { environment }
    );
