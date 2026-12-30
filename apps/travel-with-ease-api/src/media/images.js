import sharp from "./sharp.js";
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

// A Drive HEIC/HEIF photo is converted to JPEG in the CMS. The server cannot
// decode HEVC, but it can read the container, so it checks that the bytes are a
// still HEIF photo and returns its size for comparison with the converted copy.
export async function inspectHeifSource(bytes) {
  let metadata;
  try {
    metadata = await sharp(bytes, { failOn: "error" }).metadata();
  } catch {
    metadata = null;
  }
  if (metadata?.format !== "heif" || !(metadata.width > 0) || !(metadata.height > 0))
    throw new ContentError(400, "validation_error", "This Drive file is not a readable HEIC or HEIF photo.");
  return { width: metadata.width, height: metadata.height };
}

// The converted copy may be scaled down and may have its rotation applied,
// so only the shape is compared: within 2 px of the source proportions, in
// either orientation.
export function matchesSourceShape(source, converted) {
  const close = (width, height) =>
    Math.abs(Math.round((height * converted.width) / width) - converted.height) <= 2;
  return close(source.width, source.height) || close(source.height, source.width);
}

export async function imageSize(bytes) {
  try {
    const { width, height } = await sharp(bytes, imageOptions).metadata();
    return { width, height };
  } catch {
    throw new ContentError(400, "validation_error", "This image could not be decoded. Check that the file is a complete JPEG, PNG or WebP image.");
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

const colourDistance = (data, offset, colour) =>
  Math.max(
    Math.abs(data[offset] - colour.r),
    Math.abs(data[offset + 1] - colour.g),
    Math.abs(data[offset + 2] - colour.b),
  );

// Logo cleanup is deliberately conservative: only a near-uniform background
// connected to the outside edge is removed. Matching pixels enclosed inside
// the mark are left intact, so intentional white counters and details survive.
export async function prepareLogoBackground(bytes, contentType) {
  try {
    await validatedImage(bytes, contentType);
    const { data, info } = await sharp(bytes, imageOptions)
      .rotate()
      .toColourspace("srgb")
      .resize({ width: 1920, height: 1920, fit: "inside", withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const pixels = width * height;
    for (let index = 3; index < data.length; index += channels) {
      if (data[index] < 250) return { changed: false, reason: "already_transparent" };
    }

    const corners = [
      0,
      (width - 1) * channels,
      (height - 1) * width * channels,
      (pixels - 1) * channels,
    ];
    const background = corners.reduce(
      (value, offset) => ({
        r: value.r + data[offset] / corners.length,
        g: value.g + data[offset + 1] / corners.length,
        b: value.b + data[offset + 2] / corners.length,
      }),
      { r: 0, g: 0, b: 0 },
    );
    let borderSamples = 0;
    let matchingBorder = 0;
    const sample = (x, y) => {
      borderSamples += 1;
      if (colourDistance(data, (y * width + x) * channels, background) <= 16)
        matchingBorder += 1;
    };
    for (let x = 0; x < width; x += 1) {
      sample(x, 0);
      if (height > 1) sample(x, height - 1);
    }
    for (let y = 1; y < height - 1; y += 1) {
      sample(0, y);
      if (width > 1) sample(width - 1, y);
    }
    if (matchingBorder / borderSamples < 0.96)
      return { changed: false, reason: "background_not_uniform" };

    const visited = new Uint8Array(pixels);
    const queue = new Int32Array(pixels);
    let head = 0;
    let tail = 0;
    const enqueue = (index) => {
      if (visited[index]) return;
      const offset = index * channels;
      if (colourDistance(data, offset, background) > 38) return;
      visited[index] = 1;
      queue[tail++] = index;
    };
    for (let x = 0; x < width; x += 1) {
      enqueue(x);
      enqueue((height - 1) * width + x);
    }
    for (let y = 1; y < height - 1; y += 1) {
      enqueue(y * width);
      enqueue(y * width + width - 1);
    }
    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = Math.floor(index / width);
      const offset = index * channels;
      const distance = colourDistance(data, offset, background);
      data[offset + 3] = distance <= 16
        ? 0
        : Math.round(((distance - 16) / 22) * 255);
      if (x > 0) enqueue(index - 1);
      if (x + 1 < width) enqueue(index + 1);
      if (y > 0) enqueue(index - width);
      if (y + 1 < height) enqueue(index + width);
    }
    if (tail / pixels < 0.01)
      return { changed: false, reason: "background_not_uniform" };
    const output = await sharp(data, { raw: info })
      .webp({ lossless: true, effort: 4 })
      .toBuffer();
    return { changed: true, reason: "uniform_background_removed", bytes: output };
  } catch (error) {
    if (error instanceof ContentError) throw error;
    throw new ContentError(400, "validation_error", "This logo could not be processed. Check the file and try again.");
  }
}

/** Crop a stored asset at its highest retained resolution, preserving alpha. */
export async function editBrandImage(bytes, { left, top, right, bottom, width, rotation = 0, removeBackground = false }) {
  const info = await sharp(bytes, imageOptions).metadata();
  const x = Math.floor(info.width * left / 100), y = Math.floor(info.height * top / 100);
  const w = Math.max(1, Math.floor(info.width * (100 - right) / 100) - x);
  const h = Math.max(1, Math.floor(info.height * (100 - bottom) / 100) - y);
  let result = await sharp(bytes, imageOptions).extract({ left: x, top: y, width: w, height: h }).rotate(rotation).resize({ width: width || undefined, withoutEnlargement: true }).webp({ lossless: true }).toBuffer();
  if (removeBackground) {
    const prepared = await prepareLogoBackground(result, "image/webp");
    if (prepared.changed) result = prepared.bytes;
  }
  return result;
}
