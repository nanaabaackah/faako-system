const LEGACY_ROLE_ALIASES = {
  // The API already presents a Superuser as an Owner; this covers stored role labels (RB-28).
  superuser: "owner",
  viewer: "staff",
  custodian: "staff",
  sales: "staff",
};

const normalizeAdminRole = (role) => {
  const normalized = String(role || "").trim().toLowerCase();
  return LEGACY_ROLE_ALIASES[normalized] || normalized;
};

const STANDARD_PORTAL_ROLES = ["owner", "admin", "manager", "staff", "warehouse"];
const OWNER_ADMIN_ROLES = ["owner", "admin"];
const PRIVILEGED_PORTAL_ROLES = ["owner", "admin", "manager"];
const DRIVER_PORTAL_ROLES = ["driver"];
const WATER_PORTAL_ROLES = ["owner", "admin", "manager", "water"];
const PAYMENTS_PORTAL_ROLES = ["owner", "admin", "manager", "staff"];

const roleMatchesAllowedRoles = (role, allowedRoles = []) => {
  const normalizedRole = normalizeAdminRole(role);
  const normalizedAllowed = new Set(
    (Array.isArray(allowedRoles) ? allowedRoles : []).map(normalizeAdminRole).filter(Boolean)
  );

  if (!normalizedRole || normalizedAllowed.size === 0) return false;
  if (normalizedAllowed.has(normalizedRole)) return true;

  // Owners inherit the standard privileged admin/manager areas.
  if (
    normalizedRole === "owner"
    && (normalizedAllowed.has("admin") || normalizedAllowed.has("manager"))
  ) {
    return true;
  }

  return false;
};

const isWaterPortalRole = (role) => normalizeAdminRole(role) === "water";
const isDriverPortalRole = (role) => roleMatchesAllowedRoles(role, DRIVER_PORTAL_ROLES);

const canAccessStandardPortalArea = (role) => {
  return roleMatchesAllowedRoles(role, STANDARD_PORTAL_ROLES);
};

const canAccessOwnerAdminPortalArea = (role) =>
  roleMatchesAllowedRoles(role, OWNER_ADMIN_ROLES);

const canAccessPrivilegedPortalArea = (role) =>
  roleMatchesAllowedRoles(role, PRIVILEGED_PORTAL_ROLES);

const canAccessWaterPortalArea = (role) =>
  roleMatchesAllowedRoles(role, WATER_PORTAL_ROLES);

const canAccessPortalPayments = (role) =>
  roleMatchesAllowedRoles(role, PAYMENTS_PORTAL_ROLES);

const canAccessPortalCustomerDirectory = (role) =>
  roleMatchesAllowedRoles(role, ["owner", "admin", "manager", "staff", "driver"]);
const canAccessPortalInventory = (role) => canAccessStandardPortalArea(role);
const canAccessPortalOrders = (role) => canAccessStandardPortalArea(role);
const canAccessPortalBookings = (role) =>
  canAccessPrivilegedPortalArea(role) || isDriverPortalRole(role);
const canAccessPortalDelivery = (role) =>
  canAccessPrivilegedPortalArea(role) || isDriverPortalRole(role);
const canAccessPortalTimesheets = (role) => canAccessStandardPortalArea(role);

const normalizeAdminPath = (path) => {
  const [pathname = ""] = String(path || "").split("?");
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed || "/admin";
};

const getPortalEntryPath = (hostname = "", role = "") => {
  if (isWaterPortalRole(role)) return WATER_APP_URL;
  return String(hostname || "").trim().toLowerCase() === "water.reebspartythemes.com"
    ? WATER_APP_URL
    : "/admin";
};

