import { hasModuleAccess } from "@faako/security";
import { INCIDENT_CAPABILITIES, hasIncidentCapability } from "../monitoring/incidents/incident.constants.js";
import { buildRentTenantWhereForUser } from "./rentAccess.js";
import { buildInvoicePaymentSummary } from "../invoices/paymentSummary.js";
import { OPEN_INVOICE_STATUSES, isInvoiceOverdue } from "../../shared/invoiceOverdue.js";

const DAY_MS = 86_400_000;
const ACTIVE_INCIDENT_STATUSES = ["OPEN", "ACKNOWLEDGED"];
const FAILURE_STATUSES = new Set(["offline", "error", "degraded"]);
const isAdmin = (user) => String(user?.roleName || "").trim().toLowerCase() === "admin";
const hasAccess = (user, module) => hasModuleAccess(user.modules || [], module, { unrestricted: isAdmin(user) });
const number = (value) => typeof value?.toNumber === "function" ? value.toNumber() : Number(value ?? 0);

export const getHealthAttentionCount = (snapshot) => {
  const systems = Array.isArray(snapshot?.systemEntries) ? snapshot.systemEntries : [];
  const sites = Array.isArray(snapshot?.pageSurfaceOverview) ? snapshot.pageSurfaceOverview : [];
  return systems.filter(({ status }) => FAILURE_STATUSES.has(status)).length
    + sites.filter(({ aggregateStatus }) => FAILURE_STATUSES.has(aggregateStatus)).length;
};

export const getOverdueInvoiceCount = async (prisma, organizationFilter, now) => {
  const invoices = await prisma.invoice.findMany({
    where: { ...organizationFilter, archivedAt: null, status: { in: OPEN_INVOICE_STATUSES } },
    select: { status: true, total: true, creditedAmount: true, paidAmount: true, dueDate: true },
  });
  return invoices.filter((invoice) => {
    const { balanceDue } = buildInvoicePaymentSummary({ total: number(invoice.total), creditedAmount: number(invoice.creditedAmount), paidAmount: number(invoice.paidAmount) });
    return isInvoiceOverdue({ status: invoice.status, dueDate: invoice.dueDate, balanceDue }, now);
  }).length;
};

export const getOverdueAccountingCount = async (prisma, organizationFilter, now) => {
  const base = { ...organizationFilter, archivedAt: null };
  const [manual, receivableCount] = await Promise.all([
    prisma.accountingEntry.findMany({
      where: { ...base, status: "OVERDUE" },
      select: { type: true, invoiceNumber: true, dueAt: true, createdAt: true },
    }),
    getOverdueInvoiceCount(prisma, organizationFilter, now),
  ]);
  // The accounting listing excludes manual revenue linked to any non-archived
  // invoice number in the same authorized scope, not only overdue invoices.
  const invoiceNumbers = manual.some((entry) => entry.type === "REVENUE" && entry.invoiceNumber)
    ? new Set((await prisma.invoice.findMany({ where: base, select: { invoiceNumber: true } })).map((invoice) => String(invoice.invoiceNumber || "").trim()).filter(Boolean))
    : new Set();
  const validDate = (date) => date instanceof Date && Number.isFinite(date.getTime()) && date >= new Date(0);
  const manualCount = manual.filter((entry) =>
    validDate(entry.dueAt || entry.createdAt)
    && !(entry.type === "REVENUE" && entry.invoiceNumber && invoiceNumbers.has(String(entry.invoiceNumber).trim()))
  ).length;
  // External Faako subscription rows are PAID only, so they cannot affect this count.
  return manualCount + receivableCount;
};

export const createNotificationSummary = ({ prisma, resolveOrganizationReadScope, isGlobalAdmin, readHealthSnapshot, countRentOutstanding, getDisabledModules = async () => [], now = () => new Date() }) => async (user) => {
  const date = now();
  const organizationId = Number(user?.organizationId);
  if (!Number.isInteger(organizationId) || organizationId <= 0) throw Object.assign(new Error("Invalid notification organization scope."), { status: 403 });
  const modules = Array.isArray(user.modules) ? user.modules : [];
  const disabled = new Set(await getDisabledModules(organizationId));
  const canRead = (person, module) => !disabled.has(module) && hasAccess(person, module);
  const rentOnly = !isAdmin(user) && modules.length === 1 && modules[0] === "rent";
  const counts = {};
  let incidentUnreadCount = null;
  let activeIncidentCount = null;
  const unavailable = [];
  const tasks = [];
  const add = (key, read) => tasks.push(Promise.resolve().then(read).then((value) => { counts[key] = value; }).catch(() => { unavailable.push(key); }));
  if (rentOnly) {
    if (canRead(user, "rent")) add("/dashboard", () => countRentOutstanding(buildRentTenantWhereForUser(user), date));
  } else {
    if (canRead(user, "bookings")) add("/appointments", () => prisma.booking.count({ where: {
      organizationId, status: { not: "CANCELED" }, startAt: { gte: date, lte: new Date(date.getTime() + 7 * DAY_MS) },
    } }));
    if (canRead(user, "invoicing") || canRead(user, "accounting")) {
      const scope = await resolveOrganizationReadScope({ user, requestedByAdmin: user.roleName === "Admin", ownAccessError: "You can only access records for your own organization." });
      if (scope.error) throw Object.assign(new Error(scope.error), { status: scope.status });
      // Paystack-verified payments that could not be posted need staff action.
      const paymentReviews = async (type) => prisma.devErpPaystackPaymentIntent.count({ where: { ...scope.organizationFilter, type, status: "NEEDS_REVIEW" } });
      add("/finance", async () => {
        const accounting = canRead(user, "accounting");
        // The accounting count already includes overdue invoices.
        const countOverdue = accounting ? getOverdueAccountingCount : getOverdueInvoiceCount;
        const types = [accounting && "STANDALONE", canRead(user, "invoicing") && "INVOICE"].filter(Boolean);
        const [overdue, ...reviews] = await Promise.all([countOverdue(prisma, scope.organizationFilter, date), ...types.map(paymentReviews)]);
        return reviews.reduce((total, count) => total + count, overdue);
      });
    }
    if (canRead(user, "system-health")) {
      // Keep legacy website/API coverage while exposing actual incident counts separately.
      add("/system-health", async () => getHealthAttentionCount(await readHealthSnapshot()));
      if (hasIncidentCapability(user, INCIDENT_CAPABILITIES.VIEW)) {
        const userId = Number(user.userId) || -1;
        const global = isGlobalAdmin(user);
        const notificationWhere = global
          ? { OR: [{ userId }, { userId: null, organizationId: null }] }
          : { OR: [{ userId }, { userId: null, organizationId }] };
        tasks.push(Promise.all([
          prisma.monitoringNotification.count({ where: { ...notificationWhere, readAt: null } }),
          prisma.monitoringIncident.count({ where: { ...(global ? {} : { organizationId }), status: { in: ACTIVE_INCIDENT_STATUSES } } }),
        ]).then(([unread, active]) => { incidentUnreadCount = unread; activeIncidentCount = active; }).catch(() => { unavailable.push("incidents"); }));
      }
    }
  }
  await Promise.all(tasks);
  return { counts, incidentUnreadCount, activeIncidentCount, unavailable, generatedAt: date.toISOString() };
};
