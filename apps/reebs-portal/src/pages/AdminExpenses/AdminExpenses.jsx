/* eslint-disable no-unused-vars */
import React, { useEffect, useMemo, useState } from "react";
import { AnimatedLoadingState, DateField, ERPFormNotice, MonthField, SelectField } from "@faako/ui";
// Shared admin styles load once from their own chunk (PERF-01), before page rules.
import "../../styles/admin.css";
import "./AdminExpenses.css";
import { AppIcon } from "/src/components/Icon/Icon";
import { faPlus, faReceipt } from "/src/icons/iconSet";
import AdminBreadcrumb from "../../components/AdminBreadcrumb/AdminBreadcrumb";
import AdminPageHeader from "../../components/AdminPageHeader/AdminPageHeader";
import TablePagination from "../../components/TablePagination/TablePagination";
import TableSortHeader from "../../components/TableControls/TableSortHeader.jsx";
import useTableSort from "../../components/TableControls/useTableSort";
import { tableDate } from "../../components/TableControls/tableRows.js";
import { useAuth } from "../../components/AuthContext/AuthContext";
import { useLocation } from "react-router-dom";
import {
  EXPENSE_CATEGORY_LABELS,
  getExpenseSpecificOptions,
  getExpenseCategoryStyle,
  normalizeExpenseCategory,
} from "../../data/expenseCategories";

const DEFAULT_EXPENSE_CATEGORY = "Operational";

