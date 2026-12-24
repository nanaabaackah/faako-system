/* eslint-disable react-hooks/exhaustive-deps */
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { InlineNotice, SelectField, useToast } from "@faako/ui";
import { useLocation, useNavigate } from "react-router-dom";
import "./AdminWater.css";
import { AppIcon } from "../../components/AppIcon.jsx";
import { faRotateRight } from "../../icons/iconSet.js";
import WaterNavigation from "../../components/WaterNavigation.jsx";
import WaterCustomers from "./components/WaterCustomers.jsx";
import WaterOrdersSummary from "./components/WaterOrdersSummary.jsx";
import PortalAction from "../../components/PortalAction.jsx";
import { AddCircle, CloseCircle } from "iconsax-react";
import WaterDashboardActivity from "./components/WaterDashboardActivity.jsx";
import AdminPageHeader from "../../components/AdminPageHeader.jsx";
import { InlineNoticeStack } from "../../components/InlineNotice.jsx";
import { useConfirmDialog } from "../../components/useConfirmDialog.jsx";
import WaterKpiGrid from "./components/WaterKpiGrid";
import WaterLedgersSection from "./components/WaterLedgersSection";
import WaterLedgerEditorModal from "./components/WaterLedgerEditorModal";
import WaterOperationsGrid from "./components/WaterOperationsGrid";
import WaterCollectionModal from "./components/WaterCollectionModal.jsx";
import WaterReceiptModal from "./components/WaterReceiptModal.jsx";
import WaterPayments from "./components/WaterPayments.jsx";
import WaterSettings from "./components/WaterSettings.jsx";
import WaterReports from "./components/WaterReports.jsx";
import WaterActivity from "./components/WaterActivity.jsx";
import WaterOrderEditorModal from "./components/WaterOrderEditorModal";
import WaterOrderFormCard from "./components/WaterOrderFormCard";
import WaterPricingCard from "./components/WaterPricingCard";
import WaterRestockCard from "./components/WaterRestockCard";
import { reebsApiResponse } from "../../api/client.js";
import { buildWaterSummary } from "@faako/water-domain/waterReporting";
import { postWaterCommand } from "../../api/waterCommands.js";
import {
  MAX_WATER_ORDER_LINES,
  WATER_CALENDAR_PERIODS,
  buildWaterOrderPreview,
  buildWaterProductsSummary,
  groupWaterOrderLines,
  isWaterOrderOverdue,
  isWithinWaterRange,
  normalizeWaterPaymentMethod as normalizeSalePaymentMethod,
  resolveWaterCalendarRange,
  toWaterOrderRequestLines,
} from "@faako/water-domain";
import { toMoneyInputValue } from "./waterPriceUtils.js";
import { formatWaterDate, getLineProductName, getWaterProductName, setWaterProductNames } from "./waterOrderDisplay.js";
import { getWaterPaymentOptions } from "@faako/water-domain/waterSettings";
import {
  DEFAULT_WATER_PRODUCT_KEY,
  WATER_PRODUCTS,
  getWaterProduct,
} from "@faako/water-domain/waterProducts";

const WATER_SUPPLIER_NAME = "Ghana Water";
const RESTOCK_QUICK_QUANTITIES = [5, 10, 20, 50];
const ADJUSTMENT_QUICK_QUANTITIES = [1, 3, 5, 10];
const EXPENSE_QUICK_AMOUNTS = [5, 10, 20, 50];
const CUSTOM_EXPENSE_CATEGORY = "__custom__";
const CUSTOM_ADJUSTMENT_REASON = "__custom__";
const SALE_PAYMENT_OPTIONS = [
  { value: "cash", label: "Cash" },
  { value: "momo", label: "MoMo" },
  { value: "credit", label: "Pay later" },
];
const SALE_DISCOUNT_OPTIONS = [
  { value: "none", label: "No discount" },
  { value: "amount", label: "Amount" },
  { value: "percent", label: "%" },
];
// The page title is the module; the product is a line field and a Stock filter.
const MODULE_TITLES = { dashboard: "Dashboard", orders: "Orders", customers: "Customers", stock: "Stock", payments: "Payments",
  reports: "Reports", settings: "Settings", activity: "Activity" };
const ORDER_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All" },
  { value: "paid", label: "Paid" },
  { value: "partially_paid", label: "Partially paid" },
  { value: "pending", label: "Pending" },
  { value: "unpaid", label: "Unpaid" },
];
const EXPENSE_CATEGORY_OPTIONS = ["Transport", "Labour" ];
const ADJUSTMENT_REASON_OPTIONS = {
  add: ["Count gain", "Returned packs", "Found stock"],
  remove: ["Broken Package", "Free issue"],
};

const buildDefaultDashboard = (product = getWaterProduct()) => ({
  product: {
    ...product,
    inventoryProductId: null,
    linkedVendorIds: [],
    purchaseCost: null,
    pricingConfigured: false,
    pricing: {
      retailPrice: null,
      bulkPrice: null,
      companyPrice: null,
      bulkThreshold: 10,
    },
  },
  summary: {
    stockOnHand: 0,
    unitsRestocked: 0,
    unitsSold: 0,
    adjustmentUnits: 0,
    revenue: 0,
    restockSpend: 0,
    extraExpenses: 0,
    costOfGoodsSold: null,
    grossProfit: null,
    netProfit: null,
    cashCollected: 0,
    outstandingCredit: 0,
    cashSalesTotal: 0,
    momoSalesTotal: 0,
    pendingCash: 0,
    pendingMomo: 0,
    cashPosition: 0,
    inventoryValue: null,
    profitabilityAvailable: false,
    missingCostSaleCount: 0,
  },
  permissions: {
    canRecordSales: false,
    canManagePricing: false,
    canOverridePrice: false,
    canViewCost: false,
    canViewFinance: false,
  },
  restocks: [],
  sales: [],
  expenses: [],
  adjustments: [],
});

const todayValue = () => new Date().toISOString().slice(0, 10);

const formatCurrency = (amount) => {
  try {
    return new Intl.NumberFormat("en-GH", {
      style: "currency",
      currency: "GHS",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format((Number(amount) || 0) / 100);
  } catch {
    return `GHS ${((Number(amount) || 0) / 100).toFixed(2)}`;
  }
};

const formatOptionalCurrency = (amount) =>
  amount !== null && amount !== undefined && Number.isFinite(Number(amount))
    ? formatCurrency(amount)
    : "Unavailable";

const formatDate = formatWaterDate;

const formatDateTime = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const getTimestampValue = (value) => {
  if (!value) return Number.NaN;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? Number.NaN : parsed;
};

const getWaterRecordTimestamp = (record) => {
  const datedAt = getTimestampValue(record?.date);
  if (Number.isFinite(datedAt)) return datedAt;
  const createdAt = getTimestampValue(record?.createdAt);
  return Number.isFinite(createdAt) ? createdAt : Number.NEGATIVE_INFINITY;
};

const compareWaterRecords = (left, right) => {
  const primaryDiff = getWaterRecordTimestamp(left) - getWaterRecordTimestamp(right);
  if (primaryDiff !== 0) return primaryDiff;
  const createdDiff = getTimestampValue(left?.createdAt) - getTimestampValue(right?.createdAt);
  if (Number.isFinite(createdDiff) && createdDiff !== 0) return createdDiff;
  return toNumber(left?.id) - toNumber(right?.id);
};

const formatPackCount = (value) => {
  const quantity = Math.max(0, Math.round(toNumber(value, 0)));
  return `${quantity} pack${quantity === 1 ? "" : "s"}`;
};

const buildRestockPeriods = (restocks = [], formatDateLabel = formatDate) => {
  const ordered = [...restocks].sort(compareWaterRecords);
  return ordered
    .map((restock, index) => {
      const nextRestock = ordered[index + 1] || null;
      const restockId = Number(restock?.id);
      const quantity = Math.max(0, Math.round(toNumber(restock?.quantity, 0)));
      return {
        value:
          Number.isFinite(restockId) && restockId > 0
            ? `restock:${restockId}`
            : `restock:index:${index}`,
        id: Number.isFinite(restockId) && restockId > 0 ? restockId : null,
        quantity,
        date: restock?.date || "",
        startAt: getWaterRecordTimestamp(restock),
        endAt: nextRestock ? getWaterRecordTimestamp(nextRestock) : null,
        isCurrent: index === ordered.length - 1,
        label: `${formatDateLabel(restock?.date)} · ${formatPackCount(quantity)}`,
      };
    })
    .reverse();
};

const filterEntriesByRestockPeriod = (entries = [], period = null) => {
  if (!Array.isArray(entries)) return [];
  if (!period) return entries;
  return entries.filter((entry) => {
    const entryTime = getWaterRecordTimestamp(entry);
    if (!Number.isFinite(entryTime)) return false;
    if (entryTime < period.startAt) return false;
    if (Number.isFinite(period.endAt) && entryTime >= period.endAt) return false;
    return true;
  });
};

const toPercentInputValue = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return "";
  return (amount / 100).toFixed(2);
};

const toNumber = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const CUSTOMER_REQUIRED_MESSAGE = "Choose or create the customer before saving the order.";
let orderLineSequence = 0;
const createOrderLine = (productKey) => ({ id: `line-${++orderLineSequence}`, productKey, quantity: "", unitPrice: "" });
const customerFormFields = (customer) => ({
  customerId: String(customer.id),
  customerName: customer.name,
  customerPhone: customer.phone || "",
});

const normalizeCustomerName = (value) =>
  String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

const normalizeVendorMatchText = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const normalizeOrderSearchText = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const getSearchDigits = (value) => String(value || "").replace(/\D/g, "");

const getOrderSearchTokens = (value) =>
  String(value || "")
    .trim()
    .split(/\s+/)
    .map((token) => {
      const text = normalizeOrderSearchText(token);
      const digits = getSearchDigits(token);
      if (!text && !digits) return null;
      return { text, digits };
    })
    .filter(Boolean);

const getMoneySearchValues = (amount) => {
  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount)) return [];
  return [String(numericAmount), (numericAmount / 100).toFixed(2), formatCurrency(numericAmount)];
};

const getRecommendedWaterVendors = (vendors, productName) => {
  const normalizedProductName = normalizeVendorMatchText(productName);
  if (!normalizedProductName) return [];

  const candidateNeedles = new Set([normalizedProductName]);
  if (normalizedProductName.includes("gwater")) candidateNeedles.add("gwater");
  if (normalizedProductName.includes("water")) candidateNeedles.add("water");

  const stopTokens = new Set(["pk", "pack"]);
  normalizedProductName.split(" ").forEach((token) => {
    if (!token || stopTokens.has(token) || token.length < 4) return;
    if (!/[a-z]/.test(token)) return;
    candidateNeedles.add(token);
  });

  return (Array.isArray(vendors) ? vendors : []).filter((vendor) => {
    const candidateValues = [
      ...(Array.isArray(vendor?.productNames) ? vendor.productNames : []),
      ...(Array.isArray(vendor?.suppliedItems) ? vendor.suppliedItems : []),
    ]
      .map(normalizeVendorMatchText)
      .filter(Boolean);

    return candidateValues.some((candidate) =>
      Array.from(candidateNeedles).some((needle) =>
        candidate === needle || candidate.includes(needle) || needle.includes(candidate)
      )
    );
  });
};

const normalizeChannel = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "company" ? "company" : "retail";
};

const getSalePaymentLabel = (value) => {
  const normalized = normalizeSalePaymentMethod(value);
  if (normalized === "momo") return "MoMo";
  if (normalized === "credit") return "Pay later";
  return "Cash";
};

const normalizeSaleDiscountType = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "amount") return "amount";
  if (normalized === "percent" || normalized === "percentage") return "percent";
  return "none";
};

const normalizeSalePaymentStatus = (value, paymentMethod = "cash") => {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "partially_paid") return "partially_paid";
  if (normalized === "paid") return "paid";
  if (normalized === "pending") return "pending";
  if (normalized === "unpaid") return "unpaid";
  const method = normalizeSalePaymentMethod(paymentMethod);
  if (method === "credit") return "unpaid";
  if (method === "momo") return "pending";
  return "paid";
};

// The order list can also show overdue orders: pay-later orders past their due
// date with money still owed. Legacy orders have no due date (D5).
const ORDER_LIST_FILTER_OPTIONS = [...ORDER_STATUS_FILTER_OPTIONS, { value: "overdue", label: "Overdue" }];
const ORDER_STATUS_LABELS = Object.fromEntries(ORDER_STATUS_FILTER_OPTIONS.map((option) => [option.value, option.label]));
const getOrderStatusLabel = (status) => ORDER_STATUS_LABELS[status] || "Unpaid";

