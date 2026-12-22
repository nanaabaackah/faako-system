import { Fragment, useEffect, useRef, useState } from "react";
import { createDraftAutosave } from "../lib/draft-autosave.js";
import {
  AnimatedLoadingState,
  InlineNotice,
  TextField,
  SelectField,
  ERPConfirmDialog,
  useToast,
} from "@faako/ui";
import Button from "./ActionButton.jsx";
import CommunicationHistory from "./CommunicationHistory.jsx";
import NavigationIcon from "./NavigationIcon.jsx";
import RichTextField from "./RichTextField.jsx";
import HistoryDisclosure from "./HistoryDisclosure.jsx";
import PreviewModal from "./PreviewModal.jsx";
import logo from "../../../travel-with-ease-web/public/brand/Primary gold.webp";
import instagram from "../../../travel-with-ease-web/public/brand/social/instagram.png";
import tiktok from "../../../travel-with-ease-web/public/brand/social/tiktok.png";
import "../styles/email-templates.css";
import { emailTemplateOptions } from "../../../travel-with-ease-api/src/notifications/template-catalogue.js";
import { templateFieldLabels, templateGroups, transactionalTemplateOptions } from "../../../travel-with-ease-api/src/notifications/transactional-templates.js";

const knownTemplates = [...emailTemplateOptions, ...transactionalTemplateOptions];
const longFields = new Set(["message", "updatedMessage"]);
import { staffDateTime } from "../lib/staffDates.js";

