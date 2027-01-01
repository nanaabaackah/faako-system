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

const TARGET_LABELS = { LIVE: "Live site", PREVIEW: "Preview" };
const AREA_LABELS = {
  home: "Home", about: "About", resume: "Résumé", projectsPage: "Projects page", contact: "Contact",
  caseStudies: "Case studies", articles: "Blog page", articlePages: "Articles", pageSeo: "Search listings",
};
const where = (path) => AREA_LABELS[path.split(".")[0]] || path;

function PublishingPanel({ revision, setFeedback }) {
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState("");
  const load = useCallback(() => apiGet("/api/portfolio/publications", { fallbackMessage: "Unable to load publishing." })
    .then(setData)
    .catch((error) => setFeedback({ tone: "error", message: error.message })), [setFeedback]);
  useEffect(() => { void load(); }, [load]);

  const run = async ({ key, path, body, title, message, confirmLabel, done }) => {
    if (!(await confirm({ title, message, confirmLabel }))) return;
    await send({ key, path, body, done });
  };
  const send = async ({ key, path, body, done }) => {
    setBusy(key);
    try {
      const result = await apiPost(path, body, { fallbackMessage: "Unable to publish." });
      setFeedback({ tone: "success", message: done(result) });
    } catch (error) {
      setFeedback({ tone: "error", message: error.message });
    } finally {
      setBusy("");
      void load();
    }
  };
  // The privacy check runs first: secrets stop here; new warnings are listed in the confirmation.
  const publish = async (target) => {
    let privacy;
    try {
      privacy = await apiGet("/api/portfolio/privacy-check", { fallbackMessage: "Unable to check the draft before publishing." });
    } catch (error) {
      setFeedback({ tone: "error", message: error.message });
      return;
    }
    if (privacy.blocking.length) {
      setFeedback({ tone: "error", message: `Not published. Remove ${privacy.blocking.map((item) => `${item.kind} (${where(item.path)}: ${item.excerpt})`).join(", ")} first.` });
      return;
    }
    const intro = target === "live"
      ? `Version ${revision} of the draft, with the current résumé PDF, replaces what visitors see once the build finishes, in a few minutes. You can put an earlier publication back at any time.`
      : `Version ${revision} of the draft is built at the preview address only. The live site does not change.`;
    const warned = privacy.warnings.length > 0;
    await run({
      key: target, path: "/api/portfolio/publish", body: { target, baseRevision: revision, acknowledgePrivacy: warned },
      title: target === "live" ? "Publish to the live site?" : "Build a preview?",
      message: warned ? (
        <>
          <span className="portfolio-privacy__intro">{intro}</span>
          <span className="portfolio-privacy__title">Check these before they become public:</span>
          {privacy.warnings.map((item) => <span key={`${item.path}-${item.excerpt}`} className="portfolio-privacy__item">{where(item.path)}: {item.kind}, “{item.excerpt}”</span>)}
        </>
      ) : intro,
      confirmLabel: warned ? "Publish anyway" : target === "live" ? "Publish" : "Build preview",
      done: (result) => (target === "live" ? `Version ${result.revision} is publishing. The site updates in a few minutes.` : `Version ${result.revision} is building at the preview address.`),
    });
  };
  const rollback = (publication) => run({
    key: `again-${publication.id}`, path: `/api/portfolio/publications/${publication.id}/republish`, body: {},
    title: `Put publication ${publication.id} back on the live site?`,
    message: `The live site goes back to version ${publication.revision} exactly as it was published, including its résumé PDF. The draft does not change.`,
    confirmLabel: "Put it back",
    done: () => `Publication ${publication.id} is going back on the live site.`,
  });

  if (!data) return <ErpPanel><ErpPanelHeader title="Publishing" /><AnimatedLoadingState compact title="Loading publishing" message="" /></ErpPanel>;
  const { publishing, publications } = data;
  const onLiveSite = publications.find((publication) => publication.target === "LIVE")?.id;
  return (
    <ErpPanel>
      <ErpPanelHeader title="Publishing" />
      <StackGroup>
        {!publishing.portfolioOrganization ? <ERPNotice tone="info" title="Not the portfolio's organisation" message="Only the organisation that owns the portfolio site can publish it." /> : null}
        {publishing.portfolioOrganization && !publishing.live && !publishing.preview ? (
          <ERPNotice tone="info" title="Publishing is not set up yet" message="It needs the Cloudflare deploy hooks in Dev ERP's settings. Until then, edits stay here." />
        ) : null}
        {publishing.portfolioOrganization && (publishing.live || publishing.preview) ? (
          <div className="header-actions">
            {publishing.preview ? <ERPSecondaryAction loading={busy === "preview"} loadingLabel="Starting" disabled={Boolean(busy)} onClick={() => publish("preview")}>Preview</ERPSecondaryAction> : null}
            {publishing.live ? <ERPPrimaryAction loading={busy === "live"} loadingLabel="Publishing" disabled={Boolean(busy)} onClick={() => publish("live")}>Publish to the live site</ERPPrimaryAction> : null}
            {publishing.previewUrl ? <a className="portfolio-preview-link" href={publishing.previewUrl} target="_blank" rel="noreferrer noopener">Open the preview</a> : null}
          </div>
        ) : null}
        {publications.length ? (
          <ol className="portfolio-history">
            {publications.map((publication) => (
              <li key={publication.id}>
                <div>
                  <strong>{TARGET_LABELS[publication.target]}: version {publication.revision}{publication.restoredFromId ? `, put back from publication ${publication.restoredFromId}` : ""}</strong>
                  <span className="muted">
                    {formatDateTime(publication.createdAt)}{publication.publishedBy ? ` by ${publication.publishedBy}` : ""}
                    {publication.hasResumePdf ? ", with the résumé PDF" : ""}. {publication.hookStatus === "SENT" ? "Build started." : publication.hookStatus === "FAILED" ? `Build did not start: ${publication.hookError}` : "Starting the build."}
                  </span>
                </div>
                {publication.id === onLiveSite ? <span className="status-pill">On the live site</span> : publishing.portfolioOrganization && publishing.live ? (
                  <ERPSecondaryAction loading={busy === `again-${publication.id}`} loadingLabel="Starting" disabled={Boolean(busy)} onClick={() => rollback(publication)}>Put this on the live site</ERPSecondaryAction>
                ) : null}
              </li>
            ))}
          </ol>
        ) : <p className="muted">Nothing published from Dev ERP yet. The site shows the content built into its code.</p>}
      </StackGroup>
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
              <p className="muted">Version {draft.revision}, last saved {formatDateTime(draft.updatedAt)}.</p>
              <Summary summary={draft.summary} />
            </StackGroup>
          </ErpPanel>
          <PublishingPanel revision={draft.revision} setFeedback={setFeedback} />
          <History revision={draft.revision} onRestored={draft.reload} setFeedback={setFeedback} />
        </>
      ) : null}
    </section>
  );
}
