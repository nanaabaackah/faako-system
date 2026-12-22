import { useCallback, useEffect, useState } from "react";
import {
  AnimatedLoadingState, Checkbox, DateField, ERPConfirmDialog, ERPModal, IconsaxIcon, InlineNotice, KpiCard,
  SelectField, StatusPill, Switch, TextareaField, TextField, useToast,
} from "@faako/ui";
import Button from "./ActionButton.jsx";
import { staffDate, staffDateTime } from "../lib/staffDates.js";
import "../styles/activity.css";
import "../styles/feedback.css";

const feedbackViews = Object.freeze([
  ["all", "All"], ["pending", "Pending"], ["awaiting_approval", "Awaiting approval"], ["published", "On website"],
  ["private", "Private notes"], ["follow_up", "Follow-up"], ["reviews", "Website reviews"],
]);
const requestStatus = { scheduled: ["Scheduled", "neutral"], sent: ["Awaiting reply", "info"], submitted: ["Received", "success"], expired: ["Expired", "neutral"], cancelled: ["Cancelled", "neutral"] };
const publicationStatus = { awaiting_approval: ["Awaiting approval", "warning"], published: ["On website", "success"], unpublished: ["Removed", "neutral"], withdrawn: ["Consent withdrawn", "neutral"], declined: ["Not published", "neutral"] };
const displayNames = { initial: "First name and initial", first_name: "First name", anonymous: "Travel With Ease traveller" };
const templateNames = { "feedback-request": "Feedback request", "feedback-reminder": "Reminder", "feedback-thanks": "Thank-you", "feedback-staff": "Staff alert" };

export function Stars({ rating, size = 18 }) {
  if (!rating) return null;
  return <span className="feedback-stars" role="img" aria-label={rating + " out of 5 stars"}>
    {[1, 2, 3, 4, 5].map(value => <IconsaxIcon key={value} name="Star" width={size} height={size} data-filled={value <= rating ? "" : undefined}/>)}
  </span>;
}
const pill = ([label, tone]) => <StatusPill tone={tone}>{label}</StatusPill>;

