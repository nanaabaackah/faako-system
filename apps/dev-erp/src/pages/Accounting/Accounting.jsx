import { useConfirm } from "../../hooks/useConfirm";
import { describeBulkFailures, runBulkAction } from "../../utils/bulkAction";
import { useInitialPageLoading } from "../../hooks/useInitialPageLoading";
import { useTransientToast } from "../../hooks/useTransientToast";
import { FINANCE_RANGES, getRangeLabel } from "../Finance/financeRanges";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { DocumentDownload, NoteText, ReceiptItem } from "iconsax-react";
import { FiArchive, FiMoreVertical, FiPlus, FiTrash2 } from "react-icons/fi";
import { AnimatedLoadingState, DateField, ERPPrimaryAction, ERPSecondaryAction, SelectField } from "@faako/ui";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../api/client";
import { readStoredSessionUser } from "../../utils/authSession";
import {
  DISPLAY_CURRENCY_CODE,
  convertAmountToDisplayGhs,
  formatAmountAsGhs,
  formatGhsAmount,
} from "../../utils/displayCurrency";

const STATUS_TONE = {
  PAID: "success",
  PENDING: "warning",
  SCHEDULED: "info",
  OVERDUE: "danger",
};

const TYPE_OPTIONS = [
  { value: "REVENUE", label: "Revenue" },
  { value: "EXPENSE", label: "Expense" },
];

const STATUS_OPTIONS = [
  { value: "PAID", label: "Paid" },
  { value: "PENDING", label: "Pending" },
  { value: "SCHEDULED", label: "Scheduled" },
  { value: "OVERDUE", label: "Overdue" },
];

const CURRENCY_OPTIONS = ["CAD", "GHS"];
const INTERVAL_OPTIONS = [
  { value: "", label: "One-time" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "YEARLY", label: "Yearly" },
];

const SOURCE_LABELS = {
  MANUAL: "Manual",
  FAAKO_SUBSCRIPTION: "Faako subscription",
  INVOICE_PAYMENT: "Invoice payment",
  PAYSTACK_STANDALONE: "Paystack payment",
  PAYSTACK_FEE: "Paystack fee",
  INVOICE_RECEIVABLE: "Invoice receivable",
};

const OPEN_RECEIVABLE_STATUSES = new Set(["PENDING", "SCHEDULED", "OVERDUE"]);

const formatDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const buildTodayDate = () => new Date().toISOString().slice(0, 10);

const resolveEntryDate = (entry) => {
  if (entry.status === "PAID") {
    return entry.paidAt || entry.createdAt;
  }
  return entry.dueAt || entry.createdAt;
};

const VIEWS = {
  overview: { title: "Finance" },
  expenses: { title: "Expenses", type: "EXPENSE" },
  transactions: { title: "Transactions" },
};

