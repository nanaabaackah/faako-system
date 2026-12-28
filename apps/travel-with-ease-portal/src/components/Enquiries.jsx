import Button from "./ActionButton.jsx";
import CommunicationHistory from "./CommunicationHistory.jsx";
import { AnonymisedNotice, RetentionHold } from "./DataRetention.jsx";
import { useEffect, useRef, useState } from "react";
import "../styles/dashboard-navigation.css";
import {
  SelectField,
  TextField,
  TextareaField,
  StatusPill,
  KpiCard,
  InlineNotice,
  AnimatedLoadingState,
  useToast,
  ERPModal,
  ERPConfirmDialog,
} from "@faako/ui";
import { displayValue, enquiryAnswerSections, enquiryFieldLabel, formatEnquiryAnswer, initialEnquiryFields, legacyEnquiryFields, versionedIntakeFields } from "../lib/enquiryView.js";
import { staffDate, staffDateTime } from "../lib/staffDates.js";
import { isGroupTrip } from "../lib/enquiryTrip.js";

const statuses = ["new", "contacted", "closed"];
const displayLabel = (value = "") => {
  const words = value.replaceAll("_", " ").replaceAll("-", " ");
  return words ? words[0].toUpperCase() + words.slice(1) : words;
};
const serviceOptions = [
  ["readiness", "Travel Readiness Session"], ["full_planning", "Full Trip Planning"],
  ["premium", "Premium Concierge"], ["group", "Group Trip Planning"],
];
export default function Enquiries({ api, session, initialStatus = "", initialEnquiryId = null, onCreateProposal, onRefreshBlockedChange }) {
  const { pushToast } = useToast();
  const [status, setStatus] = useState(statuses.includes(initialStatus) ? initialStatus : "");
  const [category, setCategory] = useState("");
  const [service, setService] = useState("");
  const [packageFilter, setPackageFilter] = useState("");
  const [search, setSearch] = useState("");
  const [archived, setArchivedFilter] = useState("exclude");
  const [advancedFilters, setAdvancedFilters] = useState(false);
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState({ items: [], nextOffset: null });
  const [selectedId, setSelectedId] = useState(initialEnquiryId);
  const [selected, setSelected] = useState(null);
  const [revision, setRevision] = useState(0);
  const [listBusy, setListBusy] = useState(true);
  const [detailBusy, setDetailBusy] = useState(Boolean(initialEnquiryId));
  const [listError, setListError] = useState("");
  const busy = listBusy || detailBusy;
  const detailRef = useRef(null);
  const rowRef = useRef(null);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [manualOpen, setManualOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [edit, setEdit] = useState({ name: "", email: "", phone: "", summary: "", reason: "" });
  const [confirmation, setConfirmation] = useState(null);
  const [history, setHistory] = useState({ items: [], loading: false, error: "" });
  const [corrections, setCorrections] = useState({ items: [], loading: false, error: "" });
  const canApproveCorrection = session.user.permissions.includes("enquiries.correction.approve");
  const canSubmitCorrection = session.user.permissions.includes("enquiries.correction.submit");
  const canCreateProposal = Boolean(onCreateProposal) && ["plans.read", "plans.write"].every(permission => session.user.permissions.includes(permission));
  const pendingCorrection = corrections.items.find(item => item.status === "pending");
  const [manual, setManual] = useState(() => ({ idempotencyKey: crypto.randomUUID(), name: "", email: "", phone: "", channel: "whatsapp", summary: "" }));
  useEffect(() => {
    onRefreshBlockedChange?.(busy || Boolean(saving));
    return () => onRefreshBlockedChange?.(false);
  }, [busy, saving, onRefreshBlockedChange]);
  // Keep the list mounted independently of the selected detail. Changing
  // selection never refetches or resets the current page and filters.
  useEffect(() => {
    let active = true;
    setListBusy(true);
    setListError("");
    const query = new URLSearchParams({
      offset: String(offset),
      ...(status ? { status } : {}),
      ...(category ? { category } : {}),
      ...(service ? { service } : {}),
      ...(packageFilter ? { package: packageFilter } : {}),
      ...(search ? { search } : {}),
      archived,
    });
    api.get(`/api/agent/inquiries?${query}`, { responseMode: "data" })
      .then(data => { if (active) setResult(data); })
      .catch(() => { if (active) setListError("Enquiries could not load. Try refreshing."); })
      .finally(() => { if (active) setListBusy(false); });
    return () => { active = false; };
  }, [api, offset, status, category, service, packageFilter, search, archived, revision]);
  useEffect(() => {
    let active = true;
    setError("");
    setSelected(null);
    if (!selectedId) { setDetailBusy(false); return; }
    setDetailBusy(true);
    api.get(`/api/agent/inquiries/${selectedId}`, { responseMode: "data" })
      .then(data => { if (active) setSelected(data); })
      .catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setDetailBusy(false); });
    return () => { active = false; };
  }, [api, selectedId, revision]);
  useEffect(() => {
    let active = true;
    if (!selectedId) { setHistory({ items: [], loading: false, error: "" }); return; }
    setHistory({ items: [], loading: true, error: "" });
    api.get(`/api/agent/inquiries/${selectedId}/revisions`, { responseMode: "data" })
      .then(data => { if (active) setHistory({ items: data.items || [], loading: false, error: "" }); })
      .catch(() => { if (active) setHistory({ items: [], loading: false, error: "Correction history could not load." }); });
    return () => { active = false; };
  }, [api, selectedId, revision]);
  useEffect(() => {
    let active = true;
    if (!selectedId) { setCorrections({ items: [], loading: false, error: "" }); return; }
    setCorrections({ items: [], loading: true, error: "" });
    api.get(`/api/agent/inquiries/${selectedId}/corrections`, { responseMode: "data" })
      .then(data => { if (active) setCorrections({ items: data.items || [], loading: false, error: "" }); })
      .catch(() => { if (active) setCorrections({ items: [], loading: false, error: "Correction requests could not load." }); });
    return () => { active = false; };
  }, [api, selectedId, revision]);
  async function decideCorrection(correctionId, decision) {
    if (saving || busy || !selected || !canApproveCorrection) return;
    setSaving("correction");
    try {
      await api.post(`/api/agent/inquiries/${selected.id}/corrections`, {
        responseMode: "data", json: { correctionId, decision }, headers: { "X-CSRF-Token": session.csrfToken },
      });
      pushToast({ tone: "success", title: decision === "approve" ? "Correction approved" : "Correction returned" });
      setRevision(value => value + 1);
    } catch (err) {
      pushToast({ tone: "error", title: "Correction not updated", message: err.message });
    } finally { setSaving(""); }
  }
  const chooseEnquiry = (id, event) => {
    if (saving || id === selectedId) return;
    rowRef.current = event.currentTarget;
    setSelectedId(id);
    requestAnimationFrame(() => {
      if (matchMedia("(max-width: 1199px)").matches) detailRef.current?.focus();
    });
  };
  const closeDetail = () => {
    if (saving) return;
    setSelectedId(null);
    requestAnimationFrame(() => rowRef.current?.focus());
  };
  async function changeStatus(nextStatus) {
    if (saving || busy || !selected || selected.status === nextStatus) return;
    setSaving(nextStatus);
    setError("");
    try {
      await api.post(`/api/agent/inquiries/${selected.id}/status`, {
        responseMode: "data",
        json: { status: nextStatus, expectedVersion: selected.version },
        headers: { "X-CSRF-Token": session.csrfToken },
      });
      pushToast({ tone: "success", title: "Enquiry updated", message: `Marked ${displayLabel(nextStatus)}. No message was sent to the traveller.` });
      setRevision((value) => value + 1);
    } catch (err) {
      pushToast({ tone: "error", title: "Enquiry status not updated", message: err.message });
    } finally {
      setSaving("");
    }
  }
  async function createManualEnquiry(event) {
    event.preventDefault();
    if (saving) return;
    setSaving("manual");
    setError("");
    try {
      const created = await api.post("/api/agent/inquiries", {
        responseMode: "data",
        json: manual,
        headers: { "X-CSRF-Token": session.csrfToken },
      });
      setManualOpen(false);
      setManual({ idempotencyKey: crypto.randomUUID(), name: "", email: "", phone: "", channel: "whatsapp", summary: "" });
      setSelectedId(created.id);
      setRevision(value => value + 1);
      pushToast({ tone: "success", title: "Enquiry recorded", message: "Added to the traveller inbox. No customer email was sent." });
    } catch (err) {
      pushToast({ tone: "error", title: "Enquiry not recorded", message: err.message });
    } finally {
      setSaving("");
    }
  }
  function openEdit() {
    setEdit({
      name: selected.contact.name || "",
      email: selected.contact.email || "",
      phone: selected.contact.phone || "",
      summary: selected.details?.summary || "",
      reason: "",
    });
    setEditOpen(true);
  }
  async function saveEdit(event) {
    event.preventDefault();
    if (saving || !selected) return;
    setSaving("edit");
    try {
      const result = await api.patch(`/api/agent/inquiries/${selected.id}`, {
        responseMode: "data",
        json: {
          name: edit.name,
          email: edit.email,
          phone: edit.phone,
          ...(edit.summary.trim() ? { summary: edit.summary } : {}),
          reason: edit.reason,
          expectedVersion: selected.version,
        },
        headers: { "X-CSRF-Token": session.csrfToken },
      });
      setEditOpen(false);
      setRevision(value => value + 1);
      pushToast({ tone: "success", title: result.status === "pending" ? "Correction submitted for review" : "Enquiry corrected", message: result.status === "pending" ? "The enquiry remains unchanged until approval." : "The original response remains in revision history." });
    } catch (err) {
      pushToast({ tone: "error", title: "Enquiry not corrected", message: err.message });
    } finally {
      setSaving("");
    }
  }
  async function changeArchiveState(nextArchived) {
    if (saving || !selected) return;
    setSaving(nextArchived ? "archive" : "restore");
    try {
      await api.post(`/api/agent/inquiries/${selected.id}/archive`, {
        responseMode: "data",
        json: { archived: nextArchived, expectedVersion: selected.version },
        headers: { "X-CSRF-Token": session.csrfToken },
      });
      setConfirmation(null);
      setSelectedId(null);
      setRevision(value => value + 1);
      pushToast({ tone: "success", title: nextArchived ? "Enquiry archived" : "Enquiry restored", message: nextArchived ? "It remains available in the archived enquiries filter." : "It is available in the active inbox again." });
    } catch (err) {
      pushToast({ tone: "error", title: nextArchived ? "Enquiry not archived" : "Enquiry not restored", message: err.message });
    } finally {
      setSaving("");
    }
  }
  return (
    <section
      className="content-editor enquiries-workspace"
      aria-labelledby="enquiries-heading"
    >
      <div className="enquiry-workspace-toolbar">
        <h2 id="enquiries-heading">Traveller inbox</h2>
      <Button
        type="button"
        disabled={busy || saving}
        onClick={() => setRevision((value) => value + 1)}
      >
        Refresh
      </Button>
      {session.user.permissions?.includes("enquiries.write") && <Button variant="primary" type="button" disabled={busy || saving}
        onClick={() => setManualOpen(true)}>Record enquiry</Button>}
      </div>
      <div className="workspace-filters enquiry-workspace-filters" data-tour="enquiry-filters">
        <SelectField
          label="Status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setOffset(0);
          }}
        >
          <option value="">All statuses</option>
          {statuses.map((value) => (
            <option key={value} value={value}>
              {displayLabel(value)}
            </option>
          ))}
        </SelectField>
        <TextField label="Search" value={search} onChange={(event) => { setSearch(event.target.value); setOffset(0); }} placeholder="Traveller, email, destination or reference" />
        <Button className="enquiry-more-filters" type="button" icon={advancedFilters ? "up" : "down"} aria-expanded={advancedFilters}
          onClick={() => setAdvancedFilters(value => !value)}>More filters{[category,service,packageFilter].filter(Boolean).length ? " (" + [category,service,packageFilter].filter(Boolean).length + ")" : ""}</Button>
        {advancedFilters && <>
        <SelectField label="Archive" value={archived} onChange={(event) => { setArchivedFilter(event.target.value); setOffset(0); }}>
          <option value="exclude">Active enquiries</option>
          <option value="include">Active and archived</option>
          <option value="only">Archived enquiries</option>
        </SelectField>
        <SelectField
          label="Enquiry category"
          value={category}
          onChange={(event) => {
            setCategory(event.target.value);
            setOffset(0);
          }}
        >
          <option value="">All categories</option>
          <option value="general">General</option>
          <option value="service">Service</option>
          <option value="package">Package</option>
          <option value="direct">Direct</option>
        </SelectField>
        <SelectField label="Service" value={service} onChange={(event) => { setService(event.target.value); setOffset(0); }}>
          <option value="">All services</option>
          {serviceOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
        <TextField label="Package" value={packageFilter} onChange={(event) => { setPackageFilter(event.target.value); setOffset(0); }} placeholder="Package name or ID" />
        <Button className="enquiry-clear-filters" type="button" variant="ghost" disabled={!category && !service && !packageFilter} onClick={() => { setCategory(""); setService(""); setPackageFilter(""); setOffset(0); }}>Clear additional filters</Button>
        </>}
      </div>
      <div className={`enquiry-workspace-split${selectedId ? " has-selection" : ""}`}>
        <div className="enquiry-workspace-detail" ref={detailRef} tabIndex={-1} aria-label="Enquiry details">
      {selectedId ? (
        <>
          <Button
            variant="ghost"
            className="enquiry-back-button"
            type="button"
            disabled={saving}
            onClick={closeDetail}
          >
            Back to enquiries
          </Button>
          {error && <InlineNotice tone="danger" title="Enquiry request unsuccessful" message={error}/>}
          {detailBusy && <AnimatedLoadingState layout="detail" count={6} title="Loading enquiry"/>}
          {selected?.id === selectedId && (
            <article className="enquiry-detail">
              <header className="enquiry-detail-heading">
                <div>
                  <h3>{selected.contact.name || "Traveller"}</h3>
                  <p className="detail-reference">{selected.demo ? "Staging demo · " : ""}{displayValue(`${selected.kind.replaceAll("_", " ")} enquiry`)} · Reference {selected.id}</p>
                </div>
                <div className="enquiry-detail-heading__status"><StatusPill
                  tone={
                    selected.status === "new"
                      ? "warning"
                      : selected.status === "contacted"
                        ? "info"
                        : "neutral"
                  }
                >
                  {displayLabel(selected.status)}
                </StatusPill>{selected.archived && <StatusPill tone="neutral">Archived</StatusPill>}</div>
              </header>
              <AnonymisedNotice at={selected.anonymisedAt}/>
              {!selected.anonymisedAt && <RetentionHold api={api} session={session} type="enquiry" id={selected.id} hold={selected.hold}
                onChange={hold => setSelected(current => current && current.id === selected.id ? { ...current, hold } : current)}/>}
              {!selected.anonymisedAt && (canCreateProposal || session.user.permissions?.includes("enquiries.write")) && <div className="editor-actions enquiry-record-actions">
                {canCreateProposal && <Button type="button" variant="primary" disabled={busy || Boolean(saving) || selected.archived} onClick={() => onCreateProposal(selected.id, isGroupTrip(selected))}>{isGroupTrip(selected) ? "Create proposal" : "Create travel plan"}</Button>}
                {session.user.permissions?.includes("enquiries.write") && <>
                <Button type="button" disabled={busy || saving || selected.archived || corrections.loading || Boolean(corrections.error) || Boolean(pendingCorrection) || (!canSubmitCorrection && !canApproveCorrection)} onClick={openEdit}>Edit enquiry</Button>
                <Button type="button" variant={selected.archived ? "primary" : "danger"} icon={selected.archived ? "refresh" : "archive"} disabled={busy || saving}
                  onClick={() => setConfirmation({ archived: !selected.archived })}>{selected.archived ? "Restore enquiry" : "Archive enquiry"}</Button></>}
              </div>}
              <div className="detail-columns">
                <section className="workspace-panel" aria-label="Trip request">
                  <h4>Trip request</h4>
                  <dl className="detail-fields">
                    <div><dt>Enquiry category</dt><dd>{selected.category}</dd></div>
                    <div><dt>Source page</dt><dd>{selected.details?.sourcePath || selected.details?.source || "Legacy enquiry"}</dd></div>
                    {selected.service && <div><dt>Service</dt><dd>{selected.service}</dd></div>}
                    {selected.initialService && <div><dt>First asked about</dt><dd>{selected.initialService}</dd></div>}
                    {selected.package && <div><dt>Package</dt><dd>{selected.package}</dd></div>}
                    {selected.details?.questionnaireVersion && <div><dt>Questionnaire version</dt><dd>{selected.details.questionnaireVersion}</dd></div>}
                    {selected.details?.questionnaireCompletedAt && <div><dt>Detailed questionnaire</dt><dd>Completed · <time dateTime={selected.details.questionnaireCompletedAt}>{staffDateTime(selected.details.questionnaireCompletedAt)}</time></dd></div>}
                    {!selected.details?.questionSnapshots && !selected.details?.intakeSnapshot && legacyEnquiryFields(selected.details).map(([key, value]) => <div key={key}><dt>{enquiryFieldLabel(key)}</dt><dd className="preserve-lines">{formatEnquiryAnswer(value)}</dd></div>)}
                  </dl>
                </section>
                <aside className="workspace-panel enquiry-contact">
                  <h4>Traveller contact</h4>
                  <dl className="detail-fields">
                    <div>
                      <dt>Email</dt>
                      <dd>{selected.contact.email || "Not supplied"}</dd>
                    </div>
                    <div>
                      <dt>Phone</dt>
                      <dd>{selected.contact.phone || "Not supplied"}</dd>
                    </div>
                    {selected.created_at && (
                      <div>
                        <dt>Received</dt>
                        <dd>
                          <time dateTime={selected.created_at}>
                            {staffDateTime(selected.created_at)}
                          </time>
                        </dd>
                      </div>
                    )}
                  </dl>
                </aside>
              </div>
              <CommunicationHistory key={selected.id} api={api} recordId={selected.id}/>
              {selected.details?.intakeSnapshot && <section className="workspace-panel enquiry-answers">
                <h4>Initial enquiry · Version {selected.details.intakeSnapshot.version}</h4>
                <dl className="detail-fields">{versionedIntakeFields(selected.details).map(item => <div key={item.id}><dt>{item.label}</dt><dd className="preserve-lines">{formatEnquiryAnswer(item.value)}</dd></div>)}</dl>
              </section>}
              {!selected.details?.intakeSnapshot && selected.details?.questionSnapshots && initialEnquiryFields(selected.details).length > 0 && <section className="workspace-panel enquiry-answers">
                <h4>Initial enquiry</h4>
                <dl className="detail-fields">{initialEnquiryFields(selected.details).map(([key, value]) => <div key={key}><dt>{enquiryFieldLabel(key)}</dt><dd className="preserve-lines">{formatEnquiryAnswer(value)}</dd></div>)}</dl>
              </section>}
              {enquiryAnswerSections(selected.details).map((section) => <section className="workspace-panel enquiry-answers" key={section.title}>
                <h4>{section.title}</h4>
                <dl className="detail-fields">{section.items.map((item) => <div key={item.id}><dt>{item.label}</dt><dd className="preserve-lines">{formatEnquiryAnswer(item.value)}</dd></div>)}</dl>
              </section>)}
              <section className="workspace-panel" aria-labelledby="enquiry-corrections-heading">
                <h4 id="enquiry-corrections-heading">Correction requests</h4>
                {corrections.loading && <AnimatedLoadingState layout="list" count={2} title="Loading corrections"/>}
                {corrections.error && <InlineNotice tone="danger" title="Corrections unavailable" message={corrections.error}/>}
                {!corrections.loading && !corrections.error && !corrections.items.length && <p className="workspace-caption">No correction requests.</p>}
                {corrections.items.length > 0 && <ol className="enquiry-revision-list">{corrections.items.map(item => <li key={item.id}>
                  <div><strong>Correction request</strong><StatusPill tone={item.status === "pending" ? "warning" : item.status === "approved" ? "success" : "neutral"}>{item.status === "pending" ? "Awaiting review" : displayLabel(item.status)}</StatusPill></div>
                  <p>{item.reason}</p>
                  {item.status === "pending" && <>
                    <dl className="detail-fields">{Object.entries(item.changes || {}).map(([key, value]) => <div key={key}><dt>{({ name: "Customer name", email: "Email", phone: "Phone", summary: "Enquiry summary" })[key] || displayLabel(key)}</dt><dd>Current: {key === "summary" ? selected.details?.summary || "—" : selected.contact[key] || "—"}</dd><dd>Proposed: {value || "—"}</dd></div>)}</dl>
                    {canApproveCorrection && <div className="editor-actions"><Button type="button" variant="secondary" disabled={Boolean(saving)} onClick={() => decideCorrection(item.id, "return")}>Return for correction</Button><Button type="button" variant="primary" disabled={Boolean(saving) || selected.archived || selected.version !== item.base_version} loading={saving === "correction"} onClick={() => decideCorrection(item.id, "approve")}>Approve correction</Button></div>}
                  </>}
                </li>)}</ol>}
              </section>
              <section className="workspace-panel enquiry-revisions" aria-labelledby="enquiry-revisions-heading">
                <h4 id="enquiry-revisions-heading">Correction history</h4>
                {history.loading && <AnimatedLoadingState layout="list" count={2} title="Loading correction history"/>}
                {history.error && <InlineNotice tone="danger" title="History unavailable" message={history.error}/>}
                {!history.loading && !history.error && history.items.length === 0 && <p className="workspace-caption">No staff corrections have been recorded.</p>}
                {!history.loading && history.items.length > 0 && <ol className="enquiry-revision-list">{history.items.map(item => <li key={item.version}>
                  <div><strong>{item.changeKind === "original" ? "Original response" : `Correction · version ${item.version}`}</strong><time dateTime={item.created_at}>{staffDateTime(item.created_at)}</time></div>
                  {item.reason && <p>{item.reason}</p>}
                </li>)}</ol>}
              </section>
              <section className="workspace-panel enquiry-progress">
                <h4>Follow-up status</h4>
                <p className="workspace-caption">
                  Status only · No message sent.
                </p>
                {session.user.permissions?.includes("enquiries.write") ? (
                  <div
                    className="editor-actions"
                    aria-label="Update enquiry status"
                  >
                    {statuses.map((value) => (
                      <Button
                        key={value}
                        type="button"
                        disabled={busy || saving || selected.status === value || Boolean(selected.anonymisedAt)}
                        loading={saving === value}
                        loadingLabel={`Marking ${displayLabel(value).toLowerCase()}…`}
                        onClick={() => changeStatus(value)}
                      >
                        Mark {displayLabel(value)}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p>You have read-only access to this enquiry.</p>
                )}
              </section>
            </article>
          )}
        </>
      ) : <div className="enquiry-empty-detail"><h3>Select an enquiry</h3></div>}
        </div>
        <div className="enquiry-workspace-list">
          {listError && <InlineNotice tone="danger" title="Enquiries unavailable" message={listError}/>}
          {listBusy && <AnimatedLoadingState layout="list" count={6} title="Loading enquiries"/>}
          {!listBusy && !listError && (
            <div className="workspace-kpis" aria-label="Counts on this page">
              {statuses.map((value) => (
                <button type="button" className="twe-kpi-link" key={value} onClick={() => { setStatus(value); setOffset(0); }} aria-pressed={status === value} aria-label={`Filter ${value} enquiries`}><KpiCard
                  label={displayLabel(value)}
                  value={
                    result.items.filter((item) => item.status === value).length
                  }
                /></button>
              ))}
            </div>
          )}
          {!listBusy && !listError && !result.items.length && (
            <p>No enquiries match these filters.</p>
          )}
          {!listBusy && !listError && (
            <ul className="enquiry-list">
              {result.items.map((item) => (
                <li key={item.id}>
                  <button className="enquiry-row-action" type="button" disabled={saving} aria-current={selectedId === item.id ? "true" : undefined} onClick={event => chooseEnquiry(item.id, event)} aria-label={`Open enquiry from ${item.contact.name || "Traveller"}`}>
                    <strong className="enquiry-row-action__name" title={item.contact.name || "Traveller"}>{item.demo ? "[STAGING DEMO] " : ""}{item.contact.name || "Traveller"}{item.archived ? " · Archived" : ""}</strong>
                    <span className="enquiry-summary" title={displayValue(item.package || item.service || item.category)}>{displayValue(item.package || item.service || item.category)}</span>
                    <span className="enquiry-meta">
                    <StatusPill
                      tone={
                        item.status === "new"
                          ? "warning"
                          : item.status === "contacted"
                            ? "info"
                            : "neutral"
                      }
                    >
                      {displayLabel(item.status)}
                    </StatusPill>
                    <time dateTime={item.created_at}>
                      {staffDate(item.created_at)}
                    </time>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="editor-actions">
            <Button
              type="button"
              disabled={busy || offset === 0}
              onClick={() => setOffset((value) => Math.max(0, value - 25))}
            >
              Previous
            </Button>
            <Button
              type="button"
              disabled={busy || result.nextOffset === null}
              onClick={() => setOffset(result.nextOffset)}
            >
              Next
            </Button>
          </div>
        </div>
      </div>
      <ERPModal open={manualOpen} title="Record customer enquiry" description="For enquiries received outside the website. This records the request without emailing the customer."
        size="md" closeDisabled={Boolean(saving)} onClose={() => { if (!saving) setManualOpen(false); }}>
        <form className="manual-enquiry-form" onSubmit={createManualEnquiry} aria-busy={saving === "manual"}>
          <TextField label="Customer name" required maxLength={120} value={manual.name} onChange={event => setManual(value => ({ ...value, name: event.target.value }))}/>
          <div className="manual-enquiry-form__contacts">
            <TextField label="Email address" type="email" maxLength={254} value={manual.email} onChange={event => setManual(value => ({ ...value, email: event.target.value }))}/>
            <TextField label="Phone number" type="tel" maxLength={40} value={manual.phone} onChange={event => setManual(value => ({ ...value, phone: event.target.value }))}/>
          </div>
          <SelectField label="Received through" value={manual.channel} onChangeValue={channel => setManual(value => ({ ...value, channel }))}
            options={[{value:"whatsapp",label:"WhatsApp"},{value:"telephone",label:"Telephone"},{value:"email",label:"Email"},{value:"walk_in",label:"In person"},{value:"other",label:"Other"}]}/>
          <TextareaField label="Enquiry summary" required maxLength={4000} value={manual.summary} onChange={event => setManual(value => ({ ...value, summary: event.target.value }))}/>
          <div className="editor-actions">
            <Button type="button" variant="ghost" disabled={saving} onClick={() => setManualOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={saving === "manual"} loadingLabel="Recording enquiry…"
              disabled={!manual.name.trim() || (!manual.email.trim() && !manual.phone.trim()) || !manual.summary.trim()}>Record enquiry</Button>
          </div>
        </form>
      </ERPModal>
      <ERPModal open={editOpen} title="Correct enquiry details" description="The original response is retained. Record why this correction is needed."
        size="md" closeDisabled={saving === "edit"} onClose={() => { if (!saving) setEditOpen(false); }}>
        <form className="manual-enquiry-form" onSubmit={saveEdit} aria-busy={saving === "edit"}>
          <TextField label="Customer name" required maxLength={120} value={edit.name} onChange={event => setEdit(value => ({ ...value, name: event.target.value }))}/>
          <div className="manual-enquiry-form__contacts">
            <TextField label="Email address" type="email" maxLength={254} value={edit.email} onChange={event => setEdit(value => ({ ...value, email: event.target.value }))}/>
            <TextField label="Phone number" type="tel" maxLength={40} value={edit.phone} onChange={event => setEdit(value => ({ ...value, phone: event.target.value }))}/>
          </div>
          <TextareaField label="Enquiry summary" maxLength={4000} value={edit.summary} onChange={event => setEdit(value => ({ ...value, summary: event.target.value }))}/>
          <TextareaField label="Reason for correction" required maxLength={1000} value={edit.reason} onChange={event => setEdit(value => ({ ...value, reason: event.target.value }))}/>
          <div className="editor-actions">
            <Button type="button" variant="ghost" disabled={saving === "edit"} onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" icon="save" loading={saving === "edit"} loadingLabel={canSubmitCorrection ? "Submitting correction…" : "Saving correction…"}
              disabled={!edit.name.trim() || (!edit.email.trim() && !edit.phone.trim()) || !edit.reason.trim()}>{canSubmitCorrection ? "Send for review" : "Save correction"}</Button>
          </div>
        </form>
      </ERPModal>
      <ERPConfirmDialog open={Boolean(confirmation)}
        title={confirmation?.archived ? "Archive this enquiry?" : "Restore this enquiry?"}
        message={confirmation?.archived ? "It will leave the active inbox but remain available through the archived filter." : "It will return to the active traveller inbox."}
        confirmLabel={confirmation?.archived ? "Archive enquiry" : "Restore enquiry"}
        confirmTone={confirmation?.archived ? "danger" : "primary"}
        loading={saving === "archive" || saving === "restore"}
        onCancel={() => setConfirmation(null)} onConfirm={() => changeArchiveState(Boolean(confirmation?.archived))}/>
    </section>
  );
}
