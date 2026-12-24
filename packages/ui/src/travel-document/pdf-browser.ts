// Browser side of the generated travel pack: same-origin fonts, photos already
// authorised for this traveller, and the file download.
import { createTravelPackPdf, travelPackFileName } from "./pdf.ts";
import type { PdfImage, TravelPackPdfInput } from "./pdf.ts";
import type { TravelPhoto } from "./types";

// Explicit URLs so the bundler emits each font; only the ones used are fetched.
const fontUrls: Record<string, string> = {
  "poiret-one-400.ttf": new URL("./fonts/pdf/poiret-one-400.ttf", import.meta.url).href,
  "quicksand-500.ttf": new URL("./fonts/pdf/quicksand-500.ttf", import.meta.url).href,
  "quicksand-700.ttf": new URL("./fonts/pdf/quicksand-700.ttf", import.meta.url).href,
  "inter-500.ttf": new URL("./fonts/pdf/inter-500.ttf", import.meta.url).href,
  "inter-700.ttf": new URL("./fonts/pdf/inter-700.ttf", import.meta.url).href,
  "outfit-500.ttf": new URL("./fonts/pdf/outfit-500.ttf", import.meta.url).href,
  "outfit-700.ttf": new URL("./fonts/pdf/outfit-700.ttf", import.meta.url).href,
  "cormorant-garamond-600.ttf": new URL("./fonts/pdf/cormorant-garamond-600.ttf", import.meta.url).href,
  "lato-400.ttf": new URL("./fonts/pdf/lato-400.ttf", import.meta.url).href,
  "lato-700.ttf": new URL("./fonts/pdf/lato-700.ttf", import.meta.url).href,
  "cedarville-cursive-400.ttf": new URL("./fonts/pdf/cedarville-cursive-400.ttf", import.meta.url).href,
  "meow-script-400.ttf": new URL("./fonts/pdf/meow-script-400.ttf", import.meta.url).href,
  "noto-sans-500.ttf": new URL("./fonts/pdf/noto-sans-500.ttf", import.meta.url).href,
};

async function loadFont(file: string) {
  const response = await fetch(fontUrls[file]);
  if (!response.ok) throw new Error("A document font could not be loaded.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

// Crop to the frame like object-fit: cover, and size for A4 print.
async function cropPhoto(blob: Blob, ratio: number, maximum: number): Promise<PdfImage> {
  const source = await createImageBitmap(blob);
  try {
    const cropWidth = Math.min(source.width, source.height * ratio), cropHeight = cropWidth / ratio;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(Math.min(maximum, cropWidth)));
    canvas.height = Math.max(1, Math.round(canvas.width / ratio));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Photos cannot be prepared in this browser.");
    context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, (source.width - cropWidth) / 2, (source.height - cropHeight) / 2, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL("image/jpeg", .82), width: canvas.width, height: canvas.height };
  } finally { source.close(); }
}

// The header logo is decoration: a pack without it is still complete.
async function loadLogo(url: string | undefined): Promise<PdfImage | null> {
  if (!url) return null;
  try {
    const image = new Image();
    image.crossOrigin = "anonymous"; image.src = url;
    await image.decode();
    const width = image.naturalWidth || 480, height = image.naturalHeight || 160, scale = Math.min(1, 600 / width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height };
  } catch { return null; }
}

type DownloadInput = Omit<TravelPackPdfInput, "loadFont" | "loadImage" | "logo"> & { logoUrl?: string; fetchPhoto: (photo: TravelPhoto) => Promise<Blob>; isCurrent?: () => boolean };

export async function downloadTravelPackPdf({ logoUrl, fetchPhoto, isCurrent = () => true, ...input }: DownloadInput) {
  const result = await createTravelPackPdf({ ...input, logo: await loadLogo(logoUrl), loadFont, loadImage: async (photo, ratio, width) => cropPhoto(await fetchPhoto(photo), ratio, width) });
  if (!isCurrent()) return result;
  const url = URL.createObjectURL(result.blob), anchor = document.createElement("a");
  anchor.href = url; anchor.download = travelPackFileName(input.document.trip.title); anchor.rel = "noopener";
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return result;
}