export default function EmailTemplates({ api, session, initialWorkspace, initialEmailStatus, onDirtyChange, onRefreshBlockedChange }) {
  const { pushToast } = useToast();
  const [workspace,setWorkspace]=useState(initialWorkspace==="history"&&session.user.permissions?.includes("templates.manage")?"history":"templates");
  const [slug, setSlug] = useState("enquiry-acknowledgement");
  const [catalogue, setCatalogue] = useState(knownTemplates);
  const [catalogueError, setCatalogueError] = useState("");
  const [catalogueReload, setCatalogueReload] = useState(0);
  const [previewWidth, setPreviewWidth] = useState("desktop");
  useEffect(() => {
    let current = true;
    setCatalogueError("");
    api.get("/api/agent/templates/catalogue", { responseMode: "data" }).then(result => {
      if (!current) return;
      if (!Array.isArray(result.items)) throw new Error("Template catalogue unavailable.");
      setCatalogue(result.items);
    }).catch(error => { if (current) setCatalogueError(error.message); });
    return () => { current = false; };
  }, [api, catalogueReload]);
  const canActivate = session.user.permissions?.includes("templates.manage") === true;
  const definition = catalogue.find(option => option.slug === slug) || knownTemplates.find(option => option.slug === slug) || knownTemplates[0];
  const readOnly = definition.editable === false;
  const available = catalogue.filter(option => option.automated || canActivate);
  const groups = templateGroups.filter(([id]) => available.some(option => option.group === id));
  const [reload, setReload] = useState(0);
  const [record, setRecord] = useState(null);
  const [copy, setCopy] = useState(null);
  const [preview, setPreview] = useState(null);
  const previewTrigger = useRef(null);
  const [operation, setOperation] = useState("");
  const busy = Boolean(operation);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [saveState, setSaveState] = useState({ status: "saved", error: "" });
  const historyRequest = useRef(0);
  const writer = useRef(null);
  const copyRef = useRef(null);
  const saving = saveState.status === "saving";
  useEffect(() => {
    onRefreshBlockedChange?.(dirty || busy || saving || historyLoading || (!record && !error) || Boolean(confirmation));
    return () => onRefreshBlockedChange?.(false);
  }, [dirty, busy, saving, historyLoading, record, error, confirmation, onRefreshBlockedChange]);
  // Preview branding is bundled locally; the actual outgoing email retains
  // absolute public asset URLs for email-client compatibility.
  const previewHtml = preview?.html
    .replaceAll("https://travelwitheasegh.com/brand/Primary%20gold.png", logo)
    .replaceAll(
      "https://travelwitheasegh.com/brand/social/instagram.png",
      instagram,
    )
    .replaceAll("https://travelwitheasegh.com/brand/social/tiktok.png", tiktok);
  const headers = { "X-CSRF-Token": session.csrfToken };
  useEffect(() => {
    let current = true;
    setRecord(null);
    setCopy(null);
    copyRef.current = null;
    const read = async () => {
      const result = await api.get(`/api/agent/templates/${slug}`, { responseMode: "data" });
      return { ...result, draft: result.draft || {}, body: result.draft || {} };
    };
    const autosave = createDraftAutosave({
      read,
      save: async (body, expectedVersion) => {
        const result = await api.post(`/api/agent/templates/${slug}/draft`, {
          headers: { "X-CSRF-Token": session.csrfToken },
          responseMode: "data", json: { copy: body, expectedVersion },
        });
        return { ...result, body: result.draft };
      },
      onState: result => {
        if (!current) return;
        setSaveState(result);
        setDirty(result.dirty);
        onDirtyChange(result.dirty);
      },
      onSaved: (result, replace) => {
        if (!current) return;
        setRecord(result);
        if (replace) { copyRef.current = result.draft; setCopy(result.draft); }
      },
    });
    writer.current = autosave;
    read().then(result => {
      if (!current) return;
      setRecord(result);
      copyRef.current = result.draft;
      setCopy(result.draft);
      autosave.reset(result.draft, result.version);
    }).catch(error => { if (current) setError(error.message); });
    return () => {
      current = false;
      autosave.dispose();
      if (writer.current === autosave) writer.current = null;
    };
  }, [api, slug, session.csrfToken, onDirtyChange, reload]);
  useEffect(() => {
    const requestRef = historyRequest;
    requestRef.current++;
    setHistory([]);
    setHistoryError("");
    setHistoryLoading(false);
    return () => { requestRef.current++; };
  }, [slug, record?.version]);
  async function loadHistory() {
    const request = ++historyRequest.current;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const result = await api.get(`/api/agent/templates/${slug}/history`, { responseMode: "data" });
      if (historyRequest.current === request) setHistory(Array.isArray(result.items) ? result.items : []);
    } catch (error) { if (historyRequest.current === request) setHistoryError(error.message); }
    finally { if (historyRequest.current === request) setHistoryLoading(false); }
  }
  function changeTemplate(event) {
    chooseTemplate(event.target.value);
  }
  function chooseTemplate(nextSlug) {
    if (busy || saving || historyLoading || confirmation || nextSlug === slug) return;
    if (!catalogue.some(option => option.slug === nextSlug && (option.automated || canActivate))) return;
    if (dirty) { setConfirmation({ kind: "switch", slug: nextSlug }); return; }
    switchTemplate(nextSlug);
  }
  function switchTemplate(nextSlug) {
    setDirty(false);
    onDirtyChange(false);
    setPreview(null);
    setError("");
    // Hide the previous template before the selected type changes. A delayed
    // response must never leave its copy editable under another template name.
    setRecord(null);
    setCopy(null);
    setSlug(nextSlug);
  }
  function edit(field, value) {
    if (busy || !copyRef.current) return;
    const next = { ...copyRef.current, [field]: value };
    copyRef.current = next;
    setCopy(next);
    writer.current?.edit(next);
    setPreview(null);
  }
  async function action(kind, revision) {
    if (busy || (kind === "activate" && !canActivate) || (["activate", "restore", "test"].includes(kind) && (dirty || saving))) return;
    if (kind === "draft") { await writer.current?.flush(); return; }
    if (kind === "preview") previewTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOperation(kind);
    setError("");
    try {
      const result = await api.post(`/api/agent/templates/${slug}/${kind}`, {
        headers,
        responseMode: "data",
        json:
          ["preview", "test"].includes(kind)
            ? copy
            : { expectedVersion: record.version, ...(kind === "restore" ? { revision } : {}) },
      });
      if (kind === "preview") {
        setPreview(result);
        pushToast({ tone: "info", title: "Preview ready", message: "Preview only. No email was sent." });
      } else if (kind === "test") {
        if (result.status !== "provider_accepted") throw new Error("Test email delivery was not confirmed.");
        pushToast({ tone: "success", title: "Test email accepted by provider", message: `Accepted by provider for ${result.recipient}.` });
      } else {
        setRecord(result);
        copyRef.current = result.draft;
        setCopy(result.draft);
        writer.current?.reset(result.draft, result.version);
        pushToast({ tone: "success", title: kind === "restore" ? "Template draft restored" : definition.automated ? "Template activated" : "Template approved", message: kind === "restore" ? "Outgoing emails have not changed." : "No email was sent by this action." });
      }
    } catch (error) {
      pushToast({ tone: "error", title: "Template action unsuccessful", message: error.message });
    } finally {
      setOperation("");
    }
  }
  return (
    <div className="email-templates twe-communications-workspace">
      {canActivate&&<div className="template-actions"><Button type="button" variant={workspace==="templates"?"primary":"ghost"} disabled={dirty||busy||saving} onClick={()=>setWorkspace("templates")}>Templates</Button><Button type="button" variant={workspace==="history"?"primary":"ghost"} disabled={dirty||busy||saving} onClick={()=>setWorkspace("history")}>Email history</Button></div>}
      {workspace==="history"&&canActivate?<CommunicationHistory api={api} central initialStatus={initialEmailStatus}/>:<div>
      <section className="template-intro twe-template-picker">
        <SelectField
          label="Group"
          value={definition.group}
          disabled={busy || saving || historyLoading || Boolean(confirmation)}
          onChange={event => { const first = available.find(option => option.group === event.target.value); if (first) chooseTemplate(first.slug); }}
          options={groups.map(([value, label]) => ({ value, label }))}
        />
        <SelectField
          label="Email"
          value={slug}
          disabled={busy || saving || historyLoading || Boolean(confirmation)}
          onChange={changeTemplate}
          options={available.filter(option => option.group === definition.group).map(option => ({ value: option.slug, label: option.label }))}
        />
      </section>
      {catalogueError && <><InlineNotice tone="danger" title="Email list unavailable" message={catalogueError}/><Button type="button" icon="refresh" onClick={() => setCatalogueReload(value => value + 1)}>Retry catalogue</Button></>}
      {error && (
        <InlineNotice
          tone="danger"
          title="Template action unsuccessful"
          message={error}
        />
      )}
      {!copy ? (
        error ? (
          <Button type="button" icon="refresh" onClick={() => { setError(""); setReload(value => value + 1); }}>Retry</Button>
        ) : (
          <AnimatedLoadingState compact title="Loading templates" />
        )
      ) : (
        <>
        <div className="twe-communication-command-bar">
          <div><p className="twe-communication-version">
              {!readOnly && <>Draft revision {record.version} ·{" "}</>}
              {readOnly ? "Sent by the system" : record.active_version == null
                ? definition.automated ? "Default template active" : "Default invitation copy"
                : `${definition.automated ? "Active" : "Approved"} revision ${record.active_version}`}
            </p>
            <p role="status" className="twe-template-save-status">{(saving || busy) && <span className="twe-action-spinner" aria-hidden="true"/>}{operation ? ({ preview: "Building preview…", test: "Sending test email…", activate: "Applying template…", restore: "Restoring draft…" }[operation] || "Working…") : saving ? "Saving draft…" : dirty ? "Unsaved changes" : "Draft saved"}</p></div>
          <div className="template-actions">
            <Button type="button" icon="preview" disabled={busy || Boolean(confirmation)} onClick={() => action("preview")}>Preview email</Button>
            {!readOnly && <Button type="submit" form="twe-email-copy-form" icon="save" disabled={busy || saving || !dirty || Boolean(confirmation)}>Save draft</Button>}
            {canActivate && !readOnly && <Button type="button" icon="check" disabled={busy || saving || dirty || record.version === 0 || Boolean(confirmation)}
              onClick={() => setConfirmation({ kind: "activate" })}>{definition.automated ? "Activate saved template" : "Approve saved template"}</Button>}
          </div>
        </div>
        <div className="template-workspace" hidden={readOnly}>
          <form id="twe-email-copy-form"
            onSubmit={(event) => {
              event.preventDefault();
              action("draft");
            }}
            aria-label="Email template copy"
          >
            {saveState.error && <InlineNotice tone="danger" title="Draft not saved" message={saveState.error} />}
            {definition.variables?.length > 0 && <p className="template-variables">Personalisation: {definition.variables.map((name, index) => <Fragment key={name}>{index > 0 && " "}<code>{`{{${name}}}`}</code></Fragment>)}</p>}
            {definition.fields.map(field => {
              const value = field === "continuationCtaLabel" ? copy[field] ?? "Complete your trip details" : copy[field] ?? "";
              return longFields.has(field)
                ? <RichTextField key={field} disabled={busy || Boolean(confirmation)} label={templateFieldLabels[field]} value={value} maxLength={3000} required rows={field === "message" ? 7 : 4} onChange={event => edit(field, event.target.value)}/>
                : <TextField key={field} disabled={busy || Boolean(confirmation)} label={templateFieldLabels[field]} value={value} maxLength={field.endsWith("Label") ? 60 : 160} required onChange={event => edit(field, event.target.value)}/>;
            })}
            {!readOnly && <details className="twe-builder-disclosure twe-template-test">
              <summary><span>Test email</span><NavigationIcon name="arrow"/></summary>
              <div className="twe-builder-body"><Button type="button" disabled={busy || saving || dirty || Boolean(confirmation)} onClick={() => setConfirmation({ kind: "test" })}>Send test email</Button></div>
            </details>}
          </form>
        </div>
        </>
      )}
      <PreviewModal open={Boolean(preview)} title={`${definition.label} email preview`} description={preview ? `Subject: ${preview.subject}` : ""} onClose={() => setPreview(null)} className="twe-email-preview-modal" returnFocusRef={previewTrigger}>
        {preview && <section className="template-preview" aria-label="Email preview">
          <div className="template-actions" role="group" aria-label="Preview size">
            <Button type="button" variant={previewWidth === "desktop" ? "primary" : "secondary"} aria-pressed={previewWidth === "desktop"} onClick={() => setPreviewWidth("desktop")}>Desktop</Button>
            <Button type="button" variant={previewWidth === "mobile" ? "primary" : "secondary"} aria-pressed={previewWidth === "mobile"} onClick={() => setPreviewWidth("mobile")}>Mobile</Button>
          </div>
          <iframe
            className={previewWidth === "mobile" ? "template-preview-mobile" : "template-preview-desktop"}
            title={`${definition.label} preview`}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={previewHtml}
          />
        </section>}
      </PreviewModal>
      {record && !readOnly && <HistoryDisclosure title="Version history" count={history.length}>
        <Button type="button" icon="refresh" loading={historyLoading} loadingLabel="Loading history…" disabled={busy || saving || historyLoading} onClick={loadHistory}>Load history</Button>
        {historyError && <InlineNotice tone="danger" title="History unavailable" message={historyError}/>}
        {history.map(item => <div key={item.version} className="editor-actions">
          <span>Revision {item.version} · {item.kind} · {staffDateTime(item.created_at)}</span>
          <Button type="button" disabled={busy || saving || dirty || historyLoading} onClick={() => setConfirmation({ kind: "restore", revision: item.version })}>Restore draft</Button>
        </div>)}
      </HistoryDisclosure>}
      <ERPConfirmDialog open={Boolean(confirmation)} title={confirmation?.kind === "switch" ? "Discard unsaved template changes?" : confirmation?.kind === "restore" ? "Restore this revision?" : confirmation?.kind === "test" ? "Send a test email?" : definition.automated ? "Activate saved template?" : "Approve saved template?"}
        message={confirmation?.kind === "switch" ? "The current unsaved template edits will be lost." : confirmation?.kind === "restore" ? "Restore as a new draft without changing outgoing emails." : confirmation?.kind === "test" ? "Send this template with sample data to testing@travelwitheasegh.com. No enquiry or invitation will be created." : definition.automated ? "Newly prepared enquiry emails will use this saved version. No email will be sent now." : "The invitation copy will be approved without creating or sending an invitation."}
        confirmLabel={confirmation?.kind === "switch" ? "Discard and switch" : confirmation?.kind === "restore" ? "Restore draft" : confirmation?.kind === "test" ? "Send test email" : definition.automated ? "Activate template" : "Approve template"} confirmTone="primary" loading={busy}
        onCancel={() => setConfirmation(null)} onConfirm={async () => { const pending = confirmation; setConfirmation(null); if (pending?.kind === "switch") switchTemplate(pending.slug); else if (pending?.kind === "restore") await action("restore", pending.revision); else if (pending?.kind === "test") await action("test"); else await action("activate"); }} />
      </div>}
    </div>
  );
}
