import { useMemo, useState } from "react";
import SearchField from "../../../components/SearchField.jsx";
import { TableSortHeader, tableDate, useTableView } from "../../../components/TableControls.jsx";
import TablePagination from "../../../components/TablePagination.jsx";
import PortalAction from "../../../components/PortalAction.jsx";
import { faMoneyCheckDollar } from "../../../icons/iconSet.js";
import { getLineProductName } from "../waterOrderDisplay.js";

export const PAYMENT_VIEWS = [
  { value: "all", label: "All payments" },
  { value: "outstanding", label: "Outstanding" },
  { value: "credits", label: "Credits" },
  { value: "reconciliation", label: "Reconciliation" },
];

const count = (value, word) => `${value} ${word}${value === 1 ? "" : "s"}`;
const sum = (rows, pick) => rows.reduce((total, row) => total + (Number(pick(row)) || 0), 0);

// One row per receipt, from the per-line collection rows the API returns.
// Applied rows say where the money is now; the rest of the receipt is credit.
export const groupWaterReceipts = (collections = [], lines = []) => {
  const lineById = new Map(lines.map((line) => [Number(line.id), line]));
  const receipts = new Map();
  for (const row of collections) {
    const id = Number(row.id);
    if (!receipts.has(id)) {
      receipts.set(id, {
        id, reference: row.providerReference || row.reference, method: row.method, paidAt: row.paidAt,
        customerName: row.customerName || "Walk-in", amountCents: Number(row.receiptAmountCents) || 0,
        source: row.source, verificationStatus: row.verificationStatus, supersededAt: row.supersededAt || null,
        correctionReason: row.correctionReason || null, reallocationReason: row.reallocationReason || null,
        applied: [],
      });
    }
    if (row.applicationStatus === "APPLIED" && row.status === "PAID") {
      const line = lineById.get(Number(row.saleId)) || { id: row.saleId, productKey: row.productKey };
      receipts.get(id).applied.push({ line, amountCents: Number(row.amountCents), viaCredit: Boolean(row.isCreditApplication) });
    }
  }
  return [...receipts.values()].map((receipt) => {
    const appliedCents = sum(receipt.applied, (entry) => entry.amountCents);
    const status = receipt.supersededAt ? "Corrected"
      : !receipt.applied.length ? "Credit only"
        : receipt.reallocationReason ? "Moved" : "Applied";
    return { ...receipt, appliedCents, creditCents: receipt.supersededAt ? 0 : Math.max(0, receipt.amountCents - appliedCents), status };
  }).sort((left, right) => new Date(right.paidAt) - new Date(left.paidAt) || right.id - left.id);
};

const orderLabel = (line) => `Order #${line.orderId ?? line.id} · ${getLineProductName(line)}`;

