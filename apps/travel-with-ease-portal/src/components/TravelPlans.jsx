import { useEffect, useRef, useState } from "react";
import { AnimatedLoadingState, DateField, ERPModal, InlineNotice, SelectField, TextField, useToast } from "@faako/ui";
import Button from "./ActionButton.jsx";
import TravelPlanBuilder from "./TravelPlanBuilder.jsx";
import TravelCurrencyField from "./TravelCurrencyField.jsx";
import { createTravelPlanDraft, formatTravelPlanDate, formatTravelPlanLabel as label } from "../lib/travelPlanDraft.js";
import "../styles/travel-plans.css";

const pageSize = 25;
const viewStage = { proposals: "proposal", packs: "pack" };
const planStatuses = ["draft", "ready_for_review", "approved", "sent", "viewed", "accepted", "declined", "expired", "delivered", "archived"];
const titleFor = view => view === "packs" ? "Travel Packs" : "Proposals";

export default function TravelPlans({ api, session, initialView = "proposals", initialStatus = "", onDirtyChange, onRefreshBlockedChange }) {
  const { pushToast } = useToast();
  const [view, setView] = useState(Object.hasOwn(viewStage, initialView) ? initialView : "proposals");
  const [status, setStatus] = useState(planStatuses.includes(initialStatus) ? initialStatus : "");
  const [items, setItems] = useState([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const createLock = useRef(false);
  const isPack = view === "packs";
  const creationLabel = isPack ? "travel pack" : "group proposal";
  const [sourceKind, setSourceKind] = useState("scratch");
  const [sourceId, setSourceId] = useState("");
  const [enquiries, setEnquiries] = useState([]);
  const [draft, setDraft] = useState(() => createTravelPlanDraft());

  useEffect(() => {
    let active = true;
    if (selected) return () => { active = false; };
    setLoading(true); setError("");
    api.get(`/api/agent/travel-plans?stage=${viewStage[view]}&limit=${pageSize + 1}&offset=${offset}${status ? `&status=${encodeURIComponent(status)}` : ""}`, { responseMode: "data" })
      .then(result => {
        if (!active) return;
        const rows = result.items || [];
        if (!rows.length && offset > 0) { setOffset(value => Math.max(0, value - pageSize)); return; }
        setItems(rows.slice(0, pageSize));
        setHasMore(rows.length > pageSize && offset + pageSize <= 100_000);
      })
      .catch(nextError => { if (active) { setError(nextError.message); setItems([]); setHasMore(false); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [api, view, status, offset, selected, revision]);
  useEffect(() => { onRefreshBlockedChange?.(loading || creating); return () => onRefreshBlockedChange?.(false); }, [loading, creating, onRefreshBlockedChange]);

  const openCreate = async () => {
    setDraft(createTravelPlanDraft()); setSourceKind("scratch"); setSourceId(""); setCreateOpen(true);
    if (!session.user.permissions.includes("enquiries.read") || enquiries.length) return;
    try { const result = await api.get("/api/agent/inquiries", { responseMode: "data" }); setEnquiries(result.items || []); }
    catch { setEnquiries([]); }
  };
  const changeSource = value => {
    setSourceId(value);
    const enquiry = enquiries.find(item => item.id === value);
    if (enquiry?.contact?.name) setDraft(current => ({ ...current, trip: { ...current.trip, travellerLabel: enquiry.contact.name } }));
  };
  const create = async event => {
    event.preventDefault();
    if (createLock.current) return;
    if (draft.trip.endDate < draft.trip.startDate) { pushToast({ tone: "error", title: "Check travel dates", message: "End date must be on or after the start date." }); return; }
    createLock.current = true; setCreating(true); setError("");
    try {
      const result = await api.post("/api/agent/travel-plans", {
        responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken },
        json: { stage: viewStage[view], sourceKind, sourceId: sourceKind === "scratch" ? null : sourceId, body: draft },
      });
      setCreateOpen(false); setSelected(result.reference);
      pushToast({ tone: "success", title: isPack ? "Travel pack created" : "Group proposal created", message: `${result.reference} is saved as a private draft.` });
    } catch (nextError) { pushToast({ tone: "error", title: isPack ? "Travel pack not created" : "Group proposal not created", message: nextError.issues?.find(issue => issue.field === "body.trip.endDate")?.message || nextError.message }); }
    finally { createLock.current = false; setCreating(false); }
  };

  if (selected) return <TravelPlanBuilder api={api} session={session} reference={selected} onBack={() => { setSelected(null); setRevision(value => value + 1); }} onDirtyChange={onDirtyChange} onBusyChange={onRefreshBlockedChange}/>;

  return <section className="travel-plans-workspace">
    <header className="travel-plans-workspace__header"><div><p>Travel Plans</p><h2>{titleFor(view)}</h2><span>{view === "packs" ? "Confirmed trip information and delivery-ready documents." : "Group trip pricing and itinerary before all participants confirm."}</span></div>
      {session.user.permissions.includes("plans.write") && <Button type="button" icon="plus" variant="primary" onClick={openCreate}>Create {creationLabel}</Button>}
    </header>
    <nav className="travel-plans-tabs" aria-label="Travel Plans workspace"><Button type="button" icon={null} variant={view === "proposals" ? "primary" : "ghost"} aria-current={view === "proposals" ? "page" : undefined} onClick={() => { setView("proposals"); setStatus(""); setOffset(0); }}>Proposals</Button><Button type="button" icon={null} variant={view === "packs" ? "primary" : "ghost"} aria-current={view === "packs" ? "page" : undefined} onClick={() => { setView("packs"); setStatus(""); setOffset(0); }}>Travel Packs</Button></nav>
    <SelectField label="Status" value={status} onChange={event => { setStatus(event.target.value); setOffset(0); }}><option value="">All statuses</option>{planStatuses.filter(value => value !== "archived" && (view === "packs" ? !["accepted","declined","expired","sent","viewed"].includes(value) : value !== "delivered")).map(value => <option key={value} value={value}>{label(value)}</option>)}</SelectField>
    {error && <InlineNotice tone="danger" title="Travel Plans request unsuccessful" message={error}/>} 
    {loading ? <AnimatedLoadingState compact title={`Loading ${titleFor(view).toLowerCase()}`} message="Preparing the latest saved plans…"/> : items.length ? <div className="travel-plan-list" role="list">{items.map(item => <article role="listitem" key={item.id}>
      <button type="button" onClick={() => setSelected(item.reference)} aria-label={`Open ${item.title}`}><div><small>{item.reference}</small><h3>{item.title}</h3><p>{item.destination}</p></div><div className="travel-plan-list__meta"><span data-status={item.status}>{label(item.status)}</span><p>{formatTravelPlanDate(item.start_date)} – {formatTravelPlanDate(item.end_date)}</p><small>Version {item.version}</small></div></button>
    </article>)}</div> : <div className="travel-plan-empty"><h3>{status ? "No matching travel plans" : `No ${titleFor(view).toLowerCase()} yet`}</h3><p>{view === "proposals" ? "Create a group proposal from scratch or an existing enquiry." : "Create a travel pack directly, or convert an accepted group proposal."}</p>{session.user.permissions.includes("plans.write") && <Button type="button" icon="plus" onClick={openCreate}>Create {creationLabel}</Button>}</div>}
    {(offset > 0 || hasMore) && <div className="editor-actions" aria-label="Travel Plans pagination">
      <Button type="button" icon="back" disabled={loading || offset === 0} onClick={() => setOffset(value => Math.max(0, value - pageSize))}>Previous</Button>
      <Button type="button" disabled={loading || !hasMore} onClick={() => setOffset(value => value + pageSize)}>Next</Button>
    </div>}
    <ERPModal open={createOpen} title={`Create ${creationLabel}`} description="Start privately. Nothing is sent to the client or published to the website." onClose={() => !creating && setCreateOpen(false)} closeDisabled={creating} size="lg" footer={<><Button type="button" variant="ghost" icon={null} disabled={creating} onClick={() => setCreateOpen(false)}>Cancel</Button><Button form="create-travel-plan" type="submit" variant="primary" loading={creating} loadingLabel="Creating…">Create {creationLabel}</Button></>}>
      <form id="create-travel-plan" className="travel-plan-create" onSubmit={create}>
        <SelectField label="Start from" value={sourceKind} onChange={event => { setSourceKind(event.target.value); setSourceId(""); setDraft(current => ({ ...current, trip: { ...current.trip, travellerLabel: "" } })); }}><option value="scratch">Scratch</option>{session.user.permissions.includes("enquiries.read") && <option value="enquiry">Existing enquiry</option>}</SelectField>
        {sourceKind === "enquiry" && <SelectField label="Enquiry" required value={sourceId} onChange={event => changeSource(event.target.value)}><option value="">Choose an enquiry</option>{enquiries.map(item => <option key={item.id} value={item.id}>{item.contact.name || "Traveller"} · {formatTravelPlanDate(item.created_at?.slice(0, 10))}</option>)}</SelectField>}
        <div className="travel-plan-create__grid"><TextField label="Plan title" required maxLength={160} value={draft.trip.title} onChange={event => setDraft(current => ({ ...current, trip: { ...current.trip, title: event.target.value } }))}/><TextField label="Destination" required maxLength={160} value={draft.trip.destination} onChange={event => setDraft(current => ({ ...current, trip: { ...current.trip, destination: event.target.value } }))}/><DateField label="Start date" clearable={false} required value={draft.trip.startDate} onChange={event => setDraft(current => ({ ...current, trip: { ...current.trip, startDate: event.target.value }, sections: current.sections.map(section => section.type === "itinerary" ? { ...section, content: { ...section.content, days: section.content.days.map((day, index) => index === 0 ? { ...day, date: event.target.value } : day) } } : section) }))}/><DateField label="End date" clearable={false} required min={draft.trip.startDate} value={draft.trip.endDate} onChange={event => setDraft(current => ({ ...current, trip: { ...current.trip, endDate: event.target.value } }))}/><TravelCurrencyField value={draft.trip.currency} onChange={event=>setDraft(current=>({...current,trip:{...current.trip,currency:event.target.value}}))}/><TextField label="Prepared for" maxLength={160} value={draft.trip.travellerLabel || ""} onChange={event => setDraft(current => ({ ...current, trip: { ...current.trip, travellerLabel: event.target.value } }))}/></div>
      </form>
    </ERPModal>
  </section>;
}
