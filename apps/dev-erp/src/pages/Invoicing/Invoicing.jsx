import { isInvoiceOverdue } from "../../../shared/invoiceOverdue.js";
import { useConfirm } from "../../hooks/useConfirm";
import { describeBulkFailures, runBulkAction } from "../../utils/bulkAction";
import { useInitialPageLoading } from "../../hooks/useInitialPageLoading";
import { useTransientToast } from "../../hooks/useTransientToast";
import ClientSelect from "../../components/ClientSelect";
import PaystackLinks from "../../components/PaystackLinks";
import InvoiceCreditNotes from "../../components/InvoiceCreditNotes";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  FINANCE_STATUS_LABELS,
  calculateBalanceDueMajor,
  calculateFinanceStatusFromMajor,
} from "@faako/finance";
import {
  FiArchive,
  FiCreditCard,
  FiDownload,
  FiEdit3,
  FiMail,
  FiMoreVertical,
  FiPlus,
  FiSlash,
  FiTrash2,
} from "react-icons/fi";
import { AnimatedLoadingState, DateField, ERPPrimaryAction, ERPSecondaryAction, SelectField } from "@faako/ui";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../api/client";
import { readStoredSessionUser } from "../../utils/authSession";
import {
  DISPLAY_CURRENCY_CODE,
  convertAmountToDisplayGhs,
  formatAmountAsGhs,
  formatGhsAmount,
} from "../../utils/displayCurrency";
import { buildInvoiceNotes } from "../../utils/invoiceNotes";
import { applyInvoiceDefaults, buildInvoiceDefaults, loadInvoiceProfile } from "../../utils/invoiceDefaults";
import { calculateInvoiceTotals, downloadInvoicePdf } from "../../utils/invoicePdf";

const INVOICE_STATUS_OPTIONS = [
  { value: "DRAFT", label: "Draft" },
  { value: "QUOTATION", label: "Quotation" },
  { value: "SENT", label: "Sent" },
  { value: "ACCEPTED", label: "Accepted" },
  { value: "DECLINED", label: "Declined" },
  { value: "PAID", label: "Paid" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "VOID", label: "Void" },
];

const FILTER_STATUS_OPTIONS = [{ value: "all", label: "All" }, ...INVOICE_STATUS_OPTIONS];
const FORM_STATUS_OPTIONS = INVOICE_STATUS_OPTIONS.filter(
  (option) => !["PAID", "VOID"].includes(option.value)
);

const STATUS_TONE = {
  DRAFT: "info",
  QUOTATION: "warning",
  SENT: "warning",
  ACCEPTED: "success",
  DECLINED: "danger",
  PAID: "success",
  OVERDUE: "danger",
  VOID: "danger",
};

const PAYMENT_STATUS_TONE = {
  unpaid: "warning",
  part_paid: "info",
  paid: "success",
  overpaid: "warning",
};

const PAYMENT_METHOD_OPTIONS = [
  { value: "MOBILE_MONEY", label: "Mobile Money" },
  { value: "BANK_TRANSFER", label: "Bank transfer" },
  { value: "CASH", label: "Cash" },
  { value: "CARD_GATEWAY", label: "Card / gateway" },
  { value: "OTHER", label: "Other" },
];

const PAYMENT_VERIFICATION_LABELS = {
  PENDING_VERIFICATION: "Pending verification",
  VERIFIED: "Posted",
  REJECTED: "Rejected",
  REVERSED: "Reversed",
};

const CURRENCY_OPTIONS = ["CAD", "GHS"];
const DEFAULT_QUANTITY_UNIT = "unit";
const QUANTITY_UNITS = ["unit", "hours", "days", "weeks", "months", "sessions", "units", "projects"];
const UNIT_MARKER = "[unit:";
const UNIT_SINGULAR_OVERRIDES = {
  hours: "hour",
  days: "day",
  weeks: "week",
  months: "month",
  sessions: "session",
  projects: "project",
  units: "unit",
};

const normalizeQuantityUnit = (value) => {
  const normalized = String(value || DEFAULT_QUANTITY_UNIT).trim();
  return normalized || DEFAULT_QUANTITY_UNIT;
};

const formatQuantityUnit = (quantity, unit) => {
  const normalizedUnit = normalizeQuantityUnit(unit);
  const normalizedQuantity = Number(quantity);
  if (!Number.isFinite(normalizedQuantity) || normalizedQuantity !== 1) {
    return normalizedUnit;
  }

  const unitOverride = UNIT_SINGULAR_OVERRIDES[normalizedUnit.toLowerCase()];
  if (unitOverride) return unitOverride;
  if (normalizedUnit.endsWith("s")) {
    return normalizedUnit.slice(0, -1);
  }
  return normalizedUnit;
};

const formatDate = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const formatAmount = (amount, currency) => formatAmountAsGhs(amount, currency);

const toDateInput = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
};

const buildTodayDate = () => new Date().toISOString().slice(0, 10);

