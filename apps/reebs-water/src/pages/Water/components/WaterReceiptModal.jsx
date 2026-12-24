import { useMemo, useState } from "react";
import { DateField, InlineNotice, SelectField, useERPDialog } from "@faako/ui";
import { MAX_WATER_RECEIPT_ALLOCATIONS, allocateWaterReceipt } from "@faako/water-domain";
import PortalAction from "../../../components/PortalAction.jsx";
import { faFloppyDisk, faXmark } from "../../../icons/iconSet.js";
import { getLineProductName } from "../waterOrderDisplay.js";

const toCents = (value) => {
  const parsed = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : 0;
};
const toInput = (cents) => (cents > 0 ? (cents / 100).toFixed(2) : "");

// One receipt for several order lines of one customer (RW-07). Lines are listed
// oldest first; the received amount fills the ticked lines in that order until
// an amount is edited by hand. A remainder is kept only as consented credit.
// With `reallocation` it moves an existing receipt instead (RW-02): the amount,
// method and date are fixed, the current allocation is the starting point, and
// a reason is required. `reallocation.current` maps line id to pesewas.
export default function WaterReceiptModal({ title, customerId, lines, initialLineIds, reallocation = null, onClose, onSubmit, saving, error, formatCurrency, formatDate }) {
  const moving = Boolean(reallocation);
  const current = reallocation?.current || {};
  const [form, setForm] = useState({
    amount: moving ? toInput(reallocation.amountCents) : "", method: "cash", transactionReference: "",
    paidAt: new Date().toISOString().slice(0, 10), notes: "", reason: "",
  });
  const [selected, setSelected] = useState(() => new Set((moving ? Object.keys(current) : initialLineIds).map(Number)));
  const [amounts, setAmounts] = useState(() => (moving
    ? Object.fromEntries(Object.entries(current).map(([saleId, cents]) => [saleId, toInput(cents)])) : {}));
  const [manual, setManual] = useState(moving);
  // A line can take its balance plus what this receipt already pays on it.
  const capacityOf = (line) => Number(line.balanceDueCents) + Number(current[line.id] || 0);
  const [retainCustomerCredit, setRetainCustomerCredit] = useState(false);
  const dialogRef = useERPDialog({ open: true, onClose: saving ? undefined : onClose });
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const receivedCents = toCents(form.amount);

  const fill = (cents, ids) => {
    const { allocations } = allocateWaterReceipt(cents, lines.filter((line) => ids.has(Number(line.id))));
    setAmounts(Object.fromEntries(allocations.map((allocation) => [allocation.saleId, toInput(allocation.amountCents)])));
  };
  const changeAmount = (value) => {
    update("amount", value);
    setRetainCustomerCredit(false);
    if (!manual) fill(toCents(value), selected);
  };
  // Consent to keep a remainder covers the remainder shown; any change clears it.
  const toggleLine = (line, checked) => {
    setRetainCustomerCredit(false);
    const next = new Set(selected);
    if (checked) next.add(Number(line.id)); else next.delete(Number(line.id));
    setSelected(next);
    if (manual) {
      setAmounts((previous) => ({ ...previous, [line.id]: checked ? toInput(capacityOf(line)) : "" }));
    } else {
      fill(receivedCents, next);
    }
  };

  const allocations = useMemo(() => lines
    .filter((line) => selected.has(Number(line.id)))
    .map((line) => ({ line, amountCents: toCents(amounts[line.id]) }))
    .filter((allocation) => allocation.amountCents > 0), [amounts, lines, selected]);
  const allocatedCents = allocations.reduce((sum, allocation) => sum + allocation.amountCents, 0);
  const overLine = allocations.find((allocation) => allocation.amountCents > capacityOf(allocation.line));
  const remainderCents = receivedCents - allocatedCents;
  const tooMany = allocations.length > MAX_WATER_RECEIPT_ALLOCATIONS;
  const unchanged = moving && allocations.length === Object.keys(current).length
    && allocations.every((allocation) => Number(current[allocation.line.id]) === allocation.amountCents);
  const problem = !receivedCents ? null
    : overLine ? `${getLineProductName(overLine.line)} on order #${overLine.line.orderId ?? overLine.line.id} is allocated more than its balance.`
      : remainderCents < 0 ? `The lines add up to ${formatCurrency(allocatedCents)}, more than the ${formatCurrency(receivedCents)} received.`
        : !allocations.length ? (moving ? "Keep at least part of this payment on an order. To refund it, use Correct payment."
          : "Choose at least one order line to pay.")
          : tooMany ? `One payment can cover up to ${MAX_WATER_RECEIPT_ALLOCATIONS} order lines.` : null;
  const reasonValid = !moving || form.reason.trim().length >= 5;
  const canSubmit = !saving && receivedCents > 0 && !problem && !unchanged && reasonValid
    && (remainderCents === 0 || (retainCustomerCredit && customerId));

  return (
    <div ref={dialogRef} className="admin-modal ui-erp-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="water-receipt-title" tabIndex={-1}>
      <div className="admin-modal-panel ui-erp-modal ui-erp-modal--lg water-order-modal bubble-card">
        <header className="ui-erp-dialog__header"><h2 id="water-receipt-title">{title}</h2>
          <PortalAction icon={faXmark} action="close" className="portal-action--icon" label="Close payment" onClick={onClose} disabled={saving} />
        </header>
        <form className="water-module-form ui-erp-dialog__body water-order-modal-form" onSubmit={(event) => {
          event.preventDefault();
          if (!canSubmit) return;
          const chosen = allocations.map((allocation) => ({ saleId: Number(allocation.line.id), amount: toInput(allocation.amountCents) }));
          const keepCredit = remainderCents > 0 && retainCustomerCredit;
          onSubmit(moving
            ? { paymentId: reallocation.paymentId, reason: form.reason.trim(), retainCustomerCredit: keepCredit, allocations: chosen }
            : { ...form, retainCustomerCredit: keepCredit, allocations: chosen });
        }}>
          {moving ? <p className="admin-modal-meta">
            {formatCurrency(reallocation.amountCents)} · {reallocation.method} · {formatDate(reallocation.paidAt)} · {reallocation.reference}.
            The receipt itself does not change; only the orders it pays.
          </p> : <div className="water-order-modal-grid">
            <label>Amount received (GHS)<input type="number" min="0.01" max="1000000" step="0.01" inputMode="decimal" required value={form.amount} disabled={saving} onChange={(event) => changeAmount(event.target.value)} /></label>
            <label>Method<SelectField ariaLabel="Payment method" value={form.method} onChangeValue={(value) => update("method", String(value))}>
              <option value="cash">Cash</option><option value="momo">Manual Mobile Money</option><option value="bank transfer">Bank transfer</option><option value="card">Card</option>
            </SelectField></label>
            <label>Collected on<DateField ariaLabel="Payment date" required value={form.paidAt} onChangeValue={(value) => update("paidAt", value)} /></label>
            <label>Transaction reference<input value={form.transactionReference} required={form.method !== "cash"} maxLength={160} onChange={(event) => update("transactionReference", event.target.value)} /></label>
          </div>}

          <fieldset className="water-receipt-lines">
            <legend>Pay these order lines</legend>
            <p className="admin-modal-meta">{moving
              ? "Oldest first. Untick a line to take the payment off it, or change its amount."
              : "Oldest first. The amount fills the ticked lines in this order; change any amount to set it yourself."}</p>
            <ul>
              {lines.map((line) => {
                const checked = selected.has(Number(line.id));
                const label = `Order #${line.orderId ?? line.id} · ${getLineProductName(line)}`;
                return <li key={line.id}>
                  <label className="water-credit-checkbox">
                    <input type="checkbox" checked={checked} disabled={saving} onChange={(event) => toggleLine(line, event.target.checked)} />
                    <span>{label}<small>{formatDate(line.date)} · balance {formatCurrency(line.balanceDueCents)}
                      {current[line.id] ? ` · this payment ${formatCurrency(current[line.id])}` : ""}</small></span>
                  </label>
                  <input type="number" min="0.01" step="0.01" inputMode="decimal" aria-label={`Amount for ${label}`}
                    value={amounts[line.id] ?? ""} disabled={saving || !checked}
                    onChange={(event) => {
                      setManual(true);
                      setRetainCustomerCredit(false);
                      setAmounts((previous) => ({ ...previous, [line.id]: event.target.value }));
                    }} />
                </li>;
              })}
            </ul>
            <p role="status" className="water-receipt-total">
              {formatCurrency(allocatedCents)} allocated of {formatCurrency(receivedCents)} received
            </p>
          </fieldset>

          {problem ? <InlineNotice tone="error" title="Check the allocation" message={problem} /> : null}
          {!problem && unchanged ? <p className="admin-modal-meta" role="status">Change at least one line to move this payment.</p> : null}
          {!problem && remainderCents > 0 && (customerId ? <div className="water-credit-confirmation">
            <p>{formatCurrency(remainderCents)} is not allocated. It will remain as this customer's Water credit, not extra order revenue.</p>
            <label className="water-credit-checkbox"><input type="checkbox" checked={retainCustomerCredit} disabled={saving} onChange={(event) => setRetainCustomerCredit(event.target.checked)} />Keep the remainder as customer credit for future Water orders</label>
          </div> : <InlineNotice tone="error" title="Customer required" message="Allocate the whole amount, or select a customer on the order before keeping a remainder as credit." />)}
          {moving
            ? <label className="water-order-modal-field--wide">Reason for moving this payment<textarea rows={2} minLength={5} maxLength={500} required value={form.reason} onChange={(event) => update("reason", event.target.value)} /></label>
            : <>
              <label className="water-order-modal-field--wide">Notes<textarea rows={2} maxLength={500} value={form.notes} onChange={(event) => update("notes", event.target.value)} /></label>
              <p className="admin-modal-meta">Record only money already received. This does not initiate a Mobile Money charge.</p>
            </>}
          {error ? <InlineNotice tone="error" title={moving ? "Payment not moved" : "Payment not saved"} message={error} /> : null}
          <div className="water-order-modal-actions">
            <PortalAction icon={faXmark} label="Cancel" onClick={onClose} disabled={saving} />
            <PortalAction type="submit" className="admin-primary" icon={faFloppyDisk} label={saving ? (moving ? "Moving…" : "Recording…") : (moving ? "Move payment" : "Record payment")} disabled={!canSubmit} />
          </div>
        </form>
      </div>
    </div>
  );
}
