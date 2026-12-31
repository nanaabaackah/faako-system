import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AnimatedLoadingState,
  ERPActionBar,
  ERPDangerAction,
  ERPDrawer,
  ERPFormNotice,
  ERPPrimaryAction,
  ERPSecondaryAction,
  useToast,
} from "@faako/ui";
import { validationIssues, vendorFormSchema } from "@faako/validation";
import { Link } from "react-router-dom";
import { reebsApiResponse } from "../../../api/client";
import { useConfirm } from "../../../hooks/useConfirm";
import useUnsavedChanges from "../../../hooks/useUnsavedChanges";
import {
  EMPTY_SUPPLIER_FORM,
  PAYMENT_FIELDS,
  changedSupplierFields,
  formatDate,
  formatLeadTime,
  toSupplierForm,
  toSupplierPayload,
} from "../suppliersShared";
import SupplierFormFields, { PaymentFields } from "./SupplierFormFields";

const readJson = (response) => response.json().catch(() => ({}));

const sendVendorRequest = (method, body) =>
  reebsApiResponse("/api/vendors", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

// One supplier in the shared side panel (SU-08): add, view, edit, archive and
// reactivate. supplierId is null when adding a new supplier.
export default function SupplierDrawer({ open, supplierId, onClose, onSaved }) {
  const confirm = useConfirm();
  const { pushToast } = useToast();
  const isNew = !supplierId;
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [baseline, setBaseline] = useState(EMPTY_SUPPLIER_FORM);
  const [form, setForm] = useState(EMPTY_SUPPLIER_FORM);
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  // Payment details stay masked until an Owner/Admin reveals them (SU-09). The
  // revealed values live only in this panel and are dropped when it closes.
  const [revealedPayment, setRevealedPayment] = useState(null);
  const [revealing, setRevealing] = useState(false);
  const requestRef = useRef(0);

  const isArchived = Boolean(detail?.archivedAt);
  const isDirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(baseline), [baseline, form]);
  useUnsavedChanges(open && isDirty && !saving);

  const loadDetail = useCallback(async (id) => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoading(true);
    setLoadError("");
    try {
      const response = await reebsApiResponse(`/api/vendors?id=${id}`);
      const data = await readJson(response);
      if (requestRef.current !== requestId) return;
      if (!response.ok) throw new Error(data?.error || "Could not load this supplier.");
      setDetail(data);
      setRevealedPayment(null);
      const next = toSupplierForm(data);
      setBaseline(next);
      setForm(next);
    } catch (error) {
      if (requestRef.current === requestId) setLoadError(error.message || "Could not load this supplier.");
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setFormError("");
    setRevealedPayment(null);
    if (isNew) {
      requestRef.current += 1;
      setDetail(null);
      setLoadError("");
      setBaseline(EMPTY_SUPPLIER_FORM);
      setForm(EMPTY_SUPPLIER_FORM);
      return;
    }
    void loadDetail(supplierId);
  }, [isNew, loadDetail, open, supplierId]);

  if (!open) return null;

  const updateField = (field, value) => {
    setFormError("");
    setForm((current) => ({ ...current, [field]: value }));
  };

  const requestClose = async () => {
    if (isDirty && !(await confirm({
      title: isNew ? "Discard this supplier?" : "Leave without saving?",
      message: isNew
        ? "The details you entered have not been saved."
        : `Your changes to ${detail?.name || "this supplier"} have not been saved.`,
      confirmLabel: isNew ? "Discard" : "Discard changes",
      cancelLabel: "Keep editing",
    }))) return;
    onClose();
  };

  // A likely duplicate (same name, email or phone) is a question, not a refusal.
  const confirmDuplicate = (candidates = []) => confirm({
    title: "This supplier may already exist",
    message: `Similar: ${candidates.map((candidate) => `${candidate.name}${candidate.archived ? " (archived)" : ""}`).join(", ")}. Save anyway?`,
    confirmLabel: "Save anyway",
    cancelLabel: "Go back",
    tone: "primary",
  });

  const saveNew = async (confirmPossibleDuplicate = false) => {
    const payload = toSupplierPayload(form);
    const validation = vendorFormSchema.safeParse(payload);
    if (!validation.success) {
      setFormError(validationIssues(validation.error)[0]?.message || "Check the supplier details.");
      return;
    }
    const response = await sendVendorRequest("POST", { ...payload, confirmPossibleDuplicate });
    const data = await readJson(response);
    if (response.status === 409 && data?.code === "VENDOR_DUPLICATE_WARNING") {
      setSaving(false);
      if (await confirmDuplicate(data.candidates)) {
        setSaving(true);
        await saveNew(true);
      }
      return;
    }
    if (!response.ok) throw new Error(data?.error || "Could not add this supplier.");
    setBaseline(form);
    pushToast({ tone: "success", title: "Supplier added", message: `${data?.name || "Supplier"} was added.` });
    onSaved(data, { created: true });
    onClose();
  };

  const saveChanges = async (confirmPossibleDuplicate = false) => {
    const changes = changedSupplierFields(form, baseline, { includePayment: Boolean(revealedPayment) });
    if (!Object.keys(changes).length) {
      pushToast({ tone: "info", title: "Nothing to save", message: "No details have changed." });
      return;
    }
    const validation = vendorFormSchema.partial().safeParse(changes);
    if (!validation.success) {
      setFormError(validationIssues(validation.error)[0]?.message || "Check the supplier details.");
      return;
    }
    const response = await sendVendorRequest("PUT", {
      id: supplierId,
      ...changes,
      // The version this panel loaded (SU-03): a newer save elsewhere is not overwritten.
      expectedUpdatedAt: detail?.updatedAt,
      confirmPossibleDuplicate,
    });
    const data = await readJson(response);
    if (response.status === 409 && data?.code === "VENDOR_DUPLICATE_WARNING") {
      setSaving(false);
      if (await confirmDuplicate(data.candidates)) {
        setSaving(true);
        await saveChanges(true);
      }
      return;
    }
    if (response.status === 409 && data?.code === "VENDOR_CHANGED") {
      setSaving(false);
      if (await confirm({
        title: "This supplier was changed",
        message: "Someone else saved changes after you opened this supplier. Reload it to see them; your edits here will be discarded.",
        confirmLabel: "Reload latest",
        cancelLabel: "Keep my edits",
        tone: "primary",
      })) await loadDetail(supplierId);
      return;
    }
    if (!response.ok) throw new Error(data?.error || "Could not save this supplier.");
    const next = { ...detail, ...data };
    setDetail(next);
    // The response is masked; keep showing what was just saved while revealed.
    const savedPayload = toSupplierPayload(form);
    const nextPayment = revealedPayment
      ? Object.fromEntries(PAYMENT_FIELDS.map((field) => [field, savedPayload[field]]))
      : null;
    setRevealedPayment(nextPayment);
    const nextForm = toSupplierForm(next, nextPayment);
    setBaseline(nextForm);
    setForm(nextForm);
    pushToast({ tone: "success", title: "Supplier saved", message: `${data?.name || "Supplier"} is up to date.` });
    onSaved(data, { created: false });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      if (isNew) await saveNew();
      else await saveChanges();
    } catch (error) {
      pushToast({ tone: "danger", title: "Supplier not saved", message: error.message || "Could not save this supplier." });
    } finally {
      setSaving(false);
    }
  };

  const paymentDirty = PAYMENT_FIELDS.some((field) => form[field] !== baseline[field]);

  const revealPayment = async () => {
    // Nothing on file: there is nothing to reveal or to record, just open the inputs.
    if (!detail?.hasPaymentDetails) {
      setRevealedPayment({ bankName: "", bankAccount: "", mobileMoneyNumber: "" });
      return;
    }
    setRevealing(true);
    try {
      const response = await sendVendorRequest("PATCH", { action: "reveal-payment", id: supplierId });
      const data = await readJson(response);
      if (!response.ok) throw new Error(data?.error || "Could not show the payment details.");
      const payment = Object.fromEntries(PAYMENT_FIELDS.map((field) => [field, data?.[field] || ""]));
      setRevealedPayment(payment);
      setBaseline((current) => ({ ...current, ...payment }));
      setForm((current) => ({ ...current, ...payment }));
    } catch (error) {
      pushToast({ tone: "danger", title: "Payment details not shown", message: error.message || "Could not show the payment details." });
    } finally {
      setRevealing(false);
    }
  };

  const hidePayment = async () => {
    if (paymentDirty && !(await confirm({
      title: "Discard payment changes?",
      message: "Your changes to the payment details have not been saved.",
      confirmLabel: "Discard changes",
      cancelLabel: "Keep editing",
    }))) return;
    const cleared = Object.fromEntries(PAYMENT_FIELDS.map((field) => [field, ""]));
    setRevealedPayment(null);
    setBaseline((current) => ({ ...current, ...cleared }));
    setForm((current) => ({ ...current, ...cleared }));
  };

  const changeArchive = async (archive) => {
    const name = detail?.name || "this supplier";
    const confirmed = await confirm(archive
      ? {
        title: "Archive this supplier?",
        message: `${name} moves to Archived and is no longer suggested for new products. Existing product links and history are kept, and you can reactivate it.`,
        confirmLabel: "Archive",
      }
      : {
        title: "Reactivate this supplier?",
        message: `${name} returns to the active list and can be edited again.`,
        confirmLabel: "Reactivate",
        tone: "primary",
      });
    if (!confirmed) return;
    setArchiving(true);
    try {
      const response = await sendVendorRequest("PATCH", { action: archive ? "archive" : "reactivate", id: supplierId });
      const data = await readJson(response);
      if (!response.ok) throw new Error(data?.error || "Could not update this supplier.");
      pushToast({
        tone: "success",
        title: archive ? "Supplier archived" : "Supplier reactivated",
        message: archive ? `${name} moved to Archived.` : `${name} is back in the active list.`,
      });
      onSaved(data, { created: false });
      if (archive) {
        onClose();
      } else {
        setDetail((current) => ({ ...current, ...data }));
      }
    } catch (error) {
      pushToast({ tone: "danger", title: "Supplier not updated", message: error.message || "Could not update this supplier." });
    } finally {
      setArchiving(false);
    }
  };

  const formId = isNew ? "supplier-create-form" : `supplier-form-${supplierId}`;
  const editable = isNew || (!isArchived && Boolean(detail));
  const linkedProducts = Array.isArray(detail?.linkedProducts) ? detail.linkedProducts : [];
  const description = isNew
    ? ""
    : [detail?.contactName, detail ? `Lead time ${formatLeadTime(detail.leadTimeDays).toLowerCase()}` : "", detail?.updatedAt ? `Updated ${formatDate(detail.updatedAt)}` : ""]
      .filter(Boolean)
      .join(" · ");

  const footer = isNew ? (
    <ERPActionBar align="end">
      <ERPSecondaryAction onClick={requestClose} disabled={saving}>Cancel</ERPSecondaryAction>
      <ERPPrimaryAction type="submit" form={formId} loading={saving} loadingLabel="Saving...">Add supplier</ERPPrimaryAction>
    </ERPActionBar>
  ) : detail ? (
    <ERPActionBar align="end">
      {isArchived ? (
        <ERPSecondaryAction onClick={() => changeArchive(false)} loading={archiving} loadingLabel="Reactivating...">
          Reactivate
        </ERPSecondaryAction>
      ) : (
        <>
          <ERPDangerAction onClick={() => changeArchive(true)} loading={archiving} loadingLabel="Archiving..." disabled={saving}>
            Archive
          </ERPDangerAction>
          <ERPPrimaryAction type="submit" form={formId} loading={saving} loadingLabel="Saving..." disabled={archiving}>
            Save changes
          </ERPPrimaryAction>
        </>
      )}
    </ERPActionBar>
  ) : null;

  return (
    <ERPDrawer
      open
      side="right"
      className="supplier-drawer"
      title={isNew ? "New supplier" : detail?.name || "Supplier"}
      description={description}
      closeLabel={isNew ? "Close new supplier" : "Close supplier"}
      closeDisabled={saving}
      onClose={requestClose}
      footer={footer}
    >
      {loading ? (
        <AnimatedLoadingState compact className="admin-module-loading" title="Loading supplier" message="Opening supplier details and linked products." variant="detail" />
      ) : null}
      {loadError ? (
        <ERPFormNotice tone="danger" title="Supplier unavailable" onDismiss={() => setLoadError("")}>
          {loadError}
        </ERPFormNotice>
      ) : null}

      {isArchived ? (
        <ERPFormNotice tone="warning" title="Archived supplier">
          Archived on {formatDate(detail.archivedAt)}. This record is read-only and is not suggested for new products. Reactivate it to make changes.
        </ERPFormNotice>
      ) : null}

      {!isNew && detail && (detail.phone || detail.email) ? (
        <nav className="supplier-quick-actions" aria-label="Contact supplier">
          {detail.phone ? <a className="admin-secondary" href={`tel:${detail.phone}`}>Call</a> : null}
          {detail.email ? <a className="admin-secondary" href={`mailto:${detail.email}`}>Email</a> : null}
        </nav>
      ) : null}

      {(isNew || detail) ? (
        <form id={formId} className="supplier-form" onSubmit={handleSubmit}>
          {formError ? (
            <ERPFormNotice tone="danger" title="Check the supplier details" onDismiss={() => setFormError("")}>
              {formError}
            </ERPFormNotice>
          ) : null}
          <SupplierFormFields form={form} onChange={updateField} idPrefix={formId} disabled={!editable} />

          <fieldset className="supplier-form-section">
            <legend>Payment details</legend>
            {isNew || revealedPayment ? (
              <PaymentFields form={form} onChange={updateField} idPrefix={formId} disabled={!editable} />
            ) : detail?.hasPaymentDetails ? (
              <dl className="supplier-payment-summary" aria-label="Payment details, hidden">
                <div><dt>Bank</dt><dd>{detail.bankName || "-"}</dd></div>
                <div><dt>Account number</dt><dd>{detail.bankAccount || "-"}</dd></div>
                <div><dt>Mobile Money</dt><dd>{detail.mobileMoneyNumber || "-"}</dd></div>
              </dl>
            ) : (
              <p className="supplier-muted">No payment details on file.</p>
            )}
            {!isNew ? (
              <div className="supplier-payment-actions">
                {revealedPayment ? (
                  <ERPSecondaryAction onClick={hidePayment} disabled={saving}>
                    Hide payment details
                  </ERPSecondaryAction>
                ) : detail?.hasPaymentDetails ? (
                  <ERPSecondaryAction onClick={revealPayment} loading={revealing} loadingLabel="Showing...">
                    Show payment details
                  </ERPSecondaryAction>
                ) : editable ? (
                  <ERPSecondaryAction onClick={revealPayment}>Add payment details</ERPSecondaryAction>
                ) : null}
                {detail?.hasPaymentDetails ? (
                  <small className="supplier-muted">Each time these are shown, it is recorded in the audit log.</small>
                ) : null}
              </div>
            ) : null}
          </fieldset>
        </form>
      ) : null}

      {!isNew && detail ? (
        <section className="supplier-detail-block" aria-labelledby={`${formId}-products`}>
          <div className="supplier-detail-block-head">
            <h3 id={`${formId}-products`}>Linked products</h3>
            <span>{linkedProducts.length}</span>
          </div>
          {linkedProducts.length ? (
            <ul className="supplier-product-list">
              {linkedProducts.map((product) => (
                <li key={product.id}>
                  <Link to={`/admin/inventory?search=${encodeURIComponent(product.name || "")}`}>
                    {product.name || `Product #${product.id}`}
                  </Link>
                  <span>
                    {product.sku ? `${product.sku} · ` : ""}Qty {Number(product.stock || 0)}
                    {product.isArchived ? " · archived" : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="supplier-muted">No products linked yet. Link them from a Stock item, or use Auto-link products.</p>
          )}
        </section>
      ) : null}
    </ERPDrawer>
  );
}
