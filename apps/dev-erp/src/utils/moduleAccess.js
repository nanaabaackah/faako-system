import { DEV_ERP_MODULE_IDS } from "@faako/security";

const normalizeModuleName = (value) =>
  String(value || "")
    .trim()
    .toLowerCase();

const ACTIVE_MODULE_KEYS = new Set(DEV_ERP_MODULE_IDS);

// The first match wins, so sub-pages come before the page they sit under.
const MODULE_ROUTE_RULES = [
  { path: "/dashboard", module: "dashboard" },
  { path: "/projects", module: "projects" },
  { path: "/proposals", module: "proposals" },
  { path: "/clients/enquiries", module: "faako-onboarding" },
  { path: "/clients", module: "clients" },
  { path: "/portfolio", module: "portfolio" },
  { path: "/finance/invoices", module: "invoicing" },
  { path: "/finance", module: "accounting" },
  { path: "/appointments", module: "bookings" },
  { path: "/rent", module: "rent" },
  { path: "/system-health", module: "system-health" },
  { path: "/notifications", module: ["reports", "system-health"] },
  { path: "/audit-logs", module: "audit-logs" },
  { path: "/settings/organisations", module: "organizations" },
  { path: "/settings/users", module: "user-control" },
  { path: "/settings/notifications", module: "reports" },
  { path: "/settings", module: "settings" },
  { path: "/profile", module: "profile" },
];

export const getAllowedModules = (user) => {
  const modulesFromRole = user?.role?.permissions?.modules;
  const modulesFromUser = user?.allowedModules;
  const source = Array.isArray(modulesFromRole)
    ? modulesFromRole
    : Array.isArray(modulesFromUser)
      ? modulesFromUser
      : [];

  return Array.from(
    new Set(
      source
        .map((module) => normalizeModuleName(module))
        .filter((module) => module && ACTIVE_MODULE_KEYS.has(module))
    )
  );
};

const isAdminUser = (user) =>
  normalizeModuleName(user?.role?.name || user?.roleName) === "admin";

// Mirrors the server: Admin is unrestricted, and any other role sees only the
// modules it has been given, so an empty list means no modules.
export const isModuleRestrictedUser = (user) => !isAdminUser(user);

/** Whether the organisation has turned this module off. It is then closed to everyone. */
export const isModuleTurnedOff = (user, moduleKey) =>
  Array.isArray(user?.disabledModules) && user.disabledModules.includes(normalizeModuleName(moduleKey));

/** A list of modules means access to any one of them. */
export const hasModuleAccess = (user, moduleKey) => {
  if (Array.isArray(moduleKey)) return moduleKey.some((key) => hasModuleAccess(user, key));
  const normalizedKey = normalizeModuleName(moduleKey);
  if (!normalizedKey) return true;
  if (isModuleTurnedOff(user, normalizedKey)) return false;
  if (!isModuleRestrictedUser(user)) return true;
  return getAllowedModules(user).includes(normalizedKey);
};

export const isRentOnlyUser = (user) => {
  if (!isModuleRestrictedUser(user)) return false;
  const allowedModules = getAllowedModules(user);
  return allowedModules.length === 1 && allowedModules[0] === "rent";
};

export const getModuleKeyForPath = (pathname) => {
  const path = String(pathname || "").trim().toLowerCase();
  if (!path) return "";
  const routeRule = MODULE_ROUTE_RULES.find((rule) => path === rule.path || path.startsWith(`${rule.path}/`));
  return routeRule?.module || "";
};

export const getDefaultPathForUser = (user) => {
  if (!isModuleRestrictedUser(user) || isRentOnlyUser(user)) return "/dashboard";
  const allowedModules = getAllowedModules(user);
  const firstModule = allowedModules.find((module) => !isModuleTurnedOff(user, module));
  return MODULE_ROUTE_RULES.find((rule) => rule.module === firstModule)?.path || "/profile";
};

export const canAccessPath = (user, pathname) => {
  const path = String(pathname || "").trim();
  if (!path) return true;
  if (isRentOnlyUser(user)) {
    return path === "/dashboard" || path === "/rent" || path === "/profile";
  }
  if (!isModuleRestrictedUser(user)) return true;
  const moduleKey = getModuleKeyForPath(path);
  // Everyone can open their own account page.
  if (!moduleKey || moduleKey === "profile") return true;
  // A module that is off still opens, to a page that says so.
  return isModuleTurnedOff(user, moduleKey)
    ? getAllowedModules(user).includes(moduleKey)
    : hasModuleAccess(user, moduleKey);
};
