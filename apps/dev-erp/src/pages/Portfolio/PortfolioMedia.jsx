import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatedLoadingState, ERPNotice, ERPSecondaryAction, ErpPanel, ErpPanelHeader, FileUpload, SearchField, StackGroup } from "@faako/ui";
import { useConfirm } from "../../hooks/useConfirm";
import { apiDownload, apiGet, apiRequest } from "../../api/client";
import { useTransientToast } from "../../hooks/useTransientToast";
import { formatDateTime } from "../../utils/formatters";
import { SiteImage } from "./PortfolioImageField";
import { usePortfolioDraft } from "./usePortfolioDraft";
import { useSiteMedia } from "./useSiteMedia";
import { IMAGE_TYPES, UPLOAD_PREFIX, deleteImage, uploadImage, useUploadedImages } from "./useUploadedImages";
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

const usesLabel = (count) => (count ? `Used ${count} ${count === 1 ? "time" : "times"}` : "Not used");

function UploadedImagesPanel({ uses }) {
  const uploads = useUploadedImages();
  const confirm = useConfirm();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [errors, setErrors] = useState([]);
  const [feedback, setFeedback] = useState({ tone: "", message: "" });
  useTransientToast({ id: "portfolio-images", feedback, setFeedback, consumeTones: ["success", "error"] });
  const needle = query.trim().toLowerCase();
  const images = uploads.images.filter((image) => `${image.fileName} ${image.path}`.toLowerCase().includes(needle));

  const upload = async (event) => {
    const files = [...(event.target.files || [])];
    event.target.value = "";
    if (!files.length) return;
    setErrors([]);
    setBusy("upload");
    const failed = [];
    let done = 0;
    // One at a time, so the storage limit is checked for each.
    for (const file of files) {
      try { await uploadImage(file); done += 1; } catch (error) { failed.push(error.message); }
    }
    setBusy("");
    setErrors(failed);
    if (done) setFeedback({ tone: "success", message: done === 1 ? "The image is uploaded." : `${done} images are uploaded.` });
  };

  const remove = async (image) => {
    if (!(await confirm({ title: "Delete this image?", message: `${image.fileName} will be removed from Dev ERP. Nothing uses it.`, confirmLabel: "Delete image", cancelLabel: "Keep image" }))) return;
    setBusy(`delete:${image.id}`);
    try {
      await deleteImage(image.id);
      setFeedback({ tone: "success", message: "The image is deleted." });
    } catch (error) {
      setFeedback({ tone: "error", message: error.message });
    } finally {
      setBusy("");
    }
  };

  // Why an image cannot be deleted yet, if it cannot.
  const keptBecause = (image) => {
    if (uses.get(image.path)) return "In use, so it can't be deleted.";
    if (image.published) return "Kept for putting an earlier publication back.";
    return "";
  };

  return (
    <ErpPanel>
      <ErpPanelHeader title={`Uploaded images (${uploads.images.length})`} />
      {uploads.status === "loading" || uploads.status === "idle" ? <AnimatedLoadingState compact title="Loading the uploaded images" message="" /> : null}
      {uploads.status === "error" ? <ERPNotice tone="error" title="Uploaded images unavailable" message={uploads.message} /> : null}
      {uploads.status === "ready" ? (
        <StackGroup>
          <p className="muted">Uploads are saved as WebP, at most 2400 px wide or tall, with location and camera details removed. They reach the site when you preview or publish. {formatSize(uploads.storage.used)} of {formatSize(uploads.storage.limit)} used.</p>
          <FileUpload label="Upload images" hint="JPEG, PNG or WebP, up to 15 MB each" accept={IMAGE_TYPES.join(",")} multiple disabled={busy === "upload"} onChange={upload} error={errors.length ? errors.join(" ") : undefined} />
          {busy === "upload" ? <p className="muted" role="status">Uploading</p> : null}
          {uploads.images.length ? <SearchField aria-label="Search uploaded images by name" placeholder="Search by name" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery("")} /> : null}
          {uploads.images.length ? (
            <ul className="portfolio-picker portfolio-picker--library" aria-label="Uploaded images">
              {images.map((image) => {
                const kept = keptBecause(image);
                return (
                  <li key={image.id}>
                    <figure>
                      <SiteImage path={image.path} alt="" />
                      <figcaption>
                        <span>{image.fileName}</span>
                        <span className="muted">{image.width} × {image.height}, {formatSize(image.size)}</span>
                        <span className="muted">{usesLabel(uses.get(image.path))}{image.published ? ", published" : ""}</span>
                      </figcaption>
                    </figure>
                    {kept ? <span className="muted portfolio-picker__note">{kept}</span> : (
                      <ERPSecondaryAction loading={busy === `delete:${image.id}`} loadingLabel="Deleting" onClick={() => remove(image)} aria-label={`Delete ${image.fileName}`}>Delete</ERPSecondaryAction>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : <p className="muted">No images uploaded yet.</p>}
        </StackGroup>
      ) : null}
    </ErpPanel>
  );
}

export default function PortfolioMedia() {
  const draft = usePortfolioDraft();
  const media = useSiteMedia();
  const [query, setQuery] = useState("");
  const uses = useMemo(() => (draft.content ? countUses(draft.content) : new Map()), [draft.content]);
  // Published uploads also appear in the site's list; they are shown once, under uploads.
  const siteImages = media.images.filter((image) => !image.startsWith(UPLOAD_PREFIX));
  const images = siteImages.filter((image) => image.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <section className="page portfolio-page">
      <header className="page-header"><div><h1>Media & Documents</h1></div></header>
      {media.status === "loading" || draft.status === "loading" ? <AnimatedLoadingState compact className="panel" title="Loading the site's images" message="" /> : null}
      {media.status === "error" ? <ERPNotice tone="error" title="Images unavailable" message={media.message} /> : null}
      {draft.status === "ready" ? <UploadedImagesPanel uses={uses} /> : null}
      {media.status === "ready" ? (
        <ErpPanel>
          <ErpPanelHeader title={`Site images (${siteImages.length})`} />
          <StackGroup>
            <p className="muted">These are the images in the site's own files. To add an image, upload it above.</p>
            <SearchField aria-label="Search images by file name" placeholder="Search by file name" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery("")} />
            <ul className="portfolio-picker portfolio-picker--library">
              {images.map((image) => (
                <li key={image}>
                  <figure>
                    <SiteImage siteUrl={media.siteUrl} path={image} alt="" />
                    <figcaption>
                      <span>{image.replace(/^\/imgs\//, "")}</span>
                      <span className="muted">{usesLabel(uses.get(image))}</span>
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
