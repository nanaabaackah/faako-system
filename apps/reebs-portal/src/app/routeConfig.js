import { lazy } from "react";
import { loadLoginPage, loadResetPasswordPage } from "../modules/auth";
import {
  loadAdminWorkspacePage,
  loadDashboardPage,
  loadStoreModePage,
} from "../modules/dashboard";
import { loadBookingsPage, loadSchedulePage } from "../modules/bookings";
import { loadRentalsPage } from "../modules/rentals";
import { loadOrderBuilderPage, loadOrderDetailPage, loadOrdersPage } from "../modules/orders";
import { loadCustomersPage } from "../modules/customers";
import {
  loadInventoryPage,
  loadInventoryProductsPage,
  loadInventoryTemplatesPage,
} from "../modules/inventory";
import { loadDeliveryPage } from "../modules/delivery";
import { loadInvoicingPage } from "../modules/invoicing";
import { loadPaymentsPage } from "../modules/payments";
import { loadAccountingPage } from "../modules/accounting";
import { loadExpensesPage } from "../modules/expenses";
import {
  loadDirectoryPage,
  loadHrPage,
  loadRolesPage,
  loadTimesheetsPage,
} from "../modules/hr";
import { loadMaintenancePage } from "../modules/maintenance";
import { loadMarketingPage } from "../modules/marketing";
import { loadDocumentsPage } from "../modules/documents";
import { loadAuditPage } from "../modules/audit";
import { loadAnalyticsPage } from "../modules/analytics";
import { loadSettingsPage } from "../modules/settings";
import { loadVendorsPage } from "../modules/vendors";
import { REEBS_MODULE_KEYS as K } from "@faako/config";
import { WATER_APP_URL } from "../config/appUrls.js";
import { PLATFORM_ROUTE } from "./routeModules.js";

const Login = lazy(loadLoginPage);
const ResetPassword = lazy(loadResetPasswordPage);
const Dashboard = lazy(loadDashboardPage);
const AdminWorkspace = lazy(loadAdminWorkspacePage);
const StoreMode = lazy(loadStoreModePage);
const Bookings = lazy(loadBookingsPage);
const Schedule = lazy(loadSchedulePage);
const Rentals = lazy(loadRentalsPage);
const Orders = lazy(loadOrdersPage);
const OrderDetail = lazy(loadOrderDetailPage);
const OrderBuilder = lazy(loadOrderBuilderPage);
const Customers = lazy(loadCustomersPage);
const Inventory = lazy(loadInventoryPage);
const InventoryProducts = lazy(loadInventoryProductsPage);
const InventoryTemplates = lazy(loadInventoryTemplatesPage);
const Delivery = lazy(loadDeliveryPage);
const Invoicing = lazy(loadInvoicingPage);
const Payments = lazy(loadPaymentsPage);
const Accounting = lazy(loadAccountingPage);
const Expenses = lazy(loadExpensesPage);
const Directory = lazy(loadDirectoryPage);
const Hr = lazy(loadHrPage);
const Roles = lazy(loadRolesPage);
const Timesheets = lazy(loadTimesheetsPage);
const Maintenance = lazy(loadMaintenancePage);
const Marketing = lazy(loadMarketingPage);
const Documents = lazy(loadDocumentsPage);
const Audit = lazy(loadAuditPage);
const Analytics = lazy(loadAnalyticsPage);
const Settings = lazy(loadSettingsPage);
const Vendors = lazy(loadVendorsPage);

