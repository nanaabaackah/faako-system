import {
  ERP_MODULE_GROUPS,
  ERP_MODULE_STATES,
  ERP_MODULE_STATUSES,
  ERP_MODULE_VISIBILITY,
  getCoreModules,
  getLegacyRouteTarget,
  getModuleByKey,
  getModuleByPath,
  getModulesByGroup,
  getOptionalModules,
  isCoreModule,
} from "@faako/config";

const DEFAULT_MODULE_STATE = {
  visibility: ERP_MODULE_VISIBILITY.VISIBLE,
  state: ERP_MODULE_STATES.ENABLED,
};

// One entry per main menu item. A list in requiredPermission means any one of them opens it.
export const DEV_ERP_ADMIN_MODULES = [
  {
    key: "home",
    label: "Home",
    ...DEFAULT_MODULE_STATE,
    path: "/",
    legacyRoutes: [{ from: "/", to: "/dashboard" }],
    group: ERP_MODULE_GROUPS.CORE,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
    includeInNavigation: false,
  },
  {
    key: "dashboard",
    label: "Dashboard",
    ...DEFAULT_MODULE_STATE,
    path: "/dashboard",
    group: ERP_MODULE_GROUPS.CORE,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
    requiredPermission: "dashboard",
  },
  {
    key: "clients",
    label: "Clients",
    ...DEFAULT_MODULE_STATE,
    path: "/clients",
    legacyRoutes: [{ from: "/faako-onboarding", to: "/clients/enquiries" }],
    group: ERP_MODULE_GROUPS.SALES,
    status: ERP_MODULE_STATUSES.STABLE,
    core: false,
    requiredPermission: ["clients", "faako-onboarding"],
  },
  {
    key: "portfolio",
    label: "Portfolio",
    ...DEFAULT_MODULE_STATE,
    path: "/portfolio",
    group: ERP_MODULE_GROUPS.OPERATIONS,
    status: ERP_MODULE_STATUSES.IN_PROGRESS,
    core: false,
    requiredPermission: "portfolio",
  },
  {
    key: "projects",
    label: "Projects",
    ...DEFAULT_MODULE_STATE,
    path: "/projects",
    group: ERP_MODULE_GROUPS.OPERATIONS,
    status: ERP_MODULE_STATUSES.IN_PROGRESS,
    core: false,
    requiredPermission: "projects",
  },
  {
    key: "proposals",
    label: "Proposals",
    ...DEFAULT_MODULE_STATE,
    path: "/proposals",
    group: ERP_MODULE_GROUPS.SALES,
    status: ERP_MODULE_STATUSES.STABLE,
    core: false,
    requiredPermission: "proposals",
  },
  {
    key: "finance",
    label: "Finance",
    ...DEFAULT_MODULE_STATE,
    path: "/finance",
    legacyRoutes: [{ from: "/accounting", to: "/finance" }, { from: "/invoicing", to: "/finance/invoices" }],
    group: ERP_MODULE_GROUPS.FINANCE,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
    requiredPermission: ["accounting", "invoicing"],
  },
  {
    key: "appointments",
    label: "Appointments",
    ...DEFAULT_MODULE_STATE,
    path: "/appointments",
    legacyRoutes: [{ from: "/bookings", to: "/appointments" }],
    group: ERP_MODULE_GROUPS.OPERATIONS,
    status: ERP_MODULE_STATUSES.STABLE,
    core: false,
    requiredPermission: "bookings",
  },
  {
    key: "rent",
    label: "Rent",
    ...DEFAULT_MODULE_STATE,
    path: "/rent",
    group: ERP_MODULE_GROUPS.OPERATIONS,
    status: ERP_MODULE_STATUSES.STABLE,
    core: false,
    requiredPermission: "rent",
  },
  {
    key: "system-health",
    label: "System Health",
    ...DEFAULT_MODULE_STATE,
    path: "/system-health",
    group: ERP_MODULE_GROUPS.INSIGHTS,
    status: ERP_MODULE_STATUSES.STABLE,
    core: false,
    requiredPermission: "system-health",
  },
  {
    key: "notifications",
    label: "Notifications",
    ...DEFAULT_MODULE_STATE,
    path: "/notifications",
    group: ERP_MODULE_GROUPS.INSIGHTS,
    status: ERP_MODULE_STATUSES.STABLE,
    core: false,
    requiredPermission: ["reports", "system-health"],
  },
  {
    key: "settings",
    label: "Settings",
    ...DEFAULT_MODULE_STATE,
    path: "/settings",
    legacyRoutes: [{ from: "/organizations", to: "/settings/organisations" }, { from: "/user-control", to: "/settings/users" }, { from: "/users", to: "/settings/users" }, { from: "/reports", to: "/settings/notifications" }],
    group: ERP_MODULE_GROUPS.SYSTEM,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
    requiredPermission: ["settings", "organizations", "user-control", "reports"],
  },
  {
    key: "audit-logs",
    label: "Audit Logs",
    ...DEFAULT_MODULE_STATE,
    path: "/audit-logs",
    group: ERP_MODULE_GROUPS.INSIGHTS,
    status: ERP_MODULE_STATUSES.STABLE,
    core: false,
    requiredPermission: "audit-logs",
  },
  {
    key: "profile",
    label: "Profile",
    ...DEFAULT_MODULE_STATE,
    path: "/profile",
    group: ERP_MODULE_GROUPS.TEAM,
    status: ERP_MODULE_STATUSES.STABLE,
    core: false,
    includeInNavigation: false,
    requiredPermission: "profile",
  },
];

export const getDevErpAdminModuleByKey = (key) => getModuleByKey(DEV_ERP_ADMIN_MODULES, key);
export const getDevErpAdminModuleByPath = (path) => getModuleByPath(DEV_ERP_ADMIN_MODULES, path);
export const getDevErpAdminModulesByGroup = (group) => getModulesByGroup(DEV_ERP_ADMIN_MODULES, group);
export const getDevErpCoreAdminModules = () => getCoreModules(DEV_ERP_ADMIN_MODULES);
export const getDevErpOptionalAdminModules = () => getOptionalModules(DEV_ERP_ADMIN_MODULES);
export const getDevErpLegacyRouteTarget = (path) => getLegacyRouteTarget(DEV_ERP_ADMIN_MODULES, path);
export const isDevErpCoreAdminModule = isCoreModule;

// Old address -> new address, so bookmarks and emailed links keep working.
export const DEV_ERP_LEGACY_ROUTES = DEV_ERP_ADMIN_MODULES.flatMap((module) => module.legacyRoutes ?? [])
  .filter(({ from }) => from !== "/");

export default DEV_ERP_ADMIN_MODULES;
