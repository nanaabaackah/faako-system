import { useMemo, useState } from "react";
import { ERPModal, ERPNotice, ERPSecondaryAction, FileUpload, SearchField } from "@faako/ui";
import { getAt } from "./usePortfolioDraft";
import { servedImageUrl, useSiteMedia } from "./useSiteMedia";
import { IMAGE_TYPES, UPLOAD_PREFIX, uploadImage, useThumbnail, useUploadedImages } from "./useUploadedImages";

const empty = <span className="portfolio-thumb portfolio-thumb--empty" aria-hidden="true" />;

function UploadedThumb({ id, alt }) {
  const url = useThumbnail(id);
  return url ? <img className="portfolio-thumb" src={url} alt={alt} /> : empty;
}

/**
 * A portfolio image: an upload's thumbnail from Dev ERP, or a site image shown as WebP
 * and falling back to the original file name.
 */
export function SiteImage({ siteUrl, path, alt = "" }) {
  const uploads = useUploadedImages();
  const [fallback, setFallback] = useState(false);
  if (!path) return empty;
  if (path.startsWith(UPLOAD_PREFIX)) {
    const upload = uploads.images.find((image) => image.path === path);
    return upload ? <UploadedThumb id={upload.id} alt={alt} /> : empty;
  }
  if (!siteUrl) return empty;
  return <img className="portfolio-thumb" src={fallback ? `${siteUrl}${path}` : servedImageUrl(siteUrl, path)} alt={alt} loading="lazy" onError={() => setFallback(true)} />;
}

const imageLabel = (path, uploads = []) => uploads.find((image) => image.path === path)?.fileName || path;

function ImagePicker({ open, onClose, onChoose, current }) {
  const media = useSiteMedia();
  const uploads = useUploadedImages();
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const needle = query.trim().toLowerCase();
  const uploaded = useMemo(() => uploads.images.filter((image) => `${image.fileName} ${image.path}`.toLowerCase().includes(needle)), [uploads.images, needle]);
  // Published uploads also appear in the site's own list; they are shown once, as uploads.
  const site = useMemo(() => media.images.filter((image) => !image.startsWith(UPLOAD_PREFIX) && image.toLowerCase().includes(needle)), [media.images, needle]);

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setUploading(true);
    try {
      onChoose((await uploadImage(file)).path);
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setUploading(false);
    }
  };

  const option = (path, label, thumb) => (
    <li key={path}>
      <button type="button" className={`portfolio-picker__option${path === current ? " is-selected" : ""}`} aria-pressed={path === current} onClick={() => onChoose(path)}>
        {thumb}
        <span>{label}</span>
      </button>
    </li>
  );

  return (
    <ERPModal open={open} onClose={onClose} title="Choose an image" size="lg">
      <FileUpload label="Upload an image" hint="JPEG, PNG or WebP, up to 15 MB. Location and camera details are removed." accept={IMAGE_TYPES.join(",")} error={error} disabled={uploading} onChange={upload} />
      {uploading ? <p className="muted" role="status">Uploading</p> : null}
      {media.status === "error" ? <ERPNotice tone="error" title="Site images unavailable" message={media.message} /> : null}
      {uploads.status === "error" ? <ERPNotice tone="error" title="Uploaded images unavailable" message={uploads.message} /> : null}
      <SearchField aria-label="Search images by name" placeholder="Search by name" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery("")} />
      {uploaded.length ? (
        <>
          <h3 className="portfolio-picker__title">Uploaded</h3>
          <ul className="portfolio-picker" aria-label="Uploaded images">
            {uploaded.map((image) => option(image.path, image.fileName, <UploadedThumb id={image.id} alt="" />))}
          </ul>
        </>
      ) : null}
      <h3 className="portfolio-picker__title">Site images</h3>
      <ul className="portfolio-picker" aria-label="Site images">
        {site.map((image) => option(image, image.replace(/^\/imgs\//, ""), <SiteImage siteUrl={media.siteUrl} path={image} />))}
      </ul>
      {media.status === "ready" && !site.length && !uploaded.length ? <p className="muted">No images match.</p> : null}
    </ERPModal>
  );
}

/** An image field: the chosen image, its thumbnail, and a picker that can also upload. */
export function DraftImage({ draft, path, label }) {
  const media = useSiteMedia();
  const uploads = useUploadedImages();
  const [open, setOpen] = useState(false);
  const value = getAt(draft.content, path) || "";
  const issue = draft.issueAt(path);
  return (
    <div className="portfolio-image-field">
      <span className="ui-field__label">{label}</span>
      <div className="portfolio-image-field__body">
        <SiteImage siteUrl={media.siteUrl} path={value} />
        <div className="portfolio-image-field__meta">
          <span className="portfolio-image-field__path">{value ? imageLabel(value, uploads.images) : "No image chosen"}</span>
          <ERPSecondaryAction onClick={() => setOpen(true)} aria-label={`Choose ${label.toLowerCase()}`}>Choose image</ERPSecondaryAction>
        </div>
      </div>
      {issue ? <p className="ui-field__message ui-field__message--error">{issue}</p> : null}
      {open ? <ImagePicker open onClose={() => setOpen(false)} current={value} onChoose={(image) => { draft.update(path, image); setOpen(false); }} /> : null}
    </div>
  );
}