function ViewSwitch({ view, onViewChange }) {
  return (
    <div className="water-module-status-filters" aria-label="Payment views">
      {PAYMENT_VIEWS.map((option) => (
        <button key={option.value} type="button" aria-pressed={view === option.value}
          className={`water-module-status-filter ${view === option.value ? "is-active" : ""}`}
          onClick={() => onViewChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

function AllPayments({ receipts, canReconcilePayments, onMovePayment, saving, formatCurrency, formatDate }) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const filtered = useMemo(() => receipts.filter((receipt) => !search || [
    receipt.reference, receipt.customerName, receipt.method,
    ...receipt.applied.map((entry) => `#${entry.line.orderId ?? entry.line.id}`),
  ].some((value) => String(value || "").toLowerCase().includes(search))), [receipts, search]);
  const table = useTableView(filtered, {
    date: (receipt) => tableDate(receipt.paidAt),
    reference: (receipt) => receipt.reference,
    customer: (receipt) => receipt.customerName,
    amount: (receipt) => receipt.amountCents,
    credit: (receipt) => receipt.creditCents,
    status: (receipt) => receipt.status,
  }, { resetKey: search });
  return <>
    <div className="water-module-orders-toolbar">
      <SearchField value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery("")}
        placeholder="Search reference, customer, order #" aria-label="Search payments" className="water-module-orders-search" />
    </div>
    {filtered.length ? <div className="water-module-table-wrap" role="region" aria-label="Payments table" tabIndex={0}>
      <TablePagination {...table.pagination} header />
      <table className="water-module-table water-payments-table">
        <thead><tr>
          <TableSortHeader {...table} column="date">Date</TableSortHeader>
          <TableSortHeader {...table} column="reference">Reference</TableSortHeader>
          <TableSortHeader {...table} column="customer">Customer</TableSortHeader>
          <th>Paid to</th>
          <TableSortHeader {...table} column="amount">Amount</TableSortHeader>
          <TableSortHeader {...table} column="credit">Kept as credit</TableSortHeader>
          <TableSortHeader {...table} column="status">Status</TableSortHeader>
          <th><span className="water-module-visually-hidden">Actions</span></th>
        </tr></thead>
        <tbody>{table.rows.map((receipt) => (
          <tr key={receipt.id}>
            <td data-label="Date">{formatDate(receipt.paidAt)}</td>
            <td data-label="Reference"><span className="water-module-table-value">{receipt.reference}</span>
              <span className="water-module-order-subnote">{receipt.method}</span></td>
            <td data-label="Customer">{receipt.customerName}</td>
            <td data-label="Paid to">{receipt.applied.length ? <ul className="water-payments-lines">
              {receipt.applied.map((entry) => <li key={entry.line.id}>
                <span>{orderLabel(entry.line)}</span>
                <span className="water-payments-amount">{formatCurrency(entry.amountCents)}{entry.viaCredit ? " (credit)" : ""}</span>
              </li>)}
            </ul> : "—"}</td>
            <td data-label="Amount">{formatCurrency(receipt.amountCents)}</td>
            <td data-label="Kept as credit">{receipt.creditCents ? formatCurrency(receipt.creditCents) : "—"}</td>
            <td data-label="Status"><span className="water-module-order-subnote">{receipt.status}</span></td>
            <td className="water-module-order-actions" data-label="Action">
              {canReconcilePayments && !receipt.supersededAt && receipt.source === "MANUAL" && receipt.verificationStatus === "MANUAL"
                ? <PortalAction icon={faMoneyCheckDollar} className="portal-action--icon" label={`Move payment ${receipt.reference}`}
                  onClick={() => onMovePayment(receipt.id)} disabled={saving} /> : null}
            </td>
          </tr>
        ))}</tbody>
        <tfoot className="admin-table-footer"><tr>
          <td className="admin-table-summary-cell is-count" data-label="Summary">
            <span className="admin-table-summary-value">{count(filtered.length, "payment")}</span></td>
          <td className="admin-table-summary-cell is-empty" /><td className="admin-table-summary-cell is-empty" />
          <td className="admin-table-summary-cell is-empty" />
          <td className="admin-table-summary-cell" data-label="Amount">
            <span className="admin-table-summary-value">{formatCurrency(sum(filtered.filter((receipt) => !receipt.supersededAt), (receipt) => receipt.amountCents))}</span></td>
          <td className="admin-table-summary-cell" data-label="Kept as credit">
            <span className="admin-table-summary-value">{formatCurrency(sum(filtered, (receipt) => receipt.creditCents))}</span></td>
          <td className="admin-table-summary-cell is-empty" /><td className="admin-table-summary-cell is-empty" />
        </tr></tfoot>
      </table>
      <TablePagination {...table.pagination} />
    </div> : <p className="water-module-empty">{receipts.length ? "No payments match this search." : "No payments recorded yet."}</p>}
    <p className="admin-modal-meta">Corrected payments stay listed for history and are left out of the total.</p>
  </>;
}

function Outstanding({ orders, canRecordSales, openReceipt, saving, formatCurrency, formatDate }) {
  const [overdueOnly, setOverdueOnly] = useState(false);
  const open = useMemo(() => orders.filter((order) => Number(order.balanceDueCents) > 0)
    .sort((left, right) => new Date(left.date) - new Date(right.date) || left.orderId - right.orderId), [orders]);
  const shown = overdueOnly ? open.filter((order) => order.overdue) : open;
  const table = useTableView(shown, {
    date: (order) => tableDate(order.date),
    customer: (order) => order.customerName || "Walk-in",
    due: (order) => order.dueDate ? tableDate(order.dueDate) : null,
    total: (order) => Number(order.totalAmount),
    balance: (order) => Number(order.balanceDueCents),
  }, { resetKey: String(overdueOnly) });
  return <>
    <dl className="water-payments-totals">
      <div><dt>Outstanding</dt><dd>{formatCurrency(sum(open, (order) => order.balanceDueCents))} · {count(open.length, "order")}</dd></div>
      <div><dt>Overdue</dt><dd>{formatCurrency(sum(open.filter((order) => order.overdue), (order) => order.balanceDueCents))} · {count(open.filter((order) => order.overdue).length, "order")}</dd></div>
    </dl>
    <div className="water-module-status-filters" aria-label="Outstanding filters">
      {[[false, "All open"], [true, "Overdue"]].map(([value, label]) => (
        <button key={label} type="button" aria-pressed={overdueOnly === value}
          className={`water-module-status-filter ${overdueOnly === value ? "is-active" : ""}`} onClick={() => setOverdueOnly(value)}>{label}</button>
      ))}
    </div>
    {shown.length ? <div className="water-module-table-wrap" role="region" aria-label="Outstanding orders table" tabIndex={0}>
      <TablePagination {...table.pagination} header />
      <table className="water-module-table water-payments-table">
        <thead><tr>
          <th>Order</th>
          <TableSortHeader {...table} column="date">Date</TableSortHeader>
          <TableSortHeader {...table} column="customer">Customer</TableSortHeader>
          <TableSortHeader {...table} column="due">Due</TableSortHeader>
          <TableSortHeader {...table} column="total">Total</TableSortHeader>
          <TableSortHeader {...table} column="balance">Balance</TableSortHeader>
          <th><span className="water-module-visually-hidden">Actions</span></th>
        </tr></thead>
        <tbody>{table.rows.map((order) => (
          <tr key={order.orderId}>
            <td data-label="Order">#{order.orderId}<span className="water-module-order-subnote">
              {order.lines.map((line) => getLineProductName(line)).join(", ")}</span></td>
            <td data-label="Date">{formatDate(order.date)}</td>
            <td data-label="Customer">{order.customerName || "Walk-in"}</td>
            <td data-label="Due">{order.dueDate ? (order.overdue
              ? <span className="water-module-order-pill is-overdue">Overdue · {formatDate(order.dueDate)}</span>
              : formatDate(order.dueDate)) : "—"}</td>
            <td data-label="Total">{formatCurrency(order.totalAmount)}</td>
            <td data-label="Balance">{formatCurrency(order.balanceDueCents)}</td>
            <td className="water-module-order-actions" data-label="Action">
              {canRecordSales ? <PortalAction icon={faMoneyCheckDollar} className="portal-action--icon" label={`Record payment for water order ${order.orderId}`}
                onClick={() => openReceipt(order)} disabled={saving} /> : null}
            </td>
          </tr>
        ))}</tbody>
      </table>
      <TablePagination {...table.pagination} />
    </div> : <p className="water-module-empty">{overdueOnly ? "No overdue orders." : "Every order is paid."}</p>}
  </>;
}

function Credits({ credits, formatCurrency, formatDate }) {
  const byCustomer = useMemo(() => {
    const totals = new Map();
    for (const row of credits?.available || []) {
      const entry = totals.get(row.customerId) || { customerId: row.customerId, customerName: row.customerName || `Customer ${row.customerId}`, cents: 0, receipts: 0 };
      entry.cents += Number(row.availableCents) || 0;
      entry.receipts += 1;
      totals.set(row.customerId, entry);
    }
    return [...totals.values()].sort((left, right) => right.cents - left.cents);
  }, [credits]);
  if (!credits) return <p className="water-module-empty">Update the REEBS API to see customer credit here.</p>;
  return <>
    <dl className="water-payments-totals">
      <div><dt>Available credit</dt><dd>{formatCurrency(credits.availableCents)} · {count(byCustomer.length, "customer")}</dd></div>
      <div><dt>Needing review</dt><dd>{formatCurrency(credits.needingReviewCents)} · {count(credits.needingReview.length, "payment")}</dd></div>
    </dl>
    <h3 className="water-payments-subtitle">Available credit</h3>
    {byCustomer.length ? <div className="water-module-table-wrap" role="region" aria-label="Available credit table" tabIndex={0}><table className="water-module-table water-payments-table">
      <thead><tr><th>Customer</th><th>Payments</th><th>Available</th></tr></thead>
      <tbody>{byCustomer.map((entry) => <tr key={entry.customerId}>
        <td data-label="Customer">{entry.customerName}</td>
        <td data-label="Payments">{entry.receipts}</td>
        <td data-label="Available">{formatCurrency(entry.cents)}</td>
      </tr>)}</tbody>
    </table></div> : <p className="water-module-empty">No customer has unused credit.</p>}
    <p className="admin-modal-meta">Apply credit from an order's payment history. Part of a credit can be used.</p>
    <h3 className="water-payments-subtitle">Credit needing review</h3>
    {credits.needingReview.length ? <ul className="water-customer-orders" aria-label="Credit needing review">
      {credits.needingReview.map((receipt) => <li key={receipt.id}>
        <strong>{receipt.reference} · {receipt.customerName || `Customer ${receipt.customerId}`}</strong>
        <span>{formatDate(receipt.paidAt)} · {formatCurrency(receipt.heldCents)} held</span>
        <span>{receipt.reason}</span>
      </li>)}
    </ul> : <p className="water-module-empty">Nothing needs review.</p>}
  </>;
}

function Reconciliation({ receipts, lines, credits, formatCurrency, formatDate }) {
  const legacy = lines.filter((line) => line.legacyPaymentCompatibility);
  const history = receipts.filter((receipt) => receipt.correctionReason || receipt.reallocationReason);
  return <>
    <h3 className="water-payments-subtitle">Needs attention</h3>
    <ul className="water-customer-orders" aria-label="Needs attention">
      <li><strong>Legacy paid orders</strong>
        <span>{legacy.length ? `${count(legacy.length, "order line")} marked paid with no payment recorded (${formatCurrency(sum(legacy, (line) => line.legacyPaidCents))}). Reconcile each from its payment history.` : "None."}</span></li>
      <li><strong>Credit needing review</strong>
        <span>{credits ? (credits.needingReview.length ? `${count(credits.needingReview.length, "payment")} holding ${formatCurrency(credits.needingReviewCents)}. See Credits.` : "None.") : "Update the REEBS API to check."}</span></li>
    </ul>
    <h3 className="water-payments-subtitle">Corrections and moves</h3>
    {history.length ? <ul className="water-customer-orders" aria-label="Corrections and moves">
      {history.map((receipt) => <li key={receipt.id}>
        <strong>{receipt.reference} · {receipt.supersededAt ? "Corrected" : "Moved"}</strong>
        <span>{formatDate(receipt.paidAt)} · {formatCurrency(receipt.amountCents)} · {receipt.customerName}</span>
        <span>{receipt.correctionReason || receipt.reallocationReason}</span>
      </li>)}
    </ul> : <p className="water-module-empty">No payment has been corrected or moved.</p>}
  </>;
}

// Payments (owner and admin): every receipt, open balances, customer credit
// and reconciliation, across all Water products. Built from the all-products
// read; every change still goes through the audited Water commands.
export default function WaterPayments({ view, onViewChange, loading, collections, lines, orders, credits,
  canRecordSales, canReconcilePayments, openReceipt, onMovePayment, saving, formatCurrency, formatDate }) {
  const receipts = useMemo(() => groupWaterReceipts(collections, lines), [collections, lines]);
  const current = PAYMENT_VIEWS.find((option) => option.value === view) || PAYMENT_VIEWS[0];
  return (
    <section className="water-module-ledgers">
      <article id="water-payments" tabIndex={-1} aria-label="Water payments" className="admin-card water-module-table-card">
        <div className="water-module-card-head">
          <div><h2 className="water-module-card-title">{current.label}</h2></div>
        </div>
        <ViewSwitch view={current.value} onViewChange={onViewChange} />
        {loading ? <p className="water-module-empty water-module-loading-copy" role="status" aria-live="polite">Loading Water payments…</p>
          : current.value === "outstanding" ? <Outstanding orders={orders} canRecordSales={canRecordSales} openReceipt={openReceipt}
            saving={saving} formatCurrency={formatCurrency} formatDate={formatDate} />
            : current.value === "credits" ? <Credits credits={credits} formatCurrency={formatCurrency} formatDate={formatDate} />
              : current.value === "reconciliation" ? <Reconciliation receipts={receipts} lines={lines} credits={credits}
                formatCurrency={formatCurrency} formatDate={formatDate} />
                : <AllPayments receipts={receipts} canReconcilePayments={canReconcilePayments} onMovePayment={onMovePayment}
                  saving={saving} formatCurrency={formatCurrency} formatDate={formatDate} />}
      </article>
    </section>
  );
}
