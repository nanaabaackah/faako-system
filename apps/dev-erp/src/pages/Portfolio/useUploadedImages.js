import { useEffect, useState, useSyncExternalStore } from "react";
import { apiDelete, apiDownload, apiGet, apiRequest } from "../../api/client";

export const UPLOAD_PREFIX = "/imgs/uploads/";
export const IMAGE_MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

// One list for the whole page: the picker and Media & Documents see the same uploads.
let state = { status: "idle", images: [], storage: { used: 0, limit: 0 }, message: "" };
const listeners = new Set();
const emit = (next) => { state = { ...state, ...next }; listeners.forEach((listener) => listener()); };
let pending = null;

const load = () => {
  pending ||= apiGet("/api/portfolio/images", { fallbackMessage: "Unable to load the uploaded images." })
    .then(({ images, storage }) => emit({ status: "ready", images, storage, message: "" }))
    .catch((error) => emit({ status: "error", message: error.message }))
    .finally(() => { pending = null; });
  return pending;
};

/** Uploads one image. Resolves with the stored image; the list updates for everyone. */
export const uploadImage = async (file) => {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error(`${file.name}: upload a JPEG, PNG or WebP image.`);
  if (file.size > IMAGE_MAX_UPLOAD_BYTES) throw new Error(`${file.name} is larger than 15 MB.`);
  const { image } = await apiRequest("/api/portfolio/images", {
    method: "POST", body: file, headers: { "Content-Type": file.type, "X-File-Name": file.name }, fallbackMessage: `Unable to upload ${file.name}.`,
  });
  await load();
  return image;
};

export const deleteImage = async (id) => {
  await apiDelete(`/api/portfolio/images/${id}`, { fallbackMessage: "Unable to delete the image." });
  await load();
};

/** The uploaded images, loaded once per page. */
export function useUploadedImages() {
  const snapshot = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => state);
  useEffect(() => { if (state.status === "idle") { emit({ status: "loading" }); void load(); } }, []);
  return snapshot;
}

// Thumbnails come from Dev ERP, signed in, until the image is published to the site.
const thumbnails = new Map();
const thumbnailUrl = (id) => {
  if (!thumbnails.has(id)) {
    thumbnails.set(id, apiDownload(`/api/portfolio/images/${id}/file?size=thumbnail`, { fallbackMessage: "Unable to load the image." })
      .then((blob) => URL.createObjectURL(blob))
      .catch((error) => { thumbnails.delete(id); throw error; }));
  }
  return thumbnails.get(id);
};

export function useThumbnail(id) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    if (id) thumbnailUrl(id).then((value) => { if (active) setUrl(value); }).catch(() => { if (active) setUrl(""); });
    return () => { active = false; };
  }, [id]);
  return url;
}