export default function FeedbackReviews({ api, session, initialView = "all", initialFeedbackId = null }) {
  const permissions = session.user.permissions || [];
  const can = { write: permissions.includes("feedback.write"), settings: permissions.includes("feedback.settings"), publish: permissions.includes("content.publish") };
  const { pushToast } = useToast();
  const post = useCallback((path, json = {}) => api.post(path, { headers: { "X-CSRF-Token": session.csrfToken }, responseMode: "data", json }), [api, session.csrfToken]);
  const [view, setView] = useState(feedbackViews.some(([id]) => id === initialView) ? initialView : "all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState({ q: "", rating: "", status: "", from: "", to: "" });
  const [query, setQuery] = useState({});
  const [revision, setRevision] = useState(0);
  const [list, setList] = useState({ loading: true, error: "", items: [], total: 0 });
  const [summary, setSummary] = useState(null);
  const [selected, setSelected] = useState(initialFeedbackId);
  const [modal, setModal] = useState("");
  const refresh = () => setRevision(value => value + 1);
  const failed = (title, error) => pushToast({ tone: "error", title, message: error?.message || "Please try again." });

  useEffect(() => {
    let active = true;
    api.get("/api/agent/feedback/summary", { responseMode: "data" }).then(data => { if (active) setSummary(data); }).catch(() => { if (active) setSummary(null); });
    if (view === "reviews") return () => { active = false; };
    setList(current => ({ ...current, loading: true, error: "" }));
    const parameters = new URLSearchParams({ view, ...Object.fromEntries(Object.entries(query).filter(([, value]) => value)) });
    api.get("/api/agent/feedback?" + parameters, { responseMode: "data" })
      .then(data => { if (active) setList({ loading: false, error: "", items: data.items || [], total: data.total || 0 }); })
      .catch(error => { if (active) setList({ loading: false, error: error.message || "Feedback could not be loaded.", items: [], total: 0 }); });
    return () => { active = false; };
  }, [api, view, query, revision]);

  const filterCount = Object.values(query).filter(Boolean).length;
  const metrics = [
    { label: "Average rating", value: summary?.averageRating == null ? "—" : summary.averageRating.toFixed(1) + " / 5", view: "all" },
    { label: "Response rate", value: summary?.responseRate == null ? "—" : Math.round(summary.responseRate) + "%", detail: summary ? summary.answered + " of " + summary.asked + " travellers" : undefined, view: "all" },
    { label: "Awaiting approval", value: summary?.awaitingApproval ?? "—", view: "awaiting_approval", tone: summary?.awaitingApproval ? "warning" : undefined },
    { label: "Follow-up", value: summary?.followUp ?? "—", view: "follow_up", tone: summary?.followUp ? "danger" : undefined },
  ];
  return <section className="feedback-workspace workspace-panel" aria-labelledby="feedback-heading">
    <div className="feedback-workspace__heading">
      <h2 id="feedback-heading">{view === "reviews" ? "Website reviews" : "Traveller feedback"}</h2>
      <div className="twe-admin-toolbar">
        {can.write && <Button type="button" variant="primary" icon="plus" onClick={() => setModal("request")}>Request feedback</Button>}
        {can.settings && <Button type="button" icon="settings" onClick={() => setModal("settings")}>Settings</Button>}
        <Button type="button" onClick={refresh}>Refresh</Button>
      </div>
    </div>
    <div className="dashboard-metrics" aria-label="Feedback indicators">
      {metrics.map(metric => <button key={metric.label} type="button" className="twe-kpi-link" aria-label={"Show " + metric.label.toLowerCase()} onClick={() => { setView(metric.view); setSelected(null); }}>
        <KpiCard label={metric.label} value={metric.value} detail={metric.detail} tone={metric.tone}/>
      </button>)}
    </div>
    <nav className="feedback-views" aria-label="Feedback views">
      {feedbackViews.map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => { setView(id); setSelected(null); }}>{label}</button>)}
    </nav>
    {view === "reviews" ? <WebsiteReviewsPanel api={api} post={post} canPublish={can.publish} failed={failed} pushToast={pushToast}/> : <>
      <div className="twe-admin-toolbar">
        <Button type="button" icon="filter" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(value => !value)}>Filters{filterCount ? ` (${filterCount})` : ""}</Button>
      </div>
      {filtersOpen && <form className="feedback-filters" onSubmit={event => { event.preventDefault(); setQuery(filters); setFiltersOpen(false); }}>
        <TextField label="Search" value={filters.q} maxLength={120} onChange={event => setFilters({ ...filters, q: event.target.value })}/>
        <SelectField label="Rating" value={filters.rating} onChange={event => setFilters({ ...filters, rating: event.target.value })}
          options={[{ value: "", label: "Any rating" }, ...[5, 4, 3, 2, 1].map(value => ({ value: String(value), label: value + (value === 1 ? " star" : " stars") }))]}/>
        <SelectField label="Request status" value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value })}
          options={[{ value: "", label: "Any status" }, ...Object.entries(requestStatus).map(([value, [label]]) => ({ value, label }))]}/>
        <DateField label="From" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })}/>
        <DateField label="To" value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })}/>
        <div className="feedback-filters__actions">
          <Button type="submit">Apply filters</Button>
          <Button type="button" variant="ghost" onClick={() => { const empty = { q: "", rating: "", status: "", from: "", to: "" }; setFilters(empty); setQuery({}); }}>Reset filters</Button>
        </div>
      </form>}
      <div className="feedback-layout" data-selected={selected ? "" : undefined}>
        <div className="feedback-list-panel">
          {list.loading ? <AnimatedLoadingState layout="list" count={5} title="Loading feedback" message={null}/>
            : list.error ? <InlineNotice tone="danger" title="Feedback unavailable" message={list.error}/>
            : !list.items.length ? <p className="feedback-empty">No feedback here yet.</p>
            : <ul className="feedback-list">{list.items.map(item => <li key={item.id}>
              <button type="button" aria-current={selected === item.id ? "true" : undefined} onClick={() => setSelected(item.id)}>
                <span className="feedback-list__main">
                  <strong>{item.recipientName || item.recipientEmail}</strong>
                  <span>{[item.tripLabel, item.destination].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="feedback-list__meta">
                  {item.response ? <Stars rating={item.response.rating}/> : pill(requestStatus[item.status])}
                  {item.followUp === "follow_up" && <StatusPill tone="danger">Follow-up</StatusPill>}
                  {item.publication && pill(publicationStatus[item.publication.status])}
                  <small>{staffDate(item.submittedAt || item.sentAt || item.dueAt)}</small>
                </span>
              </button>
            </li>)}</ul>}
          {list.total > list.items.length && <p className="feedback-empty">Showing {list.items.length} of {list.total}. Use filters to narrow the list.</p>}
        </div>
        {selected && <FeedbackDetail key={selected + "-" + revision} id={selected} api={api} post={post} can={can} failed={failed} pushToast={pushToast}
          onChanged={refresh} onClose={() => setSelected(null)}/>}
      </div>
    </>}
    {modal === "request" && <StandaloneRequest post={post} failed={failed} onClose={() => setModal("")} onCreated={item => { setModal(""); setView("pending"); setSelected(item.id); refresh(); pushToast({ tone: "success", title: "Feedback request sent" }); }}/>}
    {modal === "settings" && <FeedbackSettings api={api} post={post} failed={failed} onClose={() => setModal("")} onSaved={() => { setModal(""); pushToast({ tone: "success", title: "Feedback settings saved" }); }}/>}
  </section>;
}

