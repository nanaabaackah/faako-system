import { useEffect, useRef, useState } from "react";
import { AnimatedLoadingState, ERPModal, IconsaxIcon, InlineNotice, StatusPill, TextareaField, useToast } from "@faako/ui";
import Button from "./ActionButton.jsx";
import HistoryDisclosure from "./HistoryDisclosure.jsx";
import { staffDate, staffDateTime } from "../lib/staffDates.js";
import { closeoutEventActor, closeoutEventLabels, closeoutStates, tripLifecycleChip } from "../lib/tripLifecycle.js";

// Items that can stop a cancellation; the rest only matter for completion.
const CANCEL_BLOCKING = ["credit", "pack_delivery"];
const actions = {
  complete: { title: "Complete this trip?", confirm: "Complete trip", busy: "Completing…", success: "Trip completed",
    message: "The trip becomes read-only. Notes, payments, refunds and feedback still work. You can reopen it later." },
  reopen: { title: "Reopen this trip?", confirm: "Reopen trip", busy: "Reopening…", success: "Trip reopened",
    message: "Staff can change the trip again. It won't complete automatically for the next 30 days." },
  cancel: { title: "Cancel this trip?", confirm: "Cancel trip", busy: "Cancelling…", success: "Trip cancelled",
    message: "Pending feedback requests stop and no new ones are sent. Answers already received are kept." },
  restore: { title: "Restore this trip?", confirm: "Restore trip", busy: "Restoring…", success: "Trip restored",
    message: "The trip counts as confirmed again. Feedback requests that were stopped are not resent." },
};
const fresh = action => ({ action, key: crypto.randomUUID(), reason: "", earlyReason: "", note: "", overrides: {} });

function summaryLine(view) {
  if (view.completion) return view.completion.method === "auto"
    ? `Completed automatically on ${staffDate(view.completion.at)}.`
    : `Completed by ${view.completion.by || "a staff member"} on ${staffDate(view.completion.at)}.`;
  if (view.cancellation) return `Cancelled by ${view.cancellation.by || "a staff member"} on ${staffDate(view.cancellation.at)}.`;
  if (view.lifecycle === "upcoming") return "This trip hasn't started. If it won't go ahead, cancel it.";
  if (view.lifecycle === "in_progress") return "This trip is under way. It can be completed early with a reason.";
  if (view.blocking) return `${view.blocking === 1 ? "One item stops" : view.blocking + " items stop"} this trip from completing. Resolve ${view.blocking === 1 ? "it" : "them"}, or override with a reason.`;
  if (view.automaticCompletion && view.autoCompleteAt) return `Nothing blocks this trip. It completes automatically on ${staffDate(view.autoCompleteAt)}.`;
  return "Nothing blocks this trip. It's ready to complete.";
}

