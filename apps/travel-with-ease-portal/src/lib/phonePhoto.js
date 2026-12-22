// Phone photos (HEIC/HEIF) are converted to JPEG in the browser before upload,
// because the API's image library cannot decode them. The decoder (heic-to,
// LGPL-3.0, CSP build) loads only when such a file is chosen and decodes in
// its own blob worker, which the CMS policy allows through worker-src.
import { fitSize, MAX_UPLOAD_BYTES } from "./phonePhotoLimits.js";

export { fitSize, MAX_UPLOAD_BYTES };

const heicTypes = /^image\/hei[cf](-sequence)?$/i;

export const isPhonePhoto = file => heicTypes.test(file?.type || "") || /\.hei[cf]$/i.test(file?.name || "");

// iPhone and iPad browsers already hand over a JPEG when HEIC isn't accepted,
// so they keep the original list. Other devices may pick HEIC files directly.
export function imageAccept(environment = globalThis.navigator) {
  const apple = /iPad|iPhone|iPod/.test(environment?.userAgent || "") || (environment?.platform === "MacIntel" && environment?.maxTouchPoints > 1);
  return apple ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";
}

export const jpegName = name => (String(name || "photo").replace(/\.hei[cf]$/i, "") || "photo") + ".jpg";

export async function convertPhonePhoto(file, { decode } = {}) {
  const toBitmap = decode || (async blob => (await import("heic-to/csp")).heicTo({ blob, type: "bitmap" }));
  const bitmap = await toBitmap(file);
  try {
    const size = fitSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.getContext("2d").drawImage(bitmap, 0, 0, size.width, size.height);
    for (const quality of [0.9, 0.8, 0.7]) {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= MAX_UPLOAD_BYTES) return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
    }
    throw new Error("too_large");
  } finally {
    bitmap.close?.();
  }
}
