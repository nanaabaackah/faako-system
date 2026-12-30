import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatedLoadingState, ERPFormNotice } from "@faako/ui";
// Shared admin styles load once from their own chunk (PERF-01), before page rules.
import "../../styles/admin.css";
import "./AdminCustomers.css";
import { AppIcon } from "/src/components/Icon/Icon";
import { faRotateRight, faUserPlus } from "/src/icons/iconSet";
import AdminBreadcrumb from "../../components/AdminBreadcrumb/AdminBreadcrumb";
import AdminPageHeader from "../../components/AdminPageHeader/AdminPageHeader";
import CustomerCreateModal from "./components/CustomerCreateModal";
import CustomerDetailModal from "./components/CustomerDetailModal";
import CustomerResultsSection from "./components/CustomerResultsSection";
import CustomerSummaryPanel from "./components/CustomerSummaryPanel";
import CustomerToolbar from "./components/CustomerToolbar";
import TablePagination from "../../components/TablePagination/TablePagination";
import { useAuth } from "../../components/AuthContext/AuthContext";
import { normalizeAdminRole } from "../../utils/adminAccess";
import { useLocation, useNavigate } from "react-router-dom";
import {
  EMPTY_CUSTOMER_FORM,
  CUSTOMER_SEGMENTS,
  KANBAN_COLUMNS,
  MOBILE_CARD_VIEW_QUERY,
  centsToMoneyAmount,
  getCustomerSegment,
  getDaysSince,
  getIsMobileCardView,
  getLastTouch,
  getQuantile,
  getSegmentLabel,
  readResponseError,
  toCustomerForm,
  toNumber,
} from "./crmShared";

