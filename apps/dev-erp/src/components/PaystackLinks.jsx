import { useConfirm } from "../hooks/useConfirm";
import React, { useEffect, useRef, useState } from "react";
import { FiCopy, FiFileText, FiLink, FiRefreshCw, FiXCircle } from "react-icons/fi";
import { Link } from "react-router-dom";
import { ERPPrimaryAction, ERPSecondaryAction, SelectField, useToast } from "@faako/ui";
import { apiGet, apiPost } from "../api/client";

const statusLabels = { PENDING: "Awaiting payment", SETTLED: "Paid", REFUNDED: "Refunded", CANCELLED: "Cancelled", EXPIRED: "Expired", FAILED: "Link not created", NEEDS_REVIEW: "Paid, needs review" };
const providerReview = link => link.status !== "REFUNDED" && ["reversed", "reversal_pending"].includes(link.lastProviderStatus);
const paymentStatusLabel = link => {
  if (providerReview(link)) return "Reversal needs review";
  if (link.status === "PENDING") {
    if (!link.checkoutUrl) return "Needs reconciliation";
    if (link.lastProviderStatus === "failed") return "Payment failed";
    if (link.lastProviderStatus === "abandoned") return "Payment incomplete";
  }
  return statusLabels[link.status] || link.status;
};
const money = (pesewas) => new Intl.NumberFormat("en-GH", { style: "currency", currency: "GHS" }).format(pesewas / 100);
const emptyForm = (balance) => ({ amount: balance > 0 ? Number(balance).toFixed(2) : "", customerName: "", customerEmail: "", description: "" });