const buildFutureDate = (offsetDays = 14) => {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

const createLineItemId = () =>
  `invoice-line-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const MONTHLY_CHARGE_MARKER = "↳ ";

const parseLineItemDescription = (rawDescription = "") => {
  const raw = String(rawDescription || "");
  const isMonthlyCharge = raw.startsWith(MONTHLY_CHARGE_MARKER);
  const withoutMarker = isMonthlyCharge
    ? raw.slice(MONTHLY_CHARGE_MARKER.length).trimStart()
    : raw;

  const unitMatch = withoutMarker.match(/\s*\[unit:\s*([^\]]+)\]\s*$/);
  if (!unitMatch) {
    return {
      isMonthlyCharge,
      description: withoutMarker.trim(),
      unit: DEFAULT_QUANTITY_UNIT,
    };
  }

  return {
    isMonthlyCharge,
    description: withoutMarker.slice(0, unitMatch.index).trim(),
    unit: String(unitMatch[1] || "").trim() || DEFAULT_QUANTITY_UNIT,
  };
};

const serializeLineItemDescription = (lineItem) => {
  const rawDescription = String(lineItem?.description || "").trim();
  const unit = normalizeQuantityUnit(lineItem?.unit);
  const prefix = lineItem?.parentLineId ? `${MONTHLY_CHARGE_MARKER}` : "";
  const unitSuffix =
    unit && unit !== DEFAULT_QUANTITY_UNIT ? `${UNIT_MARKER} ${unit}]` : "";
  return `${prefix}${rawDescription}${unitSuffix}`.trim();
};

const buildFormLineItems = (lineItems = []) => {
  let parentId = null;
  return lineItems.map((lineItem) => {
    const lineId = createLineItemId();
    const parsedLineItem = parseLineItemDescription(lineItem?.description || "");
    const isMonthlyCharge = parsedLineItem.isMonthlyCharge;
    const description = parsedLineItem.description;
    const unit = normalizeQuantityUnit(parsedLineItem.unit);
    const nextLineItem = {
      id: lineId,
      description,
      unit,
      quantity: String(lineItem?.quantity ?? "1"),
      rate: String(lineItem?.unitPrice ?? "0"),
      parentLineId: null,
    };

    if (isMonthlyCharge && parentId) {
      nextLineItem.parentLineId = parentId;
    }
    if (!isMonthlyCharge) {
      parentId = lineId;
    }

    return nextLineItem;
  });
};

const buildInvoiceLineViewItems = (lineItems = []) =>
  (lineItems || []).map((lineItem, index) => {
    const parsedLineItem = parseLineItemDescription(lineItem?.description || "");
    const isMonthlyCharge = parsedLineItem.isMonthlyCharge;
    const description = parsedLineItem.description;
    const quantity = Number(lineItem?.quantity || 0);
    const rate = Number(lineItem?.unitPrice ?? lineItem?.rate ?? 0);
    return {
      id: lineItem?.id ?? `line-${index + 1}`,
      description,
      unit: normalizeQuantityUnit(parsedLineItem.unit),
      isMonthlyCharge,
      quantity,
      rate,
      amount: quantity * rate,
    };
  });

const createLineItem = ({ parentLineId = null, quantity = "1", rate = "" } = {}) => ({
  id: createLineItemId(),
  description: "",
  unit: DEFAULT_QUANTITY_UNIT,
  quantity,
  rate,
  parentLineId: parentLineId || null,
});

const buildInvoiceForm = ({ organizationId = "", invoice = null } = {}) => ({
  organizationId,
  invoiceNumber: invoice?.invoiceNumber || "",
  status: invoice?.status || "DRAFT",
  currency: invoice?.currency || "CAD",
  issueDate: invoice?.issueDate ? toDateInput(invoice.issueDate) : buildTodayDate(),
  dueDate: invoice?.dueDate ? toDateInput(invoice.dueDate) : buildFutureDate(14),
  clientId: invoice?.clientId ? String(invoice.clientId) : "",
  clientName: invoice?.clientName || "",
  clientEmail: invoice?.clientEmail || "",
  clientAddress: invoice?.clientAddress || "",
  notes: typeof invoice?.notes === "string" && invoice.notes.trim() ? invoice.notes : buildInvoiceNotes(),
  taxRate: invoice?.taxRate !== undefined ? String(invoice.taxRate) : "0",
  discount: invoice?.discount !== undefined ? String(invoice.discount) : "0",
  lineItems:
    Array.isArray(invoice?.lineItems) && invoice.lineItems.length
      ? buildFormLineItems(invoice.lineItems)
      : [createLineItem()],
});

const getInvoicePaymentSummary = (invoice = {}) => {
  const total = Number(invoice?.total || 0) - Number(invoice?.creditedAmount || 0);
  const paidAmount = Number(invoice?.paidAmount || 0);
  return {
    paidAmount,
    creditedAmount: Number(invoice?.creditedAmount || 0),
    balanceDue:
      invoice?.balanceDue !== undefined
        ? Number(invoice.balanceDue)
        : calculateBalanceDueMajor({ total, paid: paidAmount }),
    paymentStatus:
      invoice?.paymentStatus || calculateFinanceStatusFromMajor({ total, paid: paidAmount }),
  };
};

const buildPaymentForm = (invoice = null) => {
  const payment = getInvoicePaymentSummary(invoice || {});
  const amount = payment.balanceDue > 0 ? payment.balanceDue.toFixed(2) : "";
  return {
    amount,
    paidAt: buildTodayDate(),
    method: "MOBILE_MONEY",
    provider: "",
    externalReference: "",
    evidenceUrl: "",
    note: "",
    idempotencyKey: globalThis.crypto?.randomUUID?.() || `payment-${Date.now()}-${Math.random()}`,
  };
};

const LINK_RESENDABLE_STATUSES = new Set(["SENT", "ACCEPTED", "OVERDUE"]);

const canRecordInvoicePayment = (invoice = {}) => {
  const payment = getInvoicePaymentSummary(invoice);
  return (
    payment.balanceDue > 0 &&
    !["PAID", "VOID", "DECLINED", "QUOTATION"].includes(invoice?.status)
  );
};

const Invoicing = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const confirm = useConfirm();
  const requestedInvoiceId = searchParams.get("invoiceId");
  const storedUser = useMemo(() => readStoredSessionUser(), []);
  const isAdmin = storedUser?.role?.name === "Admin";
  const userOrgId = storedUser?.organizationId ? String(storedUser.organizationId) : "";

  const [organizations, setOrganizations] = useState([]);
  const [organizationError, setOrganizationError] = useState("");
  const [selectedOrganizationId, setSelectedOrganizationId] = useState(
    isAdmin ? "all" : userOrgId || ""
  );
  const [statusFilter, setStatusFilter] = useState("all");

  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const initialPageLoading = useInitialPageLoading(loading);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [paymentFeedback, setPaymentFeedback] = useState({ tone: "", message: "" });
  useTransientToast({
    id: "invoicing-action",
    feedback: notice,
    setFeedback: setNotice,
  });
  useTransientToast({
    id: "invoicing-payment-action",
    feedback: paymentFeedback,
    setFeedback: setPaymentFeedback,
    consumeTones: ["success", "error"],
  });

  const [showForm, setShowForm] = useState(false);
  const [editingInvoiceId, setEditingInvoiceId] = useState(null);
  const [formState, setFormState] = useState(() =>
    buildInvoiceForm({ organizationId: userOrgId || "" })
  );
  const defaultsRequest = useRef(0);
  const appliedDefaults = useRef(buildInvoiceDefaults(null));
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [isPdfDownloading, setIsPdfDownloading] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [isSendingInvoice, setIsSendingInvoice] = useState(false);
  const [isSendingQuotation, setIsSendingQuotation] = useState(false);
  const [quoteAction, setQuoteAction] = useState(null);
  const [paymentInvoice, setPaymentInvoice] = useState(null);
  const [paymentForm, setPaymentForm] = useState(() => buildPaymentForm());
  const [paymentError, setPaymentError] = useState("");
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [paymentHistoryLoading, setPaymentHistoryLoading] = useState(false);
  const [paymentActionReason, setPaymentActionReason] = useState("");
  const [paymentAction, setPaymentAction] = useState(null);
  const [openActionId, setOpenActionId] = useState(null);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState(() => new Set());
  const [isBulkActionRunning, setIsBulkActionRunning] = useState(false);

  const loadOrganizations = useCallback(async () => {
    if (!isAdmin) return;

    setOrganizationError("");
    try {
      const payload = await apiGet("/api/organizations", {
        fallbackMessage: "Unable to load organizations",
      });

      setOrganizations(Array.isArray(payload) ? payload : []);
    } catch (loadError) {
      setOrganizationError(loadError.message || "Unable to load organizations");
    }
  }, [isAdmin]);

  const loadInvoices = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");

      try {
        const query = new URLSearchParams();
        if (statusFilter !== "all") {
          query.set("status", statusFilter);
        }
        if (selectedOrganizationId) {
          if (isAdmin && selectedOrganizationId === "all") {
            query.set("organizationId", "all");
          } else if (selectedOrganizationId !== "all") {
            query.set("organizationId", selectedOrganizationId);
          }
        }

        const payload = await apiGet(`/api/invoices?${query.toString()}`, {
          fallbackMessage: "Unable to load invoices",
        });

        setInvoices(Array.isArray(payload?.invoices) ? payload.invoices : []);
      } catch (loadError) {
        setError(loadError.message || "Unable to load invoices");
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [isAdmin, selectedOrganizationId, statusFilter]
  );

  useEffect(() => {
    loadOrganizations();
  }, [loadOrganizations]);

  useEffect(() => {
    loadInvoices();
  }, [loadInvoices]);

  useEffect(() => {
    if (!requestedInvoiceId || loading) return;
    const invoice = invoices.find(row => String(row.id) === requestedInvoiceId);
    if (invoice) {
      setSelectedInvoice(invoice);
      setPaymentHistory([]);
      setPaymentActionReason("");
      setSearchParams(current => {
        const next = new URLSearchParams(current);
        next.delete("invoiceId");
        return next;
      }, { replace: true });
    }
  }, [invoices, loading, requestedInvoiceId, setSearchParams]);

  useEffect(() => {
    setOpenActionId(null);
    setSelectedInvoiceIds((current) => {
      const visibleIds = new Set(invoices.map((invoice) => String(invoice.id)));
      const next = new Set([...current].filter((id) => visibleIds.has(String(id))));
      return next.size === current.size ? current : next;
    });
  }, [invoices]);

  useEffect(() => {
    if (!showForm && !selectedInvoice && !paymentInvoice) return undefined;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [paymentInvoice, showForm, selectedInvoice]);

  const invoiceTotals = useMemo(
    () =>
      calculateInvoiceTotals({
        lineItems: formState.lineItems,
        taxRate: formState.taxRate,
        discount: formState.discount,
      }),
    [formState.lineItems, formState.taxRate, formState.discount]
  );

  const selectedInvoiceLineItems = useMemo(
    () => buildInvoiceLineViewItems(selectedInvoice?.lineItems || []),
    [selectedInvoice]
  );
  const selectedInvoiceTotals = useMemo(
    () =>
      calculateInvoiceTotals({
        lineItems: selectedInvoiceLineItems.map((lineItem) => ({
          description: lineItem.description,
          quantity: lineItem.quantity,
          rate: lineItem.rate,
        })),
        taxRate: selectedInvoice?.taxRate || 0,
        discount: selectedInvoice?.discount || 0,
      }),
    [selectedInvoice, selectedInvoiceLineItems]
  );
  const selectedMonthlyChargeTotal = useMemo(
    () =>
      selectedInvoiceLineItems.reduce(
        (acc, lineItem) => (lineItem.isMonthlyCharge ? acc + lineItem.amount : acc),
        0
      ),
    [selectedInvoiceLineItems]
  );
  const selectedRegularSubtotal = useMemo(
    () =>
      Math.max((selectedInvoiceTotals.subtotal ?? 0) - (selectedMonthlyChargeTotal || 0), 0),
    [selectedInvoiceTotals.subtotal, selectedMonthlyChargeTotal]
  );
  const selectedInvoicePayment = useMemo(
    () => getInvoicePaymentSummary(selectedInvoice || {}),
    [selectedInvoice]
  );
  const paymentInvoiceSummary = useMemo(
    () => getInvoicePaymentSummary(paymentInvoice || {}),
    [paymentInvoice]
  );

  const formItemTotals = useMemo(() => {
    let regularSubtotal = 0;
    let monthlyChargeSubtotal = 0;

    formState.lineItems.forEach((lineItem) => {
      const quantity = Number(lineItem.quantity || 0);
      const rate = Number(lineItem.rate || 0);
      const amount = Number.isFinite(quantity) && Number.isFinite(rate) ? quantity * rate : 0;
      if (lineItem.parentLineId) {
        monthlyChargeSubtotal += amount;
      } else {
        regularSubtotal += amount;
      }
    });

    return {
      regularSubtotal,
      monthlyChargeSubtotal,
    };
  }, [formState.lineItems]);

  const summary = useMemo(() => {
    const base = {
      openCount: 0,
      overdueCount: 0,
      paidCount: 0,
      openTotalGhs: 0,
      paidTotalGhs: 0,
    };

    invoices.forEach((invoice) => {
      const payment = getInvoicePaymentSummary(invoice);
      const displayPaidAmount = convertAmountToDisplayGhs(payment.paidAmount, invoice.currency);
      const displayBalanceDue = convertAmountToDisplayGhs(payment.balanceDue, invoice.currency);

      if (isInvoiceOverdue({ status: invoice.status, dueDate: invoice.dueDate, balanceDue: payment.balanceDue })) {
        base.overdueCount += 1;
      }
      if (invoice.status === "PAID") {
        base.paidCount += 1;
        base.paidTotalGhs += displayPaidAmount;
      } else if (invoice.status !== "VOID") {
        base.openCount += 1;
        base.openTotalGhs += displayBalanceDue;
      }
    });

    return base;
  }, [invoices]);

  const invoiceRowColumnClass = isAdmin ? "is-10" : "is-9";
  const selectedInvoiceCount = selectedInvoiceIds.size;
  const selectedDraftCount = invoices.filter(
    (invoice) => invoice.status === "DRAFT" && selectedInvoiceIds.has(String(invoice.id))
  ).length;
  const allVisibleInvoicesSelected =
    isAdmin &&
    invoices.length > 0 &&
    invoices.every((invoice) => selectedInvoiceIds.has(String(invoice.id)));

  // The form opens with the built-in values, then takes the organisation's own.
  const applyOrganizationDefaults = async (organizationId) => {
    const request = ++defaultsRequest.current;
    try {
      const next = buildInvoiceDefaults(await loadInvoiceProfile(organizationId));
      if (request !== defaultsRequest.current) return;
      const previous = appliedDefaults.current;
      appliedDefaults.current = next;
      setFormState((form) => applyInvoiceDefaults(form, previous, next));
    } catch (loadError) {
      if (request === defaultsRequest.current) setFormError(loadError.message);
    }
  };

  const openCreateModal = () => {
    appliedDefaults.current = buildInvoiceDefaults(null);
    const defaultOrgId =
      selectedOrganizationId && selectedOrganizationId !== "all"
        ? selectedOrganizationId
        : userOrgId || "";
    setFormState(buildInvoiceForm({ organizationId: defaultOrgId }));
    setEditingInvoiceId(null);
    setFormError("");
    setShowForm(true);
    void applyOrganizationDefaults(defaultOrgId);
  };

  const openEditModal = (invoice) => {
    defaultsRequest.current += 1;
    const invoiceOrganizationId = invoice.organization?.id ? String(invoice.organization.id) : userOrgId || "";
    setFormState(buildInvoiceForm({ organizationId: invoiceOrganizationId, invoice }));
    setEditingInvoiceId(invoice.id);
    setFormError("");
    setShowForm(true);
  };

  const closeFormModal = () => {
    defaultsRequest.current += 1;
    setShowForm(false);
    setEditingInvoiceId(null);
    setFormError("");
  };

  const openInvoiceModal = (invoice) => {
    setSelectedInvoice(invoice);
    setPaymentHistory([]);
    setPaymentActionReason("");
    setError("");
  };

  const closeInvoiceModal = () => {
    if (paymentAction || quoteAction || isSendingInvoice || isSendingQuotation || isPdfDownloading) return;
    setSelectedInvoice(null);
  };

  const openEditFromInvoiceModal = () => {
    if (!selectedInvoice || !isAdmin) return;
    const invoiceToEdit = selectedInvoice;
    setSelectedInvoice(null);
    openEditModal(invoiceToEdit);
  };

  const openPaymentModal = (invoice) => {
    if (!invoice || !isAdmin || !canRecordInvoicePayment(invoice)) return;
    setPaymentInvoice(invoice);
    setPaymentForm(buildPaymentForm(invoice));
    setPaymentError("");
    setSelectedInvoice(null);
  };

  const closePaymentModal = () => {
    if (isRecordingPayment) return;
    setPaymentInvoice(null);
    setPaymentForm(buildPaymentForm());
    setPaymentError("");
  };

  const updateFormField = (field, value) => {
    setFormState((prev) => ({ ...prev, [field]: value }));
  };

  const updatePaymentField = (field, value) => {
    setPaymentForm((prev) => ({ ...prev, [field]: value }));
  };

  useEffect(() => {
    if (!selectedInvoice?.id || !isAdmin) return undefined;
    let cancelled = false;
    setPaymentHistoryLoading(true);
    apiGet(`/api/invoices/${selectedInvoice.id}/payments`, { fallbackMessage: "Unable to load payment history" })
      .then((payload) => {
        if (!cancelled) setPaymentHistory(Array.isArray(payload?.payments) ? payload.payments : []);
      })
      .catch((historyError) => {
        if (!cancelled) setError(historyError.message || "Unable to load payment history.");
      })
      .finally(() => {
        if (!cancelled) setPaymentHistoryLoading(false);
      });
    return () => { cancelled = true; };
  }, [isAdmin, selectedInvoice?.id]);

  const updateLineItem = (lineId, field, value) => {
    setFormState((prev) => ({
      ...prev,
      lineItems: prev.lineItems.map((lineItem) =>
        lineItem.id === lineId ? { ...lineItem, [field]: value } : lineItem
      ),
    }));
  };

  const addLineItem = () => {
    setFormState((prev) => ({
      ...prev,
      lineItems: [...prev.lineItems, createLineItem()],
    }));
  };

  const addMonthlyChargeLine = (parentLineId) => {
    setFormState((prev) => {
      const parentIndex = prev.lineItems.findIndex((lineItem) => lineItem.id === parentLineId);
      if (parentIndex === -1) return prev;

      const lastChildIndex = prev.lineItems.reduce((current, lineItem, index) => {
        if (lineItem.parentLineId === parentLineId) return index;
        return current;
      }, parentIndex);

      const nextLineItems = [...prev.lineItems];
      nextLineItems.splice(lastChildIndex + 1, 0, createLineItem({ parentLineId, rate: "" }));
      return {
        ...prev,
        lineItems: nextLineItems,
      };
    });
  };

  const removeLineItem = (lineId) => {
    setFormState((prev) => {
      if (prev.lineItems.length <= 1) return prev;

      const targetLine = prev.lineItems.find((lineItem) => lineItem.id === lineId);
      if (!targetLine) return prev;

      const idsToRemove =
        targetLine.parentLineId === null
          ? [
              targetLine.id,
              ...prev.lineItems
                .filter((lineItem) => lineItem.parentLineId === targetLine.id)
                .map((lineItem) => lineItem.id),
            ]
          : [targetLine.id];

      const nextLineItems = prev.lineItems.filter(
        (lineItem) => !idsToRemove.includes(lineItem.id)
      );
      if (!nextLineItems.length) {
        return {
          ...prev,
          lineItems: [createLineItem()],
        };
      }

      return {
        ...prev,
        lineItems: nextLineItems,
      };
    });
  };

  const handleSaveInvoice = async (event) => {
    event.preventDefault();
    setFormError("");

    const clientName = formState.clientName.trim();
    if (!clientName) {
      setFormError("Client name is required.");
      return;
    }

    if (!formState.issueDate) {
      setFormError("Issue date is required.");
      return;
    }

    if (!formState.lineItems.length) {
      setFormError("Add at least one line item.");
      return;
    }

    const missingDescription = formState.lineItems.some(
      (lineItem) => !String(lineItem.description || "").trim()
    );
    if (missingDescription) {
      setFormError("Each line item needs a description.");
      return;
    }

    if (!invoiceTotals.items.length) {
      setFormError("Add at least one valid line item.");
      return;
    }
    const payload = {
      invoiceNumber: formState.invoiceNumber.trim() || undefined,
      status: ["PAID", "VOID"].includes(formState.status) ? undefined : formState.status,
      currency: formState.currency,
      issueDate: formState.issueDate,
      dueDate: formState.dueDate || null,
      clientId: formState.clientId ? Number(formState.clientId) : null,
      clientName,
      clientEmail: formState.clientEmail.trim() || null,
      clientAddress: formState.clientAddress.trim() || null,
      notes: formState.notes.trim() || null,
      taxRate: Number(formState.taxRate || 0),
      discount: Number(formState.discount || 0),
      lineItems: formState.lineItems.map((lineItem) => ({
        description: serializeLineItemDescription(lineItem),
        quantity: Number(lineItem.quantity || 0),
        unitPrice: Number(lineItem.rate || 0),
        parentLineId: lineItem.parentLineId || null,
      })),
      organizationId:
        isAdmin && formState.organizationId ? Number(formState.organizationId) : undefined,
    };

    setIsSaving(true);
    try {
      const endpoint = editingInvoiceId
        ? `/api/invoices/${editingInvoiceId}`
        : "/api/invoices";
      const method = editingInvoiceId ? "PATCH" : "POST";

      method === "PATCH"
        ? await apiPatch(endpoint, payload, { fallbackMessage: "Unable to save invoice" })
        : await apiPost(endpoint, payload, { fallbackMessage: "Unable to save invoice" });

      closeFormModal();
      await loadInvoices({ silent: true });
      setNotice(editingInvoiceId ? "Invoice updated." : "Invoice created.");
    } catch (saveError) {
      setFormError(saveError.message || "Unable to save invoice");
    } finally {
      setIsSaving(false);
    }
  };

  const handleVoidInvoice = async (invoice) => {
    const { paidAmount } = getInvoicePaymentSummary(invoice);
    const confirmed = await confirm({
      title: `Void ${invoice.invoiceNumber}?`,
      message: paidAmount > 0
        ? `The client will no longer be asked to pay it. ${formatAmount(paidAmount, invoice.currency)} has already been received, and voiding does not refund it.`
        : "The client will no longer be asked to pay it.",
      confirmLabel: "Void invoice",
    });
    if (confirmed) await handleStatusChange(invoice, "VOID");
  };

  const handleStatusChange = async (invoice, nextStatus) => {
    try {
      setError("");
      const payload = await apiPatch(`/api/invoices/${invoice.id}`, { status: nextStatus }, {
        fallbackMessage: "Unable to update invoice status",
      });
      const nextInvoice = payload?.id ? payload : { ...invoice, status: nextStatus };

      setInvoices((prev) =>
        prev.map((existingInvoice) =>
          existingInvoice.id === nextInvoice.id ? nextInvoice : existingInvoice
        )
      );
      setSelectedInvoice((prev) => (prev?.id === nextInvoice.id ? nextInvoice : prev));
      await loadInvoices({ silent: true });
      setNotice(`Invoice ${invoice.invoiceNumber} marked ${nextStatus.toLowerCase()}.`);
    } catch (statusError) {
      setError(statusError.message || "Unable to update invoice status");
    }
  };

  const toggleInvoiceSelection = (invoiceId) => {
    setSelectedInvoiceIds((current) => {
      const next = new Set(current);
      const key = String(invoiceId);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleAllVisibleInvoices = () => {
    setSelectedInvoiceIds((current) => {
      if (allVisibleInvoicesSelected) return new Set();
      const next = new Set(current);
      invoices.forEach((invoice) => next.add(String(invoice.id)));
      return next;
    });
  };

  const removeInvoicesFromLedger = (ids) => {
    const idSet = new Set(ids.map(String));
    setInvoices((prev) => prev.filter((invoice) => !idSet.has(String(invoice.id))));
    setSelectedInvoiceIds((current) => {
      const next = new Set(current);
      idSet.forEach((id) => next.delete(id));
      return next;
    });
    setSelectedInvoice((prev) => (prev && idSet.has(String(prev.id)) ? null : prev));
  };

  const handleArchiveInvoice = async (invoice, { confirmAction = true } = {}) => {
    if (!invoice?.id) return;
    if (
      confirmAction &&
      !(await confirm({
        title: `Archive ${invoice.invoiceNumber}?`,
        message: "It will be hidden from the active ledger.",
        confirmLabel: "Archive invoice",
      }))
    ) {
      return;
    }

    try {
      setError("");
      setOpenActionId(null);
      await apiPost(`/api/invoices/${invoice.id}/archive`, {}, {
        fallbackMessage: "Unable to archive invoice",
      });
      removeInvoicesFromLedger([invoice.id]);
      await loadInvoices({ silent: true });
      setNotice(`Invoice ${invoice.invoiceNumber} archived.`);
    } catch (archiveError) {
      setError(archiveError.message || "Unable to archive invoice.");
    }
  };

  const handleDeleteInvoice = async (invoice, { confirmAction = true } = {}) => {
    if (!invoice?.id) return;
    if (
      confirmAction &&
      !(await confirm({
        title: `Delete draft ${invoice.invoiceNumber}?`,
        message: "This permanently removes the draft and its line items.",
        confirmLabel: "Delete draft",
      }))
    ) {
      return;
    }

    try {
      setError("");
      setOpenActionId(null);
      await apiDelete(`/api/invoices/${invoice.id}`, {
        fallbackMessage: "Unable to delete invoice",
      });
      removeInvoicesFromLedger([invoice.id]);
      await loadInvoices({ silent: true });
      setNotice(`Invoice ${invoice.invoiceNumber} deleted.`);
    } catch (deleteError) {
      setError(deleteError.message || "Unable to delete invoice.");
    }
  };

  const handleBulkArchiveInvoices = async () => {
    const selectedInvoices = invoices.filter((invoice) => selectedInvoiceIds.has(String(invoice.id)));
    if (!selectedInvoices.length) return;
    if (
      !(await confirm({
        title: `Archive ${selectedInvoices.length} invoice${selectedInvoices.length === 1 ? "" : "s"}?`,
        message: "They will be hidden from the active ledger.",
        confirmLabel: "Archive",
      }))
    ) {
      return;
    }

    setIsBulkActionRunning(true);
    setError("");
    try {
      const outcome = await runBulkAction(selectedInvoices, (invoice) =>
        apiPost(`/api/invoices/${invoice.id}/archive`, {}, { fallbackMessage: "Unable to archive invoice" })
      );
      const done = outcome.succeeded.length;
      if (done) removeInvoicesFromLedger(outcome.succeeded.map((invoice) => invoice.id));
      await loadInvoices({ silent: true });
      if (done) setNotice(`${done} invoice${done === 1 ? "" : "s"} archived.`);
      if (outcome.failed.length) setError(describeBulkFailures(outcome, "archived", (invoice) => invoice.invoiceNumber));
    } catch (bulkError) {
      setError(bulkError.message || "Unable to archive selected invoices.");
    } finally {
      setIsBulkActionRunning(false);
    }
  };

  // Only unused drafts can be deleted; issued invoices are archived or voided.
  const handleBulkDeleteInvoices = async () => {
    const selectedInvoices = invoices.filter((invoice) => selectedInvoiceIds.has(String(invoice.id)));
    const drafts = selectedInvoices.filter((invoice) => invoice.status === "DRAFT");
    if (!drafts.length) return;
    const skipped = selectedInvoices.length - drafts.length;
    if (
      !(await confirm({
        title: `Delete ${drafts.length} draft${drafts.length === 1 ? "" : "s"}?`,
        confirmLabel: "Delete",
        message: "This permanently removes the drafts and their line items." +
          (skipped ? ` ${skipped} non-draft invoice${skipped === 1 ? " is" : "s are"} not deleted; archive ${skipped === 1 ? "it" : "them"} instead.` : ""),
      }))
    ) {
      return;
    }

    setIsBulkActionRunning(true);
    setError("");
    try {
      const outcome = await runBulkAction(drafts, (invoice) =>
        apiDelete(`/api/invoices/${invoice.id}`, { fallbackMessage: "Unable to delete invoice" })
      );
      const done = outcome.succeeded.length;
      if (done) removeInvoicesFromLedger(outcome.succeeded.map((invoice) => invoice.id));
      await loadInvoices({ silent: true });
      if (done) setNotice(`${done} draft${done === 1 ? "" : "s"} deleted.`);
      if (outcome.failed.length) setError(describeBulkFailures(outcome, "deleted", (invoice) => invoice.invoiceNumber));
    } finally {
      setIsBulkActionRunning(false);
    }
  };

  const handleRecordPayment = async (event) => {
    event.preventDefault();
    if (!paymentInvoice) return;

    const amount = Number(paymentForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setPaymentError("Enter a payment amount greater than 0.");
      return;
    }
    if (amount > paymentInvoiceSummary.balanceDue + 0.005) {
      setPaymentError(
        `Payment cannot exceed the balance due of ${formatAmount(
          paymentInvoiceSummary.balanceDue,
          paymentInvoice.currency
        )}.`
      );
      return;
    }
    if (!paymentForm.paidAt) {
      setPaymentError("Payment date is required.");
      return;
    }
    if (paymentForm.method === "MOBILE_MONEY" && !paymentForm.provider.trim()) {
      setPaymentError("Select or enter the Mobile Money provider.");
      return;
    }
    if (["MOBILE_MONEY", "BANK_TRANSFER", "CARD_GATEWAY"].includes(paymentForm.method) && !paymentForm.externalReference.trim()) {
      setPaymentError("A transaction reference is required for this payment method.");
      return;
    }

    setIsRecordingPayment(true);
    setPaymentError("");
    setError("");
    try {
      const payload = await apiPost(
        `/api/invoices/${paymentInvoice.id}/payments`,
        {
          amount,
          paidAt: paymentForm.paidAt,
          currency: paymentInvoice.currency,
          method: paymentForm.method,
          provider: paymentForm.provider.trim() || null,
          externalReference: paymentForm.externalReference.trim() || null,
          evidenceUrl: paymentForm.evidenceUrl.trim() || null,
          note: paymentForm.note.trim() || null,
        },
        { headers: { "Idempotency-Key": paymentForm.idempotencyKey }, fallbackMessage: "Unable to record invoice payment" }
      );
      const nextInvoice = payload?.invoice || null;
      if (nextInvoice?.id) {
        setInvoices((prev) =>
          prev.map((invoice) => (invoice.id === nextInvoice.id ? nextInvoice : invoice))
        );
        setSelectedInvoice((current) => current?.id === nextInvoice.id ? nextInvoice : current);
        if (payload?.payment) setPaymentHistory((current) => current.some((entry) => entry.id === payload.payment.id) ? current.map((entry) => entry.id === payload.payment.id ? payload.payment : entry) : [payload.payment, ...current]);
      }
      setPaymentInvoice(null);
      setPaymentForm(buildPaymentForm());
      setPaymentError("");
      await loadInvoices({ silent: true });
      setNotice(payload?.payment?.verificationStatus === "PENDING_VERIFICATION" ? "Existing pending payment recovered. Post it from payment history." : `Payment recorded for invoice ${paymentInvoice.invoiceNumber}.`);
    } catch (paymentSaveError) {
      setPaymentError(paymentSaveError.message || "Unable to record invoice payment.");
    } finally {
      setIsRecordingPayment(false);
    }
  };

  const handlePaymentAction = async (payment, action) => {
    if (!selectedInvoice || !payment?.id || paymentAction) return;
    const needsReason = action === "reject" || action === "reverse";
    if (needsReason && !paymentActionReason.trim()) {
      setError(`Enter a reason before you ${action} this payment.`);
      return;
    }
    setPaymentAction({ id: payment.id, action });
    setError("");
    try {
      const payload = await apiPost(
        `/api/invoices/${selectedInvoice.id}/payments/${payment.id}/${action}`,
        { reason: paymentActionReason.trim() || null },
        { headers: { "Idempotency-Key": globalThis.crypto?.randomUUID?.() || `payment-action-${Date.now()}` }, fallbackMessage: `Unable to ${action} payment` }
      );
      if (payload?.invoice?.id) {
        setSelectedInvoice(payload.invoice);
        setInvoices((current) => current.map((invoice) => invoice.id === payload.invoice.id ? payload.invoice : invoice));
      }
      if (payload?.payment) {
        setPaymentHistory((current) => current.map((entry) => entry.id === payload.payment.id ? payload.payment : entry));
      }
      setPaymentActionReason("");
      setNotice(`Payment ${action === "verify" ? "posted" : action === "reject" ? "rejected" : "reversed"}.`);
    } catch (actionError) {
      setError(actionError.message || `Unable to ${action} payment.`);
    } finally {
      setPaymentAction(null);
    }
  };

  // Drafts are sent; issued invoices get a new link that replaces the old one.
  const handleSendInvoice = async () => {
    if (!selectedInvoice) return;
    const resend = LINK_RESENDABLE_STATUSES.has(selectedInvoice.status);
    if (selectedInvoice.status !== "DRAFT" && !resend) {
      setError("Only draft invoices can be sent.");
      return;
    }
    if (!selectedInvoice.clientEmail) {
      setError("Add a valid client email before sending the invoice.");
      return;
    }

    setIsSendingInvoice(true);
    setError("");
    try {
      const payload = await apiPost(`/api/invoices/${selectedInvoice.id}/${resend ? "resend-link" : "send"}`, undefined, {
        fallbackMessage: resend ? "Unable to resend the invoice link" : "Unable to send invoice",
      });

      const nextInvoice = payload?.id ? payload : { ...selectedInvoice, status: "SENT" };
      const deliveryRecipient = String(
        payload?.deliveryRecipient || nextInvoice?.clientEmail || selectedInvoice.clientEmail || ""
      ).trim();
      const intendedRecipient = String(payload?.intendedRecipient || "").trim();
      const recipientLabel =
        payload?.emailRerouted && intendedRecipient && deliveryRecipient
          ? `${deliveryRecipient} (rerouted from ${intendedRecipient})`
          : deliveryRecipient || selectedInvoice.clientEmail;
      setSelectedInvoice(nextInvoice);
      await loadInvoices({ silent: true });
      setNotice(resend
        ? `New link for ${nextInvoice.invoiceNumber} sent to ${recipientLabel}. The previous link no longer works.`
        : `Invoice ${nextInvoice.invoiceNumber} sent to ${recipientLabel}.`);
    } catch (sendError) {
      setError(sendError.message || "Unable to send invoice");
    } finally {
      setIsSendingInvoice(false);
    }
  };

  const handleSendQuotation = async () => {
    if (!selectedInvoice) return;
    if (!["DRAFT", "SENT"].includes(selectedInvoice.status)) {
      setError("Only draft or sent invoices can be sent as a quotation.");
      return;
    }
    if (!selectedInvoice.clientEmail) {
      setError("Add a valid client email before sending the quotation.");
      return;
    }
    setIsSendingQuotation(true);
    setError("");
    try {
      const payload = await apiPost(`/api/invoices/${selectedInvoice.id}/send-quotation`, undefined, {
        fallbackMessage: "Unable to send quotation",
      });
      const nextInvoice = payload?.id ? payload : { ...selectedInvoice, status: "QUOTATION" };
      setSelectedInvoice(nextInvoice);
      await loadInvoices({ silent: true });
      setNotice(`Quotation ${nextInvoice.invoiceNumber} sent to ${selectedInvoice.clientEmail}.`);
    } catch (sendError) {
      setError(sendError.message || "Unable to send quotation");
    } finally {
      setIsSendingQuotation(false);
    }
  };

  const handleAcceptQuotation = async () => {
    if (!selectedInvoice || quoteAction) return;
    setQuoteAction("accept");
    setError("");
    try {
      const payload = await apiPost(`/api/invoices/${selectedInvoice.id}/accept`, undefined, {
        fallbackMessage: "Unable to accept quotation",
      });
      const nextInvoice = payload?.id ? payload : { ...selectedInvoice, status: "ACCEPTED" };
      setSelectedInvoice(nextInvoice);
      await loadInvoices({ silent: true });
      setNotice(`Quotation ${nextInvoice.invoiceNumber} marked as accepted.`);
    } catch (err) {
      setError(err.message || "Unable to accept quotation");
    } finally {
      setQuoteAction(null);
    }
  };

  const handleDeclineQuotation = async () => {
    if (!selectedInvoice || quoteAction) return;
    const confirmed = await confirm({
      title: `Decline ${selectedInvoice.invoiceNumber}?`,
      message: "This records that the client turned it down.",
      confirmLabel: "Decline",
    });
    if (!confirmed) return;
    setQuoteAction("decline");
    setError("");
    try {
      const payload = await apiPost(`/api/invoices/${selectedInvoice.id}/decline`, undefined, {
        fallbackMessage: "Unable to decline quotation",
      });
      const nextInvoice = payload?.id ? payload : { ...selectedInvoice, status: "DECLINED" };
      setSelectedInvoice(nextInvoice);
      await loadInvoices({ silent: true });
      setNotice(`Quotation ${nextInvoice.invoiceNumber} marked as declined.`);
    } catch (err) {
      setError(err.message || "Unable to decline quotation");
    } finally {
      setQuoteAction(null);
    }
  };

  const handleDownloadPdf = async (invoice) => {
    if (isPdfDownloading) return;
    setIsPdfDownloading(true);
    setError("");

    try {
      await downloadInvoicePdf({
        invoiceNumber: invoice.invoiceNumber,
        issueDate: invoice.issueDate,
        dueDate: invoice.dueDate,
        sender: invoice.sender ?? await loadInvoiceProfile(invoice.organization?.id),
        isQuotation: invoice.status === "QUOTATION",
        clientName: invoice.clientName,
        clientEmail: invoice.clientEmail,
        clientAddress: invoice.clientAddress,
        currency: invoice.currency,
        lineItems: (invoice.lineItems || []).map((lineItem) => ({
          description: lineItem.description,
          quantity: lineItem.quantity,
          rate: lineItem.unitPrice,
          parentLineId: lineItem.parentLineId || null,
        })),
        taxRate: invoice.taxRate,
        discount: invoice.discount,
        paidAmount: invoice.paidAmount,
        notes: invoice.notes || "",
      });
      setNotice(`Invoice ${invoice.invoiceNumber} PDF downloaded.`);
    } catch (downloadError) {
      setError(downloadError.message || "Unable to download invoice PDF.");
    } finally {
      setIsPdfDownloading(false);
    }
  };

  if (initialPageLoading) return <AnimatedLoadingState page embedded variant="dashboard" title="Loading invoices" message="" className="dev-erp-page-skeleton" />;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          
          <h1>Invoices</h1>
          
        </div>
        <div className="header-actions">
          <ERPSecondaryAction
            className="button button-ghost"
            onClick={() => loadInvoices({ silent: true })}
            disabled={loading}
            loading={isRefreshing}
          >
            Refresh
          </ERPSecondaryAction>
          {isAdmin ? (
            <button className="button button-primary" type="button" onClick={openCreateModal}>
              <FiPlus aria-hidden="true" />
              <span>New invoice</span>
            </button>
          ) : null}
        </div>
      </header>

      {organizationError ? <div className="notice">{organizationError}</div> : null}
      {!selectedInvoice && error ? <div className="notice is-error" role="alert">{error}</div> : null}
      {!isAdmin ? (
        <div className="notice">Read-only mode: only admins can create or update invoices.</div>
      ) : null}

      <section className="panel">
        <div className="invoice-grid">
          <SelectField
              fieldClassName="form-field"
              label="Status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              {FILTER_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
          </SelectField>

          {isAdmin ? (
            <SelectField
                fieldClassName="form-field"
                label="Organization"
                value={selectedOrganizationId}
                onChange={(event) => setSelectedOrganizationId(event.target.value)}
              >
                <option value="all">All organizations</option>
                {organizations.map((organization) => (
                  <option key={organization.id} value={String(organization.id)}>
                    {organization.name}
                  </option>
                ))}
            </SelectField>
          ) : null}
        </div>
      </section>

      <div id="invoicing-summary" className="panel-grid">
        <article className="panel kpi-card">
          <span className="kpi-label">Open invoices</span>
          <div className="kpi-value">{summary.openCount}</div>
          <span className="kpi-delta">{formatGhsAmount(summary.openTotalGhs)}</span>
        </article>
        <article className="panel kpi-card">
          <span className="kpi-label">Overdue</span>
          <div className="kpi-value">{summary.overdueCount}</div>
          <span className="kpi-delta is-warning">Needs follow-up</span>
        </article>
        <article className="panel kpi-card">
          <span className="kpi-label">Paid invoices</span>
          <div className="kpi-value">{summary.paidCount}</div>
          <span className="kpi-delta is-positive">{formatGhsAmount(summary.paidTotalGhs)}</span>
        </article>
      </div>

      <section id="invoicing-ledger" className="panel">
        <div className="panel-header">
          <div>
            <h3>Invoice ledger</h3>
            
          </div>
        </div>

        {loading ? (
          <AnimatedLoadingState compact title="Loading invoices" />
        ) : (
          <div className="data-table">
            {isAdmin ? (
              <div className="table-bulk-toolbar" role="region" aria-label="Selected invoice actions">
                <span className="muted">
                  {selectedInvoiceCount
                    ? `${selectedInvoiceCount} selected`
                    : "Select invoices for bulk actions"}
                </span>
                <div className="table-bulk-toolbar__actions">
                  <button
                    className="button button-ghost"
                    type="button"
                    onClick={handleBulkArchiveInvoices}
                    disabled={!selectedInvoiceCount || isBulkActionRunning}
                  >
                    <FiArchive aria-hidden="true" />
                    <span>{isBulkActionRunning ? "Working..." : "Archive"}</span>
                  </button>
                  <button
                    className="button button-ghost"
                    type="button"
                    onClick={handleBulkDeleteInvoices}
                    disabled={!selectedDraftCount || isBulkActionRunning}
                    title={selectedInvoiceCount && !selectedDraftCount ? "Only draft invoices can be deleted. Archive issued invoices instead." : undefined}
                  >
                    <FiTrash2 aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ) : null}
            <div className={`table-row table-head ${invoiceRowColumnClass}`}>
              {isAdmin ? (
                <span className="table-select-cell">
                  <input
                    type="checkbox"
                    aria-label="Select all visible invoices"
                    checked={allVisibleInvoicesSelected}
                    onChange={toggleAllVisibleInvoices}
                  />
                </span>
              ) : null}
              <span>Invoice #</span>
              <span>Client</span>
              <span>Issue</span>
              <span>Due</span>
              <span>Balance</span>
              <span>Total</span>
              <span>Payment Status</span>
              <span>Invoice Status</span>
              <span>Actions</span>
            </div>

            {invoices.length ? (
              invoices.map((invoice) => {
                const payment = getInvoicePaymentSummary(invoice);
                const isSelected = selectedInvoiceIds.has(String(invoice.id));
                return (
                  <div
                    className={`table-row ${invoiceRowColumnClass} invoice-row-clickable${
                      openActionId === invoice.id ? " is-menu-open" : ""
                    }${isSelected ? " is-selected" : ""}`}
                    key={invoice.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openInvoiceModal(invoice)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openInvoiceModal(invoice);
                      }
                    }}
                  >
                    {isAdmin ? (
                      <span className="table-select-cell">
                        <input
                          type="checkbox"
                          aria-label={`Select invoice ${invoice.invoiceNumber}`}
                          checked={isSelected}
                          onClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => event.stopPropagation()}
                          onChange={() => toggleInvoiceSelection(invoice.id)}
                        />
                      </span>
                    ) : null}
                    <span className="table-strong">{invoice.invoiceNumber}</span>
                    <span className="table-strong">{invoice.clientName}</span>
                    <span>{formatDate(invoice.issueDate)}</span>
                    <span>{formatDate(invoice.dueDate)}</span>
                    <span className="muted">{formatAmount(payment.balanceDue, invoice.currency)}</span>
                    <span className="table-strong">{formatAmount(invoice.total, invoice.currency)}</span>
                    <span className={`status-pill is-${PAYMENT_STATUS_TONE[payment.paymentStatus] || "info"}`}>
                      {FINANCE_STATUS_LABELS[payment.paymentStatus] || payment.paymentStatus}
                    </span>
                    <span className={`status-pill is-${STATUS_TONE[invoice.status] || "info"}`}>
                      {invoice.status}
                    </span>
                    <div className="row-actions invoice-ledger-actions">
                      <button
                        className="icon-button"
                        type="button"
                        aria-label={`Actions for invoice ${invoice.invoiceNumber}`}
                        onKeyDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          setOpenActionId((current) => (current === invoice.id ? null : invoice.id));
                        }}
                      >
                        <FiMoreVertical size={16} aria-hidden="true" />
                      </button>
                      {openActionId === invoice.id ? (
                        <div
                          className="row-actions__menu"
                          role="menu"
                          tabIndex={-1}
                          onClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => event.stopPropagation()}
                        >
                          {isAdmin ? (
                            <button type="button" onClick={() => openEditModal(invoice)}>
                              <FiEdit3 aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                          ) : null}
                          {isAdmin && canRecordInvoicePayment(invoice) ? (
                            <button type="button" onClick={() => openPaymentModal(invoice)}>
                              <FiCreditCard aria-hidden="true" />
                              <span>Record payment</span>
                            </button>
                          ) : null}
                          {isAdmin && invoice.status !== "VOID" ? (
                            <button type="button" onClick={() => handleVoidInvoice(invoice)}>
                              <FiSlash aria-hidden="true" />
                              <span>Void</span>
                            </button>
                          ) : null}
                          {isAdmin ? (
                            <button type="button" onClick={() => handleArchiveInvoice(invoice)}>
                              <FiArchive aria-hidden="true" />
                              <span>Archive</span>
                            </button>
                          ) : null}
                          {isAdmin && invoice.status === "DRAFT" ? (
                            <button type="button" onClick={() => handleDeleteInvoice(invoice)}>
                              <FiTrash2 aria-hidden="true" />
                              <span>Delete</span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(invoice)}
                            disabled={isPdfDownloading}
                          >
                            <FiDownload aria-hidden="true" />
                            <span>Download PDF</span>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="muted">No invoices found.</p>
            )}
          </div>
        )}
      </section>

      {selectedInvoice ? (
        <div className="modal-backdrop invoice-preview-backdrop" role="presentation">
          <button
            className="modal-dismiss"
            type="button"
            aria-label="Close invoice details"
            onClick={closeInvoiceModal} disabled={Boolean(paymentAction || quoteAction || isSendingInvoice || isSendingQuotation || isPdfDownloading)}
          />
          <div
            className="modal-card invoice-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="invoice-details-title"
          >
            <div className="invoice-preview-topbar">
              <div>
                <p className="eyebrow">Invoice Preview</p>
                <div className="invoice-preview-topbar__title">
                  <h3 id="invoice-details-title">{selectedInvoice.invoiceNumber || "Draft"}</h3>
                  <span className={`status-pill is-${STATUS_TONE[selectedInvoice.status] || "info"}`}>
                    {selectedInvoice.status}
                  </span>
                </div>
                
              </div>
              <button className="button button-plain" type="button" onClick={closeInvoiceModal} disabled={Boolean(paymentAction || quoteAction || isSendingInvoice || isSendingQuotation || isPdfDownloading)}>
                Close
              </button>
            </div>

            {error ? <div className="notice is-error" role="alert">{error}</div> : null}

            <div className="invoice-preview-hero">
              <div className="invoice-preview-hero__main">
                <span className="invoice-preview-hero__eyebrow">Client</span>
                <strong className="invoice-preview-hero__client">
                  {selectedInvoice.clientName || "No client assigned"}
                </strong>
                <p className="invoice-preview-hero__meta">
                  {selectedInvoice.clientEmail || "No email"} · Due {formatDate(selectedInvoice.dueDate)}
                </p>
              </div>
              <div className="invoice-preview-hero__stats">
                <div className="invoice-preview-stat">
                  <span>Balance due</span>
                  <strong>{formatAmount(selectedInvoicePayment.balanceDue, selectedInvoice.currency)}</strong>
                </div>
                <div className="invoice-preview-stat">
                  <span>Payment received</span>
                  <strong>{formatAmount(selectedInvoicePayment.paidAmount, selectedInvoice.currency)}</strong>
                </div>
                {selectedInvoicePayment.creditedAmount > 0 ? (
                  <div className="invoice-preview-stat">
                    <span>Credited</span>
                    <strong>{formatAmount(selectedInvoicePayment.creditedAmount, selectedInvoice.currency)}</strong>
                  </div>
                ) : null}
                <div className="invoice-preview-stat">
                  <span>Issue date</span>
                  <strong>{formatDate(selectedInvoice.issueDate)}</strong>
                </div>
              </div>
            </div>

            <div className="invoice-preview-layout">
              <div className="invoice-preview-main">
                <section className="invoice-preview-card">
                  <div className="invoice-preview-card__header">
                    <div>
                      <h4>Line items</h4>
                      
                    </div>
                  </div>
                  {selectedInvoiceLineItems.length ? (
                    <div className="invoice-preview-items">
                      {selectedInvoiceLineItems.map((lineItem) => (
                        <div
                          key={lineItem.id}
                          className={`invoice-preview-item${lineItem.isMonthlyCharge ? " is-monthly" : ""}`}
                        >
                          <div className="invoice-preview-item__main">
                            <span className="invoice-preview-item__tag">
                              {lineItem.isMonthlyCharge ? "Monthly charge" : "Primary line"}
                            </span>
                            <strong>{lineItem.description}</strong>
                            <span className="invoice-preview-item__subtle">
                              {lineItem.quantity} {formatQuantityUnit(lineItem.quantity, lineItem.unit)} at{" "}
                              {formatAmount(lineItem.rate, selectedInvoice.currency)}
                            </span>
                          </div>
                          <div className="invoice-preview-item__amount">
                            {formatAmount(lineItem.amount, selectedInvoice.currency)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="muted">No line items on this invoice.</p>
                  )}
                </section>

                {selectedInvoice.notes ? (
                  <section className="invoice-preview-card">
                    <div className="invoice-preview-card__header">
                      <div>
                        <h4>Notes</h4>
                      </div>
                    </div>
                    <p className="invoice-preview-note">{selectedInvoice.notes}</p>
                  </section>
                ) : null}

                {isAdmin ? (
                  <InvoiceCreditNotes
                    key={`credit-${selectedInvoice.id}`}
                    invoice={selectedInvoice}
                    balance={selectedInvoicePayment.balanceDue}
                    onError={(message) => setPaymentFeedback({ tone: "error", message })}
                    onNotice={(message) => setPaymentFeedback({ tone: "success", message })}
                    onIssued={(nextInvoice) => {
                      setInvoices((previous) => previous.map((invoice) => (invoice.id === nextInvoice.id ? nextInvoice : invoice)));
                      setSelectedInvoice((current) => (current?.id === nextInvoice.id ? nextInvoice : current));
                    }}
                  />
                ) : null}

                {isAdmin && selectedInvoice.currency === "GHS" ? (
                  <PaystackLinks
                    key={selectedInvoice.id}
                    invoiceId={selectedInvoice.id}
                    balance={selectedInvoicePayment.balanceDue}
                    canCreate={["SENT", "ACCEPTED", "OVERDUE"].includes(selectedInvoice.status)}
                    onError={(message) => setPaymentFeedback({ tone: "error", message })}
                    onNotice={(message) => setPaymentFeedback({ tone: "success", message })}
                    onSettled={async () => {
                      const id = selectedInvoice.id;
                      const query = new URLSearchParams({ organizationId: String(selectedInvoice.organization?.id || selectedInvoice.organizationId || userOrgId) });
                      const [history, updated] = await Promise.all([
                        apiGet(`/api/invoices/${id}/payments`),
                        apiGet(`/api/invoices?${query.toString()}`),
                      ]);
                      const current = updated?.invoices?.find(item => item.id === id);
                      setSelectedInvoice(previous => previous?.id === id && current ? current : previous);
                      setPaymentHistory(previous => Array.isArray(history?.payments) ? history.payments : previous);
                      await loadInvoices({ silent: true });
                    }}
                  />
                ) : null}

                {isAdmin ? (
                  <section className="invoice-preview-card invoice-payment-history">
                    <div className="invoice-preview-card__header">
                      <div>
                        <h4>Payment history</h4>
                        
                      </div>
                    </div>
                    {paymentHistoryLoading ? <AnimatedLoadingState compact title="Loading payment history" /> : null}
                    {!paymentHistoryLoading && !paymentHistory.length ? <p className="muted">No payment records. Existing received amounts may need reconciliation.</p> : null}
                    {paymentHistory.length ? (
                      <div className="stack">
                        <label className="form-field">
                          <span>Reason for rejection or reversal</span>
                          <input className="input" value={paymentActionReason} onChange={(event) => setPaymentActionReason(event.target.value)} placeholder="Required for reject or reverse actions" />
                        </label>
                        {paymentHistory.map((payment) => (
                          <article className="invoice-payment-history__entry" key={payment.id}>
                            <div>
                              <strong>{formatAmount(payment.amount, payment.currency)}</strong>
                              <p className="muted">{PAYMENT_METHOD_OPTIONS.find((option) => option.value === payment.method)?.label || payment.method} · {payment.provider || "No provider"} · {payment.externalReference || "No reference"}</p>
                              <small>{formatDate(payment.paymentDate)} · {payment.recordedBy?.name || payment.recordedBy?.email || "Recorded user unavailable"}</small>
                            </div>
                            <div className="invoice-payment-history__actions">
                              <span className={`status-pill is-${payment.verificationStatus === "VERIFIED" ? "success" : payment.verificationStatus === "PENDING_VERIFICATION" ? "warning" : "danger"}`}>{PAYMENT_VERIFICATION_LABELS[payment.verificationStatus] || payment.verificationStatus}</span>
                              {payment.verificationStatus === "PENDING_VERIFICATION" ? (
                                <>
                                  <ERPPrimaryAction className="button button-primary" disabled={Boolean(paymentAction)} loading={paymentAction?.id === payment.id && paymentAction.action === "verify"} loadingLabel="Posting" onClick={() => handlePaymentAction(payment, "verify")}>Post payment</ERPPrimaryAction>
                                  <ERPSecondaryAction className="button button-ghost" disabled={Boolean(paymentAction)} loading={paymentAction?.id === payment.id && paymentAction.action === "reject"} loadingLabel="Rejecting" onClick={() => handlePaymentAction(payment, "reject")}>Reject</ERPSecondaryAction>
                                </>
                              ) : null}
                              {payment.verificationStatus === "VERIFIED" && !/^DEV-[a-f0-9]{64}$/i.test(payment.externalReference || "") ? (
                                <ERPSecondaryAction className="button button-ghost" disabled={Boolean(paymentAction)} loading={paymentAction?.id === payment.id && paymentAction.action === "reverse"} loadingLabel="Reversing" onClick={() => handlePaymentAction(payment, "reverse")}>Reverse</ERPSecondaryAction>
                              ) : null}
                            </div>
                          </article>
                        ))}
                      </div>
                    ) : null}
                  </section>
                ) : null}
              </div>

              <aside className="invoice-preview-side">
                <section className="invoice-preview-card">
                  <div className="invoice-preview-card__header">
                    <div>
                      <h4>Details</h4>
                    </div>
                  </div>
                  <div className="invoice-preview-details">
                    <div className="invoice-preview-detail">
                      <span>Invoice #</span>
                      <strong>{selectedInvoice.invoiceNumber || "-"}</strong>
                    </div>
                    <div className="invoice-preview-detail">
                      <span>Issue date</span>
                      <strong>{formatDate(selectedInvoice.issueDate)}</strong>
                    </div>
                    <div className="invoice-preview-detail">
                      <span>Due date</span>
                      <strong>{formatDate(selectedInvoice.dueDate)}</strong>
                    </div>
                    <div className="invoice-preview-detail">
                      <span>Client email</span>
                      <strong>{selectedInvoice.clientEmail || "-"}</strong>
                    </div>
                    <div className="invoice-preview-detail">
                      <span>Display currency</span>
                      <strong>{DISPLAY_CURRENCY_CODE}</strong>
                    </div>
                    <div className="invoice-preview-detail">
                      <span>Organization</span>
                      <strong>{selectedInvoice.organization?.name || "-"}</strong>
                    </div>
                    <div className="invoice-preview-detail">
                      <span>Payment status</span>
                      <strong>
                        {FINANCE_STATUS_LABELS[selectedInvoicePayment.paymentStatus] ||
                          selectedInvoicePayment.paymentStatus}
                      </strong>
                    </div>
                  </div>
                </section>

                <section className="invoice-preview-card invoice-preview-card--totals">
                  <div className="invoice-preview-card__header">
                    <div>
                      <h4>Totals</h4>
                    </div>
                  </div>
                  <div className="invoice-preview-totals">
                    <div className="invoice-preview-totals__row">
                      <span>Monthly charges</span>
                      <strong>{formatAmount(selectedMonthlyChargeTotal, selectedInvoice.currency)}</strong>
                    </div>
                    <div className="invoice-preview-totals__row">
                      <span>Subtotal (excluding monthly charges)</span>
                      <strong>{formatAmount(selectedRegularSubtotal, selectedInvoice.currency)}</strong>
                    </div>
                    <div className="invoice-preview-totals__row">
                      <span>Tax ({Number(selectedInvoiceTotals.taxRate ?? 0).toFixed(2)}%)</span>
                      <strong>
                        {formatAmount(selectedInvoiceTotals.taxAmount ?? 0, selectedInvoice.currency)}
                      </strong>
                    </div>
                    <div className="invoice-preview-totals__row">
                      <span>Discount</span>
                      <strong>
                        -{formatAmount(selectedInvoiceTotals.discount ?? 0, selectedInvoice.currency)}
                      </strong>
                    </div>
                    <div className="invoice-preview-totals__row is-total">
                      <span>Total</span>
                      <strong>{formatAmount(selectedInvoiceTotals.total ?? 0, selectedInvoice.currency)}</strong>
                    </div>
                    <div className="invoice-preview-totals__row">
                      <span>Payment received</span>
                      <strong>{formatAmount(selectedInvoicePayment.paidAmount, selectedInvoice.currency)}</strong>
                    </div>
                    <div className="invoice-preview-totals__row is-total">
                      <span>Balance due</span>
                      <strong>{formatAmount(selectedInvoicePayment.balanceDue, selectedInvoice.currency)}</strong>
                    </div>
                  </div>
                </section>

                <section className="invoice-preview-card invoice-preview-card--actions">
                  <div className="invoice-preview-actions">
	                    {isAdmin ? (
	                      <button
	                        className="button button-plain"
	                        type="button"
	                        onClick={openEditFromInvoiceModal}
	                      >
	                        <FiEdit3 aria-hidden="true" />
	                        <span>Edit invoice</span>
	                      </button>
	                    ) : null}
	                    {isAdmin && canRecordInvoicePayment(selectedInvoice) ? (
	                      <button
	                        className="button button-plain"
	                        type="button"
	                        onClick={() => openPaymentModal(selectedInvoice)}
	                      >
	                        <FiCreditCard aria-hidden="true" />
	                        <span>Record payment</span>
	                      </button>
	                    ) : null}
	                    {isAdmin && selectedInvoice.status !== "VOID" ? (
	                      <button
	                        className="button button-ghost"
	                        type="button"
	                        onClick={() => handleVoidInvoice(selectedInvoice)}
	                      >
	                        <FiSlash aria-hidden="true" />
	                        <span>Void invoice</span>
	                      </button>
	                    ) : null}
	                    {isAdmin && selectedInvoice.status === "DRAFT" ? (
	                      <ERPSecondaryAction className="button button-plain" onClick={handleSendInvoice} disabled={!selectedInvoice.clientEmail || isSendingQuotation} loading={isSendingInvoice} icon={<FiMail aria-hidden="true" />}>Send invoice</ERPSecondaryAction>
                    ) : null}
                    {isAdmin && LINK_RESENDABLE_STATUSES.has(selectedInvoice.status) ? (
                      <ERPSecondaryAction className="button button-plain" onClick={handleSendInvoice} disabled={!selectedInvoice.clientEmail || isSendingQuotation} loading={isSendingInvoice} loadingLabel="Sending" icon={<FiMail aria-hidden="true" />}>Resend link</ERPSecondaryAction>
                    ) : null}
                    {isAdmin && ["DRAFT", "SENT"].includes(selectedInvoice.status) ? (
                      <ERPSecondaryAction className="button button-plain" onClick={handleSendQuotation} disabled={!selectedInvoice.clientEmail || isSendingInvoice} loading={isSendingQuotation} icon={<FiMail aria-hidden="true" />}>Send as quotation</ERPSecondaryAction>
                    ) : null}
                    {isAdmin && ["QUOTATION", "SENT"].includes(selectedInvoice.status) ? (
                      <>
                        <ERPSecondaryAction className="button button-plain" onClick={handleAcceptQuotation} disabled={Boolean(quoteAction)} loading={quoteAction === "accept"} loadingLabel="Accepting">Accept quotation</ERPSecondaryAction>
                        <ERPSecondaryAction className="button button-ghost" onClick={handleDeclineQuotation} disabled={Boolean(quoteAction)} loading={quoteAction === "decline"} loadingLabel="Declining">Decline quotation</ERPSecondaryAction>
                      </>
                    ) : null}
                    <ERPSecondaryAction className="button button-plain" onClick={() => handleDownloadPdf(selectedInvoice)} loading={isPdfDownloading} loadingLabel="Generating PDF" icon={<FiDownload size={16} aria-hidden="true" />}>Download PDF</ERPSecondaryAction>
                  </div>
                  {isAdmin && ["DRAFT", "SENT"].includes(selectedInvoice.status) && !selectedInvoice.clientEmail ? (
                    <p className="muted">Add a client email before sending this invoice.</p>
                  ) : null}
                </section>
              </aside>
            </div>
          </div>
        </div>
	      ) : null}

	      {paymentInvoice ? (
	        <div className="modal-backdrop" role="presentation">
	          <button
	            className="modal-dismiss"
	            type="button"
	            aria-label="Close payment form"
	            onClick={closePaymentModal}
	          />
	          <div
	            className="modal-card invoice-payment-modal"
	            role="dialog"
	            aria-modal="true"
	            aria-labelledby="invoice-payment-title"
	          >
	            <div className="modal-header">
	              <div>
	                <p className="eyebrow">Invoice payment</p>
	                <h3 id="invoice-payment-title">Record payment</h3>
	                <p className="muted">
	                  {paymentInvoice.invoiceNumber} for {paymentInvoice.clientName}
	                </p>
	              </div>
	              <button
	                className="button button-ghost"
	                type="button"
	                onClick={closePaymentModal}
	                disabled={isRecordingPayment}
	              >
	                Close
	              </button>
	            </div>

	            {paymentError ? <div className="notice is-error">{paymentError}</div> : null}

	            <form className="stack" onSubmit={handleRecordPayment}>
	              <div className="invoice-payment-summary">
	                <div>
	                  <span>Total</span>
	                  <strong>{formatAmount(paymentInvoice.total, paymentInvoice.currency)}</strong>
	                </div>
	                <div>
	                  <span>Received</span>
	                  <strong>
	                    {formatAmount(paymentInvoiceSummary.paidAmount, paymentInvoice.currency)}
	                  </strong>
	                </div>
	                <div>
	                  <span>Balance due</span>
	                  <strong>
	                    {formatAmount(paymentInvoiceSummary.balanceDue, paymentInvoice.currency)}
	                  </strong>
	                </div>
	              </div>

	              <div className="invoice-grid">
	                <SelectField
	                  fieldClassName="form-field"
	                  label="Payment method"
	                  value={paymentForm.method}
	                  onChange={(event) => updatePaymentField("method", event.target.value)}
	                  required
	                >
	                  {PAYMENT_METHOD_OPTIONS.map((option) => (
	                    <option key={option.value} value={option.value}>{option.label}</option>
	                  ))}
	                </SelectField>
	                <label className="form-field">
	                  <span>Payment amount</span>
	                  <input
	                    className="input"
	                    type="number"
	                    min="0.01"
	                    step="0.01"
	                    max={paymentInvoiceSummary.balanceDue || undefined}
	                    value={paymentForm.amount}
	                    onChange={(event) => updatePaymentField("amount", event.target.value)}
	                    required
	                  />
	                </label>
	                <DateField
	                  fieldClassName="form-field"
	                  label="Payment date"
	                  value={paymentForm.paidAt}
	                  onChange={(event) => updatePaymentField("paidAt", event.target.value)}
	                  required
	                />
	              </div>

	              <div className="invoice-grid">
	                {paymentForm.method === "MOBILE_MONEY" ? (
	                  <label className="form-field">
	                    <span>Provider / network</span>
	                    <input className="input" value={paymentForm.provider} onChange={(event) => updatePaymentField("provider", event.target.value)} placeholder="MTN, Telecel, AT Money…" required />
	                  </label>
	                ) : null}
	                <label className="form-field">
	                  <span>Transaction reference</span>
	                  <input className="input" value={paymentForm.externalReference} onChange={(event) => updatePaymentField("externalReference", event.target.value)} placeholder={paymentForm.method === "CASH" ? "Optional receipt reference" : "Required provider or bank reference"} required={["MOBILE_MONEY", "BANK_TRANSFER", "CARD_GATEWAY"].includes(paymentForm.method)} />
	                </label>
	              </div>

	              <label className="form-field">
	                <span>Supporting evidence URL</span>
	                <input className="input" type="url" value={paymentForm.evidenceUrl} onChange={(event) => updatePaymentField("evidenceUrl", event.target.value)} placeholder="https://… (optional)" />
	              </label>

	              <label className="form-field">
	                <span>Payment note</span>
	                <textarea
	                  className="input"
	                  value={paymentForm.note}
	                  onChange={(event) => updatePaymentField("note", event.target.value)}
	                  placeholder="Optional internal note"
	                />
	              </label>


<div className="header-actions">
	                <button
	                  className="button button-ghost"
	                  type="button"
	                  onClick={closePaymentModal}
	                  disabled={isRecordingPayment}
	                >
	                  Cancel
	                </button>
	                <ERPPrimaryAction className="button button-primary" type="submit" loading={isRecordingPayment} icon={<FiCreditCard aria-hidden="true" />}>Record payment</ERPPrimaryAction>
	              </div>
	            </form>
	          </div>
	        </div>
	      ) : null}

	      {showForm ? (
	        <div className="modal-backdrop" role="presentation">
	          <button
            className="modal-dismiss"
            type="button"
            aria-label="Close invoice form"
            onClick={closeFormModal}
          />
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="invoice-form-title">
            <div className="modal-header">
              <div>
                <p className="eyebrow">Invoicing</p>
                <h3 id="invoice-form-title">{editingInvoiceId ? "Edit invoice" : "Create invoice"}</h3>
                
              </div>
              <button className="button button-ghost" type="button" onClick={closeFormModal}>
                Close
              </button>
            </div>

            {formError ? <div className="notice is-error">{formError}</div> : null}

            <form className="stack" onSubmit={handleSaveInvoice}>
              <div className="invoice-meta">
                <div className="invoice-grid">
                  {isAdmin ? (
                    <SelectField
                        fieldClassName="form-field"
                        label="Organization"
                        value={formState.organizationId}
                        onChange={(event) => {
                          updateFormField("organizationId", event.target.value);
                          if (!editingInvoiceId) void applyOrganizationDefaults(event.target.value);
                        }}
                        required
                      >
                        <option value="">Select organization</option>
                        {organizations.map((organization) => (
                          <option key={organization.id} value={String(organization.id)}>
                            {organization.name}
                          </option>
                        ))}
                    </SelectField>
                  ) : null}

                  <label className="form-field">
                    <span>Invoice number (optional)</span>
                    <input
                      className="input"
                      type="text"
                      value={formState.invoiceNumber}
                      onChange={(event) => updateFormField("invoiceNumber", event.target.value)}
                      placeholder="Auto-generated if empty"
                    />
                  </label>

                  <SelectField
                      fieldClassName="form-field"
                      label="Status"
                      value={formState.status}
                      onChange={(event) => updateFormField("status", event.target.value)}
                    >
                      {["PAID", "VOID"].includes(formState.status) ? (
                        <option value={formState.status} disabled>
                          {formState.status === "PAID" ? "Paid (from payments)" : "Void (from action)"}
                        </option>
                      ) : null}
                      {FORM_STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                  </SelectField>

                  <SelectField
                      fieldClassName="form-field"
                      label="Currency"
                      value={formState.currency}
                      onChange={(event) => updateFormField("currency", event.target.value)}
                    >
                      {CURRENCY_OPTIONS.map((currency) => (
                        <option key={currency} value={currency}>
                          {currency}
                        </option>
                      ))}
                  </SelectField>

                  <DateField
                      fieldClassName="form-field"
                      label="Issue date"
                      value={formState.issueDate}
                      onChange={(event) => updateFormField("issueDate", event.target.value)}
                      required
                  />

                  <DateField
                      fieldClassName="form-field"
                      label="Due date"
                      value={formState.dueDate}
                      onChange={(event) => updateFormField("dueDate", event.target.value)}
                  />

                  <ClientSelect
                    value={formState.clientId}
                    organizationId={formState.organizationId}
                    onSelect={(client) => {
                      updateFormField("clientId", client ? String(client.id) : "");
                      if (!client) return;
                      updateFormField("clientName", client.name);
                      updateFormField("clientEmail", client.email || "");
                      updateFormField("clientAddress", client.address || "");
                    }}
                  />

                  <label className="form-field">
                    <span>Client name</span>
                    <input
                      className="input"
                      type="text"
                      value={formState.clientName}
                      onChange={(event) => updateFormField("clientName", event.target.value)}
                      required
                    />
                  </label>

                  <label className="form-field">
                    <span>Client email</span>
                    <input
                      className="input"
                      type="email"
                      value={formState.clientEmail}
                      onChange={(event) => updateFormField("clientEmail", event.target.value)}
                    />
                  </label>
                </div>

                <label className="form-field">
                  <span>Client address</span>
                  <textarea
                    className="input"
                    value={formState.clientAddress}
                    onChange={(event) => updateFormField("clientAddress", event.target.value)}
                  />
                </label>
              </div>

              <div className="invoice-line-items">
                <div className="panel-header">
                  <div>
                    <h3>Line items</h3>
                    
                  </div>
                  <button className="button button-ghost" type="button" onClick={addLineItem}>
                    <FiPlus aria-hidden="true" />
                    <span>Add line</span>
                  </button>
                </div>

              {formState.lineItems.map((lineItem) => (
                <div
                  key={lineItem.id}
                  className={`invoice-line-row${lineItem.parentLineId ? " is-indented" : ""}`}
                >
                  <label className={`form-field${lineItem.parentLineId ? " is-indented" : ""}`}>
                    <span>{lineItem.parentLineId ? "Monthly charge" : "Description"}</span>
                    <input
                      className="input"
                      type="text"
                      value={lineItem.description}
                      onChange={(event) => updateLineItem(lineItem.id, "description", event.target.value)}
                    />
                  </label>
                  <label className="form-field">
                    <span>Qty</span>
                    <input
                      className="input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={lineItem.quantity}
                      onChange={(event) => updateLineItem(lineItem.id, "quantity", event.target.value)}
                    />
                  </label>
                  <SelectField
                      fieldClassName="form-field"
                      label="Unit"
                      value={normalizeQuantityUnit(lineItem.unit)}
                      onChange={(event) => updateLineItem(lineItem.id, "unit", event.target.value)}
                    >
                      {QUANTITY_UNITS.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                      {!QUANTITY_UNITS.includes(normalizeQuantityUnit(lineItem.unit)) ? (
                        <option value={normalizeQuantityUnit(lineItem.unit)}>
                          {normalizeQuantityUnit(lineItem.unit)}
                        </option>
                      ) : null}
                  </SelectField>
                  <label className="form-field">
                    <span>Rate</span>
                    <input
                      className="input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={lineItem.rate}
                      onChange={(event) => updateLineItem(lineItem.id, "rate", event.target.value)}
                    />
                  </label>
                  <div className="invoice-line-actions">
                    <button
                      className="button button-ghost"
                      type="button"
                      aria-label="Remove line item"
                      onClick={() => removeLineItem(lineItem.id)}
                      disabled={formState.lineItems.length <= 1}
                    >
                      <FiTrash2 aria-hidden="true" />
                    </button>
                    {lineItem.parentLineId ? null : (
                      <button
                        className="button button-ghost"
                        type="button"
                        onClick={() => addMonthlyChargeLine(lineItem.id)}
                      >
                        <FiPlus aria-hidden="true" />
                        <span>Add monthly charge</span>
                      </button>
                    )}
                  </div>
                  </div>
                ))}
              </div>

              <div className="invoice-grid">
                <label className="form-field">
                  <span>Tax rate (%)</span>
                  <input
                    className="input"
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={formState.taxRate}
                    onChange={(event) => updateFormField("taxRate", event.target.value)}
                  />
                </label>
                <label className="form-field">
                  <span>Discount</span>
                  <input
                    className="input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={formState.discount}
                    onChange={(event) => updateFormField("discount", event.target.value)}
                  />
                </label>
              </div>

              <label className="form-field">
                <span>Notes</span>
                <textarea
                  className="input"
                  value={formState.notes}
                  onChange={(event) => updateFormField("notes", event.target.value)}
                />
              </label>

              <div className="invoice-summary">
                <div className="invoice-summary__row">
                  <span>Monthly charges</span>
                  <span>{formatAmount(formItemTotals.monthlyChargeSubtotal, formState.currency)}</span>
                </div>
              </div>

              <div className="invoice-summary">
                <div className="invoice-summary__row">
                  <span>Subtotal (excluding monthly charges)</span>
                  <span>{formatAmount(formItemTotals.regularSubtotal, formState.currency)}</span>
                </div>
                <div className="invoice-summary__row">
                  <span>Tax ({invoiceTotals.taxRate.toFixed(2)}%)</span>
                  <span>{formatAmount(invoiceTotals.taxAmount, formState.currency)}</span>
                </div>
                <div className="invoice-summary__row">
                  <span>Discount</span>
                  <span>-{formatAmount(invoiceTotals.discount, formState.currency)}</span>
                </div>
                <div className="invoice-summary__row is-total">
                  <span>Total</span>
                  <span>{formatAmount(invoiceTotals.total, formState.currency)}</span>
                </div>
              </div>

              <div className="header-actions">
                <button className="button button-ghost" type="button" onClick={closeFormModal}>
                  Cancel
                </button>
                <ERPPrimaryAction className="button button-primary" type="submit" loading={isSaving}>
                  {editingInvoiceId ? "Save invoice" : "Create invoice"}
                </ERPPrimaryAction>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  );
};

export default Invoicing;