// One status per order: the status its lines share, otherwise what was paid.
const getOrderPaymentStatus = (order) => {
  const statuses = [...new Set(order.lines.map((line) => normalizeSalePaymentStatus(line.paymentStatus, line.paymentMethod)))];
  if (statuses.length === 1) return statuses[0];
  if (order.balanceDueCents <= 0) return "paid";
  if (order.amountPaidCents > 0) return "partially_paid";
  return statuses.includes("pending") ? "pending" : "unpaid";
};

const getSalePaymentStatusLabel = (value, paymentMethod = "cash") => {
  const normalized = normalizeSalePaymentStatus(value, paymentMethod);
  if (normalized === "partially_paid") return "Partially paid";
  if (normalized === "paid") return "Paid";
  if (normalized === "unpaid") return "Unpaid";
  return "Pending";
};

const buildOrderSearchIndex = (sale, linkedCustomer = null) => {
  const paymentStatus = normalizeSalePaymentStatus(sale?.paymentStatus, sale?.paymentMethod);
  const searchValues = [
    sale?.id,
    sale?.customerName,
    sale?.customerId,
    linkedCustomer?.name,
    linkedCustomer?.id,
    linkedCustomer?.phone,
    sale?.customerPhone,
    sale?.paymentReference,
    sale?.providerReference,
    sale?.saleChannel,
    sale?.paymentMethod,
    getSalePaymentLabel(sale?.paymentMethod),
    paymentStatus,
    getSalePaymentStatusLabel(sale?.paymentStatus, sale?.paymentMethod),
    sale?.date,
    formatDate(sale?.date),
    formatDateTime(sale?.date),
    sale?.notes,
    sale?.quantity,
    ...getMoneySearchValues(sale?.unitPrice),
    ...getMoneySearchValues(sale?.totalAmount),
  ].filter(Boolean);

  return {
    text: normalizeOrderSearchText(searchValues.join(" ")),
    digits: searchValues.map(getSearchDigits).filter(Boolean).join(" "),
  };
};

