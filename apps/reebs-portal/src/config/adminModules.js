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
  isReebsModuleActive,
  REEBS_MODULE_KEYS as K,
} from "@faako/config";
import { WATER_APP_URL } from "./appUrls.js";

// Entries that are not a portal module of their own (external links such as the
// public website and the separate Water app) stay governed by role access only.
export const PLATFORM_MODULE = "platform";

export const isReebsNavigationModuleActive = (entry) =>
  entry?.reebsModule === PLATFORM_MODULE || isReebsModuleActive(entry?.reebsModule);

const DEFAULT_MODULE_STATE = {
  visibility: ERP_MODULE_VISIBILITY.VISIBLE,
  state: ERP_MODULE_STATES.ENABLED,
};

const REEBS_ADMIN_MODULE_DEFINITIONS = [
  {
    key: "home",
    reebsModule: K.DASHBOARD,
    label: "Dashboard",
    ...DEFAULT_MODULE_STATE,
    path: "/admin",
    group: ERP_MODULE_GROUPS.CORE,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
    children: [
      {
        key: "website",
        reebsModule: PLATFORM_MODULE,
        label: "Website",
        path: "https://reebspartythemes.com",
        external: true,
        description: "Open the public website",
        requiredPermission: "privileged",
      },
    ],
  },
  {
    key: "pos",
    reebsModule: K.POS,
    label: "POS",
    ...DEFAULT_MODULE_STATE,
    path: "/admin/store-mode",
    group: ERP_MODULE_GROUPS.SALES,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
    children: [
      {
        key: "purchases",
        reebsModule: K.POS,
        label: "Purchases",
        path: "/admin/purchases",
        sidebar: false,
        bottomNav: true,
        requiredPermission: "standard",
      },
    ],
  },
  {
    key: "orders",
    reebsModule: K.ORDERS,
    label: "Orders",
    ...DEFAULT_MODULE_STATE,
    path: "/admin/orders",
    matchPaths: ["/admin/orders/new", "/admin/orders/:id"],
    group: ERP_MODULE_GROUPS.SALES,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
  },
  {
    key: "bookings",
    reebsModule: K.BOOKINGS,
    label: "Bookings",
    ...DEFAULT_MODULE_STATE,
    path: "/admin/bookings",
    matchPaths: ["/admin/schedule", "/admin/rentals"],
    group: ERP_MODULE_GROUPS.OPERATIONS,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
    // TODO: Replace route-only grouping with a deeper Bookings workspace
    // after shared booking calendar, linked order/payment flow, rental return
    // workflow, and delivery/setup schedule behavior are reviewed separately.
    children: [
      {
        key: "schedule",
        reebsModule: K.BOOKINGS,
        label: "Scheduling",
        path: "/admin/schedule",
        requiredPermission: "privileged",
        sidebar: false,
      },
      {
        key: "rentals",
        reebsModule: K.BOOKINGS,
        label: "Rentals",
        path: "/admin/rentals",
        requiredPermission: "standard",
        sidebar: true,
      },
    ],
  },
  {
    key: "inventory",
    reebsModule: K.STOCK,
    label: "Stock",
    ...DEFAULT_MODULE_STATE,
    path: "/admin/inventory",
    group: ERP_MODULE_GROUPS.OPERATIONS,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
    children: [
      {
        key: "maintenance",
        reebsModule: K.STOCK,
        label: "Maintenance",
        path: "/admin/maintenance",
        requiredPermission: "standard",
      },
      // Suppliers sit under Stock (D5), for Owner and Admin. Hidden until the
      // Suppliers module is switched on.
      {
        key: "vendors",
        reebsModule: K.SUPPLIERS,
        label: "Suppliers",
        path: "/admin/suppliers",
        legacyRoutes: [{ from: "/admin/vendors", to: "/admin/suppliers" }],
        requiredPermission: "privileged",
      },
    ],
  },
  {
    key: "customers",
    reebsModule: K.CUSTOMERS,
    label: "Customers",
    ...DEFAULT_MODULE_STATE,
    navLabel: "Customers",
    path: "/admin/crm",
    legacyRoutes: [{ from: "/admin/customers", to: "/admin/crm" }],
    group: ERP_MODULE_GROUPS.TEAM,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
  },
  {
    key: "delivery",
    reebsModule: K.DELIVERY,
    label: "Delivery",
    ...DEFAULT_MODULE_STATE,
    path: "/admin/delivery",
    group: ERP_MODULE_GROUPS.OPERATIONS,
    status: ERP_MODULE_STATUSES.STABLE,
  },
  {
    key: "finance",
    reebsModule: K.PAYMENTS,
    label: "Finance",
    ...DEFAULT_MODULE_STATE,
    path: "/admin/accounting",
    matchPaths: ["/admin/payments", "/admin/expenses", "/admin/invoicing", "/admin/documents"],
    group: ERP_MODULE_GROUPS.FINANCE,
    status: ERP_MODULE_STATUSES.STABLE,
    requiredPermission: "privileged",
    sidebar: false,
    // TODO: Replace route-only Finance grouping with a deeper Finance workspace
    // only after order payments, receipts, invoice documents, POS/order balance
    // behavior, and accounting/report dependencies are reviewed separately.
    children: [
      {
        key: "payments",
        reebsModule: K.PAYMENTS,
        label: "Payments",
        path: "/admin/payments",
        requiredPermission: "payments",
        sidebar: true,
      },
      {
        key: "accounting",
        reebsModule: K.ACCOUNTING,
        label: "Accounting",
        path: "/admin/accounting",
        requiredPermission: "privileged",
        sidebar: true,
      },
      {
        key: "invoicing",
        reebsModule: K.INVOICING,
        label: "Receipts & Invoicing",
        navLabel: "Receipts & Invoicing",
        path: "/admin/invoicing",
        requiredPermission: "privileged",
        sidebar: true,
      },
      {
        key: "expenses",
        reebsModule: K.EXPENSES,
        label: "Expenses",
        path: "/admin/expenses",
        requiredPermission: "privileged",
        sidebar: true,
      },
    ],
  },
  {
    key: "documents",
    reebsModule: K.DOCUMENTS,
    label: "Documents",
    ...DEFAULT_MODULE_STATE,
    path: "/admin/documents",
    group: ERP_MODULE_GROUPS.OPERATIONS,
    status: ERP_MODULE_STATUSES.STABLE,
    requiredPermission: "privileged",
  },
  {
    key: "reports",
    reebsModule: K.REPORTS,
    label: "Reports",
    ...DEFAULT_MODULE_STATE,
    path: "/admin/reports",
    matchPaths: ["/admin/audit-logs"],
    group: ERP_MODULE_GROUPS.INSIGHTS,
    status: ERP_MODULE_STATUSES.STABLE,
    children: [
      {
        key: "audit-log",
        reebsModule: K.AUDIT_LOG,
        label: "Audit Log",
        path: "/admin/audit-logs",
        requiredPermission: "ownerAdmin",
      },
    ],
  },
  {
    key: "team",
    reebsModule: K.USERS,
    label: "Team",
    ...DEFAULT_MODULE_STATE,
    path: "/admin/directory",
    matchPaths: ["/admin/users", "/admin/employees", "/admin/hr", "/admin/roles", "/admin/timesheets"],
    group: ERP_MODULE_GROUPS.TEAM,
    status: ERP_MODULE_STATUSES.STABLE,
    requiredPermission: "standard",
    sidebar: false,
    // TODO: Replace matched legacy team routes with a deeper Team workspace
    // only after route ownership, role behavior, and admin workflows are reviewed.
    children: [
      {
        key: "directory",
        reebsModule: K.PEOPLE,
        label: "Directory",
        path: "/admin/directory",
        matchPaths: ["/admin/users", "/admin/employees"],
        requiredPermission: "standard",
        sidebar: true,
      },
      {
        key: "hr",
        reebsModule: K.PEOPLE,
        label: "Human Resources",
        path: "/admin/hr",
        requiredPermission: "privileged",
        sidebar: true,
      },
      {
        key: "timesheets",
        reebsModule: K.PEOPLE,
        label: "Timesheets",
        path: "/admin/timesheets",
        requiredPermission: "standard",
        sidebar: true,
      },
      {
        key: "roles",
        reebsModule: K.USERS,
        label: "Users & Permissions",
        path: "/admin/roles",
        requiredPermission: "privileged",
        sidebar: true,
      },
    ],
  },
  {
    key: "water",
    reebsModule: PLATFORM_MODULE,
    label: "Water",
    ...DEFAULT_MODULE_STATE,
    path: WATER_APP_URL,
    external: true,
    group: ERP_MODULE_GROUPS.OPERATIONS,
    status: ERP_MODULE_STATUSES.STABLE,
    requiredPermission: "water",
  },
  {
    key: "settings",
    reebsModule: K.SETTINGS,
    label: "Settings",
    ...DEFAULT_MODULE_STATE,
    path: "/admin/settings",
    matchPaths: [
      "/admin/advanced",
      "/admin/website-template",
      "/admin/inventory/products",
      "/admin/inventory/templates",
    ],
    legacyRoutes: [
      { from: "/admin/advanced", to: "/admin/settings?tab=advanced" },
      { from: "/admin/website-template", to: "/admin/settings?tab=advanced" },
    ],
    group: ERP_MODULE_GROUPS.SYSTEM,
    status: ERP_MODULE_STATUSES.STABLE,
    core: true,
    // TODO: Connect module enable/disable settings here after backend-owned
    // module config, permissions integration, and org-level controls exist.
    children: [
      {
        key: "advanced-settings",
        reebsModule: K.SETTINGS,
        label: "Advanced",
        path: "/admin/advanced",
        requiredPermission: "privileged",
        sidebar: false,
      },
      {
        key: "inventory-products",
        reebsModule: K.STOCK,
        label: "Inventory Products",
        path: "/admin/inventory/products",
        requiredPermission: "ownerAdmin",
        sidebar: false,
      },
      {
        key: "inventory-templates",
        reebsModule: K.STOCK,
        label: "Inventory Templates",
        path: "/admin/inventory/templates",
        requiredPermission: "ownerAdmin",
        sidebar: false,
      },
      {
        key: "marketing",
        reebsModule: K.MARKETING,
        label: "Marketing",
        path: "/admin/marketing",
        requiredPermission: "privileged",
      },
    ],
  },
];

