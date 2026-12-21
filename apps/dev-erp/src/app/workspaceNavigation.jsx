import {
  FiActivity,
  FiBarChart2,
  FiBell,
  FiBriefcase,
  FiCalendar,
  FiCheckSquare,
  FiClock,
  FiCreditCard,
  FiFileText,
  FiFilter,
  FiGrid,
  FiHome,
  FiInbox,
  FiLayers,
  FiLink,
  FiList,
  FiServer,
  FiShoppingBag,
  FiSliders,
  FiUsers,
} from "react-icons/fi";
import { canAccessPath, hasModuleAccess } from "../utils/moduleAccess";
import { getModulePages } from "./modulePages";

// Section links point only to real sections or routes. They do not represent
// independent pages or introduce routes that DEV ERP does not implement.
const SECTIONS = {
  dashboard: [
    { label: "Overview", anchor: "dashboard-overview", Icon: FiGrid },
    { label: "Appointments", anchor: "availability", Icon: FiCalendar, permission: "bookings" },
    { label: "Accounting", anchor: "dashboard-accounting", Icon: FiBarChart2, permission: "accounting" },
    { label: "System status", anchor: "dashboard-monitoring", Icon: FiActivity, permission: "system-health" },
    { label: "Activity", anchor: "dashboard-activity", Icon: FiClock, permission: "system-health" },
  ],
  projects: [
    { label: "Overview", anchor: "projects-summary", Icon: FiGrid },
    { label: "Board", anchor: "projects-board", Icon: FiLayers },
    { label: "Filters", anchor: "projects-filters", Icon: FiFilter },
  ],
  appointments: [
    { label: "Overview", anchor: "bookings-summary", Icon: FiGrid },
    { label: "Schedule", anchor: "bookings-planner", Icon: FiCalendar },
    { label: "Appointments", anchor: "bookings-records", Icon: FiList },
    { label: "Holidays", anchor: "bookings-holidays", Icon: FiClock },
  ],
  "system-health": [
    { label: "Overview", anchor: "health-overview", Icon: FiGrid },
    { label: "Services", anchor: "health-services", Icon: FiServer },
    { label: "Published apps", anchor: "health-apps", Icon: FiLayers },
  ],
};

const PAGE_ICONS = {
  "/clients": FiUsers,
  "/clients/enquiries": FiInbox,
  "/clients/match": FiLink,
  "/finance": FiGrid,
  "/finance/invoices": FiFileText,
  "/finance/payments": FiCreditCard,
  "/finance/expenses": FiShoppingBag,
  "/finance/transactions": FiList,
  "/finance/reports": FiBarChart2,
  "/settings": FiSliders,
  "/settings/organisation": FiHome,
  "/settings/finance": FiFileText,
  "/settings/appointments": FiCalendar,
  "/settings/integrations": FiLink,
  "/settings/organisations": FiBriefcase,
  "/settings/users": FiUsers,
  "/settings/notifications": FiBell,
  "/settings/modules": FiLayers,
};

const PROJECT_DETAIL_SECTIONS = [
  { label: "Overview", anchor: "project-detail-summary", Icon: FiGrid },
  { label: "Tasks", anchor: "project-detail-tasks", Icon: FiCheckSquare },
  { label: "Activity", anchor: "project-detail-activity", Icon: FiActivity },
];

export function getWorkspaceModule(items, pathname) {
  const path = pathname || "/dashboard";
  return [...items]
    .sort((a, b) => b.path.length - a.path.length)
    .find((item) => path === item.path || path.startsWith(item.path + "/"))
    || null;
}

export function getWorkspaceSections(module, pathname, user) {
  if (!module) return [];
  const pages = getModulePages(module.key).filter((page) => canAccessPath(user, page.to));
  if (pages.length) return pages.map((page) => ({ ...page, Icon: PAGE_ICONS[page.to] ?? FiFileText }));
  const entries = module.key === "projects" && pathname.startsWith("/projects/")
    ? PROJECT_DETAIL_SECTIONS : SECTIONS[module.key];
  // Modules without sections have no submenu. Do not invent a one-item menu.
  if (!entries?.length) return [];
  return entries.filter((entry) => !entry.permission || hasModuleAccess(user, entry.permission));
}

export function getWorkspaceSectionLink(section, pathname) {
  return section.to || `${pathname}#${section.anchor}`;
}

export function isWorkspaceSectionActive(section, pathname, hash, index) {
  if (section.to) return pathname === section.to;
  return (!hash && index === 0) || hash === `#${section.anchor}`;
}