function FeedbackDetail({ id, api, post, can, failed, pushToast, onChanged, onClose }) {
  const [state, setState] = useState({ loading: true, error: "", item: null });
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [followUp, setFollowUp] = useState({ status: "note", note: "" });
  const load = useCallback(() => api.get("/api/agent/feedback/" + id, { responseMode: "data" })
    .then(item => setState({ loading: false, error: "", item }))
    .catch(error => setState({ loading: false, error: error.message || "Feedback could not be loaded.", item: null })), [api, id]);
  useEffect(() => { void load(); }, [load]);
  const run = async (name, work, success) => {
    if (busy) return;
    setBusy(name);
    try { await work(); if (success) pushToast({ tone: "success", title: success }); await load(); onChanged(); }
    catch (error) { failed("Action unsuccessful", error); }
    finally { setBusy(""); setConfirm(null); }
  };
  if (state.loading) return <aside className="feedback-detail"><AnimatedLoadingState layout="detail" count={3} title="Loading feedback" message={null}/></aside>;
  if (state.error) return <aside className="feedback-detail"><InlineNotice tone="danger" title="Feedback unavailable" message={state.error}/></aside>;
  const item = state.item, response = item.response, publication = item.publication;
  const action = (name, label, success, options = {}) => <Button type="button" variant={options.variant} icon={options.icon} disabled={Boolean(busy)} loading={busy === name}
    onClick={() => options.confirm ? setConfirm({ name, label, success, ...options.confirm }) : void run(name, () => post("/api/agent/feedback/" + id + options.path, options.json || {}), success)}>{label}</Button>;
  return <aside className="feedback-detail" aria-labelledby="feedback-detail-heading">
    <div className="feedback-detail__heading">
      <div><h3 id="feedback-detail-heading">{item.recipientName || "Traveller"}</h3><p>{item.recipientEmail}</p></div>
      <Button type="button" variant="ghost" icon="close" onClick={onClose}>Close</Button>
    </div>
    <dl className="feedback-facts">
      <div><dt>Trip</dt><dd>{item.tripLabel}{item.planReference ? " · " + item.planReference : ""}</dd></div>
      {item.destination && <div><dt>Destination</dt><dd>{item.destination}</dd></div>}
      <div><dt>Trip ended</dt><dd>{staffDate(item.tripEndDate)}</dd></div>
      <div><dt>Request</dt><dd>{pill(requestStatus[item.status])}</dd></div>
      {item.sentAt && <div><dt>Sent</dt><dd>{staffDateTime(item.sentAt)}{item.remindersSent ? " · " + item.remindersSent + " reminder" : ""}</dd></div>}
      {item.expiresAt && item.status === "sent" && <div><dt>Link works until</dt><dd>{staffDate(item.expiresAt)}</dd></div>}
    </dl>
    {can.write && ["scheduled", "sent", "expired"].includes(item.status) && <div className="twe-admin-toolbar">
      {item.status === "scheduled" && action("send", "Send now", "Feedback request sent", { path: "/actions", json: { action: "send" } })}
      {["sent", "expired"].includes(item.status) && action("resend", "Resend request", "Feedback request sent again", { path: "/actions", json: { action: "resend" },
        confirm: { title: "Send a new feedback link?", message: "The earlier link stops working and the traveller gets a new email." } })}
      {["scheduled", "sent"].includes(item.status) && action("cancel", "Cancel request", "Feedback request cancelled", { variant: "ghost", icon: "close", path: "/actions", json: { action: "cancel" },
        confirm: { title: "Cancel this feedback request?", message: "No more emails go out and the link stops working." } })}
    </div>}
    {response && <section className="feedback-response" aria-label="Traveller's answer">
      <Stars rating={response.rating} size={22}/>
      {response.review ? <blockquote>{response.review}</blockquote> : <p className="feedback-empty">No written review.</p>}
      {response.privateNote && <div className="feedback-private"><h4>Private note</h4><p>{response.privateNote}</p></div>}
      <p className="feedback-empty">{response.publishConsent ? "May be shared on the website as " + (publication?.displayName || displayNames[response.displayName]) + "." : "Not for the website."} Received {staffDateTime(response.submittedAt)}.</p>
    </section>}
    {publication && <section className="feedback-publication" aria-label="Website review">
      <div className="feedback-publication__status">
        <h4>Website review</h4>{pill(publicationStatus[publication.status])}
        {publication.job && ["pending", "building", "deploying", "verifying"].includes(publication.job) && <StatusPill tone="info">Publishing</StatusPill>}
        {publication.job === "failed" && <StatusPill tone="danger">Publication failed</StatusPill>}
      </div>
      {publication.outdated && <InlineNotice tone="warning" title="The traveller changed their review" message="The website still shows the version you approved."/>}
      {publication.needsRemoval && <InlineNotice tone="warning" title="Remove this review from the website" message="The traveller no longer agrees to share it."/>}
      {can.publish && <div className="twe-admin-toolbar">
        {publication.status === "awaiting_approval" && response?.publishConsent && action("publish", publication.live ? "Publish the update" : "Publish on website", "Review queued for publication", { variant: "primary", icon: "send", path: "/review/publish",
          confirm: { title: "Publish this review?", message: "It goes live with the next website build. No other unpublished website changes are included." } })}
        {publication.status === "awaiting_approval" && !publication.live && action("decline", "Don’t publish", "Review kept off the website", { variant: "ghost", icon: "close", path: "/review/decline" })}
        {publication.live && action("unpublish", "Remove from website", "Review removal queued", { variant: publication.needsRemoval ? "primary" : "ghost", icon: "remove", path: "/review/unpublish",
          confirm: { title: "Remove this review from the website?", message: "It is taken down with the next website build." } })}
      </div>}
    </section>}
    {(can.write || item.followUps.length > 0) && <section className="feedback-followups" aria-label="Follow-up">
      <h4>Follow-up {item.followUp && pill(item.followUp === "follow_up" ? ["Needs follow-up", "danger"] : item.followUp === "resolved" ? ["Resolved", "success"] : ["Reviewed", "info"])}</h4>
      {can.write && <form className="feedback-followup-form" onSubmit={event => { event.preventDefault(); void run("follow-up", () => post("/api/agent/feedback/" + id + "/follow-ups", { status: followUp.status, ...(followUp.note.trim() ? { note: followUp.note.trim() } : {}) }), "Follow-up saved").then(() => setFollowUp({ status: "note", note: "" })); }}>
        <SelectField label="Update" value={followUp.status} onChange={event => setFollowUp({ ...followUp, status: event.target.value })}
          options={[{ value: "note", label: "Add a note" }, { value: "follow_up", label: "Needs follow-up" }, { value: "reviewed", label: "Reviewed" }, { value: "resolved", label: "Resolved" }]}/>
        <TextareaField label={followUp.status === "note" ? "Note" : "Note (optional)"} value={followUp.note} maxLength={2000} rows={3} required={followUp.status === "note"} onChange={event => setFollowUp({ ...followUp, note: event.target.value })}/>
        <Button type="submit" disabled={Boolean(busy) || (followUp.status === "note" && !followUp.note.trim())} loading={busy === "follow-up"}>Save follow-up</Button>
      </form>}
      {item.followUps.length > 0 && <ul className="feedback-timeline">{item.followUps.map((entry, index) => <li key={index}>
        <strong>{entry.status === "note" ? "Note" : entry.status === "follow_up" ? "Needs follow-up" : entry.status === "resolved" ? "Resolved" : "Reviewed"}</strong>
        <span>{entry.actor} · {staffDateTime(entry.createdAt)}</span>{entry.note && <p>{entry.note}</p>}
      </li>)}</ul>}
    </section>}
    {item.versions.length > 1 && <details className="feedback-history"><summary>Earlier answers ({item.versions.length - 1})</summary>
      <ul className="feedback-timeline">{item.versions.slice(1).map(version => <li key={version.version}>
        <Stars rating={version.rating}/><span>{staffDateTime(version.submittedAt)}</span>{version.review && <p>{version.review}</p>}
      </li>)}</ul>
    </details>}
    {item.emails.length > 0 && <details className="feedback-history"><summary>Emails ({item.emails.length})</summary>
      <ul className="feedback-timeline">{item.emails.map(email => <li key={email.id}><strong>{templateNames[email.template] || email.subject}</strong><span>{email.status} · {staffDateTime(email.createdAt)}</span></li>)}</ul>
    </details>}
    <ERPConfirmDialog open={Boolean(confirm)} title={confirm?.title} message={confirm?.message} confirmLabel={confirm?.label}
      onCancel={() => setConfirm(null)} onConfirm={() => confirm && void run(confirm.name, () => post("/api/agent/feedback/" + id + ({ resend: "/actions", cancel: "/actions" }[confirm.name] || "/review/" + confirm.name),
        { resend: { action: "resend" }, cancel: { action: "cancel" } }[confirm.name] || {}), confirm.success)}/>
  </aside>;
}

