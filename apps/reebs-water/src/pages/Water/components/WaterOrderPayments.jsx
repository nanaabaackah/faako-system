import PortalAction from "../../../components/PortalAction.jsx";

const STATUS_LABELS = { APPLIED: "Applied", REVERSED: "Reversed" };

// Whether an owner or admin may still correct or move this entry: a manual,
// unverified receipt that is applied and not already replaced.
const isEditableReceipt = (entry) => !entry.isCreditApplication && entry.applicationStatus === "APPLIED"
  && !entry.supersededAt && entry.source === "MANUAL" && entry.verificationStatus === "MANUAL";

// The payment history of one order line, shown inside the order dialog.
export default function WaterOrderPayments({ payments = [], canReconcilePayments = false, onCorrect, onMove, saving, formatCurrency, formatDate }) {
  return (
    <section className="water-order-payments" aria-labelledby="water-order-payments-title">
      <h3 id="water-order-payments-title" className="water-section-title">Payments</h3>
      {payments.length ? (
        <ul className="water-order-payments-list">
          {payments.map((entry) => {
            const date = entry.isCreditApplication ? entry.appliedAt : entry.paidAt;
            const reversed = entry.applicationStatus !== "APPLIED" || entry.supersededAt;
            const notes = [
              !entry.isCreditApplication && entry.cashReceivedCents > entry.amountCents
                ? `${formatCurrency(entry.cashReceivedCents - entry.amountCents)} kept as credit` : null,
              entry.correctionReason ? `Corrected: ${entry.correctionReason}` : null,
              entry.applicationStatus === "REVERSED" && !entry.supersededAt && entry.reallocationReason ? `Moved: ${entry.reallocationReason}` : null,
            ].filter(Boolean);
            // The receipt number names the payment everywhere; a provider reference follows it.
            const reference = entry.reference || entry.providerReference;
            const references = [entry.reference, entry.providerReference !== entry.reference ? entry.providerReference : null].filter(Boolean).join(" · ");
            return (
              <li key={entry.applicationId} className={reversed ? "is-reversed" : undefined}>
                <div className="water-order-payment-main">
                  <strong>{formatCurrency(entry.amountCents)}</strong>
                  <span>{formatDate(date)} · {entry.isCreditApplication ? "Customer credit" : entry.method}{references ? ` · ${references}` : ""}</span>
                  {notes.map((note) => <small key={note}>{note}</small>)}
                </div>
                <span className={`water-module-order-pill ${reversed ? "is-unpaid" : "is-paid"}`}>
                  {entry.supersededAt ? "Corrected" : STATUS_LABELS[entry.applicationStatus] || entry.applicationStatus}
                </span>
                {canReconcilePayments && isEditableReceipt(entry) ? (
                  <div className="water-order-payment-actions">
                    <PortalAction className="admin-secondary" label="Correct" aria-label={`Correct payment ${reference}`} onClick={() => onCorrect(entry)} disabled={saving} />
                    {onMove ? <PortalAction className="admin-secondary" label="Move" aria-label={`Move payment ${reference}`} onClick={() => onMove(entry)} disabled={saving} /> : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : <p className="water-module-empty">No payments yet.</p>}
    </section>
  );
}
