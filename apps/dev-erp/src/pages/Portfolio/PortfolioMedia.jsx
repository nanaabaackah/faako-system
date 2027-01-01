import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatedLoadingState, ERPNotice, ERPSecondaryAction, ErpPanel, ErpPanelHeader, FileUpload, SearchField, StackGroup } from "@faako/ui";
import { apiDownload, apiGet, apiRequest } from "../../api/client";
import { useTransientToast } from "../../hooks/useTransientToast";
import { formatDateTime } from "../../utils/formatters";
import { SiteImage } from "./PortfolioImageField";
import { usePortfolioDraft } from "./usePortfolioDraft";
import { useSiteMedia } from "./useSiteMedia";
import "./Portfolio.css";

// How many times the draft uses each image.
const countUses = (content) => {
  const counts = new Map();
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
    else if (typeof value === "string" && value.startsWith("/imgs/")) counts.set(value, (counts.get(value) || 0) + 1);
  };
  walk(content);
  return counts;
};

const RESUME_MAX_BYTES = 5 * 1024 * 1024;
const formatSize = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

function ResumePanel() {
  const [resume, setResume] = useState(undefined);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState({ tone: "", message: "" });
  useTransientToast({ id: "portfolio-resume", feedback, setFeedback, consumeTones: ["success", "error"] });
  const load = useCallback(() => apiGet("/api/portfolio/documents/resume", { fallbackMessage: "Unable to load the résumé PDF." })
    .then(({ document }) => setResume(document))
    .catch((loadError) => setFeedback({ tone: "error", message: loadError.message })), []);
  useEffect(() => { void load(); }, [load]);

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) { setError("Choose a PDF file."); return; }
    if (file.size > RESUME_MAX_BYTES) { setError("The PDF is larger than 5 MB."); return; }
    setError("");
    setBusy("upload");
    try {
      const result = await apiRequest("/api/portfolio/documents/resume", {
        method: "PUT", body: file, headers: { "Content-Type": "application/pdf", "X-File-Name": file.name }, fallbackMessage: "Unable to upload the PDF.",
      });
      setResume(result.document);
      setFeedback({ tone: "success", message: "The résumé PDF is uploaded." });
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setBusy("");
    }
  };

  const download = async () => {
    setBusy("download");
    try {
      const blob = await apiDownload("/api/portfolio/documents/resume/file", { fallbackMessage: "Unable to download the PDF." });
      const url = URL.createObjectURL(blob);
      const link = Object.assign(document.createElement("a"), { href: url, download: resume.fileName });
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setFeedback({ tone: "error", message: downloadError.message });
    } finally {
      setBusy("");
    }
  };

  return (
    <ErpPanel>
      <ErpPanelHeader title="Résumé PDF" />
      {resume === undefined ? <AnimatedLoadingState compact title="Loading the résumé PDF" message="" /> : (
        <StackGroup>
          {resume ? (
            <>
              <p>{resume.fileName}, {formatSize(resume.size)}. Uploaded {formatDateTime(resume.uploadedAt)}{resume.uploadedBy ? ` by ${resume.uploadedBy}` : ""}.</p>
              {resume.outdated ? <ERPNotice tone="warning" title="The résumé text has changed" message="The résumé was edited after this PDF was uploaded. Upload a new PDF so they match." /> : null}
              <div className="header-actions">
                <ERPSecondaryAction loading={busy === "download"} loadingLabel="Downloading" onClick={download}>Download</ERPSecondaryAction>
              </div>
            </>
          ) : <p className="muted">No PDF uploaded yet. The site keeps its current résumé PDF until one is published.</p>}
          <FileUpload label={resume ? "Replace the PDF" : "Upload a PDF"} hint="PDF, up to 5 MB" accept="application/pdf,.pdf" error={error} disabled={busy === "upload"} onChange={upload} />
          {busy === "upload" ? <p className="muted" role="status">Uploading</p> : null}
        </StackGroup>
      )}
    </ErpPanel>
  );
}

export default function PortfolioMedia() {
  const draft = usePortfolioDraft();
  const media = useSiteMedia();
  const [query, setQuery] = useState("");
  const uses = useMemo(() => (draft.content ? countUses(draft.content) : new Map()), [draft.content]);
  const images = media.images.filter((image) => image.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <section className="page portfolio-page">
      <header className="page-header"><div><h1>Media & Documents</h1></div></header>
      {media.status === "loading" || draft.status === "loading" ? <AnimatedLoadingState compact className="panel" title="Loading the site's images" message="" /> : null}
      {media.status === "error" ? <ERPNotice tone="error" title="Images unavailable" message={media.message} /> : null}
      {media.status === "ready" ? (
        <ErpPanel>
          <ErpPanelHeader title={`Site images (${media.images.length})`} />
          <StackGroup>
            <p className="muted">These are the images in the site's files. To add one, it needs adding to the site first.</p>
            <SearchField aria-label="Search images by file name" placeholder="Search by file name" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery("")} />
            <ul className="portfolio-picker portfolio-picker--library">
              {images.map((image) => (
                <li key={image}>
                  <figure>
                    <SiteImage siteUrl={media.siteUrl} path={image} alt="" />
                    <figcaption>
                      <span>{image.replace(/^\/imgs\//, "")}</span>
                      <span className="muted">{uses.get(image) ? `Used ${uses.get(image)} ${uses.get(image) === 1 ? "time" : "times"}` : "Not used"}</span>
                    </figcaption>
                  </figure>
                </li>
              ))}
            </ul>
          </StackGroup>
        </ErpPanel>
      ) : null}
      {draft.status === "ready" ? <ResumePanel /> : null}
    </section>
  );
}
