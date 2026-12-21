import { hasModuleAccess } from "@faako/security";

const ACTIVE_STAGES = ["SCOPING", "ACTIVE", "REVIEW"];

// A structured proposal is open while a version is published; an older one has its own status.
const AWAITING_REPLY = [{ versions: { some: { status: "PUBLISHED" } } }, { status: { in: ["shared", "changes_requested"] } }];

/** Counts for the dashboard cards. A count is present only for a module the person can open. */
export const createWorkCounts = ({ prisma, now = () => new Date() }) => async (user, organizationFilter) => {
  const { organizationId } = user;
  const unrestricted = String(user.roleName || "").trim().toLowerCase() === "admin";
  const reads = {
    projects: () => prisma.project.count({ where: { ...organizationFilter, archivedAt: null, stage: { in: ACTIVE_STAGES } } }),
    proposals: () => prisma.proposal.count({ where: { ...organizationFilter, archivedAt: null, OR: AWAITING_REPLY } }),
    // Appointments belong to one calendar, so they always stay in the person's own organisation.
    bookings: () => prisma.booking.count({ where: { organizationId, status: { not: "CANCELED" }, startAt: { gte: now() } } }),
  };
  const allowed = Object.entries(reads).filter(([module]) => hasModuleAccess(user.modules || [], module, { unrestricted }));
  return Object.fromEntries(await Promise.all(allowed.map(async ([module, read]) => [module, await read()])));
};
