import { useEffect, useState } from "react";
import { getWaterCustomer } from "../../../api/waterCustomers.js";
import { DateField, InlineNotice, SelectField, useERPDialog } from "@faako/ui";
import PortalAction from "../../../components/PortalAction.jsx";
import DialogCloseButton from "../../../components/DialogCloseButton.jsx";
import { faFloppyDisk, faWallet, faXmark } from "../../../icons/iconSet.js";

const METHOD_OPTIONS = [
  ["cash", "Cash"], ["momo", "Mobile Money"], ["bank transfer", "Bank transfer"], ["card", "Card"],
];
const today = () => new Date().toISOString().slice(0, 10);
// Plain <option> elements: SelectField reads its children directly, so they cannot sit inside a component.
const methodOptions = METHOD_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>);

// One payment task for an order line, opened from the order dialog:
// "credit" applies the customer's Water credit, "legacy" verifies an older
// order marked paid with no receipt, and "correct" replaces or reverses one
// recorded payment (`payment`). Recording new money uses WaterReceiptModal.
export default function WaterCollectionModal({ sale, mode, payment = null, onClose, onApplyCredit, onCorrect, onReconcileLegacy, saving, error, formatCurrency }) {
  const dialogRef = useERPDialog({ open: true, onClose: saving ? undefined : onClose });
  const orderLabel = `Order #${sale.orderId ?? sale.id}`;
  const title = mode === "credit" ? `Use customer credit · ${orderLabel}`
    : mode === "legacy" ? `Verify payment · ${orderLabel}`
      : `Correct payment ${payment?.reference || payment?.providerReference || ""}`.trim();
  return (
    <div ref={dialogRef} className="admin-modal ui-erp-dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="water-collection-title" tabIndex={-1}>
      <div className="admin-modal-panel ui-erp-modal ui-erp-modal--md water-order-modal bubble-card">
        <header className="ui-erp-dialog__header">
          <h2 id="water-collection-title">{title}</h2>
          <DialogCloseButton onClick={onClose} disabled={saving} />
        </header>
        <div className="ui-erp-dialog__body">
          <dl className="water-order-modal-summary">
            <div><dt>Total</dt><dd>{formatCurrency(sale.totalAmount)}</dd></div>
            <div><dt>Paid</dt><dd>{formatCurrency(sale.collectedCents)}</dd></div>
            <div><dt>Balance</dt><dd>{formatCurrency(sale.balanceDueCents)}</dd></div>
          </dl>
          {mode === "credit" ? <CreditForm sale={sale} onSubmit={onApplyCredit} onClose={onClose} saving={saving} error={error} formatCurrency={formatCurrency} /> : null}
          {mode === "legacy" ? <LegacyForm sale={sale} onSubmit={onReconcileLegacy} onClose={onClose} saving={saving} error={error} /> : null}
          {mode === "correct" && payment ? <CorrectionForm sale={sale} payment={payment} onSubmit={onCorrect} onClose={onClose} saving={saving} error={error} formatCurrency={formatCurrency} /> : null}
        </div>
      </div>
    </div>
  );
}

function FormActions({ onClose, saving, submitLabel, savingLabel, icon = faFloppyDisk, disabled = false }) {
  return (
    <div className="water-order-modal-actions">
      <PortalAction icon={faXmark} label="Cancel" onClick={onClose} disabled={saving} />
      <PortalAction type="submit" className="admin-primary" icon={icon} label={saving ? savingLabel : submitLabel} disabled={saving || disabled} />
    </div>
  );
}

function CreditForm({ sale, onSubmit, onClose, saving, error, formatCurrency }) {
  const [availableCredit, setAvailableCredit] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [input, setInput] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    getWaterCustomer(sale.customerId, controller.signal).then((data) => {
      if (!controller.signal.aborted) setAvailableCredit(Number(data.waterCredit?.availableCents || 0));
    }).catch(() => { if (!controller.signal.aborted) setLoadError("Customer credit could not be loaded. Close and try again."); });
    return () => controller.abort();
  }, [sale.customerId]);
  // Part of the credit may be applied (RW-05): up to the balance or the credit.
  const maxCents = Math.min(availableCredit || 0, Number(sale.balanceDueCents));
  const chosenCents = input === null ? maxCents : Math.round((Number(String(input).replace(/,/g, "")) || 0) * 100);
  const valid = chosenCents > 0 && chosenCents <= maxCents;
  if (loadError) return <InlineNotice tone="error" compact title="Credit not loaded" message={loadError} />;
  if (availableCredit === null) return <p className="water-module-empty" role="status">Loading customer credit…</p>;
  if (!maxCents) return <p className="water-module-empty">This customer has no Water credit to use.</p>;
  return (
    <form className="water-module-form water-order-modal-form" onSubmit={(event) => {
      event.preventDefault();
      if (!saving && valid) onSubmit({ saleId: sale.id, amount: (chosenCents / 100).toFixed(2) });
    }}>
      <p className="admin-modal-meta">{formatCurrency(availableCredit)} available. Using it records no new money received.</p>
      <label>Credit to use (GHS)
        <input type="number" min="0.01" max={(maxCents / 100).toFixed(2)} step="0.01" inputMode="decimal"
          value={input ?? (maxCents / 100).toFixed(2)} disabled={saving} onChange={(event) => setInput(event.target.value)} />
      </label>
      {!valid ? <p role="alert" className="water-field-error">Enter up to {formatCurrency(maxCents)}.</p> : null}
      {error ? <InlineNotice tone="error" compact title="Credit not used" message={error} /> : null}
      <FormActions onClose={onClose} saving={saving} submitLabel="Use credit" savingLabel="Using credit…" icon={faWallet} disabled={!valid} />
    </form>
  );
}