// Shared view for invoices and standalone requests. Server decides whether
// payment links are enabled and which organization can access each record.
export default function PaystackLinks({
  invoiceId, organizationId, organizationName, balance = 0, canCreate = true,
  onError, onNotice, onSettled,
}) {
  const endpoint = invoiceId ? "/api/invoices/" + invoiceId + "/paystack-links" : "/api/accounting/paystack-links";
  const query = organizationId ? "?organizationId=" + encodeURIComponent(organizationId) : "";
  const [enabled, setEnabled] = useState(null);
  const [links, setLinks] = useState([]);
  const [nextBefore, setNextBefore] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [form, setForm] = useState(() => emptyForm(balance));
  const [busy, setBusy] = useState("");
  const { pushToast } = useToast();
  const confirm = useConfirm();
  const [refundLink, setRefundLink] = useState("");
  const [refundId, setRefundId] = useState("");
  const [attachLink, setAttachLink] = useState("");
  const [eligibleInvoices, setEligibleInvoices] = useState([]);
  const [attachInvoiceId, setAttachInvoiceId] = useState("");
  const request = useRef(null);
  const mounted = useRef(false);
  const sequence = useRef(0);
  const callbacks = useRef({ onError, onNotice, onSettled });
  useEffect(() => { callbacks.current = { onError, onNotice, onSettled }; }, [onError, onNotice, onSettled]);

  const load = async (before = null) => {
    const token = ++sequence.current;
    const url = endpoint + query + (before ? (query ? "&" : "?") + "before=" + before : "");
    const data = await apiGet(url, { fallbackMessage: "Unable to load payment links." });
    if (!mounted.current || token !== sequence.current) return;
    setEnabled(data?.enabled === true);
    setLinks(previous => before ? [...previous, ...(data.links || []).filter(item => !previous.some(link => link.reference === item.reference))] : data.links || []);
    setNextBefore(data.nextBefore || null);
  };

  useEffect(() => {
    mounted.current = true;
    load().catch(error => {
      if (mounted.current) {
        setEnabled(false);
        if (error.status !== 404) callbacks.current.onError?.(error.message);
      }
    });
    return () => { mounted.current = false; };
    // The parent keys this shared component by invoice or organization.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, query]);

  const update = (field, value) => setForm(previous => ({ ...previous, [field]: value }));
  const create = async event => {
    event.preventDefault();
    if (busy) return;
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount < 1 || (invoiceId && amount > balance)) {
      callbacks.current.onError?.("Enter a valid payment amount.");
      return;
    }
    const payload = invoiceId ? { amount: form.amount } : { ...form, organizationId: Number(organizationId) };
    if (!request.current) {
      if (!globalThis.crypto?.randomUUID) {
        callbacks.current.onError?.("Payment links require a secure browser connection.");
        return;
      }
      request.current = { key: globalThis.crypto.randomUUID(), payload };
    }
    setBusy("create");
    try {
      const created = await apiPost(endpoint, request.current.payload, {
        headers: { "Idempotency-Key": request.current.key }, fallbackMessage: "Unable to create payment link.",
      });
      if (!mounted.current) return;
      request.current = null;
      setForm(emptyForm(balance));
      setExpanded(false);
      setLinks(previous => [created, ...previous.filter(item => item.reference !== created.reference)]);
      if (created.status === "FAILED") callbacks.current.onError?.("Paystack could not create this link. Check the amount and customer email, then try again.");
      else if (created.status === "PENDING" && !created.checkoutUrl) callbacks.current.onError?.("Payment request saved. Verify its status before creating another link.");
      else callbacks.current.onNotice?.(created.status === "PENDING" ? "Payment link ready." : "Payment request recovered.");
      await load().catch(error => callbacks.current.onError?.(error.message || "Unable to refresh payment links."));
    } catch (error) {
      if (mounted.current) {
        // Preserve the same payload/key when initialization may have reached
        // the provider. Do not automatically generate another payment.
        if ([400, 401, 403, 404, 409, 422].includes(error.status)) request.current = null;
        callbacks.current.onError?.(error.message || "Unable to create payment link.");
        await load().catch(() => {});
      }
    } finally { if (mounted.current) setBusy(""); }
  };

  const reconcile = async link => {
    if (busy) return;
    setBusy(link.reference);
    try {
      const result = await apiPost("/api/invoice-payments/paystack/" + encodeURIComponent(link.reference) + "/reconcile", {});
      if (!mounted.current) return;
      await load();
      if (result.settled) await callbacks.current.onSettled?.();
      if (mounted.current) {
        if (result.settled) callbacks.current.onNotice?.("Payment confirmed.");
        else if (result.needsReview) callbacks.current.onError?.("Paystack collected this payment but it could not be posted: " + (result.reason || "review required") + ".");
        else if (result.expired) pushToast({ id: "payment-status", tone: "info", title: "Link expired", message: "Paystack confirmed this link was not paid. You can create a new one." });
        else if (["reversed", "reversal_pending"].includes(result.providerStatus)) callbacks.current.onError?.("A provider reversal requires review.");
        else if (["failed", "abandoned"].includes(result.providerStatus)) pushToast({ id: "payment-status", tone: "warning", title: "Payment incomplete", message: "Review the existing link before creating another." });
        else pushToast({ id: "payment-status", tone: "info", title: "Payment not yet confirmed" });
      }
    } catch (error) { if (mounted.current) callbacks.current.onError?.(error.message || "Unable to verify payment."); }
    finally { if (mounted.current) setBusy(""); }
  };

  const cancelLink = async link => {
    if (busy) return;
    const confirmed = await confirm({
      title: "Cancel payment link?",
      message: `The ${money(link.amountPesewas)} link will stop working. Paystack is checked first, and a paid link is never cancelled.`,
      confirmLabel: "Cancel link", cancelLabel: "Keep link",
    });
    if (!confirmed) return;
    setBusy("cancel:" + link.reference);
    try {
      await apiPost("/api/invoice-payments/paystack/" + encodeURIComponent(link.reference) + "/cancel", {});
      if (!mounted.current) return;
      await load();
      if (mounted.current) callbacks.current.onNotice?.("Payment link cancelled.");
    } catch (error) {
      if (mounted.current) {
        callbacks.current.onError?.(error.message || "Unable to cancel payment link.");
        await load().catch(() => {});
      }
    } finally { if (mounted.current) setBusy(""); }
  };

  const reconcileRefund = async (event, link) => {
    event.preventDefault();
    if (busy) return;
    setBusy("refund:" + link.reference);
    try {
      const result = await apiPost("/api/invoice-payments/paystack/" + encodeURIComponent(link.reference) + "/refund", { refundId });
      if (!mounted.current) return;
      await load();
      if (result.processed) {
        setRefundLink("");
        setRefundId("");
        await callbacks.current.onSettled?.();
        if (mounted.current) callbacks.current.onNotice?.("Refund reconciled.");
      } else if (mounted.current) pushToast({ id: "refund-status", tone: "info", title: "Refund not yet processed" });
    } catch (error) { if (mounted.current) callbacks.current.onError?.(error.message || "Unable to verify refund."); }
    finally { if (mounted.current) setBusy(""); }
  };

  const sendReceipt = async link => {
    if (busy) return;
    const resend = Boolean(link.receiptResend);
    const acceptDuplicate = link.receiptResend === "MAY_DUPLICATE";
    if (acceptDuplicate && !(await confirm({
      title: "Send this receipt again?",
      message: "The first email may have been delivered, so the client could receive it twice.",
      confirmLabel: "Send again",
    }))) return;
    setBusy("receipt:" + link.reference);
    try {
      const result = await apiPost("/api/invoice-payments/paystack/" + encodeURIComponent(link.reference) + "/receipt", resend ? { resend, acceptDuplicate } : {});
      if (!mounted.current) return;
      await load();
      if (result.status === "SENT") callbacks.current.onNotice?.("Receipt email sent.");
      else if (result.status === "REVIEW") callbacks.current.onError?.("Receipt delivery requires review.");
    } catch (error) { if (mounted.current) callbacks.current.onError?.(error.message || "Unable to send receipt."); }
    finally { if (mounted.current) setBusy(""); }
  };

  const prepareInvoice = async (link, targetId = null) => {
    if (busy) return;
    setBusy("invoice:" + link.reference);
    try {
      const result = await apiPost("/api/invoice-payments/paystack/" + encodeURIComponent(link.reference) + "/invoice", targetId ? { invoiceId: Number(targetId) } : {});
      if (!mounted.current) return;
      setLinks(previous => previous.map(item => item.reference === link.reference ? { ...item, linkedInvoice: { id: result.invoiceId, invoiceNumber: result.invoiceNumber } } : item));
      setAttachLink("");
      await load();
      await callbacks.current.onSettled?.();
      callbacks.current.onNotice?.(result.created ? "Paid invoice created." : "Payment linked to invoice.");
    } catch (error) { if (mounted.current) callbacks.current.onError?.(error.message || "Unable to link payment to invoice."); }
    finally { if (mounted.current) setBusy(""); }
  };

  const chooseInvoice = async link => {
    if (busy) return;
    if (attachLink === link.reference) { setAttachLink(""); return; }
    setAttachLink(link.reference);
    setEligibleInvoices([]);
    setAttachInvoiceId("");
    setBusy("eligible:" + link.reference);
    try {
      const result = await apiGet("/api/invoice-payments/paystack/" + encodeURIComponent(link.reference) + "/eligible-invoices");
      if (mounted.current) setEligibleInvoices(result.invoices || []);
    } catch (error) { if (mounted.current) { setAttachLink(""); callbacks.current.onError?.(error.message || "Unable to load matching invoices."); } }
    finally { if (mounted.current) setBusy(""); }
  };

  const copy = async (link, referenceOnly = false) => {
    try {
      await navigator.clipboard.writeText(referenceOnly ? link.reference : link.checkoutUrl);
      if (mounted.current) callbacks.current.onNotice?.(referenceOnly ? "Payment reference copied." : "Payment link copied.");
    } catch { callbacks.current.onError?.(referenceOnly ? "Unable to copy payment reference." : "Unable to copy the payment link. Open the link to copy its address."); }
  };

  const refresh = async (before = null) => {
    if (busy) return;
    setBusy(before ? "more" : "refresh");
    try { await load(before); }
    catch (error) { if (mounted.current) callbacks.current.onError?.(error.message); }
    finally { if (mounted.current) setBusy(""); }
  };

  if (enabled !== true) return null;
  const pending = links.some(item => item.status === "PENDING");
  const mayCreate = canCreate && (!invoiceId || (balance >= 1 && !pending));
  const locked = Boolean(busy || request.current);
  return (
    <section className={invoiceId ? "invoice-preview-card stack payment-links" : "panel stack payment-links"} aria-label="Payment links" aria-busy={Boolean(busy)}>
      <div className="panel-header">
        <div>
          <h4>Payment links</h4>
          {!invoiceId && organizationName ? <p className="payment-links__organization">{organizationName}</p> : null}
        </div>
        <div className="header-actions">
          <ERPSecondaryAction className="button button-ghost" disabled={Boolean(busy)} loading={busy === "refresh"} loadingLabel="Refreshing" icon={<FiRefreshCw />} onClick={() => refresh()}>
            Refresh
          </ERPSecondaryAction>
          {(mayCreate || expanded) ? <ERPPrimaryAction className="button button-primary" icon={expanded ? undefined : <FiLink />} disabled={locked} onClick={() => { setForm(emptyForm(balance)); setExpanded(value => !value); }}>
            {expanded ? "Cancel" : "Create link"}
          </ERPPrimaryAction> : null}
        </div>
      </div>
      {expanded ? (
        <form className="stack" onSubmit={create}>
          {!invoiceId ? <>
            <label className="form-field"><span>Customer name</span><input className="input" required maxLength={160} value={form.customerName} disabled={locked} onChange={event => update("customerName", event.target.value)} /></label>
            <label className="form-field"><span>Customer email</span><input className="input" type="email" required maxLength={254} value={form.customerEmail} disabled={locked} onChange={event => update("customerEmail", event.target.value)} /></label>
            <label className="form-field"><span>Description</span><input className="input" required maxLength={240} value={form.description} disabled={locked} onChange={event => update("description", event.target.value)} /></label>
          </> : null}
          <label className="form-field"><span>Amount (GHS)</span><input className="input" type="number" inputMode="decimal" required min="1" max={invoiceId ? balance : undefined} step="0.01" value={form.amount} disabled={locked} onChange={event => update("amount", event.target.value)} /></label>
          <ERPPrimaryAction className="button button-primary" type="submit" disabled={Boolean(busy)} loading={busy === "create"} loadingLabel="Creating">
            {request.current && !busy ? "Retry request" : "Generate payment link"}
          </ERPPrimaryAction>
        </form>
      ) : null}
      {!links.length && !busy ? <p className="muted">No payment links yet.</p> : null}
      {links.map(link => (
        <article key={link.reference} className="invoice-payment-history__entry">
          <div>
            <div className="payment-links__summary">
              <strong>{money(link.amountPesewas)}</strong>
            <span className={"status-pill is-" + (link.status === "NEEDS_REVIEW" ? "danger" : providerReview(link) ? "warning" : link.status === "SETTLED" ? "success" : link.status === "PENDING" ? "warning" : "info")}>
              {paymentStatusLabel(link)}
            </span>
            </div>
            {link.customerName ? <p className="muted">{link.customerName}</p> : null}
            {link.description ? <p className="muted">{link.description}</p> : null}
            {link.status === "NEEDS_REVIEW" ? <p className="payment-links__review" role="note">
              Paystack collected this payment but it could not be posted{link.reviewReason ? ": " + link.reviewReason : "."} Resolve the cause and verify again, or refund it in Paystack and reconcile the refund.
            </p> : null}
            {link.createdAt ? <small>{new Date(link.createdAt).toLocaleDateString("en-GB")}</small> : null}
          </div>
          <div className="invoice-payment-history__actions">
            {link.checkoutUrl && link.status === "PENDING" && !providerReview(link) ? <>
              <ERPSecondaryAction className="button button-ghost" disabled={Boolean(busy)} icon={<FiCopy />} onClick={() => copy(link)}>
                Copy link
              </ERPSecondaryAction>
              <a className="button button-ghost" href={link.checkoutUrl} target="_blank" rel="noopener noreferrer">Open link</a>
            </> : null}
            {!invoiceId && link.linkedInvoice && !link.linkedInvoice.archivedAt ? <Link className="button button-ghost" to={"/finance/invoices?invoiceId=" + link.linkedInvoice.id}>View invoice</Link> : null}
            {!invoiceId && link.linkedInvoice?.archivedAt ? <small>{link.linkedInvoice.invoiceNumber} · Archived</small> : null}
            {!invoiceId && !link.linkedInvoice && link.status === "SETTLED" && !providerReview(link) ? <ERPPrimaryAction className="button button-primary" icon={<FiFileText />} disabled={Boolean(busy)} loading={busy === "invoice:" + link.reference} loadingLabel="Creating" onClick={() => prepareInvoice(link)}>Generate invoice</ERPPrimaryAction> : null}
            {["PENDING", "SETTLED", "NEEDS_REVIEW"].includes(link.status) ? <ERPSecondaryAction className="button button-ghost" disabled={Boolean(busy)} loading={busy === link.reference} loadingLabel="Verifying" onClick={() => reconcile(link)}>{link.status === "NEEDS_REVIEW" ? "Retry posting" : "Verify payment"}</ERPSecondaryAction> : null}
            <details className="payment-links__more">
              <summary>More actions</summary>
              <div className="payment-links__more-actions">
            <ERPSecondaryAction className="button button-ghost" disabled={Boolean(busy)} icon={<FiCopy />} onClick={() => copy(link, true)} aria-label="Copy payment reference">
              Copy reference
            </ERPSecondaryAction>
            {link.status === "PENDING" ? <ERPSecondaryAction className="button button-ghost" disabled={Boolean(busy)} icon={<FiXCircle />} loading={busy === "cancel:" + link.reference} loadingLabel="Cancelling" onClick={() => cancelLink(link)}>Cancel link</ERPSecondaryAction> : null}
            {!invoiceId && !link.linkedInvoice && link.status === "SETTLED" && !providerReview(link) ? <>
              <ERPSecondaryAction className="button button-ghost" disabled={Boolean(busy)} loading={busy === "eligible:" + link.reference} loadingLabel="Loading" onClick={() => chooseInvoice(link)}>Attach to invoice</ERPSecondaryAction>
              {attachLink === link.reference && busy !== "eligible:" + link.reference ? <div className="stack">
                {eligibleInvoices.length ? <>
                  <SelectField label="Invoice" value={attachInvoiceId} onChange={event => setAttachInvoiceId(event.target.value)}><option value="">Select invoice</option>{eligibleInvoices.map(invoice => <option key={invoice.id} value={invoice.id}>{invoice.invoiceNumber} · {money(invoice.balancePesewas ?? Math.round(invoice.balance * 100))} due</option>)}</SelectField>
                  <ERPPrimaryAction className="button button-primary" disabled={!attachInvoiceId || Boolean(busy)} loading={busy === "invoice:" + link.reference} loadingLabel="Attaching" onClick={() => prepareInvoice(link, attachInvoiceId)}>Attach payment</ERPPrimaryAction>
                </> : <small>No matching outstanding invoices.</small>}
              </div> : null}
            </> : null}
            {["SETTLED", "NEEDS_REVIEW"].includes(link.status) ? <ERPSecondaryAction className="button button-ghost" disabled={Boolean(busy)} onClick={() => { setRefundLink(refundLink === link.reference ? "" : link.reference); setRefundId(""); }}>Reconcile refund</ERPSecondaryAction> : null}
            {["SETTLED", "NEEDS_REVIEW"].includes(link.status) && refundLink === link.reference ? <form className="stack payment-links__refund" onSubmit={event => reconcileRefund(event, link)}>
              <label className="form-field"><span>Paystack refund ID</span><input className="input" inputMode="numeric" pattern="[0-9]+" required value={refundId} disabled={Boolean(busy)} onChange={event => setRefundId(event.target.value)} /></label>
              <ERPPrimaryAction className="button button-primary" type="submit" disabled={Boolean(busy)} loading={busy === "refund:" + link.reference} loadingLabel="Verifying">Verify refund</ERPPrimaryAction>
            </form> : null}
            {link.status === "SETTLED" && !providerReview(link) && link.receiptEmailStatus === "NOT_SENT" ? <ERPSecondaryAction className="button button-ghost" disabled={Boolean(busy)} loading={busy === "receipt:" + link.reference} loadingLabel="Sending" onClick={() => sendReceipt(link)}>Email receipt</ERPSecondaryAction> : null}
            {link.receiptResend ? <ERPSecondaryAction className="button button-ghost" disabled={Boolean(busy)} loading={busy === "receipt:" + link.reference} loadingLabel="Sending" onClick={() => sendReceipt(link)}>Resend receipt</ERPSecondaryAction> : null}
              </div>
            </details>
            {link.status === "SETTLED" && link.receiptEmailStatus === "SENT" ? <span className="status-pill is-success">Receipt sent</span> : null}
            {link.status === "SETTLED" && ["SENDING", "REVIEW"].includes(link.receiptEmailStatus) ? <span className="status-pill is-warning">{link.receiptEmailStatus === "SENDING" ? "Receipt delivery pending" : "Receipt delivery needs review"}</span> : null}
          </div>
        </article>
      ))}
      {nextBefore ? <ERPSecondaryAction className="button button-ghost" disabled={Boolean(busy)} loading={busy === "more"} loadingLabel="Loading" onClick={() => refresh(nextBefore)}>Load more</ERPSecondaryAction> : null}
    </section>
  );
}

