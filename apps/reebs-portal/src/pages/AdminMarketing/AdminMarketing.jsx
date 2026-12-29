import React, { useEffect, useMemo, useState } from "react";
import { AnimatedLoadingState, DateField, ERPFormNotice, SelectField } from "@faako/ui";
// Shared admin styles load once from their own chunk (PERF-01), before page rules.
import "../../styles/admin.css";
import "./AdminMarketing.css";
import { AppIcon } from "/src/components/Icon/Icon";
import {
  faPaperPlane,
  faRotateRight,
  faPlus,
} from "/src/icons/iconSet";
import AdminBreadcrumb from "../../components/AdminBreadcrumb/AdminBreadcrumb";
import AdminPageHeader from "../../components/AdminPageHeader/AdminPageHeader";
import TablePagination from "../../components/TablePagination/TablePagination";
import TableSortHeader from "../../components/TableControls/TableSortHeader.jsx";
import useTableView from "../../components/TableControls/useTableView";
import { tableDate } from "../../components/TableControls/tableRows.js";

const TYPE_OPTIONS = [
  { value: "PERCENTAGE", label: "% Off" },
  { value: "FIXED", label: "GHS Off" },
];

const SCOPE_OPTIONS = [
  { value: "both", label: "Retail + Rental" },
  { value: "retail", label: "Retail only" },
  { value: "rental", label: "Rentals only" },
];

const SEGMENT_OPTIONS = [
  { value: "all", label: "All customers" },
  { value: "rental clients", label: "Rental clients" },
  { value: "retail shoppers", label: "Retail shoppers" },
  { value: "top spenders", label: "Top spenders" },
  { value: "new leads", label: "New leads" },
];