function StandaloneRequest({ post, failed, onClose, onCreated }) {
  const [form, setForm] = useState({ recipientName: "", recipientEmail: "", tripLabel: "", destination: "", tripEndDate: "" });
  const [busy, setBusy] = useState(false);
  const ready = form.recipientName.trim() && form.recipientEmail.trim() && form.tripLabel.trim() && form.tripEndDate;
  const submit = async event => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    try { onCreated(await post("/api/agent/feedback/standalone", Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value)))); }
    catch (error) { failed("Request not sent", error); }
    finally { setBusy(false); }
  };
  const field = (key, label, props = {}) => <TextField label={label} value={form[key]} disabled={busy} onChange={event => setForm({ ...form, [key]: event.target.value })} {...props}/>;
  return <ERPModal open title="Request feedback" onClose={() => !busy && onClose()} closeDisabled={busy} size="md"
    footer={<><Button type="button" variant="ghost" icon={null} disabled={busy} onClick={onClose}>Cancel</Button>
      <Button type="submit" form="feedback-request-form" variant="primary" disabled={!ready} loading={busy} loadingLabel="Sending…">Send request</Button></>}>
    <form id="feedback-request-form" className="feedback-form" onSubmit={submit}>
      <p>For a trip without a travel plan here. Trips with a plan get their request automatically.</p>
      {field("recipientName", "Traveller name", { required: true, maxLength: 160 })}
      {field("recipientEmail", "Email", { required: true, type: "email", maxLength: 254 })}
      {field("tripLabel", "Trip", { required: true, maxLength: 160, placeholder: "Weekend in Cape Coast" })}
      {field("destination", "Destination (optional)", { maxLength: 160 })}
      <DateField label="Trip end date" required value={form.tripEndDate} disabled={busy} onChange={event => setForm({ ...form, tripEndDate: event.target.value })}/>
    </form>
  </ERPModal>;
}