// REEBS v1.0.0 module policy (RB-10): inactive modules and children are hidden
// and disabled everywhere the registry is read (sidebar, quick access, search).
const applyReebsModulePolicy = (entry) => {
  const children = Array.isArray(entry.children)
    ? entry.children.map(applyReebsModulePolicy)
    : entry.children;
  if (isReebsNavigationModuleActive(entry)) return { ...entry, children };
  return {
    ...entry,
    children,
    visibility: ERP_MODULE_VISIBILITY.HIDDEN,
    state: ERP_MODULE_STATES.DISABLED,
  };
};

export const REEBS_ADMIN_MODULES = REEBS_ADMIN_MODULE_DEFINITIONS.map(applyReebsModulePolicy);

export const getReebsAdminModuleByKey = (key) => getModuleByKey(REEBS_ADMIN_MODULES, key);
export const getReebsAdminModuleByPath = (path) => getModuleByPath(REEBS_ADMIN_MODULES, path);
export const getReebsAdminModulesByGroup = (group) => getModulesByGroup(REEBS_ADMIN_MODULES, group);
export const getReebsCoreAdminModules = () => getCoreModules(REEBS_ADMIN_MODULES);
export const getReebsOptionalAdminModules = () => getOptionalModules(REEBS_ADMIN_MODULES);
export const getReebsLegacyRouteTarget = (path) => getLegacyRouteTarget(REEBS_ADMIN_MODULES, path);
export const isReebsCoreAdminModule = isCoreModule;

export default REEBS_ADMIN_MODULES;
