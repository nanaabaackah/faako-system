import { useEffect, useRef, useState } from "react";
import { AnimatedLoadingState, DateField, ERPConfirmDialog, InlineNotice, SelectField, TextareaField, TextField, useToast } from "@faako/ui";
import Button from "./ActionButton.jsx";
import ActivityList from "./ActivityList.jsx";
import HistoryDisclosure from "./HistoryDisclosure.jsx";
import TravelPlanPreview from "./TravelPlanPreview.jsx";
import TravelPlanSectionEditor from "./TravelPlanSectionEditor.jsx";
import { createDraftAutosave } from "../lib/draft-autosave.js";
import { createTravelPlanSection, addMissingTravelPlanSections, travelPlanSectionOptions, getTravelPlanLayouts, formatTravelPlanLabel as label } from "../lib/travelPlanDraft.js";


function renewIds(value) {
  if (Array.isArray(value)) return value.map(renewIds);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "id" ? crypto.randomUUID() : renewIds(item)]));
}

export default function TravelPlanBuilder({ api, session, reference, onBack, onDirtyChange, onBusyChange }) {
  const { pushToast } = useToast();
  const writer = useRef(null);
  const versionRef = useRef(0);
  const bodyRef = useRef(null);
  const actionLock = useRef(false);
  const [record, setRecord] = useState(null);
  const [body, setBody] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [confirmExit, setConfirmExit] = useState(false);
  const [confirmReturn, setConfirmReturn] = useState(false);
  const [error, setError] = useState("");
  const [saveState, setSaveState] = useState({ status: "saved", error: "", dirty: false });
  const [view, setView] = useState("edit");
  const [newSectionType, setNewSectionType] = useState("itinerary");

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      api.get(`/api/agent/travel-plans/${reference}`, { responseMode: "data" }),
      api.get(`/api/agent/travel-plans/${reference}/revisions`, { responseMode: "data" }),
    ]).then(([plan, revisions]) => {
      if (!active) return;
      if (plan.status !== "draft") setView("preview");
      setRecord(plan); bodyRef.current = plan.body; setBody(plan.body); setHistory(revisions.items || []); versionRef.current = plan.version;
      const autosave = createDraftAutosave({
        read: () => api.get(`/api/agent/travel-plans/${reference}`, { responseMode: "data" }),
        save: (nextBody, expectedVersion) => api.post(`/api/agent/travel-plans/${reference}/draft`, {
          responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken }, json: { body: nextBody, expectedVersion },
        }),
        onState: state => { setSaveState(state); onDirtyChange?.(state.dirty); },
        onSaved: (result, replace) => {
          if (!active) return;
          versionRef.current = result.version;
          setRecord(current => ({ ...current, ...result }));
          if (replace && result.body) { bodyRef.current = result.body; setBody(result.body); }
          void api.get(`/api/agent/travel-plans/${reference}/revisions`, { responseMode: "data" })
            .then(revisions => { if (active && versionRef.current === result.version) setHistory(revisions.items || []); })
            .catch(() => { /* Saving remains successful even if history cannot refresh. */ });
        },
      });
      autosave.reset(plan.body, plan.version); writer.current = autosave;
    }).catch(nextError => { if (active) setError(nextError.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; writer.current?.dispose(); writer.current = null; onDirtyChange?.(false); };
  }, [api, session.csrfToken, reference, onDirtyChange]);

  useEffect(() => { onBusyChange?.(loading || Boolean(busy) || saveState.status === "saving"); return () => onBusyChange?.(false); }, [loading, busy, saveState.status, onBusyChange]);

  const edit = updater => {
    if (actionLock.current || record?.status !== "draft" || !session.user.permissions.includes("plans.write")) return;
    const next = typeof updater === "function" ? updater(bodyRef.current) : updater;
    bodyRef.current = next;
    setBody(next);
    writer.current?.edit(next);
  };
  const editTrip = (key, value) => edit(current => ({
    ...current,
    trip: { ...current.trip, [key]: value },
    sections: key === "currency"
      ? current.sections.map(section => section.type === "budget" ? { ...section, content: { ...section.content, currency: value } } : section)
      : current.sections,
  }));
  const editCover = (key, value) => edit(current => ({ ...current, cover: { ...current.cover, [key]: value } }));
  const editClosing = (key, value) => edit(current => ({ ...current, closing: { ...current.closing, [key]: value } }));
  const editSection = (id, updater) => edit(current => ({ ...current, sections: current.sections.map(section => section.id === id ? updater(section) : section) }));
  const moveSection = (index, offset) => edit(current => {
    const sections = [...current.sections]; const target = index + offset;
    if (target < 0 || target >= sections.length) return current;
    [sections[index], sections[target]] = [sections[target], sections[index]];
    return { ...current, sections };
  });
  const duplicateSection = section => edit(current => {
    const index = current.sections.findIndex(item => item.id === section.id);
    const copy = renewIds(structuredClone(section)); copy.title = `${section.title.slice(0, 115)} copy`;
    return { ...current, sections: [...current.sections.slice(0, index + 1), copy, ...current.sections.slice(index + 1)] };
  });
  const removeSection = section => edit(current => ({ ...current, sections: current.sections.filter(item => item.id !== section.id) }));
  const addAllSections = () => edit(addMissingTravelPlanSections);
  const addSection = () => edit(current => ({ ...current, sections: [...current.sections, createTravelPlanSection(newSectionType, current.trip.startDate, current.trip.currency)] }));

  const save = async event => {
    event?.preventDefault();
    if (actionLock.current) return;
    actionLock.current = true; setError(""); setBusy("save");
    try {
      if (await writer.current?.flush(true)) pushToast({ tone: "success", title: "Draft saved" });
    } finally { actionLock.current = false; setBusy(""); }
  };
  const transition = async action => {
    if (actionLock.current) return;
    actionLock.current = true; setBusy(action); setError("");
    try {
      if (!(await writer.current?.flush(true))) return;
      const result = await api.post(`/api/agent/travel-plans/${reference}/${action}`, {
        responseMode: "data", headers: { "X-CSRF-Token": session.csrfToken }, json: { expectedVersion: versionRef.current },
      });
      setRecord(current => ({ ...current, ...result }));
      setView(result.status === "draft" ? "edit" : "preview");
      pushToast({ tone: "success", title: action === "approve" ? "Travel plan approved" : action === "return-draft" ? "Returned to draft" : "Review requested" });
    } catch (nextError) { pushToast({ tone: "error", title: "Travel plan not updated", message: nextError.message }); }
    finally { actionLock.current = false; setBusy(""); }
  };

  const requestBack = () => {
    if (actionLock.current || saveState.status === "saving") return;
    if (saveState.dirty) setConfirmExit(true);
    else onBack();
  };

  if (loading) return <AnimatedLoadingState compact title="Loading travel plan" message="Preparing the latest saved revision…"/>;
  if (!body || !record) return <InlineNotice tone="danger" title="Travel plan unavailable" message={error || "This travel plan could not be opened."}/>;

  const canApprove = session.user.permissions.includes("plans.approve");
  const canSubmit = session.user.permissions.includes("plans.review.submit");
  const editable = record.status === "draft" && session.user.permissions.includes("plans.write");
  const missingCount = travelPlanSectionOptions.filter(([type]) => !body.sections.some(section => section.type === type)).length;
  return <section className="travel-plan-builder" aria-label={`Edit ${body.trip.title}`}>
    <header className="travel-plan-builder__header">
      <div><Button type="button" variant="ghost" icon="back" iconPosition="start" disabled={Boolean(busy) || saveState.status === "saving"} onClick={requestBack}>Travel Plans</Button><p>{record.reference} · {label(record.stage)} · {label(record.status)}</p><h2>{body.trip.title}</h2></div>
    </header>
    <div className="travel-plan-builder__command">
      <div className="travel-plan-builder__view-switch" role="group" aria-label="Builder view">
        <Button type="button" icon={null} variant={view === "edit" ? "primary" : "ghost"} disabled={!editable} aria-pressed={editable && view === "edit"} onClick={() => setView("edit")}>Edit</Button>
        <Button type="button" icon="preview" variant={view === "preview" ? "primary" : "ghost"} aria-pressed={view === "preview" || !editable} onClick={() => setView("preview")}>Preview</Button>
      </div>
      <p role="status" data-save-state={saveState.status}>{saveState.status === "saving" ? "Saving…" : saveState.status === "error" ? "Save needs attention" : saveState.dirty ? "Unsaved changes" : `Saved · version ${versionRef.current}`}</p>
      <div className="travel-plan-builder__actions">{editable && <Button type="button" icon="save" disabled={Boolean(busy)} loading={busy === "save"} loadingLabel="Saving…" onClick={save}>Save draft</Button>}
        {editable && canSubmit && <Button type="button" variant="primary" disabled={Boolean(busy)} loading={busy === "submit-review"} loadingLabel="Submitting…" onClick={() => transition("submit-review")}>Send for review</Button>}
        {["draft", "ready_for_review"].includes(record.status) && canApprove && <Button type="button" variant="primary" icon="check" disabled={Boolean(busy)} loading={busy === "approve"} loadingLabel="Approving…" onClick={() => transition("approve")}>Approve</Button>}
        {["ready_for_review", "approved"].includes(record.status) && canApprove && <Button type="button" variant="secondary" disabled={Boolean(busy)} loading={busy === "return-draft"} loadingLabel="Returning…" onClick={() => setConfirmReturn(true)}>{record.status === "approved" ? "Reopen draft" : "Return for correction"}</Button>}
      </div>
    </div>
    {error && <InlineNotice tone="danger" title="Travel plan request unsuccessful" message={error}/>} 
    {saveState.error && <InlineNotice tone="danger" title="Draft not saved" message={saveState.error}/>} 
    {view === "preview" || !editable ? <TravelPlanPreview body={body}/> : <form className="travel-plan-builder__form" onSubmit={save}><fieldset className="travel-plan-edit-lock" disabled={Boolean(busy)}>
      <fieldset className="travel-plan-editor-panel"><legend>Trip details</legend><div className="travel-plan-editor-grid">
        <TextField label="Plan title" required maxLength={160} value={body.trip.title} onChange={event => editTrip("title", event.target.value)}/>
        <TextField label="Destination" required maxLength={160} value={body.trip.destination} onChange={event => editTrip("destination", event.target.value)}/>
        <DateField label="Start date" clearable={false} required value={body.trip.startDate} onChange={event => editTrip("startDate", event.target.value)}/>
        <DateField label="End date" clearable={false} required value={body.trip.endDate} onChange={event => editTrip("endDate", event.target.value)}/>
        <TextField label="Traveller label" maxLength={160} value={body.trip.travellerLabel || ""} onChange={event => editTrip("travellerLabel", event.target.value)}/>
        <TextField label="Currency" required maxLength={3} value={body.trip.currency} onChange={event => editTrip("currency", event.target.value.toUpperCase())}/>
      </div></fieldset>
      <fieldset className="travel-plan-editor-panel"><legend>Cover</legend><div className="travel-plan-editor-grid">
        <SelectField label="Cover layout" value={body.cover.layout} onChange={event => editCover("layout", event.target.value)}><option value="editorial">Editorial</option><option value="classic">Classic</option><option value="immersive">Immersive</option></SelectField>
        <TextField label="Headline" required maxLength={160} value={body.cover.headline} onChange={event => editCover("headline", event.target.value)}/>
        <TextareaField label="Subheading" maxLength={500} value={body.cover.subheading || ""} onChange={event => editCover("subheading", event.target.value)}/>
      </div></fieldset>
      <section className="travel-plan-editor-panel" aria-labelledby="plan-sections-heading"><div className="travel-plan-editor-panel__title"><div><p>Structure</p><h3 id="plan-sections-heading">Plan sections</h3></div><div className="travel-plan-add-section"><SelectField label="Section type" value={newSectionType} onChange={event => setNewSectionType(event.target.value)}>{travelPlanSectionOptions.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</SelectField><Button type="button" icon="plus" disabled={body.sections.length >= 80} onClick={addSection}>Add section</Button><Button type="button" icon="plus" variant="secondary" disabled={!missingCount || body.sections.length + missingCount > 80} onClick={addAllSections}>Add all sections</Button></div></div>
        <ol className="travel-plan-section-list">{body.sections.map((section, index) => <li key={section.id}>
          <div className="travel-plan-section-list__heading"><div><small>{label(section.type)}</small><TextField label="Section title" hideLabel value={section.title} maxLength={120} onChange={event => editSection(section.id, item => ({ ...item, title: event.target.value }))}/></div><span>{section.visible ? "Visible" : "Hidden"}</span></div>
          <TravelPlanSectionEditor section={section} trip={body.trip} onChange={next => editSection(section.id, () => next)}/>
          <div className="travel-plan-section-list__controls"><SelectField label="Layout" value={section.layout} onChange={event => editSection(section.id, item => ({ ...item, layout: event.target.value }))}>{!getTravelPlanLayouts(section.type).includes(section.layout) && <option value={section.layout} disabled>{label(section.layout)} (not available)</option>}{getTravelPlanLayouts(section.type).map(item => <option key={item} value={item}>{label(item)}</option>)}</SelectField>
            <Button type="button" variant="ghost" icon={section.visible ? "preview" : "close"} onClick={() => editSection(section.id, item => ({ ...item, visible: !item.visible }))}>{section.visible ? "Hide" : "Show"}</Button>
            <Button type="button" variant="ghost" icon="plus" disabled={body.sections.length >= 80} onClick={() => duplicateSection(section)}>Duplicate</Button>
            <Button type="button" variant="ghost" icon="up" disabled={index === 0} onClick={() => moveSection(index, -1)}>Move up</Button>
            <Button type="button" variant="ghost" icon="down" disabled={index === body.sections.length - 1} onClick={() => moveSection(index, 1)}>Move down</Button>
            <Button type="button" variant="danger" icon="close" disabled={body.sections.length === 1} onClick={() => removeSection(section)}>Remove</Button>
          </div>
        </li>)}</ol>
      </section>
      <fieldset className="travel-plan-editor-panel"><legend>Closing</legend><div className="travel-plan-editor-grid">
        <TextField label="Heading" required maxLength={160} value={body.closing.heading} onChange={event => editClosing("heading", event.target.value)}/>
        <TextareaField label="Message" required maxLength={2000} value={body.closing.message} onChange={event => editClosing("message", event.target.value)}/>
        <SelectField label="Client action" value={body.closing.action} onChange={event => editClosing("action", event.target.value)}><option value="confirm">Confirm</option><option value="contact">Contact</option><option value="download">Download</option><option value="none">No action</option></SelectField>
        <TextField label="Action label" maxLength={80} value={body.closing.actionLabel || ""} onChange={event => editClosing("actionLabel", event.target.value)}/>
      </div></fieldset>
      <HistoryDisclosure title="Version history" count={history.length}><ActivityList title="Travel plan revisions" items={history.map(item => ({ ...item, reference: `${reference}-${item.version}`, action: `${label(item.stage)} revision ${item.version}`, actorName: item.actorName }))}/></HistoryDisclosure>
    </fieldset></form>}
    <ERPConfirmDialog open={confirmReturn} title="Return to draft?" message="The plan will need approval again before it can be sent." confirmLabel="Return to draft" onCancel={() => setConfirmReturn(false)} onConfirm={() => { setConfirmReturn(false); void transition("return-draft"); }}/>
    <ERPConfirmDialog open={confirmExit} title="Discard unsaved changes?" message="Your unsaved edits will be lost when you leave this travel plan." confirmLabel="Discard changes" confirmTone="danger" onCancel={() => setConfirmExit(false)} onConfirm={() => { setConfirmExit(false); if (saveState.status !== "saving" && !busy) onBack(); }}/>
  </section>;
}