function FeedbackSettings({ api, post, failed, onClose, onSaved }) {
  const [state, setState] = useState({ loading: true, error: "", settings: null, staff: [] });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api.get("/api/agent/feedback/settings", { responseMode: "data" })
      .then(data => { if (active) setState({ loading: false, error: "", settings: data.settings, staff: data.staff || [] }); })
      .catch(error => { if (active) setState({ loading: false, error: error.message || "Settings could not be loaded.", settings: null, staff: [] }); });
    return () => { active = false; };
  }, [api]);
  const settings = state.settings;
  const set = (key, value) => setState(current => ({ ...current, settings: { ...current.settings, [key]: value } }));
  const number = (key, label, min, max) => <TextField label={label} type="number" inputMode="numeric" min={min} max={max} required value={String(settings[key])} disabled={busy}
    onChange={event => set(key, Number(event.target.value))}/>;
  const save = async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const { enabled, requestDelayHours, reminderIntervalDays, maxReminders, linkValidityDays, followUpThreshold, recipientStaffIds, version } = settings;
      await post("/api/agent/feedback/settings", { enabled, requestDelayHours, reminderIntervalDays, maxReminders, linkValidityDays, followUpThreshold, recipientStaffIds, expectedVersion: version });
      onSaved();
    } catch (error) { failed("Settings not saved", error); }
    finally { setBusy(false); }
  };
  return <ERPModal open title="Feedback settings" onClose={() => !busy && onClose()} closeDisabled={busy} size="md"
    footer={<><Button type="button" variant="ghost" icon={null} disabled={busy} onClick={onClose}>Cancel</Button>
      <Button type="submit" form="feedback-settings-form" variant="primary" disabled={!settings} loading={busy} loadingLabel="Saving…">Save settings</Button></>}>
    {state.loading ? <AnimatedLoadingState layout="detail" count={3} title="Loading settings" message={null}/>
      : state.error ? <InlineNotice tone="danger" title="Settings unavailable" message={state.error}/>
      : <form id="feedback-settings-form" className="feedback-form" onSubmit={save}>
        <Switch label="Send feedback requests automatically" checked={settings.enabled} disabled={busy} onChange={event => set("enabled", event.target.checked)}
          hint={settings.enabled ? "Only trips that end after it was switched on are included." : "Trips that ended before you switch this on are never emailed."}/>
        <div className="feedback-form__grid">
          {number("requestDelayHours", "Hours after the trip ends", 1, 720)}
          {number("linkValidityDays", "Days the link works", 7, 180)}
          {number("maxReminders", "Reminders", 0, 3)}
          {number("reminderIntervalDays", "Days between reminders", 1, 60)}
          {number("followUpThreshold", "Follow up ratings at or below", 1, 5)}
        </div>
        <fieldset className="feedback-form__recipients">
          <legend>Who gets new feedback alerts</legend>
          {state.staff.map(person => <Checkbox key={person.id} label={person.name + " · " + ({ platform_admin: "Superadmin", owner: "Owner", editor: "Editor" }[person.role] || person.role)}
            checked={settings.recipientStaffIds.includes(person.id)} disabled={busy}
            onChange={event => set("recipientStaffIds", event.target.checked ? [...settings.recipientStaffIds, person.id] : settings.recipientStaffIds.filter(value => value !== person.id))}/>)}
          {!settings.recipientStaffIds.length && <p className="feedback-empty">None chosen: owners receive them.</p>}
        </fieldset>
      </form>}
  </ERPModal>;
}

