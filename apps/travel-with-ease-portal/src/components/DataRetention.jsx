import { useCallback, useEffect, useState } from "react";
import { AnimatedLoadingState, ERPConfirmDialog, ERPModal, InlineNotice, KpiCard, StatusPill, TextareaField, useToast } from "@faako/ui";
import Button from "./ActionButton.jsx";
import { staffDate } from "../lib/staffDates.js";
import "../styles/retention.css";

const usePost = (api, session) => useCallback((path, json = {}) =>
  api.post(path, { headers: { "X-CSRF-Token": session.csrfToken }, responseMode: "data", json }), [api, session.csrfToken]);

// Shown wherever an anonymised enquiry or travel plan is opened.
export function AnonymisedNotice({ at }) {
  if (!at) return null;
  return <InlineNotice tone="info" dismissible={false} title="Personal details removed"
    message={"Removed on " + staffDate(at) + " under the data retention policy. The record stays for reporting and can’t be edited."}/>;
}

// Owners and Superadmins can keep a record past its retention date.
export function RetentionHold({ api, session, type, id, hold, onChange, listed = false }) {
  const post = usePost(api, session);
  const { pushToast } = useToast();
  const [open, setOpen] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (!session?.user.permissions?.includes("retention.manage")) return hold ? <StatusPill tone="info">On hold</StatusPill> : null;
  const change = async (next) => {
    setBusy(true);
    try {
      const result = await post("/api/agent/retention/holds", { type, id, hold: next, ...(next ? { reason: reason.trim() } : {}) });
      pushToast({ tone: "success", title: next ? "Kept on hold" : "Hold released" });
      setOpen(false); setReleasing(false); setReason("");
      onChange?.(result.hold);
    } catch (error) {
      pushToast({ tone: "error", title: "Hold not changed", message: error?.message || "Please try again." });
    } finally { setBusy(false); }
  };
  return <div className="retention-hold">
    {hold ? <>
      {!listed && <><StatusPill tone="info">On hold</StatusPill><span className="retention-hold__reason">{hold.reason}</span></>}
      <Button type="button" variant="ghost" icon="close" onClick={() => setReleasing(true)}>Release hold</Button>
    </> : <Button type="button" variant="ghost" icon="system" onClick={() => setOpen(true)}>Keep (hold)</Button>}
    {open && <ERPModal open title="Keep this record" onClose={() => !busy && setOpen(false)} closeDisabled={busy} size="sm"
      footer={<><Button type="button" variant="ghost" icon={null} disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
        <Button type="submit" form="retention-hold-form" variant="primary" disabled={!reason.trim()} loading={busy} loadingLabel="Saving…">Keep record</Button></>}>
      <form id="retention-hold-form" className="retention-form" onSubmit={event => { event.preventDefault(); if (reason.trim()) void change(true); }}>
        <p>Its personal details stay until you release the hold.</p>
        <TextareaField label="Reason" value={reason} maxLength={500} rows={3} required onChange={event => setReason(event.target.value)}/>
      </form>
    </ERPModal>}
    <ERPConfirmDialog open={releasing} title="Release this hold?" message="The record follows the normal retention periods again." confirmLabel="Release hold"
      onCancel={() => setReleasing(false)} onConfirm={() => void change(false)}/>
  </div>;
}

const periods = (environment) => [
  ["Unsuccessful enquiries", "90 days after closing"],
  ["Completed trips", "12 months after the trip ends"],
  ["Booking attachments", "30 days after the trip ends"],
  ["Security activity", "12 months"],
  ["Expired sign-in sessions", "7 days"],
  ...(environment === "staging" ? [["Staging test records", "60 days"]] : []),
];

export default function DataRetention({ api, session }) {
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setState(current => ({ ...current, loading: true, error: "" }));
    api.get("/api/agent/retention", { responseMode: "data" })
      .then(data => { if (active) setState({ loading: false, error: "", data }); })
      .catch(error => { if (active) setState({ loading: false, error: error.message || "Retention could not be loaded.", data: null }); });
    return () => { active = false; };
  }, [api, revision]);
  if (state.loading && !state.data) return <section className="retention-workspace workspace-panel"><AnimatedLoadingState layout="list" count={3} title="Loading data retention" message={null}/></section>;
  if (state.error) return <section className="retention-workspace workspace-panel"><InlineNotice tone="danger" title="Data retention unavailable" message={state.error}/></section>;
  const { enabled, environment, due, holds } = state.data;
  const metrics = [
    ["Enquiries due", due.unsuccessfulEnquiries + due.stagingEnquiries],
    ["Trips due", due.completedTrips + due.stagingPlans],
    ["Feedback due", due.standaloneFeedback + due.stagingFeedback],
    ["Security events due", due.securityAuditEvents],
  ];
  return <section className="retention-workspace workspace-panel" aria-labelledby="retention-heading">
    <div className="retention-workspace__heading">
      <h2 id="retention-heading">Data retention</h2>
      <StatusPill tone={enabled ? "success" : "info"}>{enabled ? "On" : "Counting only"}</StatusPill>
    </div>
    <p className="retention-muted">{enabled
      ? "Once a day, personal details are removed from records past their retention period."
      : "Nothing is removed yet. These are the records a run would change."}</p>
    {state.data.attachmentsNeedStorage && <InlineNotice tone="warning" title="Booking attachments are waiting" message="The worker needs private storage access to remove them."/>}
    <div className="retention-metrics">{metrics.map(([label, value]) => <KpiCard key={label} label={label} value={value}/>)}</div>
    <dl className="retention-periods">{periods(environment).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <section aria-labelledby="retention-holds-heading" className="retention-holds">
      <h3 id="retention-holds-heading">On hold</h3>
      {holds.length ? <ul>{holds.map(item => <li key={item.type + item.id}>
        <div><strong>{item.label}</strong><span>{item.type === "enquiry" ? "Enquiry" : "Travel plan"} · {staffDate(item.heldAt)}</span><p>{item.reason}</p></div>
        <RetentionHold api={api} session={session} type={item.type} id={item.id} hold={item} listed onChange={() => setRevision(value => value + 1)}/>
      </li>)}</ul> : <p className="retention-muted">No records on hold. Add a hold from an enquiry or travel plan.</p>}
    </section>
  </section>;
}
