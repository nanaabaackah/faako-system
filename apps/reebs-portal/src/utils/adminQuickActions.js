import {
  canAccessPortalNavigationItem,
  normalizeAdminRole,
} from "./adminAccess.js";
import { REEBS_MODULE_KEYS, isReebsModuleActive } from "@faako/config";
import { WATER_APP_URL } from "../config/appUrls.js";

// Each link names the module its route belongs to, so a switched-off module's link is
// not offered (R6): its route only redirects to the dashboard.
export const ADMIN_QUICK_ACTIONS = [
  { label: "Directory", path: "/admin/directory", module: REEBS_MODULE_KEYS.PEOPLE },
  { label: "Accounting", path: "/admin/accounting", module: REEBS_MODULE_KEYS.ACCOUNTING },
  { label: "Expenses", path: "/admin/expenses", module: REEBS_MODULE_KEYS.EXPENSES },
  { label: "Vendors", path: "/admin/vendors", module: REEBS_MODULE_KEYS.SUPPLIERS },
  { label: "Delivery", path: "/admin/delivery", module: REEBS_MODULE_KEYS.DELIVERY },
  { label: "Documents", path: "/admin/documents", module: REEBS_MODULE_KEYS.DOCUMENTS },
  { label: "Timesheets", path: "/admin/timesheets", module: REEBS_MODULE_KEYS.PEOPLE },
  { label: "Water", path: WATER_APP_URL, external: true, roles: ["owner", "admin", "manager", "water"] },
];

export { normalizeAdminRole };

export const getAdminQuickActions = (role) => {
  const normalizedRole = normalizeAdminRole(role);
  return ADMIN_QUICK_ACTIONS.filter((item) =>
    (!item.module || isReebsModuleActive(item.module))
    && canAccessPortalNavigationItem(normalizedRole, item));
};