const emptyReview = { fullReview: "", rating: "", displayName: "", destination: "" };
function WebsiteReviewsPanel({ api, post, canPublish, failed, pushToast }) {
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  useEffect(() => {
    let active = true;
    api.get("/api/agent/feedback/reviews", { responseMode: "data" })
      .then(data => { if (active) setState({ loading: false, error: "", data }); })
      .catch(error => { if (active) setState({ loading: false, error: error.message || "Reviews could not be loaded.", data: null }); });
    return () => { active = false; };
  }, [api, revision]);
  const run = async (name, path, json, success) => {
    if (busy) return false;
    setBusy(name);
    try { await post(path, json); pushToast({ tone: "success", title: success, message: "It goes live with the next website build." }); setRevision(value => value + 1); return true; }
    catch (error) { failed("Website reviews not changed", error); return false; }
    finally { setBusy(""); }
  };
  if (state.loading) return <AnimatedLoadingState layout="list" count={4} title="Loading website reviews" message={null}/>;
  if (state.error) return <InlineNotice tone="danger" title="Website reviews unavailable" message={state.error}/>;
  const { reviews, limit, homePublished, publicationPending } = state.data;
  const saveEditing = async event => {
    event.preventDefault();
    const body = { fullReview: editing.fullReview.trim(), ...(editing.rating ? { rating: Number(editing.rating) } : {}),
      ...(editing.displayName.trim() ? { displayName: editing.displayName.trim() } : {}), ...(editing.destination.trim() ? { destination: editing.destination.trim() } : {}) };
    const done = await run("save", editing.key ? "/api/agent/feedback/reviews/" + editing.key + "/update" : "/api/agent/feedback/reviews", body, editing.key ? "Review updated" : "Review added");
    if (done) setEditing(null);
  };
  return <div className="feedback-reviews">
    {!homePublished && <InlineNotice tone="warning" title="Publish the Home page first" message="Reviews appear once the Home page has been published."/>}
    {publicationPending && <InlineNotice tone="info" title="A website publication is in progress" message="Changes here wait until it finishes."/>}
    {canPublish && homePublished && <div className="twe-admin-toolbar">
      <Button type="button" variant="primary" icon="plus" disabled={reviews.length >= limit || Boolean(busy)} onClick={() => setEditing({ ...emptyReview })}>Add review</Button>
    </div>}
    {!reviews.length ? <p className="feedback-empty">No reviews on the website.</p> : <ul className="feedback-review-list">{reviews.map(review => <li key={review.key}>
      <div className="feedback-review-list__meta">
        <Stars rating={review.rating}/>
        <StatusPill tone={review.source === "feedback" ? "info" : "neutral"}>{review.source === "feedback" ? "Traveller feedback" : "Added by staff"}</StatusPill>
        {review.featured && <StatusPill tone="success">Featured</StatusPill>}
      </div>
      <blockquote>{review.text}</blockquote>
      {(review.displayName || review.destination) && <p className="feedback-review-list__by">{[review.displayName, review.destination].filter(Boolean).join(" · ")}</p>}
      {canPublish && <div className="twe-admin-toolbar">
        <Button type="button" icon={null} disabled={Boolean(busy)} loading={busy === "feature-" + review.key}
          onClick={() => void run("feature-" + review.key, "/api/agent/feedback/reviews/" + review.key + "/feature", { featured: !review.featured }, review.featured ? "Review no longer featured" : "Review featured")}>{review.featured ? "Unfeature" : "Feature"}</Button>
        {review.source !== "feedback" && <Button type="button" disabled={Boolean(busy)} onClick={() => setEditing({ key: review.key, fullReview: review.text, rating: review.rating ? String(review.rating) : "", displayName: review.displayName || "", destination: review.destination || "" })}>Edit review</Button>}
        <Button type="button" variant="ghost" disabled={Boolean(busy)} onClick={() => setRemoving(review)}>Remove review</Button>
      </div>}
    </li>)}</ul>}
    {editing && <ERPModal open title={editing.key ? "Edit review" : "Add review"} onClose={() => !busy && setEditing(null)} closeDisabled={Boolean(busy)} size="md"
      footer={<><Button type="button" variant="ghost" icon={null} disabled={Boolean(busy)} onClick={() => setEditing(null)}>Cancel</Button>
        <Button type="submit" form="website-review-form" variant="primary" disabled={!editing.fullReview.trim()} loading={busy === "save"} loadingLabel="Publishing…">Publish review</Button></>}>
      <form id="website-review-form" className="feedback-form" onSubmit={saveEditing}>
        <TextareaField label="Review" required rows={6} maxLength={9000} value={editing.fullReview} onChange={event => setEditing({ ...editing, fullReview: event.target.value })}/>
        <SelectField label="Star rating" value={editing.rating} onChange={event => setEditing({ ...editing, rating: event.target.value })}
          options={[{ value: "", label: "No rating" }, ...[5, 4, 3, 2, 1].map(value => ({ value: String(value), label: value + (value === 1 ? " star" : " stars") }))]}/>
        <TextField label="Name shown (optional)" maxLength={80} value={editing.displayName} onChange={event => setEditing({ ...editing, displayName: event.target.value })}/>
        <TextField label="Destination (optional)" maxLength={160} value={editing.destination} onChange={event => setEditing({ ...editing, destination: event.target.value })}/>
      </form>
    </ERPModal>}
    <ERPConfirmDialog open={Boolean(removing)} title="Remove this review from the website?" message="It is taken down with the next website build." confirmLabel="Remove review"
      onCancel={() => setRemoving(null)} onConfirm={() => { const review = removing; setRemoving(null); void run("remove", "/api/agent/feedback/reviews/" + review.key + "/remove", {}, "Review removal queued"); }}/>
  </div>;
}
