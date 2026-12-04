import sharp from "sharp";
import { ContentError } from "../content/schema.js";

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_INPUT_PIXELS = 24_000_000;
const formats = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };
export const SUPPORTED_IMAGE_MIME_TYPES = Object.freeze(Object.keys(formats));

const imageOptions = {
  limitInputPixels: MAX_INPUT_PIXELS,
  // Smartphone JPEGs can contain recoverable EXIF/ICC warnings. Treating a
  // warning as a fatal decode error rejected otherwise valid photographs in
  // staging. Sharp still rejects corrupt/truncated input at the error level,
  // while the byte, pixel and single-frame bounds remain authoritative.
  failOn: "error",
  animated: false,
};

async function validatedImage(bytes, contentType) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_UPLOAD_BYTES)
    throw new ContentError(413, "validation_error", "Choose an image up to 8 MiB.");
  const type = String(contentType || "").split(";", 1)[0].trim().toLowerCase();
  if (!formats[type])
    throw new ContentError(400, "validation_error", "Choose a JPEG, PNG or WebP image.");
  let metadata;
  try {
    metadata = await sharp(bytes, imageOptions).metadata();
  } catch (error) {
    if (/pixel limit/i.test(String(error?.message || "")))
      throw new ContentError(413, "validation_error", "This image exceeds the 24 megapixel processing limit.");
    throw new ContentError(400, "validation_error", "This image could not be decoded. Check that the file is a complete JPEG, PNG or WebP image.");
  }
  if (metadata.format !== formats[type])
    throw new ContentError(400, "validation_error", "The file contents do not match the selected image type.");
  if ((metadata.pages || 1) !== 1)
    throw new ContentError(400, "validation_error", "Animated and multi-page images are not supported. Choose a single still image.");
}

export async function prepareImage(bytes, contentType) {
  try {
    await validatedImage(bytes, contentType);
    const outputs = [];
    for (const width of [640, 1280, 1920]) {
      const { data, info } = await sharp(bytes, imageOptions).rotate().toColourspace("srgb").resize({ width, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      outputs.push({ bytes: data, width: info.width, height: info.height, variant: width });
    }
    return outputs;
  } catch (error) {
    if (error instanceof ContentError) throw error;
    throw new ContentError(400, "validation_error", "This image could not be processed. Check the file and try again.");
  }
}

export async function prepareImagePreview(bytes, contentType) {
  try {
    await validatedImage(bytes, contentType);
    return await sharp(bytes, imageOptions)
      .rotate()
      .toColourspace("srgb")
      .resize({ width: 480, height: 360, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 76 })
      .toBuffer();
  } catch (error) {
    if (error instanceof ContentError) throw error;
    throw new ContentError(400, "validation_error", "This image could not be processed. Check the file and try again.");
  }
}
