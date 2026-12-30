// Server-side module gate for REEBS v1.0.0 (RB-10).
//
// Every file in backend/functions is publicly addressable as /api/<name>, so
// hiding a portal page does not hide its API. This map assigns each handler to
// the module that owns it; requests to a handler whose module is inactive in
// REEBS_ACTIVE_MODULES are refused with 403 MODULE_INACTIVE before the handler
// runs. Records are never changed or deleted by the gate.
//
// "platform" handlers stay on whatever the module policy says: sign-in, the
// public website and enquiries, Water, payment webhooks, and the Stock
// dependencies listed below. Every handler file must appear here (a test
// enforces it), so a new handler cannot become reachable without a decision.
import {
  REEBS_MODULE_INACTIVE,
  REEBS_MODULE_KEYS as M,
  isReebsModuleActive,
} from "@faako/config";

const PLATFORM = "platform";

export const REEBS_HANDLER_MODULES = Object.freeze({
  // Sign-in, sessions and account access.
  accountAccess: PLATFORM,
  authSession: PLATFORM,
  login: PLATFORM,
  logout: PLATFORM,
  forgotPassword: PLATFORM,
  resetPassword: PLATFORM,

  // Public website: catalogue, booking rules, enquiries, prices.
  bouncy_castles: PLATFORM,
  indoor_games: PLATFORM,
  machines: PLATFORM,
  bookingRules: PLATFORM,
  contact: PLATFORM, // Enquiry intake keeps writing to the CRM while Customers is hidden.
  publicCommercialConfig: PLATFORM,

  // Water app (excluded from v1.0.0 changes) and provider webhooks.
  water: PLATFORM,
  "water-momo-webhook": PLATFORM,
  "paystack-webhook": PLATFORM, // Settles payments already in flight.
  railwayEvents: PLATFORM,

  // Manager mobile app (owner decision #4, 25 Dec 2026: not in use). It only
  // works with Orders and Bookings, so it is off while they are. Its sign-in and
  // push tokens follow Orders, the module the app opens on.
  managerBookings: M.BOOKINGS,
  managerLogin: M.ORDERS,
  managerOrders: M.ORDERS,
  managerTokens: M.ORDERS,

  // Owner-only audit log reads and the test email tool stay available.
  auditLogs: PLATFORM,
  testEmail: PLATFORM,

  // Dashboard.
  dashboardOverview: M.DASHBOARD,

  // Stock, and what Stock depends on.
  inventory: M.STOCK, // Also the public catalogue feed for the website.
  inventoryCounts: M.STOCK,
  inventoryVariants: M.STOCK,
  stock: M.STOCK,
  stockActivity: M.STOCK,
  sourceCategories: M.STOCK,
  specificCategories: M.STOCK,
  websiteContent: M.STOCK, // Inventory templates page.
  maintenance: M.STOCK, // Open maintenance makes an item unavailable (RB-22).
  bookingAvailability: M.STOCK, // Read-only booking commitments (owner decision D3).
  stockBookings: M.STOCK, // Booking windows per rental item and the D3 housekeeping close.

  // Settings, and Users & Permissions.
  "portal-settings": M.SETTINGS,
  "commercial-config": M.SETTINGS,
  staffProfile: M.SETTINGS,
  users: M.USERS,

  // Inactive in v1.0.0.
  bookings: M.BOOKINGS,
  createOrder: M.ORDERS,
  checkoutQuote: M.ORDERS,
  orders: M.ORDERS,
  orderEvents: M.ORDERS,
  orderStats: M.ORDERS,
  orderPayments: M.PAYMENTS,
  orderReceipts: M.PAYMENTS,
  payments: M.PAYMENTS,
  paymentInitialize: M.PAYMENTS,
  paymentVerify: M.PAYMENTS,
  userStats: M.POS,
  customers: M.CUSTOMERS,
  contactRequests: M.CUSTOMERS,
  vendors: M.SUPPLIERS,
  deliveries: M.DELIVERY,
  geocode: M.DELIVERY,
  "invoice-documents": M.INVOICING,
  "invoice-document-email": M.INVOICING,
  generateInvoice: M.INVOICING,
  getInvoiceDetails: M.INVOICING,
  "accounting-coa": M.ACCOUNTING,
  "accounting-config": M.ACCOUNTING,
  "accounting-history": M.ACCOUNTING,
  "accounting-import": M.ACCOUNTING,
  "accounting-journals": M.ACCOUNTING,
  "accounting-seed": M.ACCOUNTING,
  "accounting-trial-balance": M.ACCOUNTING,
  financials: M.ACCOUNTING,
  expenses: M.EXPENSES,
  hr: M.PEOPLE,
  timesheets: M.PEOPLE,
  marketing: M.MARKETING,
  documents: M.DOCUMENTS,
  reports: M.REPORTS,
  advancedAnalytics: M.REPORTS,
  opsHubKpis: M.REPORTS,
  publicStats: M.REPORTS, // Not used by the website; exposed order and booking counts (RB-26).
});

const READ_METHODS = new Set(["GET", "HEAD"]);

// Narrow exceptions inside inactive modules, so that active modules and
// excluded apps keep working. Each returns true when the request may proceed.
const INACTIVE_MODULE_EXCEPTIONS = Object.freeze({
  // Stock links outsourced items to suppliers, and Water reads the vendor list.
  vendors: ({ method }) => READ_METHODS.has(method),
  // Water manages its own customers through the shared customer handler.
  customers: ({ query }) => String(query?.scope || "").trim().toLowerCase() === "water",
  // Anonymous website requests keep the documented PUBLIC_COMMERCE_DISABLED
  // response from the handler itself; signed-in staff are refused here.
  bookings: ({ hasCredentials }) => !hasCredentials,
  createOrder: ({ hasCredentials }) => !hasCredentials,
  checkoutQuote: ({ hasCredentials }) => !hasCredentials,
});

export const getReebsHandlerModule = (functionName) =>
  Object.prototype.hasOwnProperty.call(REEBS_HANDLER_MODULES, functionName)
    ? REEBS_HANDLER_MODULES[functionName]
    : null;

/**
 * Decide whether a request may reach its handler.
 * @param {string} functionName handler name, after /api/v1 alias resolution
 * @param {{ method?: string, query?: Record<string, string>, hasCredentials?: boolean }} request
 * @returns {{ allowed: true } | { allowed: false, module: string }}
 */
export const evaluateReebsModuleGate = (functionName, request = {}) => {
  const method = String(request.method || "GET").toUpperCase();
  if (method === "OPTIONS") return { allowed: true };

  const module = getReebsHandlerModule(functionName);
  // The dispatcher only asks about handlers that exist, so an unlisted one is a
  // new handler nobody has classified yet: refuse it rather than expose it.
  if (module === null) return { allowed: false, module: "unclassified" };
  if (module === PLATFORM || isReebsModuleActive(module)) return { allowed: true };

  const exception = INACTIVE_MODULE_EXCEPTIONS[functionName];
  if (exception && exception({ ...request, method })) return { allowed: true };

  return { allowed: false, module };
};

// Legacy fields (error, code, module); the shared json() helper adds the
// apiError envelope with the permission_error category and the request ID.
export const buildModuleInactiveBody = (module) => ({
  error: REEBS_MODULE_INACTIVE.message,
  code: REEBS_MODULE_INACTIVE.code,
  module,
});
