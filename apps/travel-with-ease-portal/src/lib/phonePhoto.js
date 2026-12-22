// Images are prepared in the browser before upload, so any photo a phone or
// computer produces can be used:
// - HEIC/HEIF is decoded with heic-to (LGPL-3.0, CSP build). It loads only when
//   such a file is chosen and decodes in its own blob worker, which the CMS
//   policy allows through worker-src.
// - Large or unsupported images (a 48 MP iPhone JPEG, an Android photo, a GIF,
//   a file with no type) are decoded by the browser and re-encoded.
// Files the API already accepts pass through unchanged.
import { fitSize, MAX_UPLOAD_BYTES } from "./phonePhotoLimits.js";

export { fitSize, MAX_UPLOAD_BYTES };

const heicTypes = /^image\/hei[cf](-sequence)?$/i;
const imageNames = /\.(jpe?g|png|webp|gif|avif|bmp|tiff?|hei[cf])$/i;
export const UPLOAD_IMAGE_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp"]);

export const isPhonePhoto = file => heicTypes.test(file?.type || "") || /\.hei[cf]$/i.test(file?.name || "");
export const isImageFile = file => /^image\//i.test(file?.type || "") || imageNames.test(file?.name || "");

export function needsPreparation(file, { types = UPLOAD_IMAGE_TYPES, maxBytes = MAX_UPLOAD_BYTES } = {}) {
  return isPhonePhoto(file) || !types.includes(file?.type) || !(file?.size <= maxBytes);
}

// iPhone and iPad browsers already hand over a JPEG when HEIC isn't accepted,
// so they keep the original list. Other devices may pick HEIC files directly.
export function imageAccept(environment = globalThis.navigator) {
  const apple = /iPad|iPhone|iPod/.test(environment?.userAgent || "") || (environment?.platform === "MacIntel" && environment?.maxTouchPoints > 1);
  return apple ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";
}

const extension = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
export const renamed = (name, type) => (String(name || "photo").replace(/\.[a-z0-9]+$/i, "") || "photo") + extension[type];
export const jpegName = name => renamed(name, "image/jpeg");

const decodeHeic = async blob => (await import("heic-to/csp")).heicTo({ blob, type: "bitmap" });
const decodeImage = blob => createImageBitmap(blob);

/**
 * Returns a file the API accepts, or the original when it already is one.
 * Throws "unreadable" when the browser can't decode it and "too_large" when it
 * can't be brought under maxBytes.
 */
export async function prepareImage(file, {
  types = UPLOAD_IMAGE_TYPES, maxBytes = MAX_UPLOAD_BYTES, maxEdge, keepTransparency = false, decode,
} = {}) {
  if (!needsPreparation(file, { types, maxBytes })) return file;
  let bitmap;
  try { bitmap = await (decode || (isPhonePhoto(file) ? decodeHeic : decodeImage))(file); }
  catch { throw new Error("unreadable"); }
  // Logos keep transparency as WebP where the browser can write it, otherwise PNG.
  const formats = keepTransparency ? ["image/webp", "image/png"].filter(type => types.includes(type)) : ["image/jpeg"];
  try {
    const size = fitSize(bitmap.width, bitmap.height, maxEdge);
    for (const scale of [1, 0.75, 0.5]) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(size.width * scale));
      canvas.height = Math.max(1, Math.round(size.height * scale));
      const context = canvas.getContext("2d");
      for (const type of formats) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        // JPEG has no transparency: paint white rather than letting it turn black.
        if (type === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        for (const quality of type === "image/png" ? [undefined] : [0.9, 0.8, 0.7]) {
          const blob = await new Promise(resolve => canvas.toBlob(resolve, type, quality));
          // Some browsers write PNG when asked for WebP; only accept what was asked for.
          if (blob?.type === type && blob.size <= maxBytes) return new File([blob], renamed(file.name, type), { type, lastModified: file.lastModified });
        }
      }
    }
    throw new Error("too_large");
  } finally {
    bitmap.close?.();
  }
}

export const convertPhonePhoto = (file, options) => prepareImage(file, options);

export function imageProblem(error, limit = "8 MiB") {
  return error?.message === "unreadable"
    ? "This file couldn't be read as an image. Choose a JPEG, PNG, WebP or HEIC photo."
    : `This image couldn't be made smaller than ${limit}. Choose a smaller photo.`;
}
