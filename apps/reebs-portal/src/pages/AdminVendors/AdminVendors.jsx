import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatedLoadingState, ERPFormNotice, SelectField } from "@faako/ui";
// Shared admin styles load once from their own chunk (PERF-01), before page rules.
import "../../styles/admin.css";
import "./AdminVendors.css";
import { AppIcon } from "/src/components/Icon/Icon";
import { faPlus, faRotateRight } from "/src/icons/iconSet";
import AdminBreadcrumb from "../../components/AdminBreadcrumb/AdminBreadcrumb";
import AdminPageHeader from "../../components/AdminPageHeader/AdminPageHeader";
import SearchField from "../../components/SearchField/SearchField";
import { reebsApiResponse } from "../../api/client";
import AutoLinkDrawer from "./components/AutoLinkDrawer";
import SupplierDrawer from "./components/SupplierDrawer";
import { MOBILE_VIEW_QUERY, STATUS_OPTIONS, formatLeadTime } from "./suppliersShared";

const getIsMobileView = () =>
  typeof window !== "undefined" && window.matchMedia(MOBILE_VIEW_QUERY).matches;

const toCount = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

// Suppliers (SU-08): under Stock, for Owner and Admin. The list never carries bank or
// Mobile Money details (SU-09); they are in a supplier's own side panel.
export default function AdminVendors() {
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("active");
  const [isMobileView, setIsMobileView] = useState(getIsMobileView);
  // { id: null } adds a new supplier; { id } opens one.
  const [drawer, setDrawer] = useState(null);
  const [autoLinkOpen, setAutoLinkOpen] = useState(false);

  useEffect(() => {
    document.body.classList.add("admin-theme");
    return () => document.body.classList.remove("admin-theme");
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const mediaQuery = window.matchMedia(MOBILE_VIEW_QUERY);
    const handleChange = () => setIsMobileView(mediaQuery.matches);
    handleChange();
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await reebsApiResponse(`/api/vendors?status=${statusFilter}`);
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "Could not load suppliers.");
      setSuppliers(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message || "Could not load suppliers.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadSuppliers();
  }, [loadSuppliers]);

  const visibleSuppliers = useMemo(() => {
    const needle = searchTerm.trim().toLowerCase();
    if (!needle) return suppliers;
    return suppliers.filter((supplier) =>
      [supplier.name, supplier.contactName, supplier.email, supplier.phone, supplier.address]
        .some((field) => String(field || "").toLowerCase().includes(needle))
    );
  }, [searchTerm, suppliers]);

  const summary = useMemo(() => {
    const leadTimes = suppliers
      .map((supplier) => supplier.leadTimeDays)
      .filter((value) => value !== null && value !== undefined && value !== "")
      .map(Number);
    return {
      count: suppliers.length,
      linkedProducts: suppliers.reduce((sum, supplier) => sum + toCount(supplier.products), 0),
      averageLeadTime: leadTimes.length
        ? Math.round(leadTimes.reduce((sum, value) => sum + value, 0) / leadTimes.length)
        : null,
    };
  }, [suppliers]);

  const isArchivedView = statusFilter === "archived";

  // The list reloads after a change, so archive and reactivate move rows between views.
  const handleSaved = () => {
    void loadSuppliers();
  };

  return (
    <div className="admin-page supplier-page">
      <div className="admin-shell supplier-shell">
        <AdminBreadcrumb items={[{ label: "Stock", to: "/admin/inventory" }, { label: "Suppliers" }]} />

        <AdminPageHeader
          title="Suppliers"
          actionsClassName="admin-header-actions supplier-header-actions"
          actions={(
            <>
              <button
                type="button"
                className="admin-secondary supplier-button admin-action--compact"
                title="Refresh suppliers"
                onClick={() => loadSuppliers()}
                disabled={loading}
              >
                <AppIcon icon={faRotateRight} />
                <span className="admin-action-label">Refresh</span>
              </button>
              <button type="button" className="admin-secondary supplier-button" onClick={() => setAutoLinkOpen(true)}>
                Auto-link products
              </button>
              <button type="button" className="admin-primary supplier-button" onClick={() => setDrawer({ id: null })}>
                <AppIcon icon={faPlus} />
                Add supplier
              </button>
            </>
          )}
        />

        <dl className="supplier-summary" aria-label="Supplier summary">
          <div>
            <dt>{isArchivedView ? "Archived suppliers" : "Suppliers"}</dt>
            <dd>{summary.count}</dd>
          </div>
          <div>
            <dt>Linked products</dt>
            <dd>{summary.linkedProducts}</dd>
          </div>
          <div>
            <dt>Average lead time</dt>
            <dd>{summary.averageLeadTime === null ? "Not set" : formatLeadTime(summary.averageLeadTime)}</dd>
          </div>
        </dl>

        <section className="supplier-toolbar" aria-label="Supplier filters">
          <SearchField
            className="supplier-search"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            onClear={() => setSearchTerm("")}
            placeholder="Search name, contact, phone or email"
          />
          <div className="supplier-status-filter">
            <SelectField
              value={statusFilter}
              onChangeValue={(value) => setStatusFilter(String(value))}
              ariaLabel="Show active or archived suppliers"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.key} value={option.key}>{option.label}</option>
              ))}
            </SelectField>
          </div>
        </section>

        {loading ? (
          <AnimatedLoadingState
            compact
            className="admin-module-loading"
            title="Loading suppliers"
            message="Fetching suppliers and their linked products."
            variant="dashboard"
          />
        ) : null}
        {!loading && error ? (
          <ERPFormNotice tone="danger" title="Suppliers unavailable" onDismiss={() => setError("")}>
            {error}
          </ERPFormNotice>
        ) : null}

        {!loading && !error && !visibleSuppliers.length ? (
          <div className="supplier-empty">
            <h3>{isArchivedView ? "No archived suppliers" : "No suppliers"}</h3>
            <p>
              {searchTerm
                ? "Try a different search."
                : isArchivedView
                  ? "Suppliers you archive appear here and can be reactivated."
                  : "Add the first supplier."}
            </p>
          </div>
        ) : null}

        {!loading && !error && visibleSuppliers.length && isMobileView ? (
          <ul className="supplier-mobile-list" aria-label="Suppliers">
            {visibleSuppliers.map((supplier) => (
              <li key={supplier.id}>
                <button
                  type="button"
                  className="supplier-mobile-row"
                  onClick={() => setDrawer({ id: supplier.id })}
                  aria-label={`Open ${supplier.name}`}
                >
                  <span className="supplier-mobile-row-main">
                    <strong>{supplier.name}</strong>
                    <span>{supplier.phone || supplier.email || supplier.contactName || "No contact details"}</span>
                  </span>
                  <span className="supplier-mobile-row-side">
                    <strong>{toCount(supplier.products)} {toCount(supplier.products) === 1 ? "product" : "products"}</strong>
                    <span>{formatLeadTime(supplier.leadTimeDays)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {!loading && !error && visibleSuppliers.length && !isMobileView ? (
          <section className="admin-table supplier-table" aria-label="Supplier list">
            <div className="admin-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th>Phone</th>
                    <th>Email</th>
                    <th>Lead time</th>
                    <th>Products</th>
                    <th>Payment details</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleSuppliers.map((supplier) => (
                    <tr key={supplier.id}>
                      <td>
                        <button
                          type="button"
                          className="supplier-table-open"
                          onClick={() => setDrawer({ id: supplier.id })}
                          aria-label={`Open ${supplier.name}`}
                        >
                          <span>{supplier.name}</span>
                          <small>{supplier.contactName || "No contact person"}</small>
                        </button>
                      </td>
                      <td>{supplier.phone || "-"}</td>
                      <td>{supplier.email || "-"}</td>
                      <td>{formatLeadTime(supplier.leadTimeDays)}</td>
                      <td>{toCount(supplier.products)}</td>
                      <td>{supplier.hasPaymentDetails ? "On file" : "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>

      <SupplierDrawer
        open={Boolean(drawer)}
        supplierId={drawer?.id ?? null}
        onClose={() => setDrawer(null)}
        onSaved={handleSaved}
      />
      <AutoLinkDrawer
        open={autoLinkOpen}
        onClose={() => setAutoLinkOpen(false)}
        onApplied={handleSaved}
      />
    </div>
  );
}
