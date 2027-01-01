import { useMemo, useState } from "react";
import { AnimatedLoadingState, ERPNotice, ErpPanel, ErpPanelHeader, SearchField, StackGroup } from "@faako/ui";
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
    </section>
  );
}