// The closeout checklist for one confirmed trip. Everyone with plan access sees
// it; only Owner and Superadmin (canManage) get the actions.
export default function TripCloseoutPanel({ api, session, reference, disabled = false, onChange }) {
  const { pushToast } = useToast();
  const [state, setState] = useState({ loading: true, error: "", view: null });
  const [revision, setRevision] = useState(0);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const lock = useRef(false);
  const path = `/api/agent/travel-plans/${reference}/closeout`;
  useEffect(() => {
    let active = true;
    api.get(path, { responseMode: "data" })
      .then(view => { if (active) setState({ loading: false, error: "", view }); })
      .catch(error => { if (active) setState({ loading: false, error: error.message || "The closeout checklist could not be loaded.", view: null }); });
    return () => { active = false; };
  }, [api, path, revision]);

  if (state.loading) return <section className="travel-plan-editor-panel trip-closeout"><AnimatedLoadingState layout="list" count={3} title="Loading closeout checklist" message={null}/></section>;
  if (state.error) return <section className="travel-plan-editor-panel trip-closeout"><InlineNotice tone="danger" title="Closeout checklist unavailable" message={state.error}/></section>;
  const view = state.view;
  const chip = tripLifecycleChip(view);
  const blockingItems = view.items.filter(item => item.state === "blocking");
  const openWarnings = view.items.filter(item => item.state === "warning");
  const needOverride = form?.action === "complete" ? blockingItems : form?.action === "cancel" ? blockingItems.filter(item => CANCEL_BLOCKING.includes(item.item)) : [];
  const early = form?.action === "complete" && view.lifecycle === "in_progress";
  const update = changes => { setFormError(""); setForm(current => ({ ...current, ...changes, key: crypto.randomUUID() })); };
  const close = () => { if (!busy) { setForm(null); setFormError(""); } };

  const submit = async event => {
    event.preventDefault();
    if (lock.current || !form) return;
    const reason = text => text.trim();
    const overrides = needOverride.map(item => ({ item: item.item, reason: reason(form.overrides[item.item] || "") }));
    if (overrides.some(entry => !entry.reason)) { setFormError("Give a reason for each item you override."); return; }
    if (early && !reason(form.earlyReason)) { setFormError("Say why the trip is being completed before it ends."); return; }
    if (form.action !== "complete" && !reason(form.reason)) { setFormError("Give a reason."); return; }
    const json = { expectedVersion: view.version, idempotencyKey: form.key,
      ...(form.action === "complete" ? { note: reason(form.note) || undefined, earlyReason: early ? reason(form.earlyReason) : undefined, overrides }
        : form.action === "cancel" ? { reason: reason(form.reason), overrides } : { reason: reason(form.reason) }) };
    lock.current = true; setBusy(true); setFormError("");
    try {
      const result = await api.post(`/api/agent/travel-plans/${reference}/${form.action}`, { responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken }, json });
      const next = { ...result, automaticCompletion: view.automaticCompletion };
      setState({ loading: false, error: "", view: next });
      setForm(null);
      pushToast({ tone: "success", title: actions[form.action].success, message: result.replayed ? "This was already done." : undefined });
      onChange?.(next);
    } catch (error) {
      setFormError(error.message || "The trip was not updated.");
      // A changed plan or checklist needs a fresh view before the next try.
      if (error.status === 409) setRevision(value => value + 1);
    } finally { lock.current = false; setBusy(false); }
  };

  const action = form && actions[form.action];
  const can = name => !disabled && view.canManage && {
    complete: ["in_progress", "awaiting_closeout"].includes(view.lifecycle),
    cancel: ["upcoming", "in_progress", "awaiting_closeout"].includes(view.lifecycle),
    reopen: view.lifecycle === "completed",
    restore: view.lifecycle === "cancelled",
  }[name];

  return <section className="travel-plan-editor-panel trip-closeout" aria-labelledby={`trip-closeout-${reference}`} data-overdue={view.overdue || undefined}>
    <div className="trip-closeout__heading">
      <h3 id={`trip-closeout-${reference}`}>Trip closeout</h3>
      {chip && <StatusPill tone={chip.tone}>{chip.label}</StatusPill>}
    </div>
    <p className="trip-closeout__summary">{summaryLine(view)}</p>
    {view.completion?.note && <p className="trip-closeout__note"><strong>Closeout note</strong>{view.completion.note}</p>}
    {view.cancellation?.reason && <p className="trip-closeout__note"><strong>Reason</strong>{view.cancellation.reason}</p>}
    <ul className="trip-closeout__items" aria-label="Closeout checklist">{view.items.map(item => {
      const status = closeoutStates[item.state] || closeoutStates.ok;
      return <li key={item.item} data-state={item.state}>
        <span className="trip-closeout__icon" data-tone={status.tone}><IconsaxIcon name={status.icon} role="img" aria-hidden={undefined} aria-label={status.name}/></span>
        <span className="trip-closeout__copy"><strong>{item.label}</strong><span>{item.detail}</span></span>
      </li>;
    })}</ul>
    {view.canManage ? <div className="twe-admin-toolbar trip-closeout__actions">
      {can("complete") && <Button type="button" variant="primary" icon="check" onClick={() => setForm(fresh("complete"))}>Complete trip</Button>}
      {can("reopen") && <Button type="button" variant="secondary" icon="refresh" onClick={() => setForm(fresh("reopen"))}>Reopen trip</Button>}
      {can("restore") && <Button type="button" variant="secondary" icon="refresh" onClick={() => setForm(fresh("restore"))}>Restore trip</Button>}
      {can("cancel") && <Button type="button" variant="ghost" icon="close" onClick={() => setForm(fresh("cancel"))}>Cancel trip</Button>}
    </div> : <p className="trip-closeout__readonly">Only an Owner or Superadmin can complete, reopen or cancel a trip.</p>}
    {view.events.length > 0 && <HistoryDisclosure title="Closeout history" count={view.events.length}>
      <ol className="trip-closeout__events">{view.events.map(event => <li key={event.id}>
        <strong>{closeoutEventLabels[event.event] || "Trip updated"}</strong>
        <span>{closeoutEventActor(event)} · <time dateTime={event.createdAt}>{staffDateTime(event.createdAt)}</time></span>
        {event.reason && <p>{event.reason}</p>}
        {event.note && <p>{event.note}</p>}
        {event.overrides.map(entry => <p key={entry.item}>Overrode “{view.items.find(item => item.item === entry.item)?.label || entry.item}”: {entry.reason}</p>)}
      </li>)}</ol>
    </HistoryDisclosure>}
    <ERPModal open={Boolean(form)} title={action?.title || ""} onClose={close} closeDisabled={busy} size="md"
      footer={<><Button type="button" variant="ghost" icon={null} disabled={busy} onClick={close}>Keep as it is</Button>
        <Button type="submit" form={`trip-closeout-form-${reference}`} variant={form?.action === "cancel" ? "danger" : "primary"} icon={null} loading={busy} loadingLabel={action?.busy}>{action?.confirm}</Button></>}>
      {form && <form id={`trip-closeout-form-${reference}`} className="trip-closeout__form" onSubmit={submit} noValidate>
        <p>{action.message}</p>
        {formError && <InlineNotice tone="danger" dismissible={false} title="Not saved" message={formError}/>}
        {early && <TextareaField label="Why complete it before the trip ends?" required maxLength={500} rows={3} value={form.earlyReason} disabled={busy} onChange={event => update({ earlyReason: event.target.value })}/>}
        {needOverride.map(item => <TextareaField key={item.item} label={`Reason to override: ${item.label}`} hint={item.detail} required maxLength={500} rows={2}
          value={form.overrides[item.item] || ""} disabled={busy} onChange={event => update({ overrides: { ...form.overrides, [item.item]: event.target.value } })}/>)}
        {form.action === "complete" && openWarnings.length > 0 && <InlineNotice tone="warning" dismissible={false} title="Still open" message={openWarnings.map(item => item.label).join(" · ") + ". These don't stop completion."}/>}
        {form.action === "complete"
          ? <TextareaField label="Closeout note (optional)" maxLength={1000} rows={3} value={form.note} disabled={busy} onChange={event => update({ note: event.target.value })}/>
          : <TextareaField label="Reason" required maxLength={500} rows={3} value={form.reason} disabled={busy} onChange={event => update({ reason: event.target.value })}/>}
      </form>}
    </ERPModal>
  </section>;
}