const formatCurrency = (amount) => {
  try {
    return new Intl.NumberFormat("en-GH", {
      style: "currency",
      currency: "GHS",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount || 0);
  } catch (err) {
    return `GHS ${Number(amount || 0).toFixed(2)}`;
  }
};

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

const formatMonthLabel = (monthKey) => {
  if (!monthKey) return "All time";
  const date = new Date(`${monthKey}-01T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "Selected period";
  return date.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
};

const toNumber = (value, fallback = 0) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
};

const normalizeExpense = (expense) => ({
  ...expense,
  category: normalizeExpenseCategory(expense?.category) || "Operational",
});

const formatExpenseLink = (expense) => {
  const parts = [];
  if (expense?.orderId) parts.push(`Order #${expense.orderId}`);
  if (expense?.bookingId) parts.push(`Booking #${expense.bookingId}`);
  return parts.length ? parts.join(" · ") : "-";
};

function AdminExpenses() {
  const location = useLocation();
  const { user } = useAuth();
  const requestedBookingId = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return String(params.get("bookingId") || "").trim();
  }, [location.search]);
  const [expenses, setExpenses] = useState([]);
  const [orders, setOrders] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [allTimeView, setAllTimeView] = useState(false);
  const [monthFilter, setMonthFilter] = useState(() => new Date().toISOString().slice(0, 7));
  const [form, setForm] = useState({
    category: DEFAULT_EXPENSE_CATEGORY,
    specificType: "",
    amount: "",
    description: "",
    date: new Date().toISOString().slice(0, 10),
    orderId: "",
    bookingId: requestedBookingId,
  });

  useEffect(() => {
    document.body.classList.add("admin-theme");
    return () => document.body.classList.remove("admin-theme");
  }, []);

  const fetchLinks = async () => {
    try {
      const [ordersRes, bookingsRes] = await Promise.all([
        fetch("/api/orders"),
        fetch("/api/bookings"),
      ]);
      const [ordersData, bookingsData] = await Promise.all([
        ordersRes.ok ? ordersRes.json() : [],
        bookingsRes.ok ? bookingsRes.json() : [],
      ]);
      setOrders(Array.isArray(ordersData) ? ordersData : []);
      setBookings(Array.isArray(bookingsData) ? bookingsData : []);
    } catch (err) {
      console.warn("Expense link fetch failed", err);
      setOrders([]);
      setBookings([]);
    }
  };

  const fetchExpenses = async ({ month = monthFilter, allTime = allTimeView } = {}) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (!allTime && month) {
        params.set("month", `${month}-01`);
      }
      const query = params.toString();
      const res = await fetch(`/api/expenses${query ? `?${query}` : ""}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load expenses.");
      setExpenses(Array.isArray(data) ? data.map(normalizeExpense) : []);
    } catch (err) {
      console.error("Expenses fetch failed", err);
      setError(err.message || "Unable to load expenses.");
      setExpenses([]);
    } finally {
      setLoading(false);
    }
  };

  const seedExpenses = async () => {
    setSeeding(true);
    setStatus("");
    setError("");
    try {
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seed: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to seed expenses.");
      if (data?.seeded) {
        setStatus("Sample expenses loaded.");
        await fetchExpenses({ month: monthFilter, allTime: allTimeView });
      } else {
        setStatus("Expenses already exist in the database.");
      }
    } catch (err) {
      console.error("Expense seed failed", err);
      setError(err.message || "Unable to seed expenses.");
    } finally {
      setSeeding(false);
    }
  };

  useEffect(() => {
    fetchLinks();
  }, []);

  useEffect(() => {
    fetchExpenses({ month: monthFilter, allTime: allTimeView });
  }, [monthFilter, allTimeView]);

  useEffect(() => {
    if (!requestedBookingId) return;
    setForm((prev) => (prev.bookingId === requestedBookingId ? prev : { ...prev, bookingId: requestedBookingId }));
  }, [requestedBookingId]);

  const visibleExpenses = useMemo(() => {
    if (!requestedBookingId) return expenses;
    return expenses.filter((expense) => String(expense?.bookingId || "") === requestedBookingId);
  }, [expenses, requestedBookingId]);
  const pageSize = 10;
  const table = useTableSort(visibleExpenses, {
    position: (_, index) => index, date: (expense) => tableDate(expense.date),
    category: (expense) => expense.category, linked: formatExpenseLink,
    amount: (expense) => toNumber(expense.amount), notes: (expense) => expense.description,
  });
  const tableHeaders = { sort: table.sort, onSort: (key) => { table.onSort(key); setPage(0); } };
  const pageCount = Math.max(1, Math.ceil(visibleExpenses.length / pageSize));
  const clampedPage = Math.min(page, pageCount - 1);
  const paginatedExpenses = useMemo(() => {
    const start = clampedPage * pageSize;
    return table.rows.slice(start, start + pageSize);
  }, [table.rows, clampedPage]);
  const renderExpensesPagination = (header = false) => (
    <TablePagination
      total={visibleExpenses.length}
      pageIndex={clampedPage}
      pageSize={pageSize}
      pageCount={pageCount}
      onPrevious={() => setPage((p) => Math.max(0, p - 1))}
      onNext={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
      header={header}
    />
  );

  useEffect(() => {
    setPage(0);
  }, [requestedBookingId, visibleExpenses.length]);

  const categoryList = EXPENSE_CATEGORY_LABELS;

  const totalExpenses = useMemo(
    () => visibleExpenses.reduce((sum, expense) => sum + toNumber(expense.amount) / 100, 0),
    [visibleExpenses]
  );
  const paginatedExpensesTotal = useMemo(
    () => paginatedExpenses.reduce((sum, expense) => sum + toNumber(expense.amount) / 100, 0),
    [paginatedExpenses]
  );

  const linkedExpenseCount = useMemo(
    () => visibleExpenses.filter((expense) => expense?.orderId || expense?.bookingId).length,
    [visibleExpenses]
  );

  const averageExpense = useMemo(
    () => (visibleExpenses.length ? totalExpenses / visibleExpenses.length : 0),
    [totalExpenses, visibleExpenses.length]
  );

  const totalsByCategory = useMemo(() => {
    return categoryList.reduce((acc, category) => {
      const total = visibleExpenses
        .filter((item) => normalizeExpenseCategory(item.category) === category)
        .reduce((sum, item) => sum + toNumber(item.amount) / 100, 0);
      acc[category] = total;
      return acc;
    }, {});
  }, [categoryList, visibleExpenses]);

  const periodLabel = useMemo(
    () => (allTimeView ? "All time" : formatMonthLabel(monthFilter)),
    [allTimeView, monthFilter]
  );

  const topCategory = useMemo(() => {
    if (!visibleExpenses.length || !categoryList.length) return null;
    let winner = null;
    for (const category of categoryList) {
      const total = toNumber(totalsByCategory[category], 0);
      if (!winner || total > winner.total) {
        winner = { category, total };
      }
    }
    return winner?.total > 0 ? winner : null;
  }, [categoryList, totalsByCategory, visibleExpenses.length]);

  const specificOptions = useMemo(
    () => getExpenseSpecificOptions(form.category),
    [form.category]
  );
  const requiresSpecificOption = specificOptions.length > 0;
  const specificFieldLabel = form.category
    ? `Specific ${String(form.category).toLowerCase()} item`
    : "Specific item";

  const updateCategory = (event) => {
    const nextCategory = event.target.value;
    const nextOptions = getExpenseSpecificOptions(nextCategory);
    setForm((prev) => ({
      ...prev,
      category: nextCategory,
      specificType: nextOptions.includes(prev.specificType) ? prev.specificType : "",
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (requiresSpecificOption && !form.specificType) {
      setStatus("");
      setError("Select the specific item before saving.");
      return;
    }

    setSaving(true);
    setStatus("");
    setError("");
    const description = String(form.description || "").trim();
    const finalDescription = requiresSpecificOption
      ? `${form.specificType}: ${description}`
      : description;

    try {
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: form.category,
          amount: form.amount,
          description: finalDescription,
          date: form.date,
          orderId: form.orderId || undefined,
          bookingId: form.bookingId || undefined,
          userId: user?.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to log expense.");
      const normalizedRow = normalizeExpense(data);
      setExpenses((prev) => [normalizedRow, ...prev]);
      if (data?.categoryAutoDetected) {
        setStatus(`Expense logged. Category auto-detected as ${normalizedRow.category}.`);
      } else {
        setStatus("Expense logged.");
      }
      setForm((prev) => ({
        ...prev,
        category: DEFAULT_EXPENSE_CATEGORY,
        specificType: "",
        amount: "",
        description: "",
        orderId: "",
        bookingId: "",
      }));
    } catch (err) {
      console.error("Expense save failed", err);
      setError(err.message || "Unable to save expense.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="expenses-page expenses-page--redesign">
      <div className="expenses-shell expenses-shell--redesign">
        <AdminBreadcrumb items={[{ label: "Expenses" }]} />

        <AdminPageHeader
          eyebrow="REEBS Core Operating Expenses"
          title="Expense Tracker"
          subtitle="Record shop and rental/event costs here so core reporting stays consistent. Record Water costs in Water Business."
          actionsClassName="glass-card expenses-total-card"
          actions={
            <>
              <p className="expenses-card-label">Total in view</p>
              <h3>{formatCurrency(totalExpenses)}</h3>
              <p>{periodLabel}</p>
            </>
          }
        />

        <section className="expenses-overview" aria-label="Expense summary">
          <article className="expenses-overview-metric">
            <p className="expenses-card-label">Entries</p>
            <strong>{visibleExpenses.length}</strong>
            <span>{requestedBookingId ? `Booking #${requestedBookingId}` : periodLabel}</span>
          </article>
          <article className="expenses-overview-metric">
            <p className="expenses-card-label">Linked</p>
            <strong>{linkedExpenseCount}</strong>
            <span>{Math.max(visibleExpenses.length - linkedExpenseCount, 0)} unlinked</span>
          </article>
          <article className="expenses-overview-metric">
            <p className="expenses-card-label">Average spend</p>
            <strong>{formatCurrency(averageExpense)}</strong>
            <span>Per recorded expense</span>
          </article>
          <article className="expenses-overview-metric">
            <p className="expenses-card-label">Top category</p>
            <strong>{topCategory?.category || "None yet"}</strong>
            <span>{formatCurrency(topCategory?.total || 0)}</span>
          </article>
        </section>

        <div className="expenses-filter-rail">
          <div className="expenses-filters">
            <MonthField
              fieldClassName="expenses-period-field"
              label="Posting period"
              value={monthFilter}
              onChange={(event) => setMonthFilter(event.target.value)}
              disabled={allTimeView}
            />
            <label className="expenses-check">
              <input
                type="checkbox"
                checked={allTimeView}
                onChange={(event) => setAllTimeView(event.target.checked)}
              />
              Show all time
            </label>
          </div>
          <p className="expenses-filter-note">
            Only utilities, logistics, operational, staff salary, maintenance, and marketing are tracked here.
          </p>
        </div>

        {error && (
          <ERPFormNotice tone="danger" title="Expenses unavailable" onDismiss={() => setError("")}>
            {error}
          </ERPFormNotice>
        )}
        {status && (
          <ERPFormNotice tone="success" title="Expense updated" onDismiss={() => setStatus("")}>
            {status}
          </ERPFormNotice>
        )}

        <section className="expenses-kpis-wrap" aria-label="Category totals">
          <div className="expenses-kpis-head">
            <p className="expenses-card-label">Category spread</p>
            <span>{categoryList.length} categories in view</span>
          </div>
          <div className="expenses-kpis">
            {categoryList.map((category) => (
              <div key={category} className="expenses-kpi">
                <span className="expenses-tag" style={getExpenseCategoryStyle(category)}>
                  {category}
                </span>
                <strong>{formatCurrency(totalsByCategory[category] || 0)}</strong>
              </div>
            ))}
          </div>
        </section>

        <div className="expenses-grid">
          <section className="glass-card expenses-card">
            <div className="expenses-card-head">
              <h2>
                <AppIcon icon={faPlus} /> Log expense
              </h2>
              <p className="expenses-muted">Choose one of the six approved categories, then pick the specific item for cleaner reporting.</p>
            </div>
            <form className="expenses-form" onSubmit={handleSubmit}>
              <label>
                Category
                <SelectField
                  value={form.category}
                  onChange={updateCategory}
                >
                  {EXPENSE_CATEGORY_LABELS.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </SelectField>
              </label>
              {requiresSpecificOption && (
                <label>
                  {specificFieldLabel}
                  <SelectField
                    value={form.specificType}
                    onChange={(event) => setForm((prev) => ({ ...prev, specificType: event.target.value }))}
                    required
                  >
                    <option value="">Select item</option>
                    {specificOptions.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </SelectField>
                </label>
              )}
              <label>
                Amount (GHS)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.amount}
                  onChange={(event) => setForm((prev) => ({ ...prev, amount: event.target.value }))}
                  required
                />
              </label>
              <label>
                Date
                <DateField
                  value={form.date}
                  onChange={(event) => setForm((prev) => ({ ...prev, date: event.target.value }))}
                  required
                />
              </label>
              <div className="expenses-inline">
                <label>
                  Link order (optional)
                  <SelectField
                    value={form.orderId}
                    onChange={(event) => setForm((prev) => ({ ...prev, orderId: event.target.value }))}
                  >
                    <option value="">Select order</option>
                    {orders.map((order) => (
                      <option key={order.id} value={order.id}>
                        {`${formatDate(order.orderDate)} - Order #${order.id} - ${order.customerName || "-"}`}
                      </option>
                    ))}
                  </SelectField>
                </label>
                <label>
                  Link booking (optional)
                  <SelectField
                    value={form.bookingId}
                    onChange={(event) => setForm((prev) => ({ ...prev, bookingId: event.target.value }))}
                  >
                    <option value="">Select booking</option>
                    {bookings.map((booking) => (
                      <option key={booking.id} value={booking.id}>
                        {`${formatDate(booking.eventDate)} - Booking #${booking.id} - ${
                          booking.customerName || "-"
                        }`}
                      </option>
                    ))}
                  </SelectField>
                </label>
              </div>
              <label>
                Description
                <textarea
                  rows="3"
                  value={form.description}
                  onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
                  placeholder={requiresSpecificOption ? "Enter vendor, pay period, campaign note, or any extra note" : "Fuel for delivery to East Legon"}
                  required
                />
              </label>
              <button type="submit" className="expenses-primary" disabled={saving}>
                {saving ? "Saving..." : "Save expense"}
              </button>
            </form>
          </section>

          <section className="admin-table expenses-ledger">
            <div className="admin-table-header">
              <div>
                <p className="expenses-card-label">Expense ledger</p>
                <h3>
                  <AppIcon icon={faReceipt} /> Expense ledger
                </h3>
                <span>{visibleExpenses.length} records</span>
              </div>
              <div className="expenses-actions">
                <button
                  type="button"
                  className="expenses-secondary"
                  onClick={() => fetchExpenses({ month: monthFilter, allTime: allTimeView })}
                >
                  Refresh
                </button>
                {visibleExpenses.length === 0 && !loading && (
                  <button
                    type="button"
                    className="expenses-secondary"
                    onClick={seedExpenses}
                    disabled={seeding}
                  >
                    {seeding ? "Seeding..." : "Load demo data"}
                  </button>
                )}
              </div>
            </div>
            {renderExpensesPagination(true)}
            <div className="admin-table-scroll">
              <table className="expenses-ledger-table">
                <thead>
                  <tr>
                    <TableSortHeader {...tableHeaders} column="position" className="table-row-index">#</TableSortHeader>
                    <TableSortHeader {...tableHeaders} column="date">Date</TableSortHeader>
                    <TableSortHeader {...tableHeaders} column="category">Category</TableSortHeader>
                    <TableSortHeader {...tableHeaders} column="linked">Linked</TableSortHeader>
                    <TableSortHeader {...tableHeaders} column="amount">Amount</TableSortHeader>
                    <TableSortHeader {...tableHeaders} column="notes">Notes</TableSortHeader>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="expenses-empty">
                        <AnimatedLoadingState
                          compact
                          className="expenses-loading-state admin-module-loading"
                          title="Loading expenses"
                          message="Collecting ledger, filters, and category totals."
                          variant="dashboard"
                        />
                      </td>
                    </tr>
                  ) : visibleExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="expenses-empty">
                        No expenses logged yet.
                      </td>
                    </tr>
                  ) : (
                    paginatedExpenses.map((expense) => (
                      <tr key={expense.id}>
                        <td className="table-row-index" data-label="#">{visibleExpenses.indexOf(expense) + 1}</td>
                        <td data-label="Date">{formatDate(expense.date)}</td>
                        <td data-label="Category">
                          <span className="expenses-tag" style={getExpenseCategoryStyle(expense.category)}>
                            {expense.category}
                          </span>
                        </td>
                        <td data-label="Linked">{formatExpenseLink(expense)}</td>
                        <td data-label="Amount">{formatCurrency(toNumber(expense.amount) / 100)}</td>
                        <td data-label="Notes">{expense.description || "-"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                {!loading && visibleExpenses.length > 0 && (
                  <tfoot className="admin-table-footer">
                    <tr>
                      <td className="admin-table-summary-cell is-count">
                        <span className="admin-table-summary-value">{paginatedExpenses.length} expenses</span>
                      </td>
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell is-empty" />
                      <td className="admin-table-summary-cell">
                        <span className="admin-table-summary-value">{formatCurrency(paginatedExpensesTotal)}</span>
                      </td>
                      <td className="admin-table-summary-cell is-empty" />
                    </tr>
                  </tfoot>
                )}
              </table>
              {renderExpensesPagination()}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export default AdminExpenses;
