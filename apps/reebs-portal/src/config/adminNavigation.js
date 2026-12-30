import {
  getModuleBadges,
  getModuleByKey,
  getModuleState,
  getModuleStatusLabel,
  getModuleVisibility,
  filterVisibleModules,
  isModuleEnabled,
  isModuleVisible,
} from "@faako/config";
import {
  faBoxesStacked,
  faBullhorn,
  faCalendarCheck,
  faCalendarDays,
  faChartLine,
  faClock,
  faFileInvoiceDollar,
  faFileLines,
  faGlobe,
  faHome,
  faMoneyCheckDollar,
  faReceipt,
  faShieldAlt,
  faSliders,
  faStore,
  faDroplet,
  faTools,
  faTruck,
  faUserGroup,
  faUserTie,
  faUsers,
} from "/src/icons/iconSet";
import { WEBSITE_URL } from "../utils/website.js";
import { REEBS_ADMIN_MODULES } from "./adminModules.js";
import {
  REEBS_NAVIGATION_GROUP_BY_KEY,
  getReebsNavigationOrder,
} from "./adminNavigationHierarchy.js";

// v1 roles: Owner, Admin, Staff and Water (Manager, Warehouse and Driver removed 25 Dec 2026).
const STANDARD_NAV_ROLES = ["owner", "admin", "staff"];
const PRIVILEGED_NAV_ROLES = ["owner", "admin"];
const OWNER_ADMIN_NAV_ROLES = ["owner", "admin"];
const WATER_NAV_ROLES = ["owner", "admin", "water"];
const PAYMENTS_NAV_ROLES = ["owner", "admin", "staff"];

export { REEBS_NAVIGATION_GROUPS } from "./adminNavigationHierarchy.js";

const SIDEBAR_ICONS_BY_KEY = {
  "audit-log": faFileLines,
  accounting: faChartLine,
  bookings: faCalendarDays,
  customers: faUserGroup,
  delivery: faTruck,
  directory: faUsers,
  documents: faFileLines,
  expenses: faMoneyCheckDollar,
  finance: faChartLine,
  home: faHome,
  hr: faUserTie,
  inventory: faBoxesStacked,
  invoicing: faFileInvoiceDollar,
  maintenance: faTools,
  marketing: faBullhorn,
  payments: faMoneyCheckDollar,
  pos: faReceipt,
  rentals: faBoxesStacked,
  reports: faChartLine,
  roles: faShieldAlt,
  schedule: faCalendarCheck,
  settings: faSliders,
  team: faUserGroup,
  timesheets: faClock,
  vendors: faStore,
  water: faDroplet,
  website: faGlobe,
};

const BOTTOM_ICONS_BY_KEY = {
  bookings: faCalendarDays,
  delivery: faTruck,
  directory: faUserGroup,
  home: faHome,
  inventory: faBoxesStacked,
  pos: faStore,
  payments: faMoneyCheckDollar,
  purchases: faReceipt,
  settings: faSliders,
  water: faDroplet,
};

const getRolesForPermission = (requiredPermission) => {
  switch (requiredPermission) {
    case "standard":
      return STANDARD_NAV_ROLES;
    case "ownerAdmin":
      return OWNER_ADMIN_NAV_ROLES;
    case "privileged":
      return PRIVILEGED_NAV_ROLES;
    case "water":
      return WATER_NAV_ROLES;
    case "payments":
      return PAYMENTS_NAV_ROLES;
    default:
      return undefined;
  }
};

const toSidebarItem = (module) => {
  const roles = module.key === "directory" || module.key === "team"
    ? STANDARD_NAV_ROLES
    : getRolesForPermission(module.requiredPermission);
  return {
    id: module.key,
    moduleKey: module.key,
    group: module.group,
    navigationGroup: REEBS_NAVIGATION_GROUP_BY_KEY[module.key] || "Administration",
    navigationOrder: getReebsNavigationOrder(module.key),
    status: module.status,
    state: getModuleState(module),
    visibility: getModuleVisibility(module),
    statusLabel: getModuleStatusLabel(module),
    badges: getModuleBadges(module),
    enabled: isModuleEnabled(module),
    core: Boolean(module.core),
    label: module.navLabel || module.label,
    path: module.key === "website" ? WEBSITE_URL : module.path,
    matchPaths: module.matchPaths,
    icon: SIDEBAR_ICONS_BY_KEY[module.key] || faHome,
    external: Boolean(module.external),
    description: module.description,
    ...(roles ? { roles } : {}),
  };
};

const toSidebarChildModule = (child, parent) => ({
  ...parent,
  ...child,
  group: child.group || parent.group,
  status: child.status || parent.status,
  state: child.state || parent.state,
  visibility: child.visibility || parent.visibility,
  requiredPermission: child.requiredPermission || parent.requiredPermission,
  core: Boolean(child.core),
  children: undefined,
});

const toSidebarItems = (module) => {
  const items = module.sidebar === false ? [] : [toSidebarItem(module)];
  const childItems = (Array.isArray(module.children) ? module.children : [])
    .filter((child) => child.sidebar !== false && isModuleVisible(child))
    .map((child) => toSidebarItem(toSidebarChildModule(child, module)));
  return [...items, ...childItems];
};

export const getReebsSidebarNavItems = () =>
  // TODO: Pass database-backed module toggles, org-level module config,
  // permissions integration, and SaaS plan gating into filterVisibleModules
  // after those controls exist server-side.
  filterVisibleModules(REEBS_ADMIN_MODULES)
    .flatMap(toSidebarItems);

const buildBottomItem = (moduleKey, overrides = {}) => {
  const module = getModuleByKey(REEBS_ADMIN_MODULES, moduleKey);
  if (!module || !isModuleVisible(module)) return null;
  return {
    id: module.key,
    moduleKey: module.key,
    group: module.group,
    status: module.status,
    state: getModuleState(module),
    visibility: getModuleVisibility(module),
    statusLabel: getModuleStatusLabel(module),
    badges: getModuleBadges(module),
    enabled: isModuleEnabled(module),
    core: Boolean(module.core),
    label: module.navLabel || module.label,
    path: module.path,
    icon: BOTTOM_ICONS_BY_KEY[module.key] || faHome,
    ...overrides,
  };
};

// Modules switched off by the REEBS v1.0.0 policy resolve to null here and drop out.
const BASE_BOTTOM_NAV_ITEMS = [
  buildBottomItem("home", { label: "Dashboard" }),
  buildBottomItem("inventory", { label: "Stock" }),
  buildBottomItem("pos", { label: "POS" }),
  buildBottomItem("payments", { label: "Payments" }),
  buildBottomItem("settings", { label: "Settings" }),
].filter(Boolean);

const DRIVER_BOTTOM_NAV_ITEMS = [
  buildBottomItem("home", { label: "Dashboard" }),
  buildBottomItem("bookings", { label: "Bookings" }),
  buildBottomItem("delivery", { label: "Delivery" }),
  buildBottomItem("directory", {
    id: "customers",
    label: "Customers",
    path: "/admin/crm",
  }),
].filter(Boolean);

const WATER_BOTTOM_NAV_ITEM = buildBottomItem("water", {
  label: "Water",
  external: true,
});
export const WATER_BOTTOM_NAV_ITEMS = WATER_BOTTOM_NAV_ITEM ? [WATER_BOTTOM_NAV_ITEM] : [];

export const getReebsBaseBottomNavItems = () => BASE_BOTTOM_NAV_ITEMS;
export const getReebsDriverBottomNavItems = () => DRIVER_BOTTOM_NAV_ITEMS;