const canAccessPortalRoute = (role, path = "") => {
  const normalizedPath = normalizeAdminPath(path);

  if (normalizedPath === "/admin" || normalizedPath === "/admin/profile") return true;

  if (normalizedPath === "/admin/water") {
    return canAccessWaterPortalArea(role);
  }

  if (normalizedPath === "/admin/payments") {
    return canAccessPortalPayments(role);
  }

  if (normalizedPath === "/admin/settings") {
    return canAccessPrivilegedPortalArea(role) || isWaterPortalRole(role);
  }

  if (
    normalizedPath === "/admin/inventory/products"
    || normalizedPath === "/admin/inventory/templates"
  ) {
    return canAccessOwnerAdminPortalArea(role);
  }

  if (
    normalizedPath === "/admin/bookings"
  ) {
    return canAccessPortalBookings(role);
  }

  if (normalizedPath === "/admin/delivery") {
    return canAccessPortalDelivery(role);
  }

  if (
    normalizedPath === "/admin/schedule"
    || normalizedPath === "/admin/accounting"
    || normalizedPath === "/admin/expenses"
    || normalizedPath === "/admin/vendors"
    || normalizedPath === "/admin/documents"
    || normalizedPath === "/admin/hr"
    || normalizedPath === "/admin/roles"
    || normalizedPath === "/admin/invoicing"
    || normalizedPath === "/admin/marketing"
    || normalizedPath === "/admin/advanced"
    || normalizedPath === "/admin/website-template"
  ) {
    return canAccessPrivilegedPortalArea(role);
  }

  if (
    normalizedPath === "/admin/reports"
    || normalizedPath === "/admin/audit-logs"
  ) {
    return canAccessOwnerAdminPortalArea(role);
  }

  if (normalizedPath === "/admin/directory") {
    return canAccessPortalCustomerDirectory(role);
  }

  if (normalizedPath === "/admin/crm" || normalizedPath === "/admin/customers") {
    return canAccessPortalCustomerDirectory(role);
  }

  if (
    normalizedPath === "/admin/store-mode"
    || normalizedPath === "/admin/inventory"
    || normalizedPath === "/admin/purchases"
    || normalizedPath === "/admin/offline"
    || normalizedPath === "/admin/orders"
    || normalizedPath === "/admin/orders/new"
    || normalizedPath === "/admin/users"
    || normalizedPath === "/admin/employees"
    || normalizedPath === "/admin/maintenance"
    || normalizedPath === "/admin/timesheets"
    || normalizedPath === "/admin/rentals"
  ) {
    return canAccessStandardPortalArea(role);
  }

  return canAccessStandardPortalArea(role);
};

const canAccessPortalNavigationItem = (role, item = {}) => {
  if (item.external) {
    if (Array.isArray(item.roles) && item.roles.length > 0) {
      return roleMatchesAllowedRoles(role, item.roles);
    }
    return canAccessStandardPortalArea(role);
  }

  if (Array.isArray(item.roles) && item.roles.length > 0) {
    return roleMatchesAllowedRoles(role, item.roles);
  }

  return canAccessPortalRoute(role, item.path);
};

const getPortalAccessFallbackPath = (role) => {
  if (isWaterPortalRole(role)) return WATER_APP_URL;
  // Drivers work from Bookings; while that module is switched off (REEBS v1.0.0)
  // they land on their profile instead of bouncing between inactive pages.
  if (isDriverPortalRole(role)) {
    return isReebsModuleActive(REEBS_MODULE_KEYS.BOOKINGS) ? "/admin/bookings" : "/admin/profile";
  }
  if (canAccessStandardPortalArea(role)) return "/admin";
  return "/admin/profile";
};

export {
  DRIVER_PORTAL_ROLES,
  OWNER_ADMIN_ROLES,
  PAYMENTS_PORTAL_ROLES,
  PRIVILEGED_PORTAL_ROLES,
  STANDARD_PORTAL_ROLES,
  WATER_PORTAL_ROLES,
  canAccessPortalDelivery,
  canAccessOwnerAdminPortalArea,
  canAccessPortalBookings,
  canAccessPortalCustomerDirectory,
  canAccessPortalInventory,
  canAccessPortalNavigationItem,
  canAccessPortalOrders,
  canAccessPortalPayments,
  canAccessPortalRoute,
  canAccessPortalTimesheets,
  canAccessPrivilegedPortalArea,
  canAccessStandardPortalArea,
  canAccessWaterPortalArea,
  getPortalAccessFallbackPath,
  getPortalEntryPath,
  isDriverPortalRole,
  isWaterPortalRole,
  normalizeAdminRole,
  normalizeAdminPath,
  roleMatchesAllowedRoles,
};
import { REEBS_MODULE_KEYS, isReebsModuleActive } from "@faako/config";
import { WATER_APP_URL } from "../config/appUrls.js";
