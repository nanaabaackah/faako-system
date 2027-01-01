import { useMemo, useState } from "react";
import { ERPModal, ERPNotice, ERPSecondaryAction, SearchField } from "@faako/ui";
import { getAt } from "./usePortfolioDraft";
import { servedImageUrl, useSiteMedia } from "./useSiteMedia";

/** A site image, shown as WebP and falling back to the original file name. */
export function SiteImage({ siteUrl, path, alt = "" }) {
  const [fallback, setFallback] = useState(false);
  if (!siteUrl || !path) return <span className="portfolio-thumb portfolio-thumb--empty" aria-hidden="true" />;
  return <img className="portfolio-thumb" src={fallback ? `${siteUrl}${path}` : servedImageUrl(siteUrl, path)} alt={alt} loading="lazy" onError={() => setFallback(true)} />;
}

function ImagePicker({ open, onClose, onChoose, current }) {
  const media = useSiteMedia();
  const [query, setQuery] = useState("");
  const matches = useMemo(() => media.images.filter((image) => image.toLowerCase().includes(query.trim().toLowerCase())), [media.images, query]);
  return (
    <ERPModal open={open} onClose={onClose} title="Choose an image" size="lg">
      {media.status === "error" ? <ERPNotice tone="error" title="Images unavailable" message={media.message} /> : null}
      <SearchField aria-label="Search images by file name" placeholder="Search by file name" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery("")} />
      <ul className="portfolio-picker">
        {matches.map((image) => (
          <li key={image}>
            <button type="button" className={image === current ? "is-selected" : ""} aria-pressed={image === current} onClick={() => onChoose(image)}>
              <SiteImage siteUrl={media.siteUrl} path={image} />
              <span>{image.replace(/^\/imgs\//, "")}</span>
            </button>
          </li>
        ))}
      </ul>
      {media.status === "ready" && !matches.length ? <p className="muted">No images match.</p> : null}
    </ERPModal>
  );
}

/** An image field: the chosen site image, its thumbnail, and a picker. */
export function DraftImage({ draft, path, label }) {
  const media = useSiteMedia();
  const [open, setOpen] = useState(false);
  const value = getAt(draft.content, path) || "";
  const issue = draft.issueAt(path);
  return (
    <div className="portfolio-image-field">
      <span className="ui-field__label">{label}</span>
      <div className="portfolio-image-field__body">
        <SiteImage siteUrl={media.siteUrl} path={value} />
        <div className="portfolio-image-field__meta">
          <span className="portfolio-image-field__path">{value || "No image chosen"}</span>
          <ERPSecondaryAction onClick={() => setOpen(true)} aria-label={`Choose ${label.toLowerCase()}`}>Choose image</ERPSecondaryAction>
        </div>
      </div>
      {issue ? <p className="ui-field__message ui-field__message--error">{issue}</p> : null}
      {open ? <ImagePicker open onClose={() => setOpen(false)} current={value} onChoose={(image) => { draft.update(path, image); setOpen(false); }} /> : null}
    </div>
  );
}