function WaterProductWorkspace({ product, onProductChange, onAccessDenied }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const activeModule = pathname.split("/")[1] || "dashboard";
  const paymentsView = new URLSearchParams(search).get("view") || "all";
  const [showOrderForm, setShowOrderForm] = useState(() => new URLSearchParams(search).get("new") === "1");
  useEffect(() => {
    if (new URLSearchParams(search).get("new") === "1") setShowOrderForm(true);
  }, [search, pathname]);
  const [dashboard, setDashboard] = useState(() => buildDefaultDashboard(product));
  // Dashboard and Orders show every Water product; Stock shows the selected one (D9).
  const [allDashboard, setAllDashboard] = useState(null);
  const [dashboardPeriod, setDashboardPeriod] = useState("month");
  const [vendors, setVendors] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const { pushToast } = useToast();
  const [confirmDialog, confirm] = useConfirmDialog();
  // Success goes to a toast, bottom right; errors stay on the page (RW-15).
  useEffect(() => {
    if (!status) return;
    pushToast({ tone: "success", title: "Saved", message: status });
    setStatus("");
  }, [status, pushToast]);
  const [, setVendorError] = useState("");
  const [customerError, setCustomerError] = useState("");
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [customerCreateError, setCustomerCreateError] = useState("");
  const customerCreatePending = useRef(false);
  const [saleCustomerMenuOpen, setSaleCustomerMenuOpen] = useState(false);
  const [orderQuery, setOrderQuery] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [stockPeriodFilter, setStockPeriodFilter] = useState("current");
  const [activeOrderId, setActiveOrderId] = useState(null);
  const [collectionSaleId, setCollectionSaleId] = useState(null);
  // What the payment dialog is for: "credit", "legacy" or "correct" (with a payment).
  const [collectionTask, setCollectionTask] = useState({ mode: null, paymentId: null });
  const [receiptOrderId, setReceiptOrderId] = useState(null);
  const [reallocationPaymentId, setReallocationPaymentId] = useState(null);
  const [orderForm, setOrderForm] = useState(null);
  const [orderError, setOrderError] = useState("");
  const [orderCustomerMenuOpen, setOrderCustomerMenuOpen] = useState(false);
  const [activeLedgerItem, setActiveLedgerItem] = useState(null);
  const [ledgerForm, setLedgerForm] = useState(null);
  const [ledgerError, setLedgerError] = useState("");
  const [removedRecordIds, setRemovedRecordIds] = useState({
    sale: [],
    expense: [],
    restock: [],
    adjustment: [],
  });

  const [restockForm, setRestockForm] = useState({
    quantity: "",
    unitCost: "",
    retailPrice: "",
    companyPrice: "",
    bulkPrice: "",
    date: todayValue(),
    notes: "",
  });
  const [pricingForm, setPricingForm] = useState({
    retailPrice: "",
    companyPrice: "",
    bulkPrice: "",
  });
  const [saleForm, setSaleForm] = useState(() => ({
    lines: [createOrderLine(product.key)],
    saleChannel: "retail",
    paymentMethod: "cash",
    discountType: "none",
    discountValue: "",
    customerId: "",
    customerName: "",
    customerPhone: "",
    date: todayValue(),
    notes: "",
  }));
  const [expenseForm, setExpenseForm] = useState({
    category: "",
    customCategory: "",
    amount: "",
    description: "",
    date: todayValue(),
    notes: "",
  });
  const [adjustmentForm, setAdjustmentForm] = useState({
    mode: "remove",
    quantityDelta: "",
    reason: "",
    customReason: "",
    date: todayValue(),
    notes: "",
  });

  const loadWater = async () => {
    const productQuery = product.key === DEFAULT_WATER_PRODUCT_KEY ? "" : `?productKey=${encodeURIComponent(product.key)}`;
    const response = await reebsApiResponse(`/api/water${productQuery}`);
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.error || "Failed to load the water module.");
      error.status = response.status;
      throw error;
    }
    if (data?.product?.key !== product.key) {
      setDashboard(buildDefaultDashboard(product));
      throw new Error("The API did not return the selected Water product. Refresh after the API deployment completes.");
    }
    setDashboard(data);
    return data;
  };

  const loadAllProducts = async () => {
    const response = await reebsApiResponse("/api/water?scope=all");
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.error || "Failed to load Water orders for all products.");
      error.status = response.status;
      throw error;
    }
    if (data?.view !== "all-products") {
      setAllDashboard(null);
      throw new Error("The API did not return Water orders for all products. Refresh after the API deployment completes.");
    }
    setAllDashboard(data);
    return data;
  };

  const loadVendors = async () => {
    setVendorError("");
    try {
      const response = await reebsApiResponse("/api/vendors");
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error || "Failed to load vendors.");
      }
      setVendors(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Water vendor load failed", err);
      setVendorError(err.message || "Vendor list is unavailable right now.");
      setVendors([]);
    }
  };

  const loadCustomers = async () => {
    setCustomersLoading(true);
    setCustomerError("");
    try {
      const response = await reebsApiResponse("/api/customers?compact=1&scope=water&limit=200");
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error || "Failed to load customers.");
      }
      setCustomers(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Water customer load failed", err);
      setCustomerError(err.message || "Customer list is unavailable right now.");
      setCustomers([]);
    } finally {
      setCustomersLoading(false);
    }
  };

  const loadModule = async () => {
    setLoading(true);
    setError("");
    try {
      const [water] = await Promise.all([loadWater(), loadAllProducts(), loadCustomers()]);
      // Vendors feed only the owner/admin restock form; Water staff are denied the endpoint.
      if (water?.permissions?.canManagePricing) {
        loadVendors();
      } else {
        setVendors([]);
      }
    } catch (err) {
      console.error("Water module load failed", err);
      if (err.status === 403) onAccessDenied?.();
      setError(err.message || "Unable to load the water module.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadModule();
  }, []);

  // A line action goes to the line's own product, which on Dashboard and Orders
  // may not be the product selected under Stock.
  const handleAction = async (action, payload, successMessage, { productKey: targetKey = product.key } = {}) => {
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const data = await postWaterCommand({ action, ...payload, productKey: targetKey });
      if (data?.product?.key !== targetKey) {
        if (targetKey === product.key) setDashboard(buildDefaultDashboard(product));
        throw new Error("The API returned a different Water product. Refresh and verify the saved record before trying again.");
      }
      if (targetKey === product.key) setDashboard(data);
      setStatus(successMessage);
      try {
        await loadAllProducts();
      } catch (refreshError) {
        console.error("Water all-products refresh failed", refreshError);
        setError("Saved, but the order list could not refresh. Use Refresh to load the latest Water orders.");
      }
      return true;
    } catch (err) {
      console.error("Water action failed", err);
      setError(err.message || "Unable to save water module activity.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const markRecordRemoved = (type, recordId) => {
    const normalizedId = Number(recordId);
    if (!Number.isFinite(normalizedId) || normalizedId <= 0) return;
    setRemovedRecordIds((prev) => ({
      ...prev,
      [type]: prev[type].includes(normalizedId) ? prev[type] : [...prev[type], normalizedId],
    }));
  };

  // Water Settings (RW-10): methods for new orders, terms and product names.
  const waterSettings = allDashboard?.settings || dashboard?.settings || null;
  const productList = useMemo(() => {
    const named = allDashboard?.products || dashboard?.products || [];
    return WATER_PRODUCTS.map((item) => ({ ...item, name: named.find((entry) => entry.key === item.key)?.name || item.name }));
  }, [allDashboard, dashboard]);
  // Children render after this, so every screen reads the current names.
  setWaterProductNames(productList);
  const salePaymentOptions = useMemo(() => getWaterPaymentOptions(waterSettings), [waterSettings]);
  const pricing = dashboard?.product?.pricing || buildDefaultDashboard().product.pricing;
  const permissions = dashboard?.permissions || buildDefaultDashboard().permissions;
  const dashboardRestocks = Array.isArray(dashboard?.restocks) ? dashboard.restocks : [];
  const collections = useMemo(() => Array.isArray(dashboard?.collections) ? dashboard.collections : [], [dashboard]);
  const dashboardSales = Array.isArray(dashboard?.sales) ? dashboard.sales : [];
  const dashboardExpenses = Array.isArray(dashboard?.expenses) ? dashboard.expenses : [];
  const dashboardAdjustments = Array.isArray(dashboard?.adjustments) ? dashboard.adjustments : [];
  const restocks = useMemo(
    () => dashboardRestocks.filter((entry) => !removedRecordIds.restock.includes(Number(entry.id))),
    [dashboardRestocks, removedRecordIds.restock]
  );
  const sales = useMemo(
    () => dashboardSales.filter((entry) => !removedRecordIds.sale.includes(Number(entry.id))),
    [dashboardSales, removedRecordIds.sale]
  );
  const expenses = useMemo(
    () => dashboardExpenses.filter((entry) => !removedRecordIds.expense.includes(Number(entry.id))),
    [dashboardExpenses, removedRecordIds.expense]
  );
  const adjustments = useMemo(
    () => dashboardAdjustments.filter((entry) => !removedRecordIds.adjustment.includes(Number(entry.id))),
    [dashboardAdjustments, removedRecordIds.adjustment]
  );
  const allSales = useMemo(
    () => (allDashboard?.sales || []).filter((entry) => !removedRecordIds.sale.includes(Number(entry.id))),
    [allDashboard, removedRecordIds.sale]
  );
  const allCollections = useMemo(() => allDashboard?.collections || [], [allDashboard]);
  // Every product's lines once loaded, so the editor and payment dialog find any line.
  const orderLines = allDashboard ? allSales : sales;
  const orderCollections = allDashboard ? allCollections : collections;
  const allOrders = useMemo(
    () => groupWaterOrderLines(allSales).map((order) => ({
      ...order, paymentStatus: getOrderPaymentStatus(order), overdue: isWaterOrderOverdue(order),
    })),
    [allSales]
  );
  const orderLineCounts = useMemo(
    () => new Map(allOrders.map((order) => [order.orderId, order.lines.length])),
    [allOrders]
  );
  const dashboardRange = useMemo(() => resolveWaterCalendarRange(dashboardPeriod), [dashboardPeriod]);
  const dashboardPeriodLabel = WATER_CALENDAR_PERIODS.find((option) => option.value === dashboardPeriod)?.label || "This month";
  const productsSummary = useMemo(() => buildWaterProductsSummary({
    productKeys: WATER_PRODUCTS.map((item) => item.key),
    restocks: allDashboard?.restocks || [],
    sales: allSales,
    expenses: allDashboard?.expenses || [],
    adjustments: allDashboard?.adjustments || [],
    collections: allCollections,
    currentCostPrices: allDashboard?.productCosts || {},
    range: dashboardRange,
  }), [allCollections, allDashboard, allSales, dashboardRange]);
  const periodOrders = useMemo(
    () => allOrders.filter((order) => isWithinWaterRange(order.date, dashboardRange)),
    [allOrders, dashboardRange]
  );
  const stockByProduct = useMemo(() => WATER_PRODUCTS.map((item) => {
    const { live, tracked } = productsSummary.byProduct[item.key] || {};
    return {
      key: item.key,
      name: getWaterProductName(item.key),
      stockOnHand: live?.stockOnHand ?? 0,
      unitsSold: tracked?.unitsSold ?? 0,
      unitsRestocked: tracked?.unitsRestocked ?? 0,
      adjustmentUnits: tracked?.adjustmentUnits ?? 0,
    };
  }), [productsSummary, productList]);
  const collectionSale = orderLines.find((sale) => Number(sale.id) === Number(collectionSaleId));
  // A receipt may pay any open line of the same customer's orders, oldest
  // first; an order without a customer can only pay its own lines.
  const receiptOrder = allOrders.find((order) => order.orderId === Number(receiptOrderId)) || null;
  const receiptLines = useMemo(() => {
    if (!receiptOrder) return [];
    const customerId = Number(receiptOrder.customerId) || null;
    return allOrders
      .filter((order) => customerId ? Number(order.customerId) === customerId : order.orderId === receiptOrder.orderId)
      .flatMap((order) => order.lines)
      .filter((line) => Number(line.balanceDueCents) > 0 && !line.legacyPaymentCompatibility)
      .sort((left, right) => (new Date(left.date).getTime() - new Date(right.date).getTime()) || Number(left.id) - Number(right.id));
  }, [allOrders, receiptOrder]);
  // Moving a receipt (RW-02): its applied lines, plus the open lines it could
  // pay instead: the same customer's, or without a customer its own order's.
  const reallocation = useMemo(() => {
    const rows = orderCollections.filter((row) => Number(row.id) === Number(reallocationPaymentId));
    if (!rows.length) return null;
    const current = Object.fromEntries(rows.filter((row) => row.applicationStatus === "APPLIED")
      .map((row) => [Number(row.saleId), Number(row.amountCents)]));
    const customerId = Number(rows[0].customerId) || null;
    const originOrders = new Set(orderLines.filter((line) => current[line.id]).map((line) => Number(line.orderId ?? line.id)));
    const lines = orderLines
      .filter((line) => !line.legacyPaymentCompatibility && (current[line.id] || (Number(line.balanceDueCents) > 0
        && (customerId ? Number(line.customerId) === customerId
          : !line.customerId && originOrders.has(Number(line.orderId ?? line.id))))))
      .sort((left, right) => (new Date(left.date).getTime() - new Date(right.date).getTime()) || Number(left.id) - Number(right.id));
    return { paymentId: Number(rows[0].id), amountCents: Number(rows[0].receiptAmountCents), method: rows[0].method,
      paidAt: rows[0].paidAt, reference: rows[0].reference || rows[0].providerReference,
      providerReference: rows[0].providerReference !== rows[0].reference ? rows[0].providerReference || null : null, customerId, current, lines };
  }, [orderCollections, orderLines, reallocationPaymentId]);
  const openReceipt = (order) => {
    if (!permissions.canRecordSales) return;
    closeOrderEditor();
    closeLedgerEditor();
    setCollectionSaleId(null);
    setError("");
    setReceiptOrderId(order.orderId);
  };
  const openCollection = (sale, mode, payment = null) => {
    if (!permissions.canRecordSales) return;
    closeOrderEditor();
    closeLedgerEditor();
    setError("");
    setCollectionTask({ mode, paymentId: payment ? Number(payment.id) : null });
    setCollectionSaleId(sale.id);
  };
  // The order a line belongs to, for recording one payment across the order.
  const openReceiptForLine = (line) => {
    const order = allOrders.find((entry) => entry.orderId === Number(line.orderId ?? line.id));
    if (order) openReceipt(order);
  };
  const openReallocation = (payment) => {
    closeOrderEditor();
    setError("");
    setReallocationPaymentId(payment.id);
  };
  const productPurchaseCost = Number(dashboard?.product?.purchaseCost) > 0
    ? Number(dashboard.product.purchaseCost)
    : null;
  useEffect(() => {
    const product = dashboard?.product || {};
    const currentPrices = product.pricing || {};
    const priceValues = {
      retailPrice: toMoneyInputValue(currentPrices.retailPrice),
      companyPrice: toMoneyInputValue(currentPrices.companyPrice),
      bulkPrice: toMoneyInputValue(currentPrices.bulkPrice),
    };
    setPricingForm(priceValues);
    setRestockForm((current) => ({ ...current, ...priceValues }));
    if (Number(product.purchaseCost) > 0) {
      setRestockForm((current) => ({
        ...current,
        unitCost: current.unitCost || toMoneyInputValue(product.purchaseCost),
      }));
    }
  }, [
    dashboard?.product?.key,
    dashboard?.product?.purchaseCost,
    dashboard?.product?.pricing?.retailPrice,
    dashboard?.product?.pricing?.companyPrice,
    dashboard?.product?.pricing?.bulkPrice,
  ]);
  const summary = useMemo(
    () =>
      buildWaterSummary({
        restocks,
        sales,
        expenses,
        adjustments,
        collections,
        currentCostPrice: productPurchaseCost,
      }),
    [adjustments, collections, expenses, productPurchaseCost, restocks, sales]
  );
  const restockPeriods = useMemo(() => buildRestockPeriods(restocks, formatDate), [restocks]);
  const currentStockPeriod = useMemo(
    () => restockPeriods.find((period) => period.isCurrent) || null,
    [restockPeriods]
  );
  useEffect(() => {
    if (stockPeriodFilter === "current" || stockPeriodFilter === "all") return;
    if (!restockPeriods.some((period) => period.value === stockPeriodFilter)) {
      setStockPeriodFilter("current");
    }
  }, [restockPeriods, stockPeriodFilter]);
  const activeStockPeriod = useMemo(() => {
    if (stockPeriodFilter === "all") return null;
    if (stockPeriodFilter === "current") return currentStockPeriod;
    return restockPeriods.find((period) => period.value === stockPeriodFilter) || currentStockPeriod;
  }, [currentStockPeriod, restockPeriods, stockPeriodFilter]);
  const trackedRestocks = useMemo(
    () => filterEntriesByRestockPeriod(restocks, activeStockPeriod),
    [activeStockPeriod, restocks]
  );
  const trackedSales = useMemo(
    () => filterEntriesByRestockPeriod(sales, activeStockPeriod),
    [activeStockPeriod, sales]
  );
  const trackedExpenses = useMemo(
    () => filterEntriesByRestockPeriod(expenses, activeStockPeriod),
    [activeStockPeriod, expenses]
  );
  const trackedAdjustments = useMemo(
    () => filterEntriesByRestockPeriod(adjustments, activeStockPeriod),
    [activeStockPeriod, adjustments]
  );
  const trackedCollections = useMemo(() => filterEntriesByRestockPeriod(
    collections.map((row) => ({ ...row, date: row.paidAt })), activeStockPeriod
  ), [collections, activeStockPeriod]);
  const trackedSummary = useMemo(
    () =>
      buildWaterSummary({
        restocks: trackedRestocks,
        sales: trackedSales,
        expenses: trackedExpenses,
        adjustments: trackedAdjustments,
        collections: trackedCollections,
        liveSummary: summary,
        currentCostPrice: productPurchaseCost,
      }),
    [productPurchaseCost, summary, trackedCollections, trackedAdjustments, trackedExpenses, trackedRestocks, trackedSales]
  );
  const stockPeriodOptions = useMemo(
    () => [
      { value: "current", label: "Current stock" },
      { value: "all", label: "All time" },
      ...restockPeriods
        .filter((period) => !period.isCurrent)
        .map((period) => ({
          value: period.value,
          label: `Previous · ${period.label}`,
        })),
    ],
    [restockPeriods]
  );
  const stockPeriodDetail = useMemo(() => {
    if (stockPeriodFilter === "all") {
      return "All water activity";
    }
    if (!activeStockPeriod) {
      return "Latest stock activity";
    }
    return activeStockPeriod.isCurrent
      ? `Current stock · ${activeStockPeriod.label}`
      : `Previous stock · ${activeStockPeriod.label}`;
  }, [activeStockPeriod, stockPeriodFilter]);
  const isAllTimeStockView = stockPeriodFilter === "all" || !activeStockPeriod;
  const stockScopeLabel = isAllTimeStockView
    ? "all time"
    : activeStockPeriod?.isCurrent
      ? "this stock window"
      : "this previous stock window";
  const restockById = useMemo(
    () =>
      new Map(
        restocks
          .map((restock) => [Number(restock.id), restock])
          .filter(([id]) => Number.isFinite(id) && id > 0)
      ),
    [restocks]
  );
  const adjustmentById = useMemo(
    () =>
      new Map(
        adjustments
          .map((adjustment) => [Number(adjustment.id), adjustment])
          .filter(([id]) => Number.isFinite(id) && id > 0)
      ),
    [adjustments]
  );
  const expenseById = useMemo(
    () =>
      new Map(
        expenses
          .map((expense) => [Number(expense.id), expense])
          .filter(([id]) => Number.isFinite(id) && id > 0)
      ),
    [expenses]
  );
  // Vendor matching uses the catalogue name, not the display name from Settings.
  const productName = product.name;
  const hardLinkedVendorIds = useMemo(() => {
    const source = Array.isArray(dashboard?.product?.linkedVendorIds)
      ? dashboard.product.linkedVendorIds
      : [];
    return source
      .map((value) => Number(value))
      .filter((value) => Number.isFinite(value) && value > 0);
  }, [dashboard?.product?.linkedVendorIds]);
  const hardLinkedVendors = useMemo(() => {
    if (!vendors.length || !hardLinkedVendorIds.length) return [];
    const vendorById = new Map(
      vendors.map((vendor) => [Number(vendor.id), vendor]).filter(([id]) => Number.isFinite(id) && id > 0)
    );
    return hardLinkedVendorIds.map((vendorId) => vendorById.get(vendorId)).filter(Boolean);
  }, [hardLinkedVendorIds, vendors]);
  const fallbackRecommendedVendors = useMemo(
    () => getRecommendedWaterVendors(vendors, productName),
    [productName, vendors]
  );
  const suggestedVendors = useMemo(
    () => (hardLinkedVendorIds.length ? hardLinkedVendors : fallbackRecommendedVendors),
    [fallbackRecommendedVendors, hardLinkedVendorIds.length, hardLinkedVendors]
  );
  const suggestedVendorIds = useMemo(
    () => new Set(suggestedVendors.map((vendor) => Number(vendor.id)).filter((id) => Number.isFinite(id) && id > 0)),
    [suggestedVendors]
  );
  const orderedVendorOptions = useMemo(() => {
    if (!vendors.length || !suggestedVendors.length) return vendors;
    return [
      ...suggestedVendors,
      ...vendors.filter((vendor) => !suggestedVendorIds.has(Number(vendor.id))),
    ];
  }, [suggestedVendorIds, suggestedVendors, vendors]);
  const customerById = useMemo(
    () =>
      new Map(
        customers
          .map((customer) => [Number(customer.id), customer])
          .filter(([id]) => Number.isFinite(id) && id > 0)
      ),
    [customers]
  );
  const deferredOrderQuery = useDeferredValue(orderQuery);
  const filteredOrders = useMemo(() => {
    const queryTokens = getOrderSearchTokens(deferredOrderQuery);
    return allOrders.filter((order) => {
      if (orderStatusFilter === "overdue" ? !order.overdue
        : orderStatusFilter !== "all" && order.paymentStatus !== orderStatusFilter) return false;
      if (!queryTokens.length) return true;
      // An order matches when any of its lines, or its order number, matches.
      const indexes = order.lines.map((line) => {
        const lineCustomerId = Number(line.customerId);
        const linkedCustomer =
          Number.isFinite(lineCustomerId) && lineCustomerId > 0 ? customerById.get(lineCustomerId) : null;
        const index = buildOrderSearchIndex(line, linkedCustomer);
        return { ...index, text: `${index.text} ${normalizeOrderSearchText(getLineProductName(line))}` };
      });
      indexes.push({ text: String(order.orderId), digits: String(order.orderId) });
      return queryTokens.every(({ text, digits }) => indexes.some((index) => (
        (text && index.text.includes(text)) || (digits && index.digits.includes(digits))
      )));
    });
  }, [allOrders, customerById, deferredOrderQuery, orderStatusFilter]);
  const unpaidOrderCount = useMemo(
    () =>
      trackedSales.filter((sale) => normalizeSalePaymentStatus(sale.paymentStatus, sale.paymentMethod) !== "paid")
        .length,
    [trackedSales]
  );
  const totalCreditCount = useMemo(
    () =>
      trackedSales.filter(
        (sale) =>
          normalizeSalePaymentMethod(sale.paymentMethod) === "credit" &&
          normalizeSalePaymentStatus(sale.paymentStatus, sale.paymentMethod) !== "paid"
      ).length,
    [trackedSales]
  );
  const pricingByProduct = useMemo(
    () => dashboard?.productPricing || { [product.key]: pricing },
    [dashboard?.productPricing, pricing, product.key]
  );
  const newOrderPreview = useMemo(() => buildWaterOrderPreview({
    lines: saleForm.lines,
    pricingByProduct,
    saleChannel: saleForm.saleChannel,
    discountType: normalizeSaleDiscountType(saleForm.discountType),
    discountValue: saleForm.discountValue,
  }), [pricingByProduct, saleForm.discountType, saleForm.discountValue, saleForm.lines, saleForm.saleChannel]);

  const stockTimeline = useMemo(() => {
    const restockRows = trackedRestocks.map((item) => ({
      id: `restock-${item.id}`,
      sourceId: Number(item.id) || null,
      type: "restock",
      label: "Restock",
      date: item.date,
      quantity: toNumber(item.quantity),
      detail: item.vendorName || "Unassigned vendor",
      note: item.notes || "",
      vendorId: Number(item.vendorId) || null,
      vendorName: item.vendorName || "",
      unitCost: Number(item.unitCost) > 0 ? Number(item.unitCost) : null,
      createdAt: item.createdAt || "",
      amount: Number(item.unitCost) > 0 ? toNumber(item.quantity) * Number(item.unitCost) : null,
    }));
    const adjustmentRows = trackedAdjustments.map((item) => ({
      id: `adjustment-${item.id}`,
      sourceId: Number(item.id) || null,
      type: "adjustment",
      label: "Correction",
      date: item.date,
      quantity: toNumber(item.quantityDelta),
      detail: item.reason || "Manual correction",
      note: item.notes || "",
      reason: item.reason || "",
      quantityDelta: toNumber(item.quantityDelta),
      createdAt: item.createdAt || "",
      amount: null,
    }));
    return [...restockRows, ...adjustmentRows].sort((a, b) => {
      const timeA = new Date(a.date || 0).getTime();
      const timeB = new Date(b.date || 0).getTime();
      if (timeB !== timeA) return timeB - timeA;
      return b.id.localeCompare(a.id);
    });
  }, [trackedAdjustments, trackedRestocks]);

  const fixedWaterVendor = useMemo(() => {
    if (product.key !== DEFAULT_WATER_PRODUCT_KEY) return null;
    const normalizedSupplierName = normalizeVendorMatchText(WATER_SUPPLIER_NAME);
    const vendorPool = hardLinkedVendors.length ? hardLinkedVendors : vendors;
    return (
      vendorPool.find((vendor) => {
        const normalizedVendorName = normalizeVendorMatchText(vendor?.name);
        if (!normalizedVendorName) return false;
        return (
          normalizedVendorName === normalizedSupplierName ||
          normalizedVendorName.includes(normalizedSupplierName) ||
          normalizedSupplierName.includes(normalizedVendorName)
        );
      }) || null
    );
  }, [hardLinkedVendors, vendors, product.key]);

  const selectedSaleCustomer = useMemo(() => {
    const customerId = Number(saleForm.customerId);
    if (!Number.isFinite(customerId) || customerId <= 0) return null;
    return customers.find((customer) => customer.id === customerId) || null;
  }, [customers, saleForm.customerId]);
  const activeOrder = useMemo(() => {
    if (!activeOrderId) return null;
    return orderLines.find((sale) => Number(sale.id) === Number(activeOrderId)) || null;
  }, [activeOrderId, orderLines]);
  const activeLedgerRecord = useMemo(() => {
    if (!activeLedgerItem?.type || !activeLedgerItem?.id) return null;
    const recordId = Number(activeLedgerItem.id);
    if (!Number.isFinite(recordId) || recordId <= 0) return null;
    if (activeLedgerItem.type === "restock") return restockById.get(recordId) || null;
    if (activeLedgerItem.type === "adjustment") return adjustmentById.get(recordId) || null;
    if (activeLedgerItem.type === "expense") return expenseById.get(recordId) || null;
    return null;
  }, [activeLedgerItem, adjustmentById, expenseById, restockById]);
  const selectedOrderCustomer = useMemo(() => {
    const customerId = Number(orderForm?.customerId);
    if (!Number.isFinite(customerId) || customerId <= 0) return null;
    return customers.find((customer) => customer.id === customerId) || null;
  }, [customers, orderForm?.customerId]);
  const selectedLedgerVendor = useMemo(() => {
    if (ledgerForm?.type !== "restock") return null;
    const vendorId = Number(ledgerForm.vendorId);
    if (!Number.isFinite(vendorId) || vendorId <= 0) return null;
    return vendors.find((vendor) => Number(vendor.id) === vendorId) || null;
  }, [ledgerForm, vendors]);
  const deferredSaleCustomerQuery = useDeferredValue(saleForm.customerName || "");
  const deferredOrderCustomerQuery = useDeferredValue(orderForm?.customerName || "");
  const typedSaleCustomerName = String(saleForm.customerName || "").trim();
  const matchedTypedSaleCustomer = useMemo(() => {
    if (!typedSaleCustomerName) return null;
    const normalizedName = normalizeCustomerName(typedSaleCustomerName);
    if (!normalizedName) return null;
    return (
      customers.find((customer) => normalizeCustomerName(customer.name) === normalizedName) || null
    );
  }, [customers, typedSaleCustomerName]);
  const filteredSaleCustomerOptions = useMemo(() => {
    if (!customers.length) return [];
    const nameQuery = normalizeCustomerName(deferredSaleCustomerQuery);
    const phoneQuery = String(saleForm.customerName || "")
      .replace(/\D/g, "")
      .trim();
    const source =
      nameQuery || phoneQuery
        ? customers.filter((customer) => {
            const matchesName = normalizeCustomerName(customer.name).includes(nameQuery);
            const matchesPhone = phoneQuery
              ? String(customer.phone || "").replace(/\D/g, "").includes(phoneQuery)
              : false;
            return matchesName || matchesPhone;
          })
        : customers;
    return source.slice(0, nameQuery || phoneQuery ? 12 : 8);
  }, [customers, deferredSaleCustomerQuery, saleForm.customerName]);
  const typedOrderCustomerName = String(orderForm?.customerName || "").trim();
  const matchedTypedOrderCustomer = useMemo(() => {
    if (!typedOrderCustomerName) return null;
    const normalizedName = normalizeCustomerName(typedOrderCustomerName);
    if (!normalizedName) return null;
    return (
      customers.find((customer) => normalizeCustomerName(customer.name) === normalizedName) || null
    );
  }, [customers, typedOrderCustomerName]);
  const filteredOrderCustomerOptions = useMemo(() => {
    if (!customers.length) return [];
    const nameQuery = normalizeCustomerName(deferredOrderCustomerQuery);
    const phoneQuery = String(orderForm?.customerName || "")
      .replace(/\D/g, "")
      .trim();
    const source =
      nameQuery || phoneQuery
        ? customers.filter((customer) => {
            const matchesName = normalizeCustomerName(customer.name).includes(nameQuery);
            const matchesPhone = phoneQuery
              ? String(customer.phone || "").replace(/\D/g, "").includes(phoneQuery)
              : false;
            return matchesName || matchesPhone;
          })
        : customers;
    return source.slice(0, nameQuery || phoneQuery ? 12 : 8);
  }, [customers, deferredOrderCustomerQuery, orderForm?.customerName]);

  const restockQuantity = Math.max(0, Math.round(toNumber(restockForm.quantity, 0)));
  const restockUnitCost = Math.max(0, Math.round((Number(restockForm.unitCost) || 0) * 100));
  const restockCost = restockQuantity * restockUnitCost;
  const restockVendorName = fixedWaterVendor?.name
    || (product.key === DEFAULT_WATER_PRODUCT_KEY ? WATER_SUPPLIER_NAME : "");
  const restockSupplierLabel = restockVendorName || product.name;
  const saleCustomerLabel = saleForm.saleChannel === "company" ? "Company name" : "Customer name";
  const salePaymentLabel = getSalePaymentLabel(saleForm.paymentMethod);
  const saleDiscountType = normalizeSaleDiscountType(saleForm.discountType);
  const resolvedExpenseCategory =
    expenseForm.category === CUSTOM_EXPENSE_CATEGORY
      ? expenseForm.customCategory.trim()
      : expenseForm.category.trim();
  const expenseAmountValue = Math.max(0, Number(expenseForm.amount) || 0);
  const expenseSummaryAmount = Math.round(expenseAmountValue * 100);
  const expenseSummaryLabel = resolvedExpenseCategory || "Expense";
  const adjustmentHasCustomReason = adjustmentForm.reason === CUSTOM_ADJUSTMENT_REASON;
  const resolvedAdjustmentReason = adjustmentHasCustomReason
    ? adjustmentForm.customReason.trim()
    : adjustmentForm.reason.trim();
  const ledgerRestockQuantity =
    ledgerForm?.type === "restock" ? Math.max(0, Math.round(toNumber(ledgerForm.quantity, 0))) : 0;
  const ledgerRestockUnitCost =
    ledgerForm?.type === "restock"
      ? Math.max(0, Math.round((Number(ledgerForm.unitCost) || 0) * 100))
      : 0;
  const ledgerRestockCost = ledgerRestockQuantity * ledgerRestockUnitCost;
  const ledgerSelectedVendorName = selectedLedgerVendor?.name || "";
  const ledgerAdjustmentQuantity =
    ledgerForm?.type === "adjustment"
      ? Math.max(0, Math.round(toNumber(ledgerForm.quantityDelta, 0)))
      : 0;
  const ledgerAdjustmentReasonOptions =
    ledgerForm?.type === "adjustment" ? ADJUSTMENT_REASON_OPTIONS[ledgerForm.mode] || [] : [];
  const ledgerAdjustmentHasCustomReason =
    ledgerForm?.type === "adjustment" && ledgerForm.reason === CUSTOM_ADJUSTMENT_REASON;
  const resolvedLedgerAdjustmentReason =
    ledgerForm?.type !== "adjustment"
      ? ""
      : ledgerAdjustmentHasCustomReason
        ? ledgerForm.customReason.trim()
        : ledgerForm.reason.trim();
  const ledgerAdjustmentSummaryLabel =
    ledgerForm?.type !== "adjustment"
      ? ""
      : ledgerForm.mode === "add"
        ? `Add ${ledgerAdjustmentQuantity || 0} pack${ledgerAdjustmentQuantity === 1 ? "" : "s"} back to stock`
        : `Remove ${ledgerAdjustmentQuantity || 0} pack${ledgerAdjustmentQuantity === 1 ? "" : "s"} from stock`;
  const ledgerExpenseAmountValue =
    ledgerForm?.type === "expense" ? Math.max(0, Number(ledgerForm.amount) || 0) : 0;
  const ledgerExpenseSummaryAmount = Math.round(ledgerExpenseAmountValue * 100);
  const resolvedLedgerExpenseCategory =
    ledgerForm?.type !== "expense"
      ? ""
      : ledgerForm.category === CUSTOM_EXPENSE_CATEGORY
        ? ledgerForm.customCategory.trim()
        : ledgerForm.category.trim();

  const updateSaleLine = (lineId, patch) => {
    setSaleForm((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => (line.id === lineId ? { ...line, ...patch } : line)),
    }));
  };

  const setSaleLineQuantity = (lineId, nextValue) => {
    const parsed = Math.round(toNumber(nextValue, 0));
    updateSaleLine(lineId, { quantity: nextValue === "" || parsed <= 0 ? "" : String(parsed) });
  };

  const adjustSaleLineQuantity = (lineId, delta) => {
    const line = saleForm.lines.find((entry) => entry.id === lineId);
    const next = Math.max(0, Math.round(toNumber(line?.quantity, 0))) + delta;
    setSaleLineQuantity(lineId, next <= 0 ? 1 : next);
  };

  const addSaleLine = () => {
    setSaleForm((prev) => {
      const used = new Set(prev.lines.map((line) => line.productKey));
      const nextProduct = WATER_PRODUCTS.find((entry) => !used.has(entry.key));
      if (!nextProduct || prev.lines.length >= MAX_WATER_ORDER_LINES) return prev;
      return { ...prev, lines: [...prev.lines, createOrderLine(nextProduct.key)] };
    });
  };

  const removeSaleLine = (lineId) => {
    setSaleForm((prev) => (prev.lines.length <= 1
      ? prev
      : { ...prev, lines: prev.lines.filter((line) => line.id !== lineId) }));
  };

  const setRestockQuantityValue = (nextValue) => {
    if (nextValue === "" || nextValue === null || nextValue === undefined) {
      setRestockForm((prev) => ({ ...prev, quantity: "" }));
      return;
    }
    const parsed = Math.round(toNumber(nextValue, 0));
    setRestockForm((prev) => ({
      ...prev,
      quantity: parsed <= 0 ? "" : String(parsed),
    }));
  };

  const adjustRestockQuantity = (delta) => {
    const current = Math.max(0, Math.round(toNumber(restockForm.quantity, 0)));
    const next = current + delta;
    setRestockQuantityValue(next <= 0 ? 1 : next);
  };

  const setSaleDiscountValue = (nextValue) => {
    if (nextValue === "" || nextValue === null || nextValue === undefined) {
      setSaleForm((prev) => ({ ...prev, discountValue: "" }));
      return;
    }
    const parsed = Number(nextValue);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setSaleForm((prev) => ({ ...prev, discountValue: "" }));
      return;
    }
    const normalized = Number.isInteger(parsed) ? String(parsed) : parsed.toFixed(2);
    setSaleForm((prev) => ({ ...prev, discountValue: normalized }));
  };

  const setExpenseAmountValue = (nextValue) => {
    if (nextValue === "" || nextValue === null || nextValue === undefined) {
      setExpenseForm((prev) => ({ ...prev, amount: "" }));
      return;
    }
    const parsed = Number(nextValue);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setExpenseForm((prev) => ({ ...prev, amount: "" }));
      return;
    }
    const normalized = Number.isInteger(parsed) ? String(parsed) : parsed.toFixed(2);
    setExpenseForm((prev) => ({ ...prev, amount: normalized }));
  };

  const adjustExpenseAmount = (delta) => {
    const current = Math.max(0, Number(expenseForm.amount) || 0);
    const next = current + delta;
    setExpenseAmountValue(next <= 0 ? 1 : Number(next.toFixed(2)));
  };

  const adjustmentQuantity = Math.max(0, Math.round(toNumber(adjustmentForm.quantityDelta, 0)));
  const adjustmentSignedQuantity =
    adjustmentForm.mode === "add" ? adjustmentQuantity : adjustmentQuantity * -1;
  const adjustmentReasonOptions = ADJUSTMENT_REASON_OPTIONS[adjustmentForm.mode] || [];
  const adjustmentSummaryLabel =
    adjustmentForm.mode === "add"
      ? `Add ${adjustmentQuantity || 0} pack${adjustmentQuantity === 1 ? "" : "s"} back to stock`
      : `Remove ${adjustmentQuantity || 0} pack${adjustmentQuantity === 1 ? "" : "s"} from stock`;

  const setAdjustmentQuantityValue = (nextValue) => {
    if (nextValue === "" || nextValue === null || nextValue === undefined) {
      setAdjustmentForm((prev) => ({ ...prev, quantityDelta: "" }));
      return;
    }
    const parsed = Math.round(toNumber(nextValue, 0));
    setAdjustmentForm((prev) => ({
      ...prev,
      quantityDelta: parsed <= 0 ? "" : String(parsed),
    }));
  };

  const adjustAdjustmentQuantity = (delta) => {
    const current = Math.max(0, Math.round(toNumber(adjustmentForm.quantityDelta, 0)));
    const next = current + delta;
    setAdjustmentQuantityValue(next <= 0 ? 1 : next);
  };

  const openOrderEditor = (sale) => {
    const linkedCustomerId = Number(sale?.customerId);
    const linkedCustomer =
      Number.isFinite(linkedCustomerId) && linkedCustomerId > 0
        ? customerById.get(linkedCustomerId)
        : null;
    setActiveLedgerItem(null);
    setLedgerForm(null);
    setLedgerError("");
    setOrderCustomerMenuOpen(false);
    setActiveOrderId(Number(sale?.id) || null);
    setOrderError("");
    const orderId = Number(sale?.orderId ?? sale?.id) || null;
    setOrderForm({
      id: Number(sale?.id) || null,
      orderId,
      productKey: sale?.productKey || product.key,
      productName: getLineProductName(sale),
      sharedLineCount: orderLineCounts.get(orderId) || 1,
      customerId:
        Number.isFinite(linkedCustomerId) && linkedCustomerId > 0 ? String(linkedCustomerId) : "",
      customerName: sale?.customerName || "",
      originalCustomerName: sale?.customerName || "",
      customerPhone: linkedCustomer?.phone || "",
      saleChannel: normalizeChannel(sale?.saleChannel),
      paymentMethod: normalizeSalePaymentMethod(sale?.paymentMethod),
      paymentStatus: normalizeSalePaymentStatus(sale?.paymentStatus, sale?.paymentMethod),
      quantity: String(Math.max(1, toNumber(sale?.quantity, 1))),
      unitPrice: toMoneyInputValue(sale?.unitPrice),
      originalUnitPrice: Math.max(0, toNumber(sale?.unitPrice, 0)),
      discountType: normalizeSaleDiscountType(sale?.discountType),
      discountValue:
        normalizeSaleDiscountType(sale?.discountType) === "amount"
          ? toMoneyInputValue(sale?.discountValue)
          : normalizeSaleDiscountType(sale?.discountType) === "percent"
            ? toPercentInputValue(sale?.discountValue)
            : "",
      paymentReference: sale?.paymentReference || "",
      providerReference: sale?.providerReference || "",
      date: sale?.date ? String(sale.date).slice(0, 10) : todayValue(),
      notes: sale?.notes || "",
      updatedAt: sale?.updatedAt || sale?.createdAt || "",
      updatedByName: sale?.updatedByName || "",
    });
  };

  const closeOrderEditor = () => {
    if (customerCreatePending.current) return;
    setActiveOrderId(null);
    setOrderForm(null);
    setOrderError("");
    setOrderCustomerMenuOpen(false);
  };

  const orderPreview = useMemo(() => {
    if (!orderForm) return null;
    const quantity = Math.max(0, Math.round(toNumber(orderForm.quantity, 0)));
    const unitPrice = Math.max(0, Math.round((Number(orderForm.unitPrice) || 0) * 100));
    const subtotal = quantity * unitPrice;
    const discountType = normalizeSaleDiscountType(orderForm.discountType);
    const parsedDiscountInput = Number(String(orderForm.discountValue || "").replace(/,/g, "").trim());
    let discountAmount = 0;

    if (subtotal > 0 && discountType !== "none" && Number.isFinite(parsedDiscountInput) && parsedDiscountInput > 0) {
      if (discountType === "amount") {
        discountAmount = Math.round(parsedDiscountInput * 100);
      } else {
        const percent = Math.min(parsedDiscountInput, 99.99);
        discountAmount = Math.round((subtotal * percent) / 100);
      }
      if (discountAmount >= subtotal) {
        discountAmount = Math.max(subtotal - 1, 0);
      }
    }

    return {
      quantity,
      unitPrice,
      subtotal,
      discountAmount,
      total: Math.max(0, subtotal - discountAmount),
    };
  }, [orderForm]);

  const orderPriceChanged = Boolean(
    orderForm
      && Math.round((Number(orderForm.unitPrice) || 0) * 100) !== Number(orderForm.originalUnitPrice)
  );

  const handleOrderSubmit = async (event) => {
    event.preventDefault();
    if (customerCreatePending.current) return;
    if (!orderForm?.id) return;
    setOrderError("");
    if (orderPriceChanged && !permissions.canOverridePrice) {
      setOrderError("You do not have permission to change Water prices.");
      return;
    }
    // Orders saved before customers were required may keep their name unchanged.
    const keepsLegacyCustomer = !orderForm.customerId
      && Boolean(String(orderForm.originalCustomerName || "").trim())
      && String(orderForm.customerName || "").trim() === String(orderForm.originalCustomerName).trim();
    const orderCustomer = keepsLegacyCustomer ? null : await resolveFormCustomer(orderForm);
    if (!keepsLegacyCustomer && !orderCustomer) {
      setOrderError(CUSTOMER_REQUIRED_MESSAGE);
      return;
    }
    if (orderCustomer?.customer) {
      setOrderForm((prev) => (prev ? { ...prev, ...customerFormFields(orderCustomer.customer) } : prev));
    }
    const saved = await handleAction(
      "update_sale",
      {
        saleId: orderForm.id,
        quantity: orderForm.quantity,
        saleChannel: orderForm.saleChannel,
        expectedUpdatedAt: orderForm.updatedAt,
        ...(orderPriceChanged
          ? {
              unitPrice: orderForm.unitPrice,
            }
          : {}),
        customerId: orderCustomer?.customerId ?? null,
        customerName: orderForm.customerName,
        date: orderForm.date,
        notes: orderForm.notes,
      },
      "Water order updated.",
      { productKey: orderForm.productKey }
    );
    if (!saved) {
      setOrderError("Order update failed. Check the message above.");
      return;
    }
    await loadCustomers();
    closeOrderEditor();
  };

  const handleOrderDelete = async (sale, event = null) => {
    event?.stopPropagation?.();
    const saleId = Number(sale?.id);
    if (!Number.isFinite(saleId) || saleId <= 0) return;
    const customerLabel = String(sale?.customerName || "this order").trim();
    if (!(await confirm({ title: `Archive order #${saleId}?`, message: `Order for ${customerLabel}.`, confirmLabel: "Archive" }))) return;
    setOrderError("");
    const deleted = await handleAction("delete_sale", { saleId, expectedUpdatedAt: sale.updatedAt || sale.createdAt },
      "Water order archived.", { productKey: sale.productKey || product.key });
    if (!deleted) {
      if (Number(activeOrderId) === saleId) {
        setOrderError("Archive failed. Check the message above.");
      }
      return;
    }
    markRecordRemoved("sale", saleId);
    if (Number(activeOrderId) === saleId) {
      closeOrderEditor();
    }
  };

  const handleOrderCustomerChange = (nextValue) => {
    setCustomerCreateError("");
    const customerId = Number(nextValue);
    if (!Number.isFinite(customerId) || customerId <= 0) {
      setOrderForm((prev) => (prev ? { ...prev, customerId: "" } : prev));
      return;
    }
    const customer = customerById.get(customerId);
    setOrderForm((prev) =>
      prev
        ? {
            ...prev,
            customerId: String(customerId),
            customerName: customer?.name || prev.customerName,
            customerPhone: customer?.phone || prev.customerPhone,
          }
        : prev
    );
    setOrderCustomerMenuOpen(false);
  };

  const handleOrderCustomerInputChange = (nextValue) => {
    setCustomerCreateError("");
    setOrderCustomerMenuOpen(true);
    setOrderForm((prev) => {
      if (!prev) return prev;
      const normalizedValue = normalizeCustomerName(nextValue);
      const normalizedSelectedName = normalizeCustomerName(selectedOrderCustomer?.name);
      const keepLinkedCustomer = normalizedValue && normalizedValue === normalizedSelectedName;
      const selectedPhone = String(selectedOrderCustomer?.phone || "").trim();
      const shouldClearPhone =
        !keepLinkedCustomer && prev.customerId && selectedPhone && String(prev.customerPhone || "").trim() === selectedPhone;
      return {
        ...prev,
        customerName: nextValue,
        customerId: keepLinkedCustomer ? prev.customerId : "",
        customerPhone: shouldClearPhone ? "" : prev.customerPhone,
      };
    });
  };

  const saveWaterCustomer = async (name, phone) => {
    if (customerCreatePending.current) return null;
    customerCreatePending.current = true;
    setCreatingCustomer(true);
    setCustomerCreateError("");
    setStatus("");
    try {
      const response = await reebsApiResponse("/api/water", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_customer", name, phone }),
      });
      const data = await response.json();
      if (!response.ok || !data?.customer?.id) {
        throw new Error(data?.error || "Could not save the customer. Please try again.");
      }
      const customer = data.customer;
      setCustomers((previous) => [...previous.filter((item) => Number(item.id) !== Number(customer.id)), customer]);
      setStatus(data.created ? "Water customer created." : "Existing customer selected.");
      return customer;
    } catch (err) {
      setCustomerCreateError(err.message || "Could not save the customer. Please try again.");
      return null;
    } finally {
      customerCreatePending.current = false;
      setCreatingCustomer(false);
    }
  };

  // Orders always carry a customer id. A typed name that was not picked from the
  // list goes through create_customer, which reuses a matching record by name and
  // phone or creates an audited one; the order itself never edits customers.
  const resolveFormCustomer = async (form) => {
    const customerId = Number(form?.customerId);
    if (Number.isInteger(customerId) && customerId > 0) return { customerId };
    const typedName = String(form?.customerName || "").trim();
    if (!typedName) return null;
    const customer = await saveWaterCustomer(typedName, form?.customerPhone);
    return customer ? { customerId: Number(customer.id), customer } : null;
  };

  const commitOrderCustomerInput = async () => {
    const typedName = typedOrderCustomerName;
    if (!typedName) {
      setOrderForm((prev) => (prev ? { ...prev, customerId: "", customerName: "" } : prev));
      setOrderCustomerMenuOpen(false);
      return;
    }
    if (matchedTypedOrderCustomer?.id) {
      handleOrderCustomerChange(String(matchedTypedOrderCustomer.id));
      return;
    }
    const customer = await saveWaterCustomer(typedName, orderForm?.customerPhone);
    if (!customer) return;
    setOrderForm((prev) =>
      prev
        ? {
            ...prev,
            customerId: String(customer.id),
            customerName: customer.name,
            customerPhone: customer.phone || "",
          }
        : prev
    );
    setOrderCustomerMenuOpen(false);
  };

  const handleOrderCustomerInputKeyDown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitOrderCustomerInput();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setOrderCustomerMenuOpen(false);
    }
  };

  const handleSaleCustomerChange = (nextValue) => {
    setCustomerCreateError("");
    const customerId = Number(nextValue);
    if (!Number.isFinite(customerId) || customerId <= 0) {
      setSaleForm((prev) => ({ ...prev, customerId: "" }));
      return;
    }
    const customer = customerById.get(customerId);
    setSaleForm((prev) => ({
      ...prev,
      customerId: String(customerId),
      customerName: customer?.name || prev.customerName,
      customerPhone: customer?.phone || prev.customerPhone,
    }));
    setSaleCustomerMenuOpen(false);
  };

  const handleSaleCustomerInputChange = (nextValue) => {
    setCustomerCreateError("");
    setSaleCustomerMenuOpen(true);
    setSaleForm((prev) => {
      const normalizedValue = normalizeCustomerName(nextValue);
      const normalizedSelectedName = normalizeCustomerName(selectedSaleCustomer?.name);
      const keepLinkedCustomer = normalizedValue && normalizedValue === normalizedSelectedName;
      const selectedPhone = String(selectedSaleCustomer?.phone || "").trim();
      const shouldClearPhone =
        !keepLinkedCustomer &&
        prev.customerId &&
        selectedPhone &&
        String(prev.customerPhone || "").trim() === selectedPhone;
      return {
        ...prev,
        customerName: nextValue,
        customerId: keepLinkedCustomer ? prev.customerId : "",
        customerPhone: shouldClearPhone ? "" : prev.customerPhone,
      };
    });
  };

  const commitSaleCustomerInput = async () => {
    const typedName = typedSaleCustomerName;
    if (!typedName) {
      setSaleForm((prev) => ({ ...prev, customerId: "", customerName: "" }));
      setSaleCustomerMenuOpen(false);
      return;
    }
    if (matchedTypedSaleCustomer?.id) {
      handleSaleCustomerChange(String(matchedTypedSaleCustomer.id));
      return;
    }
    const customer = await saveWaterCustomer(typedName, saleForm.customerPhone);
    if (!customer) return;
    setSaleForm((prev) => ({
      ...prev,
      customerId: String(customer.id),
      customerName: customer.name,
      customerPhone: customer.phone || "",
    }));
    setSaleCustomerMenuOpen(false);
  };

  const handleSaleCustomerInputKeyDown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitSaleCustomerInput();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setSaleCustomerMenuOpen(false);
    }
  };


  const closeLedgerEditor = () => {
    setActiveLedgerItem(null);
    setLedgerForm(null);
    setLedgerError("");
  };

  const openRestockEditor = (restock) => {
    const linkedVendorId = Number(restock?.vendorId);
    const linkedVendor =
      Number.isFinite(linkedVendorId) && linkedVendorId > 0
        ? vendors.find((vendor) => Number(vendor.id) === linkedVendorId) || null
        : null;
    setActiveOrderId(null);
    setOrderForm(null);
    setOrderError("");
    setActiveLedgerItem({ type: "restock", id: Number(restock?.id) || null });
    setLedgerError("");
    setLedgerForm({
      type: "restock",
      id: Number(restock?.id) || null,
      expectedUpdatedAt: restock.updatedAt || restock.createdAt,
      quantity: String(Math.max(1, toNumber(restock?.quantity, 1))),
      unitCost: toMoneyInputValue(restock?.unitCost),
      vendorId:
        Number.isFinite(linkedVendorId) && linkedVendorId > 0 ? String(linkedVendorId) : "",
      vendorName: linkedVendor?.name || restock?.vendorName || "",
      date: restock?.date ? String(restock.date).slice(0, 10) : todayValue(),
      notes: restock?.notes || "",
    });
  };

  const openAdjustmentEditor = (adjustment) => {
    const signedQuantity = toNumber(adjustment?.quantityDelta, 0);
    const mode = signedQuantity < 0 ? "remove" : "add";
    const quantity = Math.max(1, Math.abs(signedQuantity) || 1);
    const reason = String(adjustment?.reason || "").trim();
    const reasonOptions = ADJUSTMENT_REASON_OPTIONS[mode] || [];
    const useKnownReason = reasonOptions.includes(reason);
    setActiveOrderId(null);
    setOrderForm(null);
    setOrderError("");
    setActiveLedgerItem({ type: "adjustment", id: Number(adjustment?.id) || null });
    setLedgerError("");
    setLedgerForm({
      type: "adjustment",
      id: Number(adjustment?.id) || null,
      expectedUpdatedAt: adjustment.updatedAt || adjustment.createdAt,
      mode,
      quantityDelta: String(quantity),
      reason: useKnownReason ? reason : CUSTOM_ADJUSTMENT_REASON,
      customReason: useKnownReason ? "" : reason,
      date: adjustment?.date ? String(adjustment.date).slice(0, 10) : todayValue(),
      notes: adjustment?.notes || "",
    });
  };

  const openExpenseEditor = (expense) => {
    const category = String(expense?.category || "").trim();
    const useKnownCategory = EXPENSE_CATEGORY_OPTIONS.includes(category);
    setActiveOrderId(null);
    setOrderForm(null);
    setOrderError("");
    setActiveLedgerItem({ type: "expense", id: Number(expense?.id) || null });
    setLedgerError("");
    setLedgerForm({
      type: "expense",
      id: Number(expense?.id) || null,
      expectedUpdatedAt: expense.updatedAt || expense.createdAt,
      category: useKnownCategory ? category : CUSTOM_EXPENSE_CATEGORY,
      customCategory: useKnownCategory ? "" : category,
      amount: toMoneyInputValue(expense?.amount),
      description: expense?.description || "",
      date: expense?.date ? String(expense.date).slice(0, 10) : todayValue(),
      notes: expense?.notes || "",
    });
  };

  const openStockEntryEditor = (entry) => {
    if (entry?.type === "restock") {
      const source = restockById.get(Number(entry.sourceId)) || entry;
      openRestockEditor(source);
      return;
    }
    if (entry?.type === "adjustment") {
      const source = adjustmentById.get(Number(entry.sourceId)) || entry;
      openAdjustmentEditor(source);
    }
  };

  const handleLedgerSubmit = async (event) => {
    event.preventDefault();
    if (!ledgerForm?.type || !ledgerForm?.id) return;
    setLedgerError("");

    let saved = false;
    if (ledgerForm.type === "restock") {
      saved = await handleAction(
        "update_restock",
        {
          restockId: ledgerForm.id,
          expectedUpdatedAt: ledgerForm.expectedUpdatedAt,
          quantity: ledgerForm.quantity,
          unitCost: ledgerForm.unitCost,
          vendorId: ledgerForm.vendorId ? Number(ledgerForm.vendorId) : null,
          vendorName: ledgerSelectedVendorName || ledgerForm.vendorName,
          date: ledgerForm.date,
          notes: ledgerForm.notes,
        },
        "Water restock updated."
      );
    } else if (ledgerForm.type === "adjustment") {
      if (!resolvedLedgerAdjustmentReason) {
        setLedgerError("Choose a reason for this correction.");
        return;
      }
      saved = await handleAction(
        "update_adjustment",
        {
          adjustmentId: ledgerForm.id,
          expectedUpdatedAt: ledgerForm.expectedUpdatedAt,
          quantityDelta:
            ledgerForm.mode === "add" ? ledgerAdjustmentQuantity : ledgerAdjustmentQuantity * -1,
          reason: resolvedLedgerAdjustmentReason,
          date: ledgerForm.date,
          notes: ledgerForm.notes,
        },
        "Water correction updated."
      );
    } else if (ledgerForm.type === "expense") {
      if (!resolvedLedgerExpenseCategory) {
        setLedgerError("Choose an expense category or add a custom one.");
        return;
      }
      saved = await handleAction(
        "update_expense",
        {
          expenseId: ledgerForm.id,
          expectedUpdatedAt: ledgerForm.expectedUpdatedAt,
          category: resolvedLedgerExpenseCategory,
          amount: ledgerForm.amount,
          description: ledgerForm.description.trim() || `${resolvedLedgerExpenseCategory} expense`,
          date: ledgerForm.date,
          notes: ledgerForm.notes,
        },
        "Water expense updated."
      );
    }

    if (!saved) {
      setLedgerError("Update failed. Check the message above.");
      return;
    }

    closeLedgerEditor();
  };

  const handleExpenseDelete = async (expense, event = null) => {
    event?.stopPropagation?.();
    const expenseId = Number(expense?.id);
    if (!Number.isFinite(expenseId) || expenseId <= 0) return;
    const expenseLabel = String(expense?.description || expense?.category || "this expense").trim();
    if (!(await confirm({ title: `Archive expense #${expenseId}?`, message: expenseLabel, confirmLabel: "Archive" }))) return;
    setLedgerError("");
    const deleted = await handleAction("delete_expense", { expenseId, expectedUpdatedAt: expense.updatedAt || expense.createdAt }, "Water expense archived.");
    if (!deleted) {
      if (activeLedgerItem?.type === "expense" && Number(activeLedgerItem?.id) === expenseId) {
        setLedgerError("Archive failed. Check the message above.");
      }
      return;
    }
    markRecordRemoved("expense", expenseId);
    if (activeLedgerItem?.type === "expense" && Number(activeLedgerItem?.id) === expenseId) {
      closeLedgerEditor();
    }
  };

  const handleStockEntryUndo = async (entry, event = null) => {
    event?.stopPropagation?.();
    const sourceId = Number(entry?.sourceId ?? entry?.id);
    if (!Number.isFinite(sourceId) || sourceId <= 0) return;
    const isRestock = entry?.type === "restock";
    const isAdjustment = entry?.type === "adjustment";
    if (!isRestock && !isAdjustment) return;
    const entryLabel = isRestock ? "restock" : "stock correction";
    const detailLabel = String(entry?.detail || entry?.label || entryLabel).trim();
    if (!(await confirm({ title: `Undo ${entryLabel} #${sourceId}?`, message: `${detailLabel}. This cannot be undone.`, confirmLabel: "Undo" }))) return;
    setLedgerError("");
    const deleted = await handleAction(
      isRestock ? "delete_restock" : "delete_adjustment",
      (() => {
        const record = (isRestock ? restockById : adjustmentById).get(sourceId) || entry;
        return { ...(isRestock ? { restockId: sourceId } : { adjustmentId: sourceId }), expectedUpdatedAt: record.updatedAt || record.createdAt };
      })(),
      isRestock ? "Restock undone." : "Stock correction undone."
    );
    if (!deleted) {
      if (activeLedgerItem?.type === entry?.type && Number(activeLedgerItem?.id) === sourceId) {
        setLedgerError("Undo failed. Check the message above.");
      }
      return;
    }
    markRecordRemoved(isRestock ? "restock" : "adjustment", sourceId);
    if (activeLedgerItem?.type === entry?.type && Number(activeLedgerItem?.id) === sourceId) {
      closeLedgerEditor();
    }
  };

  const handleRestockSubmit = async (event) => {
    event.preventDefault();
    const saved = await handleAction(
      "restock",
      {
        quantity: restockForm.quantity,
        unitCost: restockForm.unitCost,
        retailPrice: restockForm.retailPrice,
        companyPrice: restockForm.companyPrice,
        bulkPrice: restockForm.bulkPrice,
        vendorId: Number.isFinite(Number(fixedWaterVendor?.id)) ? Number(fixedWaterVendor.id) : null,
        vendorName: restockVendorName || null,
        date: restockForm.date,
        notes: restockForm.notes,
      },
      "Water stock updated."
    );
    if (saved) {
      setRestockForm({
        quantity: "",
        unitCost: restockForm.unitCost,
        retailPrice: restockForm.retailPrice,
        companyPrice: restockForm.companyPrice,
        bulkPrice: restockForm.bulkPrice,
        date: todayValue(),
        notes: "",
      });
    }
  };

  const handlePricingSubmit = async (event) => {
    event.preventDefault();
    await handleAction(
      "update_product_pricing",
      pricingForm,
      "Current Water prices updated."
    );
  };

  const handleSaleSubmit = async (event) => {
    event.preventDefault();
    if (customerCreatePending.current) return;
    const shouldRefreshCustomers = true;
    const successMessage =
      saleForm.paymentMethod === "credit" ? "Water order recorded on credit." : "Water order recorded.";
    if (!newOrderPreview.complete) {
      setError("Enter a quantity for each product in the order.");
      return;
    }
    if (!newOrderPreview.pricingConfigured) {
      setError("A current price is missing for a product in this order. Ask an owner or admin to update the product prices.");
      return;
    }
    const saleCustomer = await resolveFormCustomer(saleForm);
    if (!saleCustomer) {
      if (!String(saleForm.customerName || "").trim()) setError(CUSTOMER_REQUIRED_MESSAGE);
      return;
    }
    if (saleCustomer.customer) {
      setSaleForm((prev) => ({ ...prev, ...customerFormFields(saleCustomer.customer) }));
    }
    const saved = await handleAction(
      "create_order",
      {
        saleChannel: saleForm.saleChannel,
        paymentMethod: saleForm.paymentMethod,
        lines: toWaterOrderRequestLines(newOrderPreview, {
          discountType: normalizeSaleDiscountType(saleForm.discountType),
          discountValue: saleForm.discountValue,
          canOverridePrice: permissions.canOverridePrice === true,
        }),
        customerId: saleCustomer.customerId,
        date: saleForm.date,
        notes: saleForm.notes,
      },
      successMessage
    );
    if (saved) {
      setSaleForm((prev) => ({
        ...prev,
        paymentMethod: "cash",
        lines: [createOrderLine(product.key)],
        discountType: "none",
        discountValue: "",
        customerId: "",
        customerName: "",
        customerPhone: "",
        date: todayValue(),
        notes: "",
      }));
      setSaleCustomerMenuOpen(false);
      if (shouldRefreshCustomers) {
        await loadCustomers();
      }
    }
  };

  const handleExpenseSubmit = async (event) => {
    event.preventDefault();
    if (!resolvedExpenseCategory) {
      setError("Choose an expense category or add a custom one.");
      setStatus("");
      return;
    }
    const saved = await handleAction(
      "expense",
      {
        category: resolvedExpenseCategory,
        amount: expenseForm.amount,
        description: expenseForm.description.trim() || `${resolvedExpenseCategory} expense`,
        date: expenseForm.date,
        notes: expenseForm.notes,
      },
      "Water expense recorded."
    );
    if (saved) {
      setExpenseForm({
        category: "",
        customCategory: "",
        amount: "",
        description: "",
        date: todayValue(),
        notes: "",
      });
    }
  };

  const handleAdjustmentSubmit = async (event) => {
    event.preventDefault();
    if (!resolvedAdjustmentReason) {
      setError("Choose a stock correction reason or add a custom one.");
      setStatus("");
      return;
    }
    const saved = await handleAction(
      "adjustment",
      {
        quantityDelta: adjustmentSignedQuantity,
        reason: resolvedAdjustmentReason,
        date: adjustmentForm.date,
        notes: adjustmentForm.notes,
      },
      "Water stock correction saved."
    );
    if (saved) {
      setAdjustmentForm((prev) => ({
        ...prev,
        quantityDelta: "",
        reason: "",
        customReason: "",
        date: todayValue(),
        notes: "",
      }));
    }
  };

  const notices = [
    !loading && dashboard?.product?.pricing?.configurationErrorCode
      ? {
          key: "water-pricing-unavailable",
          tone: "info",
          title: `Set up selling prices for ${getWaterProductName(product.key)}`,
          message: permissions.canManagePricing
            ? "Set all three current prices in the Pricing section. Stock can be recorded even if a selling price is not configured."
            : "Some current price types are not configured. Ask an owner or admin to review this product's prices.",
        }
      : null,
    error
      ? {
          key: "water-error",
          tone: "error",
          title: "Water update failed",
          message: error,
        }
      : null,
  ];

  const saleCustomerPickerProps = {
    value: saleForm.customerName,
    onChange: (event) => handleSaleCustomerInputChange(event.target.value),
    onClear: () => {
      setSaleForm((prev) => ({
        ...prev,
        customerId: "",
        customerName: "",
        customerPhone: "",
      }));
      setSaleCustomerMenuOpen(false);
    },
    onFocus: () => setSaleCustomerMenuOpen(true),
    onBlur: () => {
      setTimeout(() => {
        setSaleCustomerMenuOpen(false);
      }, 120);
    },
    onKeyDown: handleSaleCustomerInputKeyDown,
    placeholder: `Search or add ${saleCustomerLabel.toLowerCase()}`,
    ariaLabel: `Search or add ${saleCustomerLabel.toLowerCase()}`,
    menuOpen: saleCustomerMenuOpen,
    options: filteredSaleCustomerOptions,
    selectedCustomerId: saleForm.customerId,
    onSelectCustomer: handleSaleCustomerChange,
    typedCustomerName: typedSaleCustomerName,
    matchedTypedCustomer: matchedTypedSaleCustomer,
    onCreateCustomer: commitSaleCustomerInput,
    creatingCustomer,
    createError: customerCreateError,
    selectedCustomer: selectedSaleCustomer,
    directoryError: customerError,
    showDirectoryError: !customers.length,
  };

  const orderCustomerPickerProps = {
    value: orderForm?.customerName || "",
    onChange: (event) => handleOrderCustomerInputChange(event.target.value),
    onClear: () => {
      setOrderForm((prev) =>
        prev
          ? {
              ...prev,
              customerId: "",
              customerName: "",
              customerPhone: "",
            }
          : prev
      );
      setOrderCustomerMenuOpen(false);
    },
    onFocus: () => setOrderCustomerMenuOpen(true),
    onBlur: () => {
      setTimeout(() => {
        setOrderCustomerMenuOpen(false);
      }, 120);
    },
    onKeyDown: handleOrderCustomerInputKeyDown,
    placeholder: "Search or add customer",
    ariaLabel: "Search or add customer",
    menuOpen: orderCustomerMenuOpen,
    options: filteredOrderCustomerOptions,
    selectedCustomerId: orderForm?.customerId || "",
    onSelectCustomer: handleOrderCustomerChange,
    typedCustomerName: typedOrderCustomerName,
    matchedTypedCustomer: matchedTypedOrderCustomer,
    onCreateCustomer: commitOrderCustomerInput,
    creatingCustomer,
    createError: customerCreateError,
    directoryError: customerError,
    showDirectoryError: !customers.length,
    selectedCustomer: selectedOrderCustomer,
  };

  const netMovement = trackedSummary.unitsRestocked + trackedSummary.adjustmentUnits;
  const collectionTarget = { productKey: collectionSale?.productKey || product.key };

  return (
    <div className="water-workspace portal-app-shell">
      <WaterNavigation permissions={permissions} />
    <main className="water-module-page">
      <div className="water-module-shell">
        <AdminPageHeader
          className="water-module-header"
          copyClassName="water-module-header-copy"
          title={MODULE_TITLES[activeModule] || "Dashboard"}
          actionsClassName="admin-header-actions water-module-header-actions"
          actions={
            <>
            {activeModule === "stock" ? <SelectField
              label="Water product"
              ariaLabel="Select Water product"
              fieldClassName="water-module-product-select"
              value={product.key}
              disabled={loading || saving || creatingCustomer || Boolean(activeOrderId) || Boolean(activeLedgerItem) || Boolean(collectionSaleId)}
              onChange={async (event) => {
                const nextKey = event.target.value;
                const currentPrices = dashboard?.product?.pricing || {};
                const priceFields = ["retailPrice", "companyPrice", "bulkPrice"];
                const hasDraft = [restockForm.quantity, restockForm.notes,
                  ...saleForm.lines.flatMap((line) => [line.quantity, line.unitPrice]),
                  saleForm.customerName, saleForm.notes, expenseForm.amount,
                  expenseForm.description, adjustmentForm.quantityDelta, adjustmentForm.notes,
                  saleForm.discountValue]
                  .some((value) => String(value || "").trim())
                  || restockForm.unitCost !== toMoneyInputValue(dashboard?.product?.purchaseCost)
                  || priceFields.some((field) => (
                    restockForm[field] !== toMoneyInputValue(currentPrices[field])
                    || pricingForm[field] !== toMoneyInputValue(currentPrices[field])
                  ));
                if (hasDraft && !(await confirm({ title: "Switch product?", message: "Unsaved entries on this page will be discarded.", confirmLabel: "Switch", tone: "primary" }))) return;
                onProductChange(nextKey);
              }}
            >
              {productList.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}
            </SelectField> : null}
            <button type="button" className="admin-secondary" onClick={loadModule} disabled={loading || saving} aria-label="Refresh Water dashboard">
              <AppIcon icon={faRotateRight} />
            </button>
            </>
          }
        />

        <InlineNoticeStack notices={notices} />
        {confirmDialog}

        {activeModule === "dashboard" && <WaterKpiGrid
          expanded
          liveSummary={productsSummary.live}
          trackingSummary={productsSummary.tracked}
          salesCount={periodOrders.length}
          unpaidOrderCount={periodOrders.filter((order) => order.paymentStatus !== "paid").length}
          totalCreditCount={periodOrders.filter((order) => (
            normalizeSalePaymentMethod(order.paymentMethod) === "credit" && order.paymentStatus !== "paid"
          )).length}
          stockPeriodFilter={dashboardPeriod}
          setStockPeriodFilter={setDashboardPeriod}
          stockPeriodOptions={WATER_CALENDAR_PERIODS}
          stockPeriodDetail=""
          periodLabel="Period"
          periodAriaLabel="Select dashboard period"
          stockByProduct={stockByProduct}
          overdueOrders={allOrders.filter((order) => order.overdue)}
          formatCurrency={formatCurrency}
          formatOptionalCurrency={formatOptionalCurrency}
          canViewFinance={permissions.canViewFinance}
        />}

        {activeModule === "stock" && <WaterKpiGrid
          liveSummary={summary}
          trackingSummary={trackedSummary}
          salesCount={trackedSales.length}
          unpaidOrderCount={unpaidOrderCount}
          totalCreditCount={totalCreditCount}
          stockPeriodFilter={stockPeriodFilter}
          setStockPeriodFilter={setStockPeriodFilter}
          stockPeriodOptions={stockPeriodOptions}
          stockPeriodDetail={stockPeriodDetail}
          formatCurrency={formatCurrency}
          formatOptionalCurrency={formatOptionalCurrency}
          canViewFinance={permissions.canViewFinance}
        />}

        {activeModule === "dashboard" && <WaterDashboardActivity orders={periodOrders} stockByProduct={stockByProduct}
          periodLabel={dashboardPeriodLabel} formatCurrency={formatCurrency} formatDate={formatDate} />}

        {activeModule === "stock" && <WaterPricingCard
          product={dashboard?.product || buildDefaultDashboard(product).product}
          permissions={permissions}
          pricingForm={pricingForm}
          setPricingForm={setPricingForm}
          onSubmit={handlePricingSubmit}
          saving={saving}
          loading={loading}
          formatCurrency={formatCurrency}
          priceHistory={dashboard?.priceHistory || []}
        />}

        {activeModule === "stock" && <WaterRestockCard
          onSubmit={handleRestockSubmit}
          quickQuantities={RESTOCK_QUICK_QUANTITIES}
          restockQuantity={restockQuantity}
          quantityValue={restockForm.quantity}
          unitCostValue={restockForm.unitCost}
          onUnitCostChange={(nextValue) => setRestockForm((prev) => ({ ...prev, unitCost: nextValue }))}
          priceValues={{
            retailPrice: restockForm.retailPrice,
            companyPrice: restockForm.companyPrice,
            bulkPrice: restockForm.bulkPrice,
          }}
          onPriceChange={(field, value) => setRestockForm((prev) => ({ ...prev, [field]: value }))}
          canViewCost={permissions.canViewCost}
          onSelectQuickQuantity={setRestockQuantityValue}
          onAdjustQuantity={adjustRestockQuantity}
          onQuantityChange={setRestockQuantityValue}
          supplierLabel={restockSupplierLabel}
          restockCost={restockCost}
          saving={saving}
          loading={loading}
          formatCurrency={formatCurrency}
          canManageWaterPricing={permissions.canManagePricing}
        />}

        {activeModule === "orders" && <>
          <WaterOrdersSummary orders={filteredOrders} loading={loading} formatCurrency={formatCurrency} />
          {permissions.canRecordSales && <div className="water-module-card-head">
            <PortalAction label={showOrderForm ? "Hide new order form" : "Record order"} action={showOrderForm ? "close" : "add"}
              icon={showOrderForm ? CloseCircle : AddCircle} disabled={saving}
              aria-expanded={showOrderForm} aria-controls="water-sale" onClick={() => setShowOrderForm(!showOrderForm)} />
          </div>}
        </>}

        {activeModule === "orders" && showOrderForm && (permissions.canRecordSales ? <WaterOrderFormCard
          onSubmit={handleSaleSubmit}
          saleForm={saleForm}
          setSaleForm={setSaleForm}
          saleCustomerLabel={saleCustomerLabel}
          customerPickerProps={saleCustomerPickerProps}
          canManageWaterPricing={permissions.canOverridePrice}
          orderPreview={newOrderPreview}
          products={productList}
          maxLines={MAX_WATER_ORDER_LINES}
          salePaymentLabel={salePaymentLabel}
          saleDiscountType={saleDiscountType}
          salePaymentOptions={salePaymentOptions}
          saleDiscountOptions={SALE_DISCOUNT_OPTIONS}
          onLineChange={updateSaleLine}
          onLineQuantityChange={setSaleLineQuantity}
          onAdjustLineQuantity={adjustSaleLineQuantity}
          onAddLine={addSaleLine}
          onRemoveLine={removeSaleLine}
          onDiscountChange={setSaleDiscountValue}
          formatCurrency={formatCurrency}
          saving={saving || creatingCustomer}
          loading={loading}
          pricingAvailable={newOrderPreview.pricingConfigured}
        /> : !loading ? (
          <p className="water-module-inline-note" role="status">You have read-only access to Water sales.</p>
        ) : null)}

        {activeModule === "stock" && permissions.canManagePricing ? <WaterOperationsGrid
          expenseCategoryOptions={EXPENSE_CATEGORY_OPTIONS}
          customExpenseCategory={CUSTOM_EXPENSE_CATEGORY}
          expenseQuickAmounts={EXPENSE_QUICK_AMOUNTS}
          expenseForm={expenseForm}
          setExpenseForm={setExpenseForm}
          expenseAmountValue={expenseAmountValue}
          setExpenseAmountValue={setExpenseAmountValue}
          adjustExpenseAmount={adjustExpenseAmount}
          expenseSummaryLabel={expenseSummaryLabel}
          expenseSummaryAmount={expenseSummaryAmount}
          onExpenseSubmit={handleExpenseSubmit}
          adjustmentQuickQuantities={ADJUSTMENT_QUICK_QUANTITIES}
          adjustmentForm={adjustmentForm}
          setAdjustmentForm={setAdjustmentForm}
          adjustmentQuantity={adjustmentQuantity}
          setAdjustmentQuantityValue={setAdjustmentQuantityValue}
          adjustAdjustmentQuantity={adjustAdjustmentQuantity}
          adjustmentReasonOptions={adjustmentReasonOptions}
          adjustmentReasonOptionsByMode={ADJUSTMENT_REASON_OPTIONS}
          customAdjustmentReason={CUSTOM_ADJUSTMENT_REASON}
          adjustmentHasCustomReason={adjustmentHasCustomReason}
          adjustmentSummaryLabel={adjustmentSummaryLabel}
          onAdjustmentSubmit={handleAdjustmentSubmit}
          formatCurrency={formatCurrency}
          saving={saving}
          loading={loading}
        /> : null}

        {activeModule === "payments" && (permissions.canViewFinance ? <WaterPayments
          view={paymentsView} onViewChange={(view) => navigate(view === "all" ? "/payments" : `/payments?view=${view}`)}
          loading={loading && !allDashboard} collections={allCollections} lines={allSales} orders={allOrders}
          credits={allDashboard?.credits || null} canRecordSales={permissions.canRecordSales}
          canReconcilePayments={permissions.canReconcilePayments === true}
          openReceipt={openReceipt}
          onMovePayment={(paymentId) => { setError(""); setReallocationPaymentId(paymentId); }}
          saving={saving} formatCurrency={formatCurrency} formatDate={formatDate} />
          : <InlineNotice tone="info" title="Payments" message="Payments are available to Water owners and admins. Record payments from Orders." />)}

        {activeModule === "reports" && (permissions.canViewFinance ? <WaterReports
          reportKey={new URLSearchParams(search).get("report") || "sales"}
          onReportChange={(key) => navigate(key === "sales" ? "/reports" : `/reports?report=${key}`)}
          formatCurrency={formatCurrency} formatDate={formatDate} />
          : <InlineNotice tone="info" title="Reports" message="Reports are available to Water owners and admins." />)}

        {activeModule === "activity" && (permissions.canViewFinance ? <WaterActivity
          type={new URLSearchParams(search).get("type") || "all"}
          onTypeChange={(type) => navigate(type === "all" ? "/activity" : `/activity?type=${type}`)}
          formatDateTime={formatDateTime} />
          : <InlineNotice tone="info" title="Activity" message="The Water activity log is available to owners and admins." />)}

        {activeModule === "settings" && (permissions.canManagePricing ? <WaterSettings settings={waterSettings}
          saving={saving} loading={loading && !allDashboard}
          onSave={(values) => handleAction("update_water_settings", values, "Water settings saved. They apply to new orders from now on.")} />
          : <InlineNotice tone="info" title="Settings" message="Water settings are managed by owners and admins." />)}

        {activeModule === "customers" && <WaterCustomers customers={customers} error={customerError}
          formatCurrency={formatCurrency}
          loading={customersLoading}
          onRetry={loadCustomers} canCreate={permissions.canRecordSales} onCreate={saveWaterCustomer}
          saving={creatingCustomer} createError={customerCreateError} />}

        {["orders", "stock"].includes(activeModule) && <WaterLedgersSection
          module={activeModule}
          canRecordSales={permissions.canRecordSales === true}
          loading={loading}
          saving={saving}
          filteredOrders={filteredOrders}
          orders={allOrders}
          getOrderStatusLabel={getOrderStatusLabel}
          orderQuery={orderQuery}
          setOrderQuery={setOrderQuery}
          orderStatusFilter={orderStatusFilter}
          setOrderStatusFilter={setOrderStatusFilter}
          orderStatusOptions={ORDER_LIST_FILTER_OPTIONS}
          activeOrderId={activeOrderId}
          openOrderEditor={openOrderEditor}
          formatDate={formatDate}
          formatCurrency={formatCurrency}
          normalizeSalePaymentStatus={normalizeSalePaymentStatus}
          getSalePaymentStatusLabel={getSalePaymentStatusLabel}
          stockTimeline={stockTimeline}
          canViewCost={permissions.canViewCost}
          netMovement={netMovement}
          activeLedgerItem={activeLedgerItem}
          openStockEntryEditor={openStockEntryEditor}
          expenses={trackedExpenses}
          stockScopeLabel={stockScopeLabel}
          isAllTimeStockView={isAllTimeStockView}
          openExpenseEditor={openExpenseEditor}
        />}

        <WaterLedgerEditorModal
          activeLedgerItem={activeLedgerItem}
          activeLedgerRecord={activeLedgerRecord}
          ledgerForm={ledgerForm}
          setLedgerForm={setLedgerForm}
          ledgerError={ledgerError}
          orderedVendorOptions={orderedVendorOptions}
          selectedLedgerVendor={selectedLedgerVendor}
          ledgerSelectedVendorName={ledgerSelectedVendorName}
          ledgerRestockQuantity={ledgerRestockQuantity}
          ledgerRestockUnitCost={ledgerRestockUnitCost}
          ledgerRestockCost={ledgerRestockCost}
          canViewCost={permissions.canViewCost}
          ledgerAdjustmentReasonOptions={ledgerAdjustmentReasonOptions}
          ledgerAdjustmentHasCustomReason={ledgerAdjustmentHasCustomReason}
          ledgerAdjustmentQuantity={ledgerAdjustmentQuantity}
          ledgerAdjustmentSummaryLabel={ledgerAdjustmentSummaryLabel}
          resolvedLedgerExpenseCategory={resolvedLedgerExpenseCategory}
          ledgerExpenseSummaryAmount={ledgerExpenseSummaryAmount}
          customAdjustmentReason={CUSTOM_ADJUSTMENT_REASON}
          customExpenseCategory={CUSTOM_EXPENSE_CATEGORY}
          expenseCategoryOptions={EXPENSE_CATEGORY_OPTIONS}
          adjustmentReasonOptionsByMode={ADJUSTMENT_REASON_OPTIONS}
          formatDateTime={formatDateTime}
          formatCurrency={formatCurrency}
          closeLedgerEditor={closeLedgerEditor}
          handleLedgerSubmit={handleLedgerSubmit}
          handleStockEntryUndo={handleStockEntryUndo}
          handleExpenseDelete={handleExpenseDelete}
          saving={saving}
          loading={loading}
        />

        {collectionSale && collectionTask.mode && permissions.canRecordSales ? <WaterCollectionModal key={`${collectionSale.id}-${collectionTask.mode}`}
          sale={collectionSale} mode={collectionTask.mode}
          payment={orderCollections.find((row) => Number(row.id) === collectionTask.paymentId && Number(row.saleId) === Number(collectionSale.id)) || null}
          onClose={() => setCollectionSaleId(null)} saving={saving} error={error} formatCurrency={formatCurrency}
          onCorrect={async (payload) => {
            if (await handleAction("correct_collection", payload, "Payment corrected. The original receipt is kept.", collectionTarget)) setCollectionSaleId(null);
          }}
          onReconcileLegacy={async (payload) => {
            if (await handleAction("reconcile_legacy_payment", payload, "Payment verified.", collectionTarget)) setCollectionSaleId(null);
          }}
          onApplyCredit={async (payload) => {
            if (await handleAction("apply_customer_credit", payload, "Customer credit used.", collectionTarget)) setCollectionSaleId(null);
          }} /> : null}

        {receiptOrder && permissions.canRecordSales ? <WaterReceiptModal key={receiptOrder.orderId}
          title={`Record payment · Order #${receiptOrder.orderId}`}
          customerId={Number(receiptOrder.customerId) || null}
          lines={receiptLines}
          initialLineIds={receiptLines.filter((line) => Number(line.orderId ?? line.id) === receiptOrder.orderId).map((line) => line.id)}
          onClose={() => setReceiptOrderId(null)} saving={saving} error={error}
          formatCurrency={formatCurrency} formatDate={formatDate}
          onSubmit={async (payload) => {
            if (await handleAction("record_collection", payload, "Water payment recorded.",
              { productKey: receiptOrder.lines[0]?.productKey || product.key })) setReceiptOrderId(null);
          }} /> : null}

        {reallocation && permissions.canReconcilePayments ? <WaterReceiptModal key={`move-${reallocation.paymentId}`}
          title={`Move payment ${reallocation.reference}`}
          customerId={reallocation.customerId} lines={reallocation.lines} initialLineIds={[]} reallocation={reallocation}
          onClose={() => setReallocationPaymentId(null)} saving={saving} error={error}
          formatCurrency={formatCurrency} formatDate={formatDate}
          onSubmit={async (payload) => {
            if (await handleAction("reallocate_payment", payload, "Water payment moved. The receipt is unchanged.",
              { productKey: reallocation.lines[0]?.productKey || product.key })) setReallocationPaymentId(null);
          }} /> : null}

        <WaterOrderEditorModal
          activeOrderId={activeOrderId}
          activeOrder={activeOrder}
          orderForm={orderForm}
          setOrderForm={setOrderForm}
          orderPreview={orderPreview}
          orderError={orderError}
          orderPriceChanged={orderPriceChanged}
          canManageWaterPricing={permissions.canOverridePrice}
          customerPickerProps={orderCustomerPickerProps}
          closeOrderEditor={closeOrderEditor}
          handleOrderSubmit={handleOrderSubmit}
          handleOrderDelete={handleOrderDelete}
          orderPayments={activeOrder ? orderCollections.filter((row) => Number(row.saleId) === Number(activeOrder.id)) : []}
          onRecordPayment={openReceiptForLine}
          onUseCredit={(line) => openCollection(line, "credit")}
          onVerifyLegacy={(line) => openCollection(line, "legacy")}
          onCorrectPayment={(payment) => activeOrder && openCollection(activeOrder, "correct", payment)}
          onMovePayment={openReallocation}
          canReconcilePayments={permissions.canReconcilePayments === true}
          normalizeChannel={normalizeChannel}
          normalizeSalePaymentStatus={normalizeSalePaymentStatus}
          getSalePaymentStatusLabel={getSalePaymentStatusLabel}
          salePaymentOptions={SALE_PAYMENT_OPTIONS}
          orderStatusOptions={ORDER_STATUS_FILTER_OPTIONS}
          formatDateTime={formatDateTime}
          formatDate={formatDate}
          formatCurrency={formatCurrency}
          saving={saving || creatingCustomer}
          loading={loading}
        />
      </div>
    </main>
    </div>
  );
}

export default function AdminWater({ onAccessDenied }) {
  const [productKey, setProductKey] = useState(DEFAULT_WATER_PRODUCT_KEY);
  // Remount drafts and request state so another product can never inherit costs,
  // edited records or an in-flight response from the previous selection.
  return (
    <WaterProductWorkspace
      key={productKey}
      product={getWaterProduct(productKey)}
      onProductChange={setProductKey}
      onAccessDenied={onAccessDenied}
    />
  );
}
