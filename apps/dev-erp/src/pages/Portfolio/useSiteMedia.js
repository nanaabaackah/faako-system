import { useEffect, useState } from "react";
import { apiGet } from "../../api/client";

// One request per page load; every picker on the page shares it.
let pending = null;
const loadSiteMedia = () => {
  pending ||= apiGet("/api/portfolio/media", { fallbackMessage: "Unable to load the site's images." }).catch((error) => { pending = null; throw error; });
  return pending;
};

/** The site's own images and its address, for thumbnails. */
export function useSiteMedia() {
  const [state, setState] = useState({ status: "loading", images: [], siteUrl: "" });
  useEffect(() => {
    let active = true;
    loadSiteMedia()
      .then((media) => { if (active) setState({ status: "ready", ...media }); })
      .catch((error) => { if (active) setState({ status: "error", images: [], siteUrl: "", message: error.message }); });
    return () => { active = false; };
  }, []);
  return state;
}

/** The site serves PNG and JPEG images as WebP after each build. */
export const servedImageUrl = (siteUrl, imagePath) => `${siteUrl}${imagePath.replace(/\.(?:png|jpe?g)$/i, ".webp")}`;
