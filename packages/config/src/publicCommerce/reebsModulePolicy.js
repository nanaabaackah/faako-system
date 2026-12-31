// Reviewed release policy for which REEBS portal modules are switched on.
// Shared by the REEBS API (which refuses requests to inactive modules) and the
// REEBS portal (which hides their navigation, search and routes).
//
// Like REEBS_PUBLIC_COMMERCE, this is deliberately not a browser preference,
// a database toggle or an environment-file switch: turning a module back on is
// a reviewed code change with its own regression pass. Switching a module off
// never deletes or changes its records.
export const REEBS_MODULE_KEYS = Object.freeze({
  DASHBOARD: "dashboard",
  STOCK: "stock",
  SETTINGS: "settings",
  USERS: "users",
  BOOKINGS: "bookings",
  ORDERS: "orders",
  POS: "pos",
  CUSTOMERS: "customers",
  SUPPLIERS: "suppliers",
  DELIVERY: "delivery",
  PAYMENTS: "payments",
  INVOICING: "invoicing",
  ACCOUNTING: "accounting",
  EXPENSES: "expenses",
  PEOPLE: "people",
  MARKETING: "marketing",
  DOCUMENTS: "documents",
  REPORTS: "reports",
  AUDIT_LOG: "audit-log",
});

// REEBS v1.0.0: Dashboard, Stock, Settings, and Users & Permissions only.
// v1.1.0 adds Customers and Suppliers (SH-01). Rolling back means removing them
// here; their records are kept either way.
export const REEBS_ACTIVE_MODULES = Object.freeze([
  REEBS_MODULE_KEYS.DASHBOARD,
  REEBS_MODULE_KEYS.STOCK,
  REEBS_MODULE_KEYS.SETTINGS,
  REEBS_MODULE_KEYS.USERS,
  REEBS_MODULE_KEYS.CUSTOMERS,
  REEBS_MODULE_KEYS.SUPPLIERS,
]);

export const REEBS_MODULE_INACTIVE = Object.freeze({
  code: "MODULE_INACTIVE",
  message: "This part of the REEBS portal is switched off for this release. Its records are kept.",
});

const KNOWN_MODULE_KEYS = new Set(Object.values(REEBS_MODULE_KEYS));
const ACTIVE_MODULE_KEYS = new Set(REEBS_ACTIVE_MODULES);

export const isReebsModuleKey = (key) => KNOWN_MODULE_KEYS.has(key);

// Unknown keys are inactive: a module must be named here to be reachable.
export const isReebsModuleActive = (key) => ACTIVE_MODULE_KEYS.has(key);