const formatDate = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatCurrency = (amount) => {
  const num = Number(amount);
  if (!Number.isFinite(num)) return "GHS 0";
  try {
    return new Intl.NumberFormat("en-GH", {
      style: "currency",
      currency: "GHS",
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(num);
  } catch {
    return `GHS ${num}`;
  }
};

const isExpired = (expiryDate) => {
  if (!expiryDate) return false;
  const date = new Date(expiryDate);
  if (Number.isNaN(date.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date < today;
};

const isExpiringSoon = (expiryDate, days = 14) => {
  if (!expiryDate) return false;
  const date = new Date(expiryDate);
  if (Number.isNaN(date.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const limit = new Date(today);
  limit.setDate(today.getDate() + days);
  return date >= today && date <= limit;
};

const formatDiscountValue = (discount) => {
  const value = Number(discount?.value || 0);
  if (discount?.type === "FIXED") {
    return `${formatCurrency(value)} Off`;
  }
  return `${value}% Off`;
};

function AdminMarketing() {
  const [discounts, setDiscounts] = useState([]);
  const table = useTableView(discounts, {
    position: (_, index) => index, code: (discount) => discount.code,
    offer: formatDiscountValue, scope: (discount) => discount.scope || "both",
    minimum: (discount) => Number(discount.minOrderValue) || 0,
    expires: (discount) => tableDate(discount.expiryDate),
    usage: (discount) => Number(discount.usageCount) || 0,
    status: (discount) => discount.isActive && !isExpired(discount.expiryDate) ? "Active" : isExpired(discount.expiryDate) ? "Expired" : "Paused",
  });
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [form, setForm] = useState({
    code: "",
    type: "PERCENTAGE",
    value: "",
    expiryDate: "",
    minOrderValue: "",
    scope: "both",
    segment: "all",
    reward: "",
  });

  useEffect(() => {
    document.body.classList.add("admin-theme");
    return () => document.body.classList.remove("admin-theme");
  }, []);

  const fetchDiscounts = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/marketing");
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load campaigns.");
      setDiscounts(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Marketing fetch failed", err);
      setError(err.message || "Unable to load campaigns.");
    } finally {
      setLoading(false);
    }
  };

  const fetchCustomers = async () => {
    try {
      const res = await fetch("/api/customers");
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load customers.");
      setCustomers(Array.isArray(data) ? data : []);
    } catch (err) {
      console.warn("Customer segmentation load failed", err);
      setCustomers([]);
    }
  };

  useEffect(() => {
    fetchDiscounts();
    fetchCustomers();
  }, []);

  const activeCount = useMemo(
    () => discounts.filter((discount) => discount.isActive && !isExpired(discount.expiryDate)).length,
    [discounts]
  );
  const expiringSoon = useMemo(
    () => discounts.filter((discount) => discount.isActive && isExpiringSoon(discount.expiryDate)).length,
    [discounts]
  );
  const inactiveCount = useMemo(
    () => discounts.filter((discount) => !discount.isActive || isExpired(discount.expiryDate)).length,
    [discounts]
  );
  const campaignSummary = useMemo(() => {
    return discounts.reduce(
      (accumulator, discount) => {
        accumulator.count += 1;
        accumulator.minOrderTotal += Number(discount.minOrderValue) || 0;
        accumulator.usageTotal += Number(discount.usageCount) || 0;
        return accumulator;
      },
      { count: 0, minOrderTotal: 0, usageTotal: 0 }
    );
  }, [discounts]);

  const segments = useMemo(() => {
    const totals = customers.map((customer) => ({
      ...customer,
      totalValueGhs:
        (Number(customer.total_spent || 0) + Number(customer.total_rented || 0)) / 100,
    }));
    return [
      {
        id: "rental",
        label: "Rental clients",
        count: totals.filter((row) => Number(row.bookings || 0) > 0).length,
        description: "Booked at least one rental.",
      },
      {
        id: "retail",
        label: "Retail shoppers",
        count: totals.filter((row) => Number(row.orders || 0) > 0).length,
        description: "Placed retail orders.",
      },
      {
        id: "top",
        label: "Top spenders",
        count: totals.filter((row) => row.totalValueGhs >= 1500).length,
        description: "GHS 1,500+ lifetime spend.",
      },
      {
        id: "new",
        label: "New leads",
        count: totals.filter((row) => Number(row.orders || 0) === 0 && Number(row.bookings || 0) === 0).length,
        description: "No transactions yet.",
      },
    ];
  }, [customers]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const payload = {
        ...form,
        code: form.code.trim().toUpperCase(),
        value: Number(form.value),
        minOrderValue: form.minOrderValue === "" ? null : Number(form.minOrderValue),
      };
      const res = await fetch("/api/marketing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to create campaign.");
      setDiscounts((prev) => [data, ...prev]);
      setForm({
        code: "",
        type: "PERCENTAGE",
        value: "",
        expiryDate: "",
        minOrderValue: "",
        scope: "both",
        segment: "all",
        reward: "",
      });
      setStatus("Campaign created.");
    } catch (err) {
      console.error("Campaign save failed", err);
      setError(err.message || "Unable to create campaign.");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (discount) => {
    setError("");
    setStatus("");
    try {
      const res = await fetch("/api/marketing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: discount.id, isActive: !discount.isActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to update campaign.");
      setDiscounts((prev) => prev.map((row) => (row.id === data.id ? data : row)));
      setStatus(`Campaign ${data.isActive ? "activated" : "paused"}.`);
    } catch (err) {
      console.error("Campaign update failed", err);
      setError(err.message || "Unable to update campaign.");
    }
  };

  const seedCampaigns = async () => {
    setStatus("");
    setError("");
    try {
      const res = await fetch("/api/marketing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seed: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to seed campaigns.");
      if (data?.seeded) {
        setDiscounts((prev) => [...(data.items || []), ...prev]);
        setStatus("Sample campaigns added.");
      } else {
        setStatus("Campaigns already exist.");
      }
    } catch (err) {
      console.error("Campaign seed failed", err);
      setError(err.message || "Unable to seed campaigns.");
    }
  };

  const sendBlast = (segment) => {
    alert(`Sending campaign to ${segment}.`);
  };

  return (
    <div className="admin-page marketing-page">
      <div className="admin-shell marketing-shell">
        <AdminBreadcrumb items={[{ label: "Marketing" }]} />

        <AdminPageHeader
          eyebrow="Revenue drivers"
          title="Marketing & Promotions"
          subtitle="Launch coupon campaigns, segment customers, and push rental or retail promotions."
          actionsClassName="admin-header-actions marketing-actions"
          actions={
            <>
              <button type="button" className="admin-secondary" onClick={seedCampaigns}>
                <AppIcon icon={faPlus} /> Seed campaigns
              </button>
              <button type="button" className="admin-secondary" onClick={fetchDiscounts}>
                <AppIcon icon={faRotateRight} /> Refresh
              </button>
            </>
          }
        />

        <section className="admin-cards marketing-kpis">
          <div className="admin-card">
            <p className="admin-card-label">Active campaigns</p>
            <h2>{activeCount}</h2>
            <span>{expiringSoon} expiring soon</span>
          </div>
          <div className="admin-card">
            <p className="admin-card-label">Inactive or expired</p>
            <h2>{inactiveCount}</h2>
            <span>Needs review</span>
          </div>
          <div className="admin-card">
            <p className="admin-card-label">Customer segments</p>
            <h2>{segments.reduce((sum, seg) => sum + seg.count, 0)}</h2>
            <span>Reachable profiles</span>
          </div>
        </section>

        {error && (
          <ERPFormNotice tone="danger" title="Marketing unavailable" onDismiss={() => setError("")}>
            {error}
          </ERPFormNotice>
        )}
        {status && (
          <ERPFormNotice tone="success" title="Marketing updated" onDismiss={() => setStatus("")}>
            {status}
          </ERPFormNotice>
        )}

        <div className="marketing-grid">
          <section className="admin-card marketing-panel">
            <div className="marketing-panel-head">
              <h2>
                Create coupon
              </h2>
              <p className="marketing-muted">Build retail or rental incentives in seconds.</p>
            </div>
            <form className="marketing-form" onSubmit={handleSubmit}>
              <label>
                Code
                <input
                  type="text"
                  value={form.code}
                  placeholder="SUMMER25"
                  onChange={(event) => setForm((prev) => ({ ...prev, code: event.target.value.toUpperCase() }))}
                />
              </label>
              <div className="marketing-form-row">
                <label>
                  Type
                  <SelectField
                    value={form.type}
                    onChange={(event) => setForm((prev) => ({ ...prev, type: event.target.value }))}
                  >
                    {TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </SelectField>
                </label>
                <label>
                  Value
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={form.value}
                    placeholder="20"
                    onChange={(event) => setForm((prev) => ({ ...prev, value: event.target.value }))}
                  />
                </label>
              </div>
              <div className="marketing-form-row">
                <label>
                  Expiry date
                  <DateField
                    value={form.expiryDate}
                    onChange={(event) => setForm((prev) => ({ ...prev, expiryDate: event.target.value }))}
                  />
                </label>
                <label>
                  Minimum order (GHS)
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={form.minOrderValue}
                    placeholder="150"
                    onChange={(event) => setForm((prev) => ({ ...prev, minOrderValue: event.target.value }))}
                  />
                </label>
              </div>
              <div className="marketing-form-row">
                <label>
                  Scope
                  <SelectField
                    value={form.scope}
                    onChange={(event) => setForm((prev) => ({ ...prev, scope: event.target.value }))}
                  >
                    {SCOPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </SelectField>
                </label>
                <label>
                  Segment
                  <SelectField
                    value={form.segment}
                    onChange={(event) => setForm((prev) => ({ ...prev, segment: event.target.value }))}
                  >
                    {SEGMENT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </SelectField>
                </label>
              </div>
              <label>
                Reward note
                <input
                  type="text"
                  value={form.reward}
                  placeholder="Free popcorn machine in January"
                  onChange={(event) => setForm((prev) => ({ ...prev, reward: event.target.value }))}
                />
              </label>
              <div className="admin-form-actions">
                <button type="submit" className="admin-primary" disabled={saving}>
                  {saving ? "Launching..." : "Launch campaign"}
                </button>
              </div>
            </form>
          </section>

          <section className="admin-card marketing-panel marketing-table-panel">
            <div className="marketing-panel-head">
              <h2>Active campaigns</h2>
              <p className="marketing-muted">Track codes, usage, and expiry dates.</p>
            </div>
            <div className="admin-table-scroll">
              <TablePagination {...table.pagination} header />
              <table className="marketing-table">
                <thead>
                  <tr>
                    <TableSortHeader {...table} column="position" className="table-row-index">#</TableSortHeader>
                    <TableSortHeader {...table} column="code">Code</TableSortHeader>
                    <TableSortHeader {...table} column="offer">Offer</TableSortHeader>
                    <TableSortHeader {...table} column="scope">Scope</TableSortHeader>
                    <TableSortHeader {...table} column="minimum">Min order</TableSortHeader>
                    <TableSortHeader {...table} column="expires">Expires</TableSortHeader>
                    <TableSortHeader {...table} column="usage">Usage</TableSortHeader>
                    <TableSortHeader {...table} column="status">Status</TableSortHeader>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <tr>
                      <td colSpan={9} className="marketing-empty">
                        <AnimatedLoadingState
                          compact
                          className="admin-module-loading"
                          title="Loading campaigns"
                          message="Preparing promotions, segments, and usage counts."
                          variant="dashboard"
                        />
                      </td>
                    </tr>
                  )}
                  {!loading && discounts.length === 0 && (
                    <tr>
                      <td colSpan={9} className="marketing-empty">
                        No campaigns yet.
                      </td>
                    </tr>
                  )}
                  {table.rows.map((discount) => {
                    const expired = isExpired(discount.expiryDate);
                    const isActive = discount.isActive && !expired;
                    return (
                      <tr key={discount.id}>
                        <td className="table-row-index">{discounts.indexOf(discount) + 1}</td>
                        <td>
                          <strong>{discount.code}</strong>
                          {discount.reward && <p className="marketing-reward">{discount.reward}</p>}
                        </td>
                        <td>{formatDiscountValue(discount)}</td>
                        <td>{(discount.scope || "both").toUpperCase()}</td>
                        <td>{discount.minOrderValue ? formatCurrency(discount.minOrderValue) : "-"}</td>
                        <td>{discount.expiryDate ? formatDate(discount.expiryDate) : "No expiry"}</td>
                        <td>{discount.usageCount ?? 0}</td>
                        <td>
                          <span className={`marketing-tag ${isActive ? "active" : "inactive"}`}>
                            {isActive ? "Active" : expired ? "Expired" : "Paused"}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="marketing-link"
                            onClick={() => toggleActive(discount)}
                          >
                            {isActive ? "Pause" : "Activate"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {discounts.length > 0 && (
                  <tfoot className="admin-table-footer">
                    <tr>
                      <td className="admin-table-summary-cell is-count">
                        <span className="admin-table-summary-value">{campaignSummary.count} campaigns</span>
                      </td>
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell">
                        <span className="admin-table-summary-value">
                          {formatCurrency(campaignSummary.minOrderTotal)}
                        </span>
                      </td>
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell">
                        <span className="admin-table-summary-value">{campaignSummary.usageTotal}</span>
                      </td>
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell is-empty" />
                    </tr>
                  </tfoot>
                )}
              </table>
              <TablePagination {...table.pagination} />
            </div>
          </section>

          <section className="admin-card marketing-panel">
            <div className="marketing-panel-head">
              <h2>
                 Quick outreach
              </h2>
              <p className="marketing-muted">Send SMS or WhatsApp blasts to defined segments.</p>
            </div>
            <div className="marketing-segments">
              {segments.map((segment) => (
                <div key={segment.id} className="marketing-segment">
                  <div>
                    <h4>{segment.label}</h4>
                    <p>{segment.description}</p>
                  </div>
                  <div className="marketing-segment-meta">
                    <strong>{segment.count}</strong>
                    <button type="button" onClick={() => sendBlast(segment.label)}>
                      <AppIcon icon={faPaperPlane} /> Message
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export default AdminMarketing;
