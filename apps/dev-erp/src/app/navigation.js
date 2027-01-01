import {
  Category,
  WalletMoney,
  CalendarTick,
  Buildings2,
  Monitor,
  DocumentText,
  ClipboardTick,
  TaskSquare,
  Profile2User,
  Setting2,
  Home2,
  Notification,
  Briefcase,
} from "iconsax-react";
import {
  getModuleBadges,
  getModuleByKey,
  getModuleState,
  getModuleStatusLabel,
  getModuleVisibility,
  isModuleEnabled,
  isModuleVisible,
} from "@faako/config";
import { DEV_ERP_ADMIN_MODULES } from "../config/adminModules.js";
import { canAccessPath, hasModuleAccess, isRentOnlyUser } from "../utils/moduleAccess.js";
import { getModulePages } from "./modulePages.js";

const ICONS_BY_MODULE_KEY = {
  appointments: CalendarTick,
  "audit-logs": ClipboardTick,
  clients: Profile2User,
  dashboard: Category,
  finance: WalletMoney,
  notifications: Notification,
  portfolio: Briefcase,
  profile: Profile2User,
  projects: TaskSquare,
  proposals: DocumentText,
  rent: Buildings2,
  settings: Setting2,
  "system-health": Monitor,
};

/** The main menu. Headings only label the groups; they are not links. */
const NAV_GROUPS = [
  { heading: "", keys: ["dashboard"] },
  { heading: "Business", keys: ["clients", "projects", "proposals", "finance", "appointments", "rent"] },
  { heading: "Content", keys: ["portfolio"] },
  { heading: "System", keys: ["system-health", "notifications"] },
  { heading: "Administration", keys: ["settings", "audit-logs"] },
];

const toNavigationItem = (module, overrides = {}) => ({
  key: module.key,
  group: module.group,
  status: module.status,
  state: getModuleState(module),
  visibility: getModuleVisibility(module),
  statusLabel: getModuleStatusLabel(module),
  badges: getModuleBadges(module),
  enabled: isModuleEnabled(module),
  core: Boolean(module.core),
  // The menu item's own address: highlights it and keys its count.
  path: module.path,
  // Where the link goes: the first sub-page this person can open.
  to: module.path,
  label: module.navLabel || module.label,
  Icon: ICONS_BY_MODULE_KEY[module.key] || Category,
  module: module.requiredPermission || module.key,
  ...overrides,
});

const navItem = (moduleKey, overrides = {}) => {
  const module = getModuleByKey(DEV_ERP_ADMIN_MODULES, moduleKey);
  return module && isModuleVisible(module) ? toNavigationItem(module, overrides) : null;
};

const NAV_ITEMS = NAV_GROUPS.flatMap(({ heading, keys }) => keys.map((key) => navItem(key, { heading }))).filter(Boolean);

const MOBILE_TAB_KEYS = ["dashboard", "projects", "finance", "appointments", "clients"];

const RENT_ONLY_NAV_ITEMS = [
  navItem("dashboard", { label: "Rent", Icon: WalletMoney, module: "rent" }),
  navItem("profile"),
];

export const formatNotificationCount = (count) => (count > 99 ? "99+" : String(count));

export const getVisibleNavItems = (user) => {
  const items = isRentOnlyUser(user) ? RENT_ONLY_NAV_ITEMS : NAV_ITEMS;
  return items.filter((item) => item.key === "profile" || hasModuleAccess(user, item.module)).map((item) => {
    const pages = getModulePages(item.key);
    const firstPage = pages.find((page) => canAccessPath(user, page.to));
    return firstPage && !canAccessPath(user, item.path) ? { ...item, to: firstPage.to } : item;
  });
};

/** Splits the visible items into the menu's groups, leaving out empty ones. */
export const groupNavItems = (items = []) =>
  items.reduce((groups, item) => {
    const heading = item.heading || "";
    const last = groups[groups.length - 1];
    if (last && last.heading === heading) last.items.push(item);
    else groups.push({ heading, items: [item] });
    return groups;
  }, []);

export const getVisibleMobileTabItems = (user) => {
  const items = getVisibleNavItems(user);
  if (isRentOnlyUser(user)) return items;
  return MOBILE_TAB_KEYS.map((key) => items.find((item) => item.key === key))
    .filter(Boolean)
    .map((item) => (item.key === "dashboard" ? { ...item, label: "Home", Icon: Home2 } : item));
};

const PAGE_LABELS = {
  "/": "Dashboard",
  "/login": "Login",
  "/setup-account": "Set Up Account",
  "/error": "Error",
  "/book": "Appointment",
  ...Object.fromEntries(DEV_ERP_ADMIN_MODULES.filter((module) => module.path !== "/").flatMap((module) => [
    [module.path, module.label],
    ...getModulePages(module.key).filter((page) => page.to !== module.path).map((page) => [page.to, page.label]),
  ])),
};

const getPageLabel = (pathname) => {
  const match = Object.keys(PAGE_LABELS)
    .filter((path) => pathname === path || (path !== "/" && pathname.startsWith(`${path}/`)))
    .sort((left, right) => right.length - left.length)[0];
  return match ? PAGE_LABELS[match] : null;
};

// The top bar names the menu item; the browser tab names the exact page.
export const getTopbarLabel = (pathname) => {
  const module = DEV_ERP_ADMIN_MODULES.find(({ path }) => path !== "/" && (pathname === path || pathname.startsWith(`${path}/`)));
  return module?.label ?? null;
};

export const getTitleForPath = (pathname) => `${getPageLabel(pathname) ?? "Page Not Found"} | Dev`;