export default function AdminCustomers() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canMutateCustomers = normalizeAdminRole(user?.role) !== "driver";
  const [customers, setCustomers] = useState([]);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerPagination, setCustomerPagination] = useState({
    page: 1,
    pageSize: 25,
    total: 0,
    pageCount: 1,
  });
  const [customerPermissions, setCustomerPermissions] = useState({ canViewFinancials: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("all");
  const [sortKey, setSortKey] = useState("recent");
  const [viewMode, setViewMode] = useState("list");
  const [isMobileCardView, setIsMobileCardView] = useState(getIsMobileCardView);

  const [createOpen, setCreateOpen] = useState(false);
  const [createSaving, setCreateSaving] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createForm, setCreateForm] = useState(EMPTY_CUSTOMER_FORM);

  const [activeCustomer, setActiveCustomer] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailSaving, setDetailSaving] = useState(false);
  const [requestStatusSavingId, setRequestStatusSavingId] = useState(null);
  const [detailError, setDetailError] = useState("");
  const [detailStatus, setDetailStatus] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailForm, setDetailForm] = useState(EMPTY_CUSTOMER_FORM);
  const [removingCustomerId, setRemovingCustomerId] = useState(null);
  const [draggedCustomerId, setDraggedCustomerId] = useState(null);
  const [dragOverSegment, setDragOverSegment] = useState("");
  const [movingCustomerId, setMovingCustomerId] = useState(null);
  const detailRequestRef = useRef(0);

  useEffect(() => {
    document.body.classList.add("admin-theme");
    return () => document.body.classList.remove("admin-theme");
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const mediaQuery = window.matchMedia(MOBILE_CARD_VIEW_QUERY);
    const handleChange = () => setIsMobileCardView(mediaQuery.matches);
    handleChange();
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener("change", handleChange);
      return () => mediaQuery.removeEventListener("change", handleChange);
    }
    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);

  const loadCustomers = useCallback(async ({ page = customerPage, query = searchTerm } = {}) => {
    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({
        format: "page",
        page: String(page),
        pageSize: "25",
      });
      if (query.trim()) params.set("q", query.trim());
      const response = await fetch(`/api/customers?${params.toString()}`);
      if (!response.ok) {
        throw new Error(await readResponseError(response, "Failed to load customers."));
      }
      const payload = await response.json();
      setCustomers(Array.isArray(payload?.items) ? payload.items : []);
      setCustomerPagination(payload?.pagination || { page, pageSize: 25, total: 0, pageCount: 1 });
      setCustomerPermissions(payload?.permissions || { canViewFinancials: false });
      setCustomerPage(Number(payload?.pagination?.page || page));
    } catch (err) {
      console.error("Failed to load customers", err);
      setError(err.message || "Failed to load customers.");
    } finally {
      setLoading(false);
    }
  }, [customerPage, searchTerm]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadCustomers({ page: customerPage, query: searchTerm });
    }, searchTerm ? 250 : 0);
    return () => window.clearTimeout(timeoutId);
  }, [customerPage, loadCustomers, searchTerm]);

  const enrichedCustomers = useMemo(() => {
    const base = customers.map((customer) => {
      const orders = toNumber(customer.orders);
      const bookings = toNumber(customer.bookings);
      const contactRequests = toNumber(customer.contact_requests);
      const openContactRequests = toNumber(customer.open_contact_requests);
      const totalSpent = centsToMoneyAmount(customer.total_spent);
      const totalRented = centsToMoneyAmount(customer.total_rented);
      const ltv = totalSpent + totalRented;
      const activity = orders + bookings + contactRequests;
      const lastTouch = getLastTouch(customer);
      const daysSince = getDaysSince(lastTouch);

      return {
        ...customer,
        orders,
        bookings,
        contactRequests,
        openContactRequests,
        totalSpent,
        totalRented,
        ltv,
        activity,
        lastTouch,
        daysSince,
      };
    });

    const loyalValue = Math.max(3000, getQuantile(base.map((item) => item.ltv).filter(Boolean), 0.75));
    const loyalActivity = Math.max(
      4,
      Math.round(getQuantile(base.map((item) => item.activity).filter(Boolean), 0.7))
    );

    return base.map((record) => ({
      ...record,
      segment: getCustomerSegment(record, { loyalValue, loyalActivity }),
    }));
  }, [customers]);

  const summary = useMemo(() => {
    const totals = enrichedCustomers.reduce(
      (accumulator, customer) => {
        accumulator.value += customer.ltv;
        accumulator.orders += customer.orders;
        accumulator.bookings += customer.bookings;
        accumulator.contactRequests += customer.contactRequests;
        accumulator.openContactRequests += customer.openContactRequests;
        accumulator.connected += customer.activity > 0 ? 1 : 0;
        accumulator.phone += customer.phone ? 1 : 0;
        accumulator.email += customer.email ? 1 : 0;
        accumulator[customer.segment] += 1;
        return accumulator;
      },
      {
        value: 0,
        orders: 0,
        bookings: 0,
        contactRequests: 0,
        openContactRequests: 0,
        connected: 0,
        phone: 0,
        email: 0,
        active: 0,
        loyal: 0,
        risk: 0,
        prospect: 0,
      }
    );

    return {
      ...totals,
      count: customerPagination.total,
      pageCount: enrichedCustomers.length,
      avgValue: enrichedCustomers.length ? totals.value / enrichedCustomers.length : 0,
      contactGaps: enrichedCustomers.filter((customer) => !customer.phone || !customer.email).length,
    };
  }, [customerPagination.total, enrichedCustomers]);

  const visibleCustomers = useMemo(() => {
    const nextCustomers = enrichedCustomers.filter((customer) => {
      if (segmentFilter !== "all" && customer.segment !== segmentFilter) return false;
      return true;
    });

    nextCustomers.sort((left, right) => {
      switch (sortKey) {
        case "name":
          return String(left.name || "").localeCompare(String(right.name || ""), undefined, {
            sensitivity: "base",
          });
        case "value":
          return right.ltv - left.ltv;
        case "activity":
          return right.activity - left.activity || right.ltv - left.ltv;
        case "recent":
        default: {
          const leftDate = left.lastTouch ? new Date(left.lastTouch).getTime() : 0;
          const rightDate = right.lastTouch ? new Date(right.lastTouch).getTime() : 0;
          return rightDate - leftDate || String(left.name || "").localeCompare(String(right.name || ""));
        }
      }
    });

    return nextCustomers;
  }, [enrichedCustomers, segmentFilter, sortKey]);

  const selectedCustomer =
    enrichedCustomers.find((customer) => customer.id === activeCustomer?.id) || activeCustomer;
  const activeViewMode = isMobileCardView ? "card" : viewMode;
  const isCreateDirty = useMemo(
    () => JSON.stringify(createForm) !== JSON.stringify(EMPTY_CUSTOMER_FORM),
    [createForm]
  );
  const isDetailDirty = useMemo(
    () => detailOpen
      && JSON.stringify(detailForm) !== JSON.stringify(toCustomerForm(detail?.customer || selectedCustomer)),
    [detail?.customer, detailForm, detailOpen, selectedCustomer]
  );

  useEffect(() => {
    if (!isCreateDirty && !isDetailDirty) return undefined;
    const warnBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [isCreateDirty, isDetailDirty]);

  const kanbanColumns = useMemo(
    () =>
      KANBAN_COLUMNS.map((column) => {
        const items = visibleCustomers.filter((customer) => customer.segment === column.key);
        const totalValue = items.reduce((sum, customer) => sum + customer.ltv, 0);
        return {
          ...column,
          items,
          totalValue,
        };
      }),
    [visibleCustomers]
  );

  const selectedSegment = selectedCustomer?.segment || "prospect";
  const selectedTotals = {
    orders: toNumber(detail?.totals?.orders ?? selectedCustomer?.orders),
    bookings: toNumber(detail?.totals?.bookings ?? selectedCustomer?.bookings),
    totalSpent: centsToMoneyAmount(detail?.totals?.totalSpent ?? selectedCustomer?.total_spent),
    totalRented: centsToMoneyAmount(detail?.totals?.totalRented ?? selectedCustomer?.total_rented),
  };

  const syncCustomerRow = (updatedCustomer) => {
    setCustomers((current) =>
      current.map((customer) =>
        customer.id === updatedCustomer.id
          ? {
            ...customer,
            ...updatedCustomer,
          }
          : customer
      )
    );
  };

  const moveCustomerToSegment = async (customer, nextSegment) => {
    if (!canMutateCustomers) return;
    const customerId = Number(customer?.id);
    if (!Number.isFinite(customerId) || !CUSTOMER_SEGMENTS.has(nextSegment)) return;
    if (movingCustomerId === customerId || customer.segment === nextSegment) {
      setDraggedCustomerId(null);
      setDragOverSegment("");
      return;
    }

    const previousOverride = customer.segmentOverride ?? null;

    setMovingCustomerId(customerId);
    setError("");
    setDetailError("");
    setDetailStatus("");
    setCustomers((current) =>
      current.map((item) =>
        item.id === customerId
          ? {
            ...item,
            segmentOverride: nextSegment,
          }
          : item
      )
    );

    try {
      const response = await fetch("/api/customers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: customerId,
          segmentOverride: nextSegment,
        }),
      });

      if (!response.ok) {
        throw new Error(await readResponseError(response, "Failed to move customer."));
      }

      const updated = await response.json();
      syncCustomerRow(updated);
      setActiveCustomer((current) => (current ? { ...current, ...updated } : current));
      setDetail((current) =>
        current
          ? {
            ...current,
            customer: {
              ...(current.customer || {}),
              ...updated,
            },
          }
          : current
      );

      if (activeCustomer?.id === customerId) {
        setDetailStatus(`Moved to ${getSegmentLabel(nextSegment)}.`);
      }
    } catch (err) {
      console.error("Failed to move customer", err);
      setCustomers((current) =>
        current.map((item) =>
          item.id === customerId
            ? {
              ...item,
              segmentOverride: previousOverride,
            }
            : item
        )
      );

      if (activeCustomer?.id === customerId) {
        setDetailError(err.message || "Failed to move customer.");
      } else {
        setError(err.message || "Failed to move customer.");
      }
    } finally {
      setMovingCustomerId(null);
      setDraggedCustomerId(null);
      setDragOverSegment("");
    }
  };

  const handleKanbanDragStart = (customer) => (event) => {
    setDraggedCustomerId(customer.id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(customer.id));
  };

  const handleKanbanDragEnd = () => {
    setDraggedCustomerId(null);
    setDragOverSegment("");
  };

  const handleKanbanDragOver = (segment) => (event) => {
    if (!draggedCustomerId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverSegment !== segment) {
      setDragOverSegment(segment);
    }
  };

  const handleKanbanDragLeave = (segment) => (event) => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    if (dragOverSegment === segment) {
      setDragOverSegment("");
    }
  };

  const handleKanbanDrop = (segment) => async (event) => {
    event.preventDefault();
    const droppedId = Number(event.dataTransfer.getData("text/plain") || draggedCustomerId);
    if (!Number.isFinite(droppedId)) {
      setDraggedCustomerId(null);
      setDragOverSegment("");
      return;
    }

    const customer = enrichedCustomers.find((item) => item.id === droppedId);
    if (!customer) {
      setDraggedCustomerId(null);
      setDragOverSegment("");
      return;
    }

    await moveCustomerToSegment(customer, segment);
  };

  const closeCreate = () => {
    if (isCreateDirty && !window.confirm("Discard the unsaved customer details?")) return;
    setCreateOpen(false);
    setCreateError("");
  };

  const openCreate = () => {
    if (!canMutateCustomers) return;
    setCreateError("");
    setCreateForm(EMPTY_CUSTOMER_FORM);
    setCreateOpen(true);
  };

  const handleCreateFormChange = (field, value) => {
    setCreateError("");
    setCreateForm((current) => ({ ...current, [field]: value }));
  };

  const archiveCustomer = async (customer) => {
    if (!canMutateCustomers) return;
    const customerId = Number(customer?.id);
    if (!Number.isFinite(customerId) || removingCustomerId === customerId) return;

    const confirmed = window.confirm(`Archive ${customer?.name || "this customer"}?`);
    if (!confirmed) return;

    setRemovingCustomerId(customerId);
    setError("");
    setDetailError("");
    setDetailStatus("");

    try {
      const response = await fetch("/api/customers", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: customerId }),
      });

      if (!response.ok) {
        throw new Error(await readResponseError(response, "Failed to archive customer."));
      }

      setCustomers((current) => current.filter((item) => item.id !== customerId));

      if (activeCustomer?.id === customerId) {
        closeDetail({ force: true });
      }
    } catch (err) {
      console.error("Failed to archive customer", err);
      if (activeCustomer?.id === customerId) {
        setDetailError(err.message || "Failed to archive customer.");
      } else {
        setError(err.message || "Failed to archive customer.");
      }
    } finally {
      setRemovingCustomerId(null);
    }
  };

  const openDetail = async (customer) => {
    const requestId = detailRequestRef.current + 1;
    detailRequestRef.current = requestId;

    setActiveCustomer(customer);
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError("");
    setDetailStatus("");
    setDetail({
      customer,
      orders: [],
      bookings: [],
      totals: {
        orders: customer.orders || 0,
        bookings: customer.bookings || 0,
        totalSpent: customer.total_spent || 0,
        totalRented: customer.total_rented || 0,
      },
    });
    setDetailForm(toCustomerForm(customer));

    try {
      const response = await fetch(`/api/customers?id=${customer.id}`);
      if (detailRequestRef.current !== requestId) return;
      if (!response.ok) {
        throw new Error(await readResponseError(response, "Failed to load customer."));
      }
      const payload = await response.json();
      if (detailRequestRef.current !== requestId) return;
      setDetail(payload);
      setDetailForm(toCustomerForm(payload?.customer));
    } catch (err) {
      if (detailRequestRef.current !== requestId) return;
      console.error("Failed to load customer detail", err);
      setDetailError(err.message || "Failed to load customer.");
    } finally {
      if (detailRequestRef.current === requestId) {
        setDetailLoading(false);
      }
    }
  };

  const closeDetail = (options = {}) => {
    if (options?.force !== true && isDetailDirty && !window.confirm("Discard the unsaved customer changes?")) return;
    detailRequestRef.current += 1;
    setDetailOpen(false);
    setActiveCustomer(null);
    setDetail(null);
    setDetailError("");
    setDetailStatus("");
    setDetailLoading(false);
    setDetailSaving(false);
    setRequestStatusSavingId(null);
    setDetailForm(EMPTY_CUSTOMER_FORM);
    const params = new URLSearchParams(location.search);
    if (params.has("id")) {
      navigate("/admin/customers", { replace: true });
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const requestedId = Number(params.get("id"));
    if (!Number.isFinite(requestedId) || requestedId <= 0 || !customers.length) return;
    if (activeCustomer?.id === requestedId && detailOpen) return;
    const match = customers.find((customer) => Number(customer?.id) === requestedId);
    if (!match) return;
    void openDetail(match);
  }, [activeCustomer?.id, customers, detailOpen, location.search]);

  const handleDetailFormChange = (field, value) => {
    setDetailError("");
    setDetailStatus("");
    setDetailForm((current) => ({ ...current, [field]: value }));
  };

  const saveCustomer = async (event) => {
    event.preventDefault();
    if (!selectedCustomer?.id) return;

    setDetailSaving(true);
    setDetailError("");
    setDetailStatus("");

    try {
      const response = await fetch("/api/customers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedCustomer.id,
          ...detailForm,
        }),
      });

      if (!response.ok) {
        throw new Error(await readResponseError(response, "Failed to save customer."));
      }

      const updated = await response.json();
      syncCustomerRow(updated);
      setActiveCustomer((current) => (current ? { ...current, ...updated } : current));
      setDetail((current) =>
        current
          ? {
            ...current,
            customer: {
              ...(current.customer || {}),
              ...updated,
            },
          }
          : current
      );
      setDetailStatus("Saved.");
    } catch (err) {
      console.error("Failed to save customer", err);
      setDetailError(err.message || "Failed to save customer.");
    } finally {
      setDetailSaving(false);
    }
  };

  const createCustomer = async (event) => {
    event.preventDefault();
    setCreateSaving(true);
    setCreateError("");

    try {
      const response = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...createForm,
        }),
      });

      if (!response.ok) {
        throw new Error(await readResponseError(response, "Failed to create customer."));
      }

      const created = await response.json();
      if (created?.duplicateMatch?.level === "exact") {
        setCreateError(`${created.name || "This customer"} already exists (${created.reference || "existing record"}).`);
        return;
      }
      setCreateForm(EMPTY_CUSTOMER_FORM);
      setCreateOpen(false);
      setCustomerPage(1);
      await loadCustomers({ page: 1, query: searchTerm });
    } catch (err) {
      console.error("Failed to create customer", err);
      setCreateError(err.message || "Failed to create customer.");
    } finally {
      setCreateSaving(false);
    }
  };

  const updateContactRequestStatus = async (request, status) => {
    const requestId = Number(request?.id);
    if (!Number.isFinite(requestId) || !status || requestStatusSavingId === requestId) return;

    setRequestStatusSavingId(requestId);
    setDetailError("");
    setDetailStatus("");

    try {
      const response = await fetch("/api/contactRequests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: requestId, status }),
      });

      if (!response.ok) {
        throw new Error(await readResponseError(response, "Failed to update contact request."));
      }

      const payload = await response.json();
      const updatedRequest = payload?.request;
      setDetail((current) =>
        current
          ? {
            ...current,
            contactRequests: (current.contactRequests || []).map((item) =>
              item.id === requestId ? { ...item, ...updatedRequest } : item
            ),
          }
          : current
      );
      setDetailStatus("Contact request updated.");
      await loadCustomers({ page: customerPage, query: searchTerm });
    } catch (err) {
      console.error("Failed to update contact request", err);
      setDetailError(err.message || "Failed to update contact request.");
    } finally {
      setRequestStatusSavingId(null);
    }
  };

  return (
    <div className="admin-page crm-page">
      <div className="admin-shell crm-shell">
        <AdminBreadcrumb items={[{ label: "CRM" }]} />

        <AdminPageHeader
          copyClassName="crm-header-copy"
          actionsClassName="admin-header-actions crm-header-actions"
          title="CRM"
          actions={(
            <>
              <button
                type="button"
                className="admin-secondary crm-button admin-action--compact"
                title="Refresh customers"
                onClick={() => loadCustomers({ page: customerPage, query: searchTerm })}
                disabled={loading}
              >
                <AppIcon icon={faRotateRight} />
                <span className="admin-action-label">Refresh</span>
              </button>
              {canMutateCustomers ? (
                <button type="button" className="admin-primary crm-button" onClick={openCreate}>
                  <AppIcon icon={faUserPlus} />
                  Add customer
                </button>
              ) : null}
            </>
          )}
        />

        <CustomerSummaryPanel
          summary={summary}
          canViewFinancials={customerPermissions.canViewFinancials}
          segmentFilter={segmentFilter}
          onSegmentFilterChange={setSegmentFilter}
        />

        <CustomerToolbar
          searchTerm={searchTerm}
          onSearchChange={(event) => {
            setSearchTerm(event.target.value);
            setCustomerPage(1);
          }}
          onSearchClear={() => {
            setSearchTerm("");
            setCustomerPage(1);
          }}
          segmentFilter={segmentFilter}
          onSegmentFilterChange={(event) => setSegmentFilter(event.target.value)}
          sortKey={sortKey}
          onSortKeyChange={(event) => setSortKey(event.target.value)}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          isMobileCardView={isMobileCardView}
        />

        {loading ? (
          <AnimatedLoadingState
            compact
            className="glass-card crm-loading-state admin-module-loading"
            title="Loading customers"
            message="Preparing CRM history and segments."
            variant="dashboard"
          />
        ) : null}
        {!loading && error ? (
          <ERPFormNotice tone="danger" title="Customers unavailable" onDismiss={() => setError("")}>
            {error}
          </ERPFormNotice>
        ) : null}

        {!loading && !error ? (
          <CustomerResultsSection
            activeViewMode={activeViewMode}
            visibleCustomers={visibleCustomers}
            kanbanColumns={kanbanColumns}
            dragOverSegment={dragOverSegment}
            onKanbanDragOver={handleKanbanDragOver}
            onKanbanDragLeave={handleKanbanDragLeave}
            onKanbanDrop={handleKanbanDrop}
            onOpenDetail={openDetail}
            onArchiveCustomer={archiveCustomer}
            removingCustomerId={removingCustomerId}
            draggedCustomerId={draggedCustomerId}
            movingCustomerId={movingCustomerId}
            onKanbanDragStart={handleKanbanDragStart}
            onKanbanDragEnd={handleKanbanDragEnd}
            searchTerm={searchTerm}
            canMutateCustomers={canMutateCustomers}
          />
        ) : null}

        {!loading && !error && customerPagination.total > 0 ? (
          <TablePagination
            total={customerPagination.total}
            pageIndex={Math.max(0, customerPagination.page - 1)}
            pageSize={customerPagination.pageSize}
            pageCount={customerPagination.pageCount}
            onPrevious={() => setCustomerPage((page) => Math.max(1, page - 1))}
            onNext={() => setCustomerPage((page) => Math.min(customerPagination.pageCount, page + 1))}
          />
        ) : null}
      </div>

      <CustomerCreateModal
        isOpen={createOpen}
        createForm={createForm}
        createError={createError}
        onCreateErrorClear={() => setCreateError("")}
        createSaving={createSaving}
        onClose={closeCreate}
        onSubmit={createCustomer}
        onFormChange={handleCreateFormChange}
      />

      <CustomerDetailModal
        isOpen={detailOpen}
        customer={selectedCustomer}
        detailForm={detailForm}
        detail={detail}
        detailLoading={detailLoading}
        detailSaving={detailSaving}
        detailError={detailError}
        detailStatus={detailStatus}
        onDetailErrorClear={() => setDetailError("")}
        onDetailStatusClear={() => setDetailStatus("")}
        selectedSegment={selectedSegment}
        selectedTotals={selectedTotals}
        canViewFinancials={Boolean(detail?.permissions?.canViewFinancials)}
        canMutateCustomers={canMutateCustomers}
        removingCustomerId={removingCustomerId}
        requestStatusSavingId={requestStatusSavingId}
        onClose={closeDetail}
        onSave={saveCustomer}
        onArchive={archiveCustomer}
        onFormChange={handleDetailFormChange}
        onRequestStatusChange={updateContactRequestStatus}
      />
    </div>
  );
}
