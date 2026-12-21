import { useConfirm } from "../hooks/useConfirm";
import React, { useEffect, useRef, useState } from "react";
import { FiMinusCircle } from "react-icons/fi";
import { ERPPrimaryAction } from "@faako/ui";
import { apiGet, apiPost } from "../api/client";

const CREDITABLE = new Set(["SENT", "ACCEPTED", "OVERDUE"]);
const money = (amount, currency) => new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(Number(amount || 0));
const emptyForm = () => ({ amount: "", reason: "" });

// Credit notes lower what the client still owes on an invoice. They cover the
// unpaid balance only; the server enforces every rule shown here.
export default function InvoiceCreditNotes({ invoice, balance = 0, onIssued, onError, onNotice }) {
  const [notes, setNotes] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const request = useRef(null);
  const mounted = useRef(false);
  const canIssue = CREDITABLE.has(invoice.status) && balance > 0;

  useEffect(() => {
    mounted.current = true;
    apiGet(`/api/invoices/${invoice.id}/credit-notes`, { fallbackMessage: "Unable to load credit notes." })
      .then((data) => { if (mounted.current) { setNotes(data?.creditNotes || []); setLoaded(true); } })
      .catch((error) => { if (mounted.current) { setLoaded(true); onError?.(error.message); } });
    return () => { mounted.current = false; };
    // The parent keys this component by invoice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice.id]);

  const update = (field, value) => {
    request.current = null;
    setForm((previous) => ({ ...previous, [field]: value }));
  };

  const issue = async (event) => {
    event.preventDefault();
    if (busy) return;
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > balance + 0.005) {
      onError?.(`Enter an amount up to the unpaid balance of ${money(balance, invoice.currency)}.`);
      return;
    }
    if (form.reason.trim().length < 3) {
      onError?.("Give a reason for the credit note.");
      return;
    }
    const confirmed = await confirm({
      title: "Issue credit note?",
      message: `This takes ${money(amount, invoice.currency)} off what the client owes on ${invoice.invoiceNumber}. Credit notes cannot be edited or removed.`,
      confirmLabel: "Issue credit note", tone: "primary",
    });
    if (!confirmed) return;
    if (!request.current) {
      request.current = { key: globalThis.crypto?.randomUUID?.() || `credit-${Date.now()}-${Math.random()}` };
    }
    setBusy(true);
    try {
      const result = await apiPost(`/api/invoices/${invoice.id}/credit-notes`, { amount: form.amount, reason: form.reason.trim() }, {
        headers: { "Idempotency-Key": request.current.key }, fallbackMessage: "Unable to issue credit note.",
      });
      if (!mounted.current) return;
      request.current = null;
      setNotes((previous) => previous.some((note) => note.id === result.creditNote.id) ? previous : [...previous, result.creditNote]);
      setForm(emptyForm());
      setExpanded(false);
      onNotice?.(`Credit note ${result.creditNote.creditNoteNumber} issued.`);
      onIssued?.(result.invoice);
    } catch (error) {
      if (mounted.current) onError?.(error.message || "Unable to issue credit note.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  if (!loaded || (!notes.length && !canIssue)) return null;

  return (
    <section className="invoice-preview-card stack credit-notes" aria-label="Credit notes" aria-busy={busy}>
      <div className="panel-header">
        <div><h4>Credit notes</h4></div>
        {canIssue ? (
          <div className="header-actions">
            <ERPPrimaryAction className="button button-ghost" icon={expanded ? undefined : <FiMinusCircle aria-hidden="true" />} disabled={busy} onClick={() => setExpanded((value) => !value)}>
              {expanded ? "Cancel" : "Issue credit note"}
            </ERPPrimaryAction>
          </div>
        ) : null}
      </div>
      {expanded ? (
        <form className="stack" onSubmit={issue}>
          <p className="muted">Reduces the unpaid balance of {money(balance, invoice.currency)}. To return money already received, refund the payment instead.</p>
          <label className="form-field"><span>Amount ({invoice.currency})</span>
            <input className="input" type="number" inputMode="decimal" required min="0.01" max={balance} step="0.01" value={form.amount} disabled={busy} onChange={(event) => update("amount", event.target.value)} />
          </label>
          <label className="form-field"><span>Reason</span>
            <input className="input" required minLength={3} maxLength={500} value={form.reason} disabled={busy} placeholder="e.g. Proposal amended to a lower total" onChange={(event) => update("reason", event.target.value)} />
          </label>
          <ERPPrimaryAction className="button button-primary" type="submit" disabled={busy} loading={busy} loadingLabel="Issuing">
            {request.current && !busy ? "Retry credit note" : "Issue credit note"}
          </ERPPrimaryAction>
        </form>
      ) : null}
      {notes.map((note) => (
        <article key={note.id} className="credit-notes__entry">
          <div>
            <strong>{note.creditNoteNumber}</strong>
            <p className="muted">{note.reason}</p>
            <small>{new Date(note.issuedAt).toLocaleDateString("en-GB")}{note.issuedBy?.fullName ? ` · ${note.issuedBy.fullName}` : ""}</small>
          </div>
          <strong>-{money(note.amount, note.currency)}</strong>
        </article>
      ))}
    </section>
  );
}
