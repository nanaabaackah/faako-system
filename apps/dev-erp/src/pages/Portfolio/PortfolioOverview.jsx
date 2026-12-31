import { useCallback, useEffect, useState } from "react";
import { AnimatedLoadingState, ERPNotice, ERPPrimaryAction, ERPSecondaryAction, ErpPanel, ErpPanelHeader, StackGroup } from "@faako/ui";
import { apiGet, apiPost } from "../../api/client";
import { useConfirm } from "../../hooks/useConfirm";
import { useTransientToast } from "../../hooks/useTransientToast";
import { formatDateTime } from "../../utils/formatters";
import { usePortfolioDraft } from "./usePortfolioDraft";
import "./Portfolio.css";

const SOURCE_LABELS = { IMPORT: "Imported from the site", EDIT: "Edited", RESTORE: "Restored an earlier version" };
const SUMMARY_LABELS = [
  ["caseStudies", "Case studies"],
  ["articles", "Articles"],
  ["homeProjects", "Projects on Home"],
  ["experience", "Experience entries"],
  ["services", "Services"],
  ["pagesWithSeo", "Pages with search listings"],
];

function Summary({ summary }) {
  return (
    <dl className="portfolio-summary">
      {SUMMARY_LABELS.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{summary[key]}</dd></div>)}
    </dl>
  );
}

function ImportPanel({ onImported, setFeedback }) {
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState("");
  const run = async (apply) => {
    setBusy(apply ? "import" : "preview");
    try {
      const result = await apiPost("/api/portfolio/import", { apply }, { fallbackMessage: "Unable to read the portfolio site." });
      if (apply) { setFeedback({ tone: "success", message: "The site content is now the draft." }); onImported(); }
      else setPlan(result);
    } catch (error) {
      setFeedback({ tone: "error", message: error.message });
    } finally {
      setBusy("");
    }
  };
  return (
    <ErpPanel>
      <ErpPanelHeader title="Start from the live site" />
      <StackGroup>
        <p>Import the content published on the site now. It becomes the first version of the draft; the site does not change.</p>
        {plan ? <Summary summary={plan.summary} /> : null}
        <div className="header-actions">
          {plan
            ? <ERPPrimaryAction loading={busy === "import"} loadingLabel="Importing" onClick={() => run(true)}>Import</ERPPrimaryAction>
            : <ERPPrimaryAction loading={busy === "preview"} loadingLabel="Checking" onClick={() => run(false)}>Check the site content</ERPPrimaryAction>}
        </div>
      </StackGroup>
    </ErpPanel>
  );
}

function History({ revision, onRestored, setFeedback }) {
  const confirm = useConfirm();
  const [versions, setVersions] = useState(null);
  const [restoring, setRestoring] = useState(0);
  const load = useCallback(() => apiGet("/api/portfolio/revisions", { fallbackMessage: "Unable to load the version history." })
    .then(({ revisions }) => setVersions(revisions))
    .catch((error) => setFeedback({ tone: "error", message: error.message })), [setFeedback]);
  useEffect(() => { void load(); }, [load, revision]);

  const restore = async (version) => {
    const confirmed = await confirm({
      title: `Restore version ${version.revision}?`,
      message: "It becomes the draft again, as a new version. The current draft stays in the history.",
      confirmLabel: "Restore",
    });
    if (!confirmed) return;
    setRestoring(version.revision);
    try {
      await apiPost(`/api/portfolio/revisions/${version.revision}/restore`, { baseRevision: revision }, { fallbackMessage: "Unable to restore that version." });
      setFeedback({ tone: "success", message: `Version ${version.revision} is the draft again.` });
      onRestored();
    } catch (error) {
      setFeedback({ tone: "error", message: error.message });
    } finally {
      setRestoring(0);
    }
  };

  return (
    <ErpPanel>
      <ErpPanelHeader title="Version history" />
      {!versions ? <AnimatedLoadingState compact title="Loading versions" message="" /> : (
        <ol className="portfolio-history">
          {versions.map((version) => (
            <li key={version.revision}>
              <div>
                <strong>Version {version.revision}</strong>
                <span className="muted">{SOURCE_LABELS[version.source] || version.source}{version.savedBy ? ` by ${version.savedBy}` : ""}, {formatDateTime(version.updatedAt || version.createdAt)}</span>
              </div>
              {version.revision === revision
                ? <span className="status-pill">Current draft</span>
                : <ERPSecondaryAction loading={restoring === version.revision} loadingLabel="Restoring" disabled={Boolean(restoring)} onClick={() => restore(version)}>Restore</ERPSecondaryAction>}
            </li>
          ))}
        </ol>
      )}
    </ErpPanel>
  );
}

export default function PortfolioOverview() {
  const draft = usePortfolioDraft();
  const [feedback, setFeedback] = useState({ tone: "", message: "" });
  useTransientToast({ id: "portfolio-overview", feedback, setFeedback, consumeTones: ["success", "error"] });

  return (
    <section className="page portfolio-page">
      <header className="page-header"><div><h1>Portfolio</h1></div></header>
      {draft.status === "loading" ? <AnimatedLoadingState compact className="panel" title="Loading the portfolio" message="" /> : null}
      {draft.status === "error" ? <ERPNotice tone="error" title="Portfolio unavailable" message={draft.message} /> : null}
      {draft.status === "empty" ? <ImportPanel onImported={draft.reload} setFeedback={setFeedback} /> : null}
      {draft.status === "ready" ? (
        <>
          <ErpPanel>
            <ErpPanelHeader title="Draft" />
            <StackGroup>
              <p className="muted">Version {draft.revision}, last saved {formatDateTime(draft.updatedAt)}. Edits stay here until publishing is added.</p>
              <Summary summary={draft.summary} />
            </StackGroup>
          </ErpPanel>
          <History revision={draft.revision} onRestored={draft.reload} setFeedback={setFeedback} />
        </>
      ) : null}
    </section>
  );
}
