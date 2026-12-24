import { useEffect, useState } from "react";
import { Refresh } from "iconsax-react";
import { InlineNotice, useERPDialog, useToast } from "@faako/ui";
import { useConfirmDialog } from "../../../components/useConfirmDialog.jsx";
import PortalAction from "../../../components/PortalAction.jsx";
import DialogCloseButton from "../../../components/DialogCloseButton.jsx";
import { faFloppyDisk } from "../../../icons/iconSet.js";
import { formatWaterDate } from "../waterOrderDisplay.js";
import { getWaterCustomer, updateWaterCustomer } from "../../../api/waterCustomers.js";
import LoadingSkeleton from "../../../components/LoadingSkeleton.jsx";

const fieldsFor = (customer) => ({ name: customer.name || "", phone: customer.phone || "", email: customer.email || "" });

export default function WaterCustomerDrawer({ customerId, onClose, onSaved, formatCurrency }) {
  const [detail, setDetail] = useState(null);
  const [fields, setFields] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const dirty = detail && fields && JSON.stringify(fields) !== JSON.stringify(fieldsFor(detail.customer));
  const { pushToast } = useToast();
  const [confirmDialog, confirm, confirming] = useConfirmDialog();
  const close = async () => {
    if (saving || confirming) return;
    if (dirty && !(await confirm({ title: "Discard changes?", message: "Unsaved customer details will be lost.", confirmLabel: "Discard" }))) return;
    onClose();
  };
  const dialogRef = useERPDialog({ open: true, onClose: close });
  useEffect(() => {
    const controller = new AbortController();
    getWaterCustomer(customerId, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      setDetail(data); setFields(fieldsFor(data.customer)); setError("");
    }).catch((err) => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [customerId, revision]);
  const canEdit = detail?.permissions?.canEditCustomer === true;
  const totals = detail?.waterTotals;
  return <div ref={dialogRef} className="admin-modal ui-erp-dialog-backdrop water-customer-drawer" role="dialog" aria-modal="true" aria-labelledby="water-customer-title" tabIndex={-1}>
    <div className="admin-modal-panel ui-erp-modal ui-erp-modal--lg water-order-modal bubble-card">
      <header className="ui-erp-dialog__header"><h2 id="water-customer-title">{detail?.customer.name || "Customer details"}</h2>
        <DialogCloseButton onClick={close} disabled={saving} />
      </header>
      <div className="ui-erp-dialog__body">
        {error && <InlineNotice tone="error" title="Customer details" message={error} />}
        {!detail ? error ? <PortalAction icon={Refresh} label="Retry customer details" onClick={() => { setError(""); setRevision((value) => value + 1); }} /> : <LoadingSkeleton label="Loading customer details…" layout="detail" /> : <>
          <dl className="water-order-modal-summary water-customer-stats">
            <div><dt>Orders</dt><dd>{totals.sales}</dd></div>
            <div><dt>Order value</dt><dd>{formatCurrency(totals.revenue)}</dd></div>
            <div><dt>Outstanding</dt><dd>{formatCurrency(totals.outstandingCents)}</dd></div>
            <div><dt>Credit</dt><dd>{formatCurrency(detail.waterCredit?.availableCents || 0)}</dd></div>
          </dl>
          {totals.legacyPaidCents > 0 && <p className="admin-modal-meta">{formatCurrency(totals.legacyPaidCents)} marked paid, not verified.</p>}
          {detail.waterCredit?.needingReviewCents > 0 && <section aria-label="Credit needing review">
            <h3 className="water-section-title">Credit needing review</h3>
            <p className="admin-modal-meta">{formatCurrency(detail.waterCredit.needingReviewCents)} held until an owner reviews it.</p>
            <ul className="water-customer-orders">{(detail.waterCredit.needingReview || []).map((receipt) => <li key={receipt.id}>
              <strong>{receipt.reference}</strong>
              <span>{formatWaterDate(receipt.paidAt)} · {formatCurrency(receipt.heldCents)} held</span>
              <span>{receipt.reason}</span>
            </li>)}</ul>
          </section>}
          <form className="water-module-form water-order-modal-form" onSubmit={async (event) => {
            event.preventDefault();
            if (saving || !canEdit || !dirty) return;
            setSaving(true); setError("");
            try {
              const saved = await updateWaterCustomer(customerId, fields);
              setFields(fieldsFor(saved));
              setDetail((previous) => ({ ...previous, customer: saved }));
              pushToast({ tone: "success", title: "Saved", message: "Customer details saved." }); onSaved();
            } catch (err) { setError(err.message); }
            finally { setSaving(false); }
          }}>
            <div className="water-order-modal-grid">
              <label>Customer name<input required maxLength={160} value={fields.name} disabled={!canEdit || saving} onChange={(event) => setFields({ ...fields, name: event.target.value })} /></label>
              <label>Phone<input type="tel" maxLength={32} value={fields.phone} disabled={!canEdit || saving} onChange={(event) => setFields({ ...fields, phone: event.target.value })} /></label>
              <label className="water-order-modal-field--wide">Email<input type="email" maxLength={254} value={fields.email} disabled={!canEdit || saving} onChange={(event) => setFields({ ...fields, email: event.target.value })} /></label>
            </div>
            {canEdit ? <PortalAction type="submit" className="admin-primary" icon={faFloppyDisk} label={saving ? "Saving…" : "Save customer"} disabled={saving || !dirty} /> : <p className="admin-modal-meta">You have read-only access to customer contact details.</p>}
          </form>
          <section aria-label="Recent customer orders"><h3 className="water-section-title">Recent orders</h3>
            {detail.waterSales.length ? <ul className="water-customer-orders">{detail.waterSales.map((sale) => <li key={sale.id}>
              <strong>{sale.productName}</strong><span>{formatWaterDate(sale.date)} · {sale.quantity} {Number(sale.quantity) === 1 ? "pack" : "packs"}</span>
              <span>{formatCurrency(sale.totalAmount)}{Number(sale.balanceDueCents) > 0 ? ` · ${formatCurrency(sale.balanceDueCents)} outstanding` : ""}</span>
            </li>)}</ul> : <p>No Water orders yet.</p>}
          </section>
        </>}
      </div>
    </div>
    {confirmDialog}
  </div>;
}
