import { useEffect, useRef, useState } from "react";
import { AnimatedLoadingState, DateField, ERPModal, InlineNotice, SelectField, TextField, useToast } from "@faako/ui";
import Button from "./ActionButton.jsx";
import TravelPlanBuilder from "./TravelPlanBuilder.jsx";
import TravelCurrencyField from "./TravelCurrencyField.jsx";
import { createTravelPlanDraft, formatTravelPlanDateRange, formatTravelPlanLabel as label, travelPlanStatus } from "../lib/travelPlanDraft.js";
import "../styles/travel-plans.css";
import EnquiryField from "./EnquiryField.jsx";
import { travelPlanNextStep } from "../lib/nextStep.js";
import { enquiryTrip, isGroupTrip, proposalGroupOnlyMessage } from "../lib/enquiryTrip.js";
import { isTripFilter, tripFilterQuery, tripFilters, tripLifecycleChip } from "../lib/tripLifecycle.js";
import TripCloseoutSettings from "./TripCloseoutSettings.jsx";

const pageSize = 25;
const viewStage = { proposals: "proposal", packs: "pack" };
const planStatuses = ["draft", "ready_for_review", "approved", "sent", "viewed", "changes_requested", "accepted", "declined", "expired", "delivered", "archived"];
// Trips: confirmed trips from both stages, by where they are in the journey.
const views = [["proposals", "Proposals"], ["packs", "Travel Packs"], ["trips", "Trips"]];
const titleFor = view => views.find(([key]) => key === view)?.[1] || "Proposals";