function LegacyForm({ sale, onSubmit, onClose, saving, error }) {
  const [form, setForm] = useState({
    mode: "confirm", amount: (Number(sale.totalAmount) / 100).toFixed(2),
    method: "cash", transactionReference: "", paidAt: today(), reason: "", notes: "",
  });
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return (
    <form className="water-module-form water-order-modal-form" onSubmit={(event) => { event.preventDefault(); if (!saving) onSubmit({ ...form, saleId: sale.id }); }}>
      <p className="admin-modal-meta">This older order is marked paid with no payment recorded. Confirm what was received, or set it back to unpaid.</p>
      <div className="water-order-modal-grid">
        <label>Outcome<SelectField ariaLabel="Legacy reconciliation outcome" value={form.mode} onChangeValue={(value) => update("mode", String(value))}>
          <option value="confirm">Money was received</option><option value="unpaid">Not paid</option>
        </SelectField></label>
        {form.mode === "confirm" && <>
          <label>Amount received (GHS)<input type="number" required min="0.01" step="0.01" value={form.amount} onChange={(event) => update("amount", event.target.value)} /></label>
          <label>Method<SelectField ariaLabel="Legacy collection method" value={form.method} onChangeValue={(value) => update("method", String(value))}>{methodOptions}</SelectField></label>
          <label>Received on<DateField ariaLabel="Legacy collection date" value={form.paidAt} onChangeValue={(value) => update("paidAt", value)} required /></label>
          <label>Transaction reference<input required={form.method !== "cash"} value={form.transactionReference} onChange={(event) => update("transactionReference", event.target.value)} /></label>
        </>}
        <label className="water-order-modal-field--wide">Reason<textarea rows={2} required minLength={5} maxLength={500} value={form.reason} onChange={(event) => update("reason", event.target.value)} /></label>
      </div>
      {error ? <InlineNotice tone="error" compact title="Not saved" message={error} /> : null}
      <FormActions onClose={onClose} saving={saving} submitLabel="Save" savingLabel="Saving…" />
    </form>
  );
}

function CorrectionForm({ sale, payment, onSubmit, onClose, saving, error, formatCurrency }) {
  const [form, setForm] = useState(() => ({
    paymentId: payment.id, mode: "replace",
    amount: ((Number(payment.cashReceivedCents) || Number(payment.amountCents)) / 100).toFixed(2),
    method: String(payment.method || "cash").toLowerCase().replace("mobile money", "momo"),
    transactionReference: payment.providerReference || "",
    paidAt: String(payment.paidAt || "").slice(0, 10), notes: payment.notes || "", reason: "",
  }));
  const [keepCredit, setKeepCredit] = useState(false);
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const capacityCents = Number(sale.balanceDueCents || 0) + Number(payment.amountCents || 0);
  const excessCents = form.mode === "replace" ? Math.max(0, Math.round(Number(form.amount || 0) * 100) - capacityCents) : 0;
  return (
    <form className="water-module-form water-order-modal-form" aria-label="Correct recorded payment" onSubmit={(event) => {
      event.preventDefault();
      if (!saving) onSubmit({ ...form, saleId: sale.id, retainCustomerCredit: keepCredit });
    }}>
      <p className="admin-modal-meta">The original receipt stays in the history. Reversing it does not refund anyone.</p>
      <div className="water-order-modal-grid">
        <label>Correction<SelectField ariaLabel="Payment correction type" value={form.mode} onChangeValue={(value) => { update("mode", String(value)); setKeepCredit(false); }}>
          <option value="replace">Replace with corrected details</option><option value="reverse">Reverse this payment</option>
        </SelectField></label>
        {form.mode === "replace" && <>
          <label>Corrected amount (GHS)<input type="number" min="0.01" step="0.01" required value={form.amount} onChange={(event) => { update("amount", event.target.value); setKeepCredit(false); }} /></label>
          <label>Method<SelectField ariaLabel="Corrected collection method" value={form.method} onChangeValue={(value) => update("method", String(value))}>{methodOptions}</SelectField></label>
          <label>Received on<DateField ariaLabel="Corrected collection date" value={form.paidAt} onChangeValue={(value) => update("paidAt", value)} required /></label>
          <label>Transaction reference<input value={form.transactionReference} required={form.method !== "cash"} onChange={(event) => update("transactionReference", event.target.value)} maxLength={160} /></label>
          <label>Notes<textarea rows={2} maxLength={500} value={form.notes} onChange={(event) => update("notes", event.target.value)} /></label>
        </>}
        <label className="water-order-modal-field--wide">Reason for correction<textarea rows={2} minLength={5} maxLength={500} required value={form.reason} onChange={(event) => update("reason", event.target.value)} /></label>
      </div>
      {excessCents > 0 && <label className="water-credit-checkbox">
        <input type="checkbox" checked={keepCredit} disabled={!sale.customerId || saving} onChange={(event) => setKeepCredit(event.target.checked)} />
        Keep {formatCurrency(excessCents)} as customer credit
      </label>}
      {error ? <InlineNotice tone="error" compact title="Correction not saved" message={error} /> : null}
      <FormActions onClose={onClose} saving={saving} submitLabel="Save correction" savingLabel="Saving…" disabled={excessCents > 0 && !keepCredit} />
    </form>
  );
}