// Route metadata is the single source of truth for URL, domain, authentication,
// and the REEBS module that owns the page (REEBS_ACTIVE_MODULES, RB-10).
export const routeConfig = [
  { path: "/login", domain: "auth", component: Login, publicOnly: true },
  { path: "/reset-password", domain: "auth", component: ResetPassword },
  { path: "/admin", domain: "dashboard", component: Dashboard, auth: true, access: "standard", module: K.DASHBOARD },
  { path: "/admin/store-mode", domain: "dashboard", component: StoreMode, auth: true, access: "standard", module: K.POS },
  { path: "/admin/purchases", domain: "dashboard", component: AdminWorkspace, props: { section: "purchases" }, auth: true, access: "standard", module: K.POS },
  { path: "/admin/offline", domain: "dashboard", component: AdminWorkspace, props: { section: "offline" }, auth: true, access: "standard", module: K.POS },
  { path: "/admin/advanced", domain: "settings", redirect: "/admin/settings?tab=advanced", module: K.SETTINGS },
  { path: "/admin/bookings", domain: "bookings", component: Bookings, auth: true, accessPath: "/admin/bookings", module: K.BOOKINGS },
  { path: "/admin/schedule", domain: "bookings", component: Schedule, auth: true, access: "privileged", module: K.BOOKINGS },
  { path: "/admin/rentals", domain: "rentals", component: Rentals, auth: true, access: "standard", module: K.BOOKINGS },
  { path: "/admin/orders", domain: "orders", component: Orders, auth: true, access: "standard", module: K.ORDERS },
  { path: "/admin/orders/new", domain: "orders", component: OrderBuilder, auth: true, access: "standard", module: K.ORDERS },
  { path: "/admin/orders/:id", domain: "orders", component: OrderDetail, auth: true, access: "standard", module: K.ORDERS },
  { path: "/admin/crm", domain: "customers", component: Customers, auth: true, accessPath: "/admin/crm", module: K.CUSTOMERS },
  { path: "/admin/customers", domain: "customers", redirect: "/admin/crm", module: K.CUSTOMERS },
  { path: "/admin/inventory", domain: "inventory", component: Inventory, auth: true, access: "standard", module: K.STOCK },
  { path: "/admin/inventory/products", domain: "inventory", component: InventoryProducts, auth: true, access: "ownerAdmin", module: K.STOCK },
  { path: "/admin/inventory/templates", domain: "inventory", component: InventoryTemplates, auth: true, access: "ownerAdmin", module: K.STOCK },
  { path: "/admin/delivery", domain: "delivery", component: Delivery, auth: true, accessPath: "/admin/delivery", module: K.DELIVERY },
  { path: "/admin/payments", domain: "payments", component: Payments, auth: true, accessPath: "/admin/payments", module: K.PAYMENTS },
  { path: "/admin/invoicing", domain: "invoicing", component: Invoicing, auth: true, access: "privileged", module: K.INVOICING },
  { path: "/admin/accounting", domain: "accounting", component: Accounting, auth: true, access: "privileged", module: K.ACCOUNTING },
  { path: "/admin/expenses", domain: "expenses", component: Expenses, auth: true, access: "privileged", module: K.EXPENSES },
  { path: "/admin/users", domain: "hr", component: Directory, auth: true, access: "standard", module: K.PEOPLE, inactiveRedirect: "/admin/roles" },
  { path: "/admin/employees", domain: "hr", component: Directory, auth: true, access: "standard", module: K.PEOPLE },
  { path: "/admin/directory", domain: "hr", component: Directory, auth: true, accessPath: "/admin/directory", module: K.PEOPLE },
  { path: "/admin/hr", domain: "hr", component: Hr, auth: true, access: "privileged", module: K.PEOPLE },
  { path: "/admin/roles", domain: "hr", component: Roles, auth: true, access: "privileged", module: K.USERS },
  { path: "/admin/timesheets", domain: "hr", component: Timesheets, auth: true, access: "standard", module: K.PEOPLE },
  { path: "/admin/maintenance", domain: "maintenance", component: Maintenance, auth: true, access: "standard", module: K.STOCK },
  { path: "/admin/marketing", domain: "marketing", component: Marketing, auth: true, access: "privileged", module: K.MARKETING },
  { path: "/admin/documents", domain: "documents", component: Documents, auth: true, access: "privileged", module: K.DOCUMENTS },
  { path: "/admin/audit-logs", domain: "audit", component: Audit, auth: true, access: "ownerAdmin", module: K.AUDIT_LOG },
  { path: "/admin/reports", domain: "analytics", component: Analytics, auth: true, access: "ownerAdmin", module: K.REPORTS },
  { path: "/admin/water", domain: "water", externalRedirect: WATER_APP_URL, module: PLATFORM_ROUTE },
  { path: "/admin/profile", domain: "settings", component: Settings, props: { profileOnly: true }, auth: true, module: K.SETTINGS },
  { path: "/admin/settings", domain: "settings", component: Settings, auth: true, accessPath: "/admin/settings", module: K.SETTINGS },
  { path: "/admin/website-template", domain: "settings", redirect: "/admin/settings?tab=advanced", module: K.SETTINGS },
  // Suppliers (D5): /admin/suppliers is the page; the old /admin/vendors link redirects.
  { path: "/admin/suppliers", domain: "vendors", component: Vendors, auth: true, access: "privileged", module: K.SUPPLIERS },
  { path: "/admin/vendors", domain: "vendors", redirect: "/admin/suppliers", module: K.SUPPLIERS },
];