/** The ledger, shown as an overview, as expenses only, or in full. */
const Accounting = ({ view = "overview" }) => {
  const { title, type: viewType } = VIEWS[view];
  const confirm = useConfirm();
  const storedUser = useMemo(() => readStoredSessionUser(), []);
  const isAdmin = storedUser?.role?.name === "Admin";
  const userOrgId = storedUser?.organizationId ? String(storedUser.organizationId) : "";
  const [timeRange, setTimeRange] = useState("all");
  const [selectedOrganizationId, setSelectedOrganizationId] = useState(
    isAdmin ? "all" : userOrgId || ""
  );
  const [organizations, setOrganizations] = useState([]);
  const [organizationError, setOrganizationError] = useState("");
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const initialPageLoading = useInitialPageLoading(loading);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [faakoStatus, setFaakoStatus] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState(null);
  const [openActionId, setOpenActionId] = useState(null);
  const [selectedEntryIds, setSelectedEntryIds] = useState(() => new Set());
  const [isBulkEntryActionRunning, setIsBulkEntryActionRunning] = useState(false);
  const [actionNotice, setActionNotice] = useState("");
  const [paymentFeedback, setPaymentFeedback] = useState({ tone: "", message: "" });
  useTransientToast({
    id: "accounting-action",
    feedback: actionNotice,
    setFeedback: setActionNotice,
  });
  useTransientToast({
    id: "accounting-payment-action",
    feedback: paymentFeedback,
    setFeedback: setPaymentFeedback,
    consumeTones: ["success", "error"],
  });
  const [actionLink, setActionLink] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [isInvoicePreparing, setIsInvoicePreparing] = useState(false);
  const [editingRecurrenceChild, setEditingRecurrenceChild] = useState(false);
  const [formState, setFormState] = useState({
    type: "EXPENSE",
    status: "PENDING",
    currency: "CAD",
    amount: "",
    serviceName: "",
    detail: "",
    date: buildTodayDate(),
    recurringInterval: "",
    autopayEnabled: false,
    organizationId: userOrgId || "",
  });

  const resetFormState = useCallback(
    (overrides = {}) => {
      setFormState({
        type: "EXPENSE",
        status: "PENDING",
        currency: "CAD",
        amount: "",
        serviceName: "",
        detail: "",
        date: buildTodayDate(),
        recurringInterval: "",
        autopayEnabled: false,
        organizationId: userOrgId || "",
        ...overrides,
      });
    },
    [userOrgId]
  );

  const openForm = useCallback(() => {
    const defaultOrgId =
      selectedOrganizationId && selectedOrganizationId !== "all"
        ? selectedOrganizationId
        : userOrgId || "";
    resetFormState({ organizationId: defaultOrgId });
    setEditingRecurrenceChild(false);
    setShowForm(true);
  }, [resetFormState, selectedOrganizationId, userOrgId]);

  const closeForm = useCallback(() => {
    setShowForm(false);
    setEditingEntryId(null);
    resetFormState();
  }, [resetFormState]);

  const loadOrganizations = useCallback(async () => {
    if (!isAdmin) return;
    setOrganizationError("");
    try {
      const payload = await apiGet("/api/organizations", {
        fallbackMessage: "Unable to load organizations",
      });
      setOrganizations(Array.isArray(payload) ? payload : []);
    } catch (err) {
      setOrganizationError(err.message || "Unable to load organizations");
    }
  }, [isAdmin]);

  useEffect(() => {
    loadOrganizations();
  }, [loadOrganizations]);

  useEffect(() => {
    if (!showForm) return undefined;

    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      closeForm();
    };

    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [showForm, closeForm]);

  useEffect(() => {
    if (!organizations.length) return;
    const hasSelected =
      selectedOrganizationId !== "all" &&
      organizations.some((org) => String(org.id) === selectedOrganizationId);
    const defaultOrgId =
      userOrgId && organizations.some((org) => String(org.id) === userOrgId)
        ? userOrgId
        : String(organizations[0].id);

    if (selectedOrganizationId && selectedOrganizationId !== "all" && !hasSelected) {
      setSelectedOrganizationId(defaultOrgId);
    }

    if (
      !formState.organizationId ||
      !organizations.some((org) => String(org.id) === formState.organizationId)
    ) {
      setFormState((prev) => ({ ...prev, organizationId: defaultOrgId }));
    }
  }, [organizations, selectedOrganizationId, userOrgId, formState.organizationId]);

  useEffect(() => {
    if (!selectedOrganizationId || selectedOrganizationId === "all") return;
    if (showForm) return;
    if (formState.organizationId !== selectedOrganizationId) {
      setFormState((prev) => ({ ...prev, organizationId: selectedOrganizationId }));
    }
  }, [selectedOrganizationId, formState.organizationId, showForm]);

  const loadEntries = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");
      if (!silent) {
        setActionNotice("");
        setActionLink(null);
      }

      try {
        const query = new URLSearchParams({ range: timeRange });
        if (selectedOrganizationId) {
          if (selectedOrganizationId === "all" && isAdmin) {
            query.set("organizationId", "all");
          } else if (selectedOrganizationId !== "all") {
            query.set("organizationId", selectedOrganizationId);
          }
        }
        const payload = await apiGet(`/api/accounting/entries?${query.toString()}`, {
          fallbackMessage: "Unable to load accounting data",
        });
        setEntries(payload.entries || []);
        setFaakoStatus(payload.faakoStatus || "");
        setOpenActionId(null);
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err.message);
        }
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [selectedOrganizationId, timeRange, isAdmin]
  );

  useEffect(() => {
    loadEntries();
  }, [loadEntries]);

  useEffect(() => {
    setSelectedEntryIds((current) => {
      const visibleIds = new Set(entries.map((entry) => String(entry.id)));
      const next = new Set([...current].filter((id) => visibleIds.has(String(id))));
      return next.size === current.size ? current : next;
    });
  }, [entries]);

  const summary = useMemo(() => {
    const base = {
      paidRevenueGhs: 0,
      paidExpensesGhs: 0,
      pendingPayablesGhs: 0,
      pendingReceivablesGhs: 0,
      counts: {
        paidRevenue: 0,
        paidExpenses: 0,
        pendingPayables: 0,
        pendingReceivables: 0,
      },
    };

    entries.forEach((entry) => {
      const amount = Number(entry.amount || 0);
      if (!Number.isFinite(amount)) return;
      const displayAmount = convertAmountToDisplayGhs(amount, entry.currency);
      if (entry.type === "REVENUE" && entry.status === "PAID") {
        base.paidRevenueGhs += displayAmount;
        base.counts.paidRevenue += 1;
      }
      if (entry.type === "EXPENSE" && entry.status === "PAID") {
        base.paidExpensesGhs += displayAmount;
        base.counts.paidExpenses += 1;
      }
      if (entry.type === "EXPENSE" && entry.status === "PENDING") {
        base.pendingPayablesGhs += displayAmount;
        base.counts.pendingPayables += 1;
      }
      if (entry.type === "REVENUE" && OPEN_RECEIVABLE_STATUSES.has(entry.status)) {
        base.pendingReceivablesGhs += displayAmount;
        base.counts.pendingReceivables += 1;
      }
    });

    return base;
  }, [entries]);

  const netTotals = useMemo(
    () => summary.paidRevenueGhs - summary.paidExpensesGhs,
    [summary]
  );

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError("");

    const amountValue = Number(formState.amount);
    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      setFormError("Amount must be a positive number.");
      return;
    }

    if (!formState.serviceName.trim()) {
      setFormError("Service name is required.");
      return;
    }

    if (isAdmin && organizations.length && !formState.organizationId) {
      setFormError("Select an organization.");
      return;
    }

    setIsSaving(true);
    try {
      const organizationId =
        formState.organizationId || (selectedOrganizationId !== "all" ? selectedOrganizationId : "");
      const payload = {
        type: formState.type,
        status: formState.status,
        currency: formState.currency,
        amount: amountValue,
        serviceName: formState.serviceName.trim(),
        detail: formState.detail.trim() || undefined,
        paidAt: formState.status === "PAID" ? formState.date : undefined,
        dueAt: formState.status !== "PAID" ? formState.date : undefined,
        recurringInterval: editingEntryId ? (formState.recurringInterval || null) : (formState.recurringInterval || undefined),
        ...(editingRecurrenceChild ? {} : { autopayEnabled: formState.type === "EXPENSE" && Boolean(formState.recurringInterval) && formState.autopayEnabled }),
        organizationId: organizationId || undefined,
      };

      const endpoint = editingEntryId
        ? `/api/accounting/entries/${editingEntryId}`
        : "/api/accounting/entries";
      const method = editingEntryId ? "PATCH" : "POST";

      method === "PATCH"
        ? await apiPatch(endpoint, payload, { fallbackMessage: "Unable to save entry" })
        : await apiPost(endpoint, payload, { fallbackMessage: "Unable to save entry" });

      setShowForm(false);
      setEditingEntryId(null);
      setEditingRecurrenceChild(false);
      resetFormState();
      loadEntries({ silent: true });
      setActionNotice(editingEntryId ? "Entry updated." : "Entry created.");
      setActionLink(null);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const sortedEntries = useMemo(() => {
    return entries.filter((entry) => !viewType || entry.type === viewType).sort((a, b) => {
      const aDate = new Date(resolveEntryDate(a));
      const bDate = new Date(resolveEntryDate(b));
      return bDate - aDate;
    });
  }, [entries, viewType]);

  const canBulkManageEntry = (entry) => isAdmin && entry?.source === "MANUAL";

  const getSelectableEntryIds = (rows = []) =>
    rows.filter(canBulkManageEntry).map((entry) => String(entry.id));

  const selectedEntryCount = selectedEntryIds.size;
  const accountingRowColumnClass = isAdmin ? "is-8" : "is-7";

  const areAllEntriesSelected = (rows = []) => {
    const selectableIds = getSelectableEntryIds(rows);
    return selectableIds.length > 0 && selectableIds.every((id) => selectedEntryIds.has(id));
  };

  const toggleEntrySelection = (entryId) => {
    setSelectedEntryIds((current) => {
      const next = new Set(current);
      const key = String(entryId);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleEntriesSelection = (rows = []) => {
    const selectableIds = getSelectableEntryIds(rows);
    setSelectedEntryIds((current) => {
      const allSelected = selectableIds.length > 0 && selectableIds.every((id) => current.has(id));
      const next = new Set(current);
      selectableIds.forEach((id) => {
        if (allSelected) {
          next.delete(id);
        } else {
          next.add(id);
        }
      });
      return next;
    });
  };

  const removeEntriesFromLedger = (ids) => {
    const idSet = new Set(ids.map(String));
    setEntries((current) => current.filter((entry) => !idSet.has(String(entry.id))));
    setSelectedEntryIds((current) => {
      const next = new Set(current);
      idSet.forEach((id) => next.delete(id));
      return next;
    });
  };

  const performEntryAction = async (path) => {
    const payload = await apiPost(path, undefined, {
      fallbackMessage: "Unable to complete action",
    });
    return payload;
  };

  const handleEditEntry = (entry) => {
    setOpenActionId(null);
    setShowForm(true);
    setEditingEntryId(entry.id);
    setEditingRecurrenceChild(entry.recurrenceParentId != null);
    const dateValue = resolveEntryDate(entry);
    resetFormState({
      type: entry.type || "EXPENSE",
      status: entry.status || "PENDING",
      currency: entry.currency || "CAD",
      amount: entry.amount ? String(entry.amount) : "",
      serviceName: entry.serviceName || "",
      detail: entry.detail || "",
      date: dateValue ? String(dateValue).slice(0, 10) : buildTodayDate(),
      recurringInterval: entry.recurringInterval || "",
      autopayEnabled: entry.autopayEnabled || false,
      organizationId: entry.organization?.id ? String(entry.organization.id) : userOrgId || "",
    });
  };

  const handleMarkPaid = async (entry) => {
    try {
      setActionNotice("");
      await performEntryAction(`/api/accounting/entries/${entry.id}/mark-paid`);
      setActionNotice("Marked as paid.");
      setActionLink(null);
      loadEntries({ silent: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setOpenActionId(null);
    }
  };

  const handleArchive = async (entry) => {
    try {
      setActionNotice("");
      await performEntryAction(`/api/accounting/entries/${entry.id}/archive`);
      setActionNotice("Entry archived.");
      setActionLink(null);
      removeEntriesFromLedger([entry.id]);
      loadEntries({ silent: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setOpenActionId(null);
    }
  };

  const handleDeleteEntry = async (entry) => {
    if (!canBulkManageEntry(entry)) return;
    const shouldDelete = await confirm({
      title: `Delete ${entry.serviceName || "this accounting entry"}?`,
      message: "This permanently removes the manual entry.",
      confirmLabel: "Delete entry",
    });
    if (!shouldDelete) return;

    try {
      setActionNotice("");
      await apiDelete(`/api/accounting/entries/${entry.id}`, {
        fallbackMessage: "Unable to delete accounting entry",
      });
      removeEntriesFromLedger([entry.id]);
      setActionNotice("Entry deleted.");
      setActionLink(null);
      loadEntries({ silent: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setOpenActionId(null);
    }
  };

  const handleBulkArchiveEntries = async () => {
    const selectedEntries = sortedEntries.filter((entry) => selectedEntryIds.has(String(entry.id)) && canBulkManageEntry(entry));
    if (!selectedEntries.length) return;
    const shouldArchive = await confirm({
      title: `Archive ${selectedEntries.length} accounting entr${selectedEntries.length === 1 ? "y" : "ies"}?`,
      message: "They will be hidden from the active ledger.",
      confirmLabel: "Archive",
    });
    if (!shouldArchive) return;

    setIsBulkEntryActionRunning(true);
    setError("");
    setActionNotice("");
    try {
      const outcome = await runBulkAction(selectedEntries, (entry) =>
        performEntryAction(`/api/accounting/entries/${entry.id}/archive`)
      );
      const done = outcome.succeeded.length;
      if (done) removeEntriesFromLedger(outcome.succeeded.map((entry) => entry.id));
      setActionLink(null);
      await loadEntries({ silent: true });
      if (done) setActionNotice(`${done} accounting entr${done === 1 ? "y" : "ies"} archived.`);
      if (outcome.failed.length) setError(describeBulkFailures(outcome, "archived", (entry) => entry.serviceName || "Entry"));
    } catch (err) {
      setError(err.message || "Unable to archive selected accounting entries.");
    } finally {
      setIsBulkEntryActionRunning(false);
    }
  };

  const handleBulkDeleteEntries = async () => {
    const selectedEntries = sortedEntries.filter((entry) => selectedEntryIds.has(String(entry.id)) && canBulkManageEntry(entry));
    if (!selectedEntries.length) return;
    const shouldDelete = await confirm({
      title: `Delete ${selectedEntries.length} accounting entr${selectedEntries.length === 1 ? "y" : "ies"}?`,
      message: "This permanently removes unpaid manual entries. Paid and invoiced entries are kept; archive those instead.",
      confirmLabel: "Delete",
    });
    if (!shouldDelete) return;

    setIsBulkEntryActionRunning(true);
    setError("");
    setActionNotice("");
    try {
      const outcome = await runBulkAction(selectedEntries, (entry) =>
        apiDelete(`/api/accounting/entries/${entry.id}`, { fallbackMessage: "Unable to delete accounting entry" })
      );
      const done = outcome.succeeded.length;
      if (done) removeEntriesFromLedger(outcome.succeeded.map((entry) => entry.id));
      setActionLink(null);
      await loadEntries({ silent: true });
      if (done) setActionNotice(`${done} accounting entr${done === 1 ? "y" : "ies"} deleted.`);
      if (outcome.failed.length) setError(describeBulkFailures(outcome, "deleted", (entry) => entry.serviceName || "Entry"));
    } catch (err) {
      setError(err.message || "Unable to delete selected accounting entries.");
    } finally {
      setIsBulkEntryActionRunning(false);
    }
  };

  const handleGenerateInvoice = async (entry) => {
    if (isInvoicePreparing) return;
    try {
      setError("");
      setActionNotice("");
      setActionLink(null);
      setIsInvoicePreparing(true);
      if (entry.type !== "REVENUE") {
        throw new Error("Only revenue entries can create invoice drafts.");
      }
      const payload = await performEntryAction(`/api/accounting/entries/${entry.id}/invoice`);
      const invoiceNumber = payload?.invoiceNumber || payload?.entry?.invoiceNumber;
      if (!invoiceNumber) {
        throw new Error("Unable to prepare invoice number.");
      }
      setActionNotice(
        payload?.created
          ? `Invoice ${invoiceNumber} created in Invoicing.`
          : `Invoice ${invoiceNumber} already exists in Invoicing.`
      );
      setActionLink({ to: "/finance/invoices", label: "Open invoices" });
      loadEntries({ silent: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setOpenActionId(null);
      setIsInvoicePreparing(false);
    }
  };

  const expenseEntriesByStatus = useMemo(() => {
    const base = {
      PAID: [],
      PENDING: [],
      SCHEDULED: [],
      OVERDUE: [],
    };
    sortedEntries.forEach((entry) => {
      if (entry.type !== "EXPENSE") return;
      const bucket = base[entry.status] || [];
      bucket.push(entry);
      base[entry.status] = bucket;
    });
    return base;
  }, [sortedEntries]);

  const renderLedgerTableHead = (rows, label) => (
    <div className={`table-row ${accountingRowColumnClass} table-head`}>
      {isAdmin ? (
        <span className="table-select-cell">
          <input
            type="checkbox"
            aria-label={`Select ${label}`}
            checked={areAllEntriesSelected(rows)}
            disabled={!getSelectableEntryIds(rows).length}
            onChange={() => toggleEntriesSelection(rows)}
          />
        </span>
      ) : null}
      <span>ID</span>
      <span>Service</span>
      <span>Type</span>
      <span>Date</span>
      <span>Amount</span>
      <span>Display currency</span>
      <span>Status</span>
    </div>
  );

  const renderLedgerRow = (entry) => {
    const dateLabel = entry.isOpeningBalance ? "Opening balance" : entry.status === "PAID" ? "Paid date" : "Due date";
    const cadenceLabel = entry.recurringInterval
      ? `Recurring ${entry.recurringInterval.toLowerCase()}`
      : null;
    const autopayLabel = entry.autopayEnabled || entry.recurrenceParentId != null ? "Autopay (assumed)" : null;
    const invoiceLabel = entry.invoiceNumber ? `Invoice ${entry.invoiceNumber}` : null;
    const sourceLabel = SOURCE_LABELS[entry.source] || entry.source?.replace(/_/g, " ") || null;
    const organizationLabel = entry.organization?.name ? `Org: ${entry.organization.name}` : null;
    const canManage = isAdmin && entry.source === "MANUAL";
    const canCreateInvoice = canManage && entry.type === "REVENUE";
    const canOpenActions = canManage || canCreateInvoice;
    const isSelected = selectedEntryIds.has(String(entry.id));
    const openEntryEditor = () => {
      if (!canManage) return;
      handleEditEntry(entry);
    };
    const serviceContent = (
      <>
        <span className="table-strong">{entry.serviceName}</span>
        <span className="muted">
          {[entry.detail, sourceLabel, cadenceLabel, autopayLabel, invoiceLabel].filter(Boolean).join(" • ") || "—"}
        </span>
        {organizationLabel ? <span className="muted">{organizationLabel}</span> : null}
      </>
    );

    return (
      <div
        className={`table-row ${accountingRowColumnClass}${openActionId === entry.id ? " is-menu-open" : ""}${
          isSelected ? " is-selected" : ""
        }`}
        key={entry.id}
      >
        {isAdmin ? (
          <span className="table-select-cell">
            <input
              type="checkbox"
              aria-label={`Select accounting entry ${entry.id}`}
              checked={isSelected}
              disabled={!canManage}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
              onChange={() => toggleEntrySelection(entry.id)}
            />
          </span>
        ) : null}
        <span className="table-strong">{entry.id}</span>
        {canManage ? (
          <button className="accounting-entry-link" type="button" onClick={openEntryEditor}>
            {serviceContent}
          </button>
        ) : (
          <div className="accounting-entry-link is-static">{serviceContent}</div>
        )}
        <span>{entry.type}</span>
        <div>
          <div className="table-strong">{entry.isOpeningBalance ? "Unverified" : formatDate(resolveEntryDate(entry))}</div>
          <span className="muted">{dateLabel}</span>
        </div>
        <span className="table-strong">{formatAmountAsGhs(entry.amount, entry.currency)}</span>
        <span>{DISPLAY_CURRENCY_CODE}</span>
        <div className="row-actions">
          <span className={`status-pill is-${STATUS_TONE[entry.status] || "info"}`}>
            {entry.status}
          </span>
          {canOpenActions ? (
            <button
              className="icon-button"
              type="button"
              aria-label="Row actions"
              onClick={() =>
                setOpenActionId((current) => (current === entry.id ? null : entry.id))
              }
            >
              <FiMoreVertical size={16} aria-hidden="true" />
            </button>
          ) : null}
          {canOpenActions && openActionId === entry.id ? (
            <div className="row-actions__menu" role="menu">
              <button type="button" onClick={() => handleEditEntry(entry)} disabled={!canManage}>
                Edit entry
              </button>
              <button
                type="button"
                onClick={() => handleGenerateInvoice(entry)}
                disabled={!canCreateInvoice || isInvoicePreparing}
              >
                {isInvoicePreparing ? "Preparing invoice..." : "Create invoice draft"}
              </button>
              <button
                type="button"
                onClick={() => handleMarkPaid(entry)}
                disabled={!canManage || entry.status === "PAID"}
              >
                Mark as paid
              </button>
              <button type="button" onClick={() => handleArchive(entry)} disabled={!canManage}>
                Archive
              </button>
              {entry.status !== "PAID" && !entry.paidAt && !entry.invoiceNumber ? (
                <button type="button" onClick={() => handleDeleteEntry(entry)} disabled={!canManage}>
                  Delete
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  if (initialPageLoading) return <AnimatedLoadingState page embedded variant="dashboard" title="Loading accounting" message="" className="dev-erp-page-skeleton" />;

  return (
    <section className="page">
      <header className="page-header">
        <div><h1>{title}</h1></div>
        <div className="header-actions">
          <SelectField ariaLabel="Period" value={timeRange} onChange={(event) => setTimeRange(event.target.value)}>
            {FINANCE_RANGES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </SelectField>
          {organizations.length ? (
            <SelectField
              ariaLabel="Organization"
              value={selectedOrganizationId}
              onChange={(event) => setSelectedOrganizationId(event.target.value)}
            >
              {isAdmin ? <option value="all">All organizations</option> : null}
              {organizations.map((org) => (
                <option key={org.id} value={String(org.id)}>
                  {org.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          <ERPSecondaryAction
            className="button button-ghost"
            onClick={() => loadEntries({ silent: true })}
            loading={isRefreshing}
          >
            Refresh
          </ERPSecondaryAction>
          <button
            className="button button-primary"
            type="button"
            onClick={() => {
              if (showForm) {
                closeForm();
                return;
              }
              openForm();
            }}
          >
            {showForm ? "Close entry" : "Add transaction"}
          </button>
        </div>
      </header>

      {loading ? (
        <AnimatedLoadingState compact className="panel" title="Loading accounting data" />
      ) : null}

      {error ? (
        <div className="notice is-error" role="alert">
          {error}
        </div>
      ) : null}
      {actionLink ? (
        <div className="header-actions">
          <Link className="button button-ghost" to={actionLink.to}>{actionLink.label}</Link>
        </div>
      ) : null}

      {organizationError ? (
        <div className="notice is-error" role="alert">
          {organizationError}
        </div>
      ) : null}

      {faakoStatus && faakoStatus !== "ok" ? (
        <div className="notice" role="status">
          Faako subscription sync status: {faakoStatus.replace(/_/g, " ")}.
        </div>
      ) : null}

      {showForm ? (
        <div className="modal-backdrop" role="presentation">
          <button
            className="modal-dismiss"
            type="button"
            aria-label="Close modal"
            onClick={closeForm}
          />
          <article
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="entry-modal-title"
          >
            <div className="panel-header">
              <div>
                <h3 id="entry-modal-title">{editingEntryId ? "Edit entry" : "Manual entry"}</h3>
                
              </div>
              <button className="button button-ghost" type="button" onClick={closeForm}>
                Close
              </button>
            </div>

            {formError ? (
              <div className="notice is-error" role="alert">
                {formError}
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="stack">
              <div className="page-grid">
                <div className="stack">
                  {organizations.length ? (
                    <SelectField
                        fieldClassName="form-field"
                        label="Organization"
                        value={formState.organizationId}
                        onChange={(event) =>
                          setFormState((prev) => ({ ...prev, organizationId: event.target.value }))
                        }
                      >
                        {organizations.map((org) => (
                          <option key={org.id} value={String(org.id)}>
                            {org.name}
                          </option>
                        ))}
                    </SelectField>
                  ) : null}
                  <SelectField
                      fieldClassName="form-field"
                      label="Type"
                      value={formState.type}
                      onChange={(event) =>
                        setFormState((prev) => ({ ...prev, type: event.target.value }))
                      }
                    >
                      {TYPE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                  </SelectField>
                  <SelectField
                      fieldClassName="form-field"
                      label="Status"
                      value={formState.status}
                      onChange={(event) =>
                        setFormState((prev) => ({ ...prev, status: event.target.value }))
                      }
                    >
                      {STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                  </SelectField>
                  <SelectField
                      fieldClassName="form-field"
                      label="Currency"
                      value={formState.currency}
                      onChange={(event) =>
                        setFormState((prev) => ({ ...prev, currency: event.target.value }))
                      }
                    >
                      {CURRENCY_OPTIONS.map((currency) => (
                        <option key={currency} value={currency}>
                          {currency}
                        </option>
                      ))}
                  </SelectField>
                  <SelectField
                      fieldClassName="form-field"
                      label="Billing cadence"
                      value={formState.recurringInterval}
                      onChange={(event) =>
                        setFormState((prev) => ({ ...prev, recurringInterval: event.target.value }))
                      }
                    >
                      {INTERVAL_OPTIONS.map((option) => (
                        <option key={option.value || "once"} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                  </SelectField>
                  {formState.type === "EXPENSE" && Boolean(formState.recurringInterval) && !editingRecurrenceChild ? (
                    <label className="form-field">
                      <span>Automatic payment recording</span>
                      <span className="muted">
                        <input
                          type="checkbox"
                          checked={formState.autopayEnabled}
                          onChange={(event) => setFormState((prev) => ({ ...prev, autopayEnabled: event.target.checked }))}
                        />{" "}
                        Mark each recurring expense as paid on its billing date
                      </span>
                      <span className="muted">For external autopay subscriptions; payment is assumed, not provider-verified.</span>
                    </label>
                  ) : null}
                </div>
                <div className="stack">
                  <label className="form-field">
                    <span>Amount</span>
                    <input
                      className="input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={formState.amount}
                      onChange={(event) =>
                        setFormState((prev) => ({ ...prev, amount: event.target.value }))
                      }
                      placeholder="0.00"
                    />
                  </label>
                  <label className="form-field">
                    <span>Service name</span>
                    <input
                      className="input"
                      type="text"
                      value={formState.serviceName}
                      onChange={(event) =>
                        setFormState((prev) => ({ ...prev, serviceName: event.target.value }))
                      }
                      placeholder="Consulting retainer"
                    />
                  </label>
                  <DateField
                      fieldClassName="form-field"
                      label={formState.status === "PAID" ? "Paid date" : "Due date"}
                      value={formState.date}
                      onChange={(event) =>
                        setFormState((prev) => ({ ...prev, date: event.target.value }))
                      }
                  />
                </div>
              </div>
              <label className="form-field">
                <span>Details (optional)</span>
                <textarea
                  className="input"
                  value={formState.detail}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, detail: event.target.value }))
                  }
                  placeholder="Add extra context for this transaction"
                />
              </label>
              <div className="header-actions">
                <button className="button button-ghost" type="button" onClick={closeForm}>
                  Cancel
                </button>
                <ERPPrimaryAction className="button button-primary" type="submit" loading={isSaving}>
                  {editingEntryId ? "Save changes" : "Save entry"}
                </ERPPrimaryAction>
              </div>
            </form>
          </article>
        </div>
      ) : null}

      {view === "overview" ? (
        <dl id="accounting-summary" className="finance-summary">
          {[
            { label: "Paid revenue", amount: summary.paidRevenueGhs, note: `${summary.counts.paidRevenue} paid` },
            { label: "Paid expenses", amount: summary.paidExpensesGhs, note: `${summary.counts.paidExpenses} paid` },
            { label: "Net profit", amount: netTotals, note: "After paid expenses" },
            { label: "Open receivables", amount: summary.pendingReceivablesGhs, note: `${summary.counts.pendingReceivables} open` },
            { label: "Pending payables", amount: summary.pendingPayablesGhs, note: `${summary.counts.pendingPayables} pending` },
          ].map(({ label, amount, note }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd><strong>{formatGhsAmount(amount)}</strong><small>{note}</small></dd>
            </div>
          ))}
        </dl>
      ) : null}
      {view !== "overview" ? (
      <article id="accounting-ledger" className="panel">
        <div className="panel-header">
          <div>
            <h3>{viewType ? "All expenses" : "All transactions"}</h3>
            <p className="muted">
              {sortedEntries.length} {sortedEntries.length === 1 ? "entry" : "entries"}
            </p>
          </div>
          <span className="status-pill is-info">{getRangeLabel(timeRange)}</span>
        </div>

        {isAdmin ? (
          <div className="table-bulk-toolbar" role="region" aria-label="Selected accounting actions">
            <span className="muted">
              {selectedEntryCount
                ? `${selectedEntryCount} selected`
                : "Select entries to archive or delete them"}
            </span>
            <div className="table-bulk-toolbar__actions">
              <button
                className="button button-ghost"
                type="button"
                onClick={handleBulkArchiveEntries}
                disabled={!selectedEntryCount || isBulkEntryActionRunning}
              >
                <FiArchive aria-hidden="true" />
                <span>{isBulkEntryActionRunning ? "Working..." : "Archive"}</span>
              </button>
              <button
                className="button button-ghost"
                type="button"
                onClick={handleBulkDeleteEntries}
                disabled={!selectedEntryCount || isBulkEntryActionRunning}
              >
                <FiTrash2 aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        ) : null}

        <div className="data-table">
          {renderLedgerTableHead(sortedEntries, "all financial activity rows")}
          {sortedEntries.map(renderLedgerRow)}
        </div>
        {!sortedEntries.length ? (
          <p className="muted">No financial activity in this range.</p>
        ) : null}
      </article>
      ) : null}
      {view === "overview" ? (
      <div className="stack">
        {[
          { status: "PENDING", label: "Pending payables" },
          { status: "SCHEDULED", label: "Scheduled payments" },
          { status: "OVERDUE", label: "Overdue expenses" },
        ].map((section) => {
          const rows = expenseEntriesByStatus[section.status] || [];
          return (
            <article className="panel" key={section.status}>
              <div className="panel-header">
                <div>
                  <h3>{section.label}</h3>
                  <p className="muted">
                    {rows.length} {rows.length === 1 ? "entry" : "entries"}
                  </p>
                </div>
                <span className={`status-pill is-${STATUS_TONE[section.status] || "info"}`}>
                  {section.status}
                </span>
              </div>

              <div className="data-table">
                {renderLedgerTableHead(rows, `${section.label.toLowerCase()} rows`)}
                {rows.length ? rows.map(renderLedgerRow) : null}
              </div>

              {!rows.length ? (
                <p className="muted">No {section.label.toLowerCase()} in this range.</p>
              ) : null}
            </article>
          );
        })}
      </div>
      ) : null}
    </section>
  );
};

export default Accounting;