export default function TravelPlans({ api, session, initialView = "proposals", initialStatus = "", initialLifecycle = "", initialReference = "", initialEnquiryId = "", onDirtyChange, onRefreshBlockedChange }) {
  const { pushToast } = useToast();
  const [view, setView] = useState(isTripFilter(initialLifecycle) && initialLifecycle ? "trips" : views.some(([key]) => key === initialView) ? initialView : "proposals");
  const [tripFilter, setTripFilter] = useState(isTripFilter(initialLifecycle) ? initialLifecycle : "");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [status, setStatus] = useState(planStatuses.includes(initialStatus) ? initialStatus : "");
  const [items, setItems] = useState([]);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(initialReference || null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const createLock = useRef(false);
  const isPack = view === "packs", isTrips = view === "trips";
  const canCreate = !isTrips && session.user.permissions.includes("plans.write");
  const creationLabel = isPack ? "travel pack" : "group proposal";
  const [sourceKind, setSourceKind] = useState("scratch");
  const [source, setSource] = useState(null);
  const [sourceError, setSourceError] = useState("");
  const [sourceLoading, setSourceLoading] = useState(false);
  const sourceRequest = useRef(0);
  const [draft, setDraft] = useState(() => createTravelPlanDraft());

  useEffect(() => {
    let active = true;
    if (selected) return () => { active = false; };
    setLoading(true); setError("");
    const filter = isTrips ? tripFilterQuery(tripFilter) : `stage=${viewStage[view]}${status ? `&status=${encodeURIComponent(status)}` : ""}`;
    api.get(`/api/agent/travel-plans?${filter}&limit=${pageSize + 1}&offset=${offset}`, { responseMode: "data" })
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
  }, [api, view, isTrips, status, tripFilter, offset, selected, revision]);
  useEffect(() => { onRefreshBlockedChange?.(loading || creating); return () => onRefreshBlockedChange?.(false); }, [loading, creating, onRefreshBlockedChange]);

  const startFrom = kind => {
    sourceRequest.current += 1;
    setSourceKind(kind); setSource(null); setSourceError(""); setSourceLoading(false); setDraft(createTravelPlanDraft());
  };
  const openCreate = () => { startFrom("scratch"); setCreateOpen(true); };
  const chooseEnquiry = async id => {
    const request = ++sourceRequest.current;
    setSourceLoading(true); setSourceError("");
    try {
      const enquiry = await api.get(`/api/agent/inquiries/${id}`, { responseMode: "data" });
      if (request !== sourceRequest.current) return;
      const { trip, summary } = enquiryTrip(enquiry), next = createTravelPlanDraft();
      if (!isPack && !isGroupTrip(enquiry)) { setSource(null); setSourceError(proposalGroupOnlyMessage); return; }
      setSource({ id, name: enquiry.contact?.name || "Traveller", summary });
      setDraft({ ...next, trip: { ...next.trip, ...trip } });
    } catch (nextError) {
      if (request !== sourceRequest.current) return;
      setSource(null); setSourceError(nextError.message);
    } finally { if (request === sourceRequest.current) setSourceLoading(false); }
  };
  useEffect(() => {
    if (!initialEnquiryId) return;
    startFrom("enquiry"); setCreateOpen(true); void chooseEnquiry(initialEnquiryId);
  }, [initialEnquiryId]); // eslint-disable-line react-hooks/exhaustive-deps
  const create = async event => {
    event.preventDefault();
    if (createLock.current) return;
    if (sourceKind === "enquiry" && !source) { setSourceError("Choose an enquiry from the list."); return; }
    if (draft.trip.endDate < draft.trip.startDate) { pushToast({ tone: "error", title: "Check travel dates", message: "End date must be on or after the start date." }); return; }
    createLock.current = true; setCreating(true); setError("");
    try {
      const result = await api.post("/api/agent/travel-plans", {
        responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken },
        json: { stage: viewStage[view], sourceKind, sourceId: sourceKind === "scratch" ? null : source.id, body: draft },
      });
      setCreateOpen(false); setSelected(result.reference);
      pushToast({ tone: "success", title: isPack ? "Travel pack created" : "Group proposal created", message: `${result.reference} is saved as a private draft.` });
    } catch (nextError) { pushToast({ tone: "error", title: isPack ? "Travel pack not created" : "Group proposal not created", message: nextError.issues?.find(issue => issue.field === "body.trip.endDate")?.message || nextError.message }); }
    finally { createLock.current = false; setCreating(false); }
  };

  if (selected) return <TravelPlanBuilder api={api} session={session} reference={selected} onOpenReference={setSelected} onBack={() => { setSelected(null); setRevision(value => value + 1); }} onDirtyChange={onDirtyChange} onBusyChange={onRefreshBlockedChange}/>;

  return <section className="travel-plans-workspace">
    <header className="travel-plans-workspace__header"><div><h2>{titleFor(view)}</h2></div>
      {canCreate && <Button type="button" variant="primary" onClick={openCreate}>Create {creationLabel}</Button>}
      {isTrips && session.user.permissions.includes("plans.approve") && <Button type="button" variant="secondary" icon="settings" onClick={() => setSettingsOpen(true)}>Closeout settings</Button>}
    </header>
    <nav className="travel-plans-tabs" aria-label="Travel Plans workspace">{views.map(([key, name]) => <Button key={key} type="button" icon={null} variant={view === key ? "primary" : "ghost"} aria-current={view === key ? "page" : undefined} onClick={() => { setView(key); setStatus(""); setTripFilter(""); setOffset(0); }}>{name}</Button>)}</nav>
    {isTrips
      ? <SelectField label="Trip" value={tripFilter} onChange={event => { setTripFilter(event.target.value); setOffset(0); }}>{tripFilters.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</SelectField>
      : <SelectField label="Status" value={status} onChange={event => { setStatus(event.target.value); setOffset(0); }}><option value="">All statuses</option>{planStatuses.filter(value => value !== "archived" && (view === "packs" ? !["accepted","declined","expired","sent","viewed","changes_requested"].includes(value) : value !== "delivered")).map(value => <option key={value} value={value}>{label(value)}</option>)}</SelectField>}
    {error && <InlineNotice tone="danger" title="Travel Plans request unsuccessful" message={error}/>} 
    {loading ? <AnimatedLoadingState layout="list" count={4} title={`Loading ${titleFor(view).toLowerCase()}`}/> : items.length ? <div className="travel-plan-list" role="list">{items.map(item => <article role="listitem" key={item.id}>
      <button type="button" onClick={() => setSelected(item.reference)} aria-label={`Open ${item.title}${tripLifecycleChip(item) ? ", " + tripLifecycleChip(item).label : ""}`}><div><small>{item.reference}{isTrips ? (item.stage === "pack" ? " · Travel pack" : " · Proposal") : ""}</small><h3>{item.title}</h3><p>{item.destination}</p></div><div className="travel-plan-list__meta"><span data-status={travelPlanStatus(item)}>{label(travelPlanStatus(item))}</span>{tripLifecycleChip(item) && <span data-lifecycle={tripLifecycleChip(item).lifecycle} data-overdue={item.closeout_overdue || undefined}>{tripLifecycleChip(item).label}</span>}<p>{formatTravelPlanDateRange(item.start_date, item.end_date)}</p>{travelPlanNextStep(item) ? <small className="travel-plan-list__next">{travelPlanNextStep(item)}</small> : <small>Version {item.version}</small>}</div></button>
    </article>)}</div> : <div className="travel-plan-empty"><h3>{isTrips ? (tripFilter ? "No trips match this filter" : "No confirmed trips yet") : status ? "No matching travel plans" : `No ${titleFor(view).toLowerCase()} yet`}</h3>{canCreate && <Button type="button" onClick={openCreate}>Create {creationLabel}</Button>}</div>}
    {(offset > 0 || hasMore) && <div className="editor-actions" aria-label="Travel Plans pagination">
      <Button type="button" disabled={loading || offset === 0} onClick={() => setOffset(value => Math.max(0, value - pageSize))}>Previous</Button>
      <Button type="button" disabled={loading || !hasMore} onClick={() => setOffset(value => value + pageSize)}>Next</Button>
    </div>}
    {settingsOpen && <TripCloseoutSettings api={api} session={session} onClose={() => setSettingsOpen(false)} onSaved={() => { setSettingsOpen(false); setRevision(value => value + 1); pushToast({ tone: "success", title: "Closeout settings saved" }); }}/>}
    <ERPModal open={createOpen} title={`Create ${creationLabel}`} onClose={() => !creating && setCreateOpen(false)} closeDisabled={creating} size="lg" footer={<><Button type="button" variant="ghost" icon={null} disabled={creating} onClick={() => setCreateOpen(false)}>Cancel</Button><Button form="create-travel-plan" type="submit" variant="primary" disabled={sourceLoading} loading={creating} loadingLabel="Creating…">Create {creationLabel}</Button></>}>
      <form id="create-travel-plan" className="travel-plan-create" onSubmit={create}>
        <SelectField label="Start from" value={sourceKind} onChange={event => startFrom(event.target.value)}><option value="scratch">Scratch</option>{session.user.permissions.includes("enquiries.read") && <option value="enquiry">Existing enquiry</option>}</SelectField>
        {sourceKind === "enquiry" && <EnquiryField api={api} selected={source} hint={source?.summary} error={sourceError} onSelect={chooseEnquiry} service={isPack ? "" : "group"}/>}
        <div className="travel-plan-create__grid"><TextField label="Plan title" required maxLength={160} value={draft.trip.title} onChange={event => setDraft(current => ({ ...current, trip: { ...current.trip, title: event.target.value } }))}/><TextField label="Destination" required maxLength={160} value={draft.trip.destination} onChange={event => setDraft(current => ({ ...current, trip: { ...current.trip, destination: event.target.value } }))}/><DateField label="Start date" clearable={false} required value={draft.trip.startDate} onChange={event => setDraft(current => ({ ...current, trip: { ...current.trip, startDate: event.target.value }, sections: current.sections.map(section => section.type === "itinerary" ? { ...section, content: { ...section.content, days: section.content.days.map((day, index) => index === 0 ? { ...day, date: event.target.value } : day) } } : section) }))}/><DateField label="End date" clearable={false} required min={draft.trip.startDate} value={draft.trip.endDate} onChange={event => setDraft(current => ({ ...current, trip: { ...current.trip, endDate: event.target.value } }))}/><TravelCurrencyField value={draft.trip.currency} onChange={event=>setDraft(current=>({...current,trip:{...current.trip,currency:event.target.value}}))}/><TextField label="Prepared for" maxLength={160} value={draft.trip.travellerLabel || ""} onChange={event => setDraft(current => ({ ...current, trip: { ...current.trip, travellerLabel: event.target.value } }))}/></div>
      </form>
    </ERPModal>
  </section>;
}
