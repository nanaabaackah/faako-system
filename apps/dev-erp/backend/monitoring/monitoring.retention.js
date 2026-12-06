const DAY_MS = 24 * 60 * 60 * 1000;
const UNRESOLVED_STATUSES = ["OPEN", "ACKNOWLEDGED"];

// Read-only preflight. Do not delete data until historical aggregates,
// backup verification, and a bounded transactional cleanup are available.
export const previewMonitoringRetention = async ({ prisma, retentionDays = 60, now = new Date() }) => {
  if (!Number.isInteger(retentionDays) || retentionDays < 30 || retentionDays > 365) {
    throw new RangeError("Monitoring retention must be between 30 and 365 days.");
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError("A valid retention reference date is required.");
  }

  const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
  // Database-side counts avoid materialising potentially millions of check records.
  const rows = await prisma.healthCheck.groupBy({
    by: ["serviceId", "status"],
    where: { startedAt: { lt: cutoff } },
    _count: { _all: true },
  });
  const activeIncidents = await prisma.monitoringIncident.findMany({
    where: { status: { in: UNRESOLVED_STATUSES } },
    distinct: ["serviceId"],
    select: { serviceId: true },
  });
  const protectedServices = new Set(activeIncidents.map(({ serviceId }) => serviceId));
  const counts = { expired: 0, protected: 0, eligible: 0 };
  const byStatus = {};
  for (const row of rows) {
    const count = row._count._all;
    counts.expired += count;
    // Conservatively retain every older check for any service with an open
    // incident, not just the checks after the incident was opened.
    if (protectedServices.has(row.serviceId)) counts.protected += count;
    else {
      counts.eligible += count;
      byStatus[row.status] = (byStatus[row.status] || 0) + count;
    }
  }
  return {
    mode: "dry-run",
    retentionDays,
    cutoff: cutoff.toISOString(),
    ...counts,
    protectedServiceCount: protectedServices.size,
    eligibleByStatus: byStatus,
    deleted: 0,
  };
};
