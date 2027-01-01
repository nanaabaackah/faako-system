import crypto from "node:crypto";
import sharp from "sharp";
import { PortfolioError } from "./portfolioStore.js";

export const IMAGE_MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const IMAGE_STORAGE_LIMIT_BYTES = 200 * 1024 * 1024;
export const UPLOAD_PREFIX = "/imgs/uploads/";
const MAX_EDGE = 2400;
const THUMBNAIL_EDGE = 320;
// Larger than any camera photo, small enough to refuse decompression bombs.
const MAX_INPUT_PIXELS = 80_000_000;

const startsWith = (bytes, signature) => bytes.length >= signature.length && signature.every((byte, index) => bytes[index] === byte);

/** JPEG, PNG or WebP, judged by the file's first bytes rather than its name. */
export const sniffImageType = (bytes) => {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
};

/**
 * Re-saves an upload as WebP, turned the right way up and at most 2400 px on its longest
 * side, with a 320 px thumbnail. Re-saving drops every photo detail, such as GPS location,
 * camera and date taken: nothing but the pixels is kept.
 */
export const prepareImage = async (bytes) => {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new PortfolioError(400, "Choose an image to upload.");
  if (bytes.length > IMAGE_MAX_UPLOAD_BYTES) throw new PortfolioError(413, "The image is larger than 15 MB.");
  if (!sniffImageType(bytes)) throw new PortfolioError(415, "Upload a JPEG, PNG or WebP image.");
  const source = () => sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).rotate();
  try {
    const { data, info } = await source()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    const thumbnail = await source()
      .resize({ width: THUMBNAIL_EDGE, height: THUMBNAIL_EDGE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 70 })
      .toBuffer();
    return { bytes: data, thumbnail, width: info.width, height: info.height };
  } catch {
    throw new PortfolioError(415, "That image could not be read. Try saving it again as a JPEG or PNG.");
  }
};

/** A readable, address-safe name: "Team photo (1).JPG" becomes "team-photo-1". */
export const imageSlug = (fileName) => String(fileName || "")
  .replace(/\.[a-z0-9]{1,5}$/i, "")
  .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  .slice(0, 50).replace(/-+$/g, "") || "image";

/** Every uploaded image a piece of content uses. */
export const uploadedImagePaths = (content) => {
  const paths = new Set();
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
    else if (typeof value === "string" && value.startsWith(UPLOAD_PREFIX)) paths.add(value);
  };
  walk(content);
  return [...paths].sort();
};

const countUses = (content, path) => {
  let count = 0;
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
    else if (value === path) count += 1;
  };
  walk(content);
  return count;
};

const DETAILS = { id: true, path: true, fileName: true, width: true, height: true, size: true, checksum: true, uploadedById: true, createdAt: true };

export const createPortfolioImages = ({ prisma }) => {
  const storageUsed = async (organizationId) => (await prisma.portfolioImage.aggregate({ where: { organizationId }, _sum: { size: true } }))._sum.size ?? 0;
  const publishedPaths = async (organizationId) => {
    const rows = await prisma.portfolioPublication.findMany({ where: { organizationId }, select: { images: true } });
    return new Set(rows.flatMap((row) => (Array.isArray(row.images) ? row.images.map((image) => image.path) : [])));
  };
  const draftContent = async (organizationId) => (await prisma.portfolioContent.findUnique({ where: { organizationId }, select: { draft: true } }))?.draft ?? null;

  return {
    /** Uploaded images, newest first, with how often the draft uses each and the storage used. */
    list: async (organizationId) => {
      const [rows, draft, published, used] = await Promise.all([
        prisma.portfolioImage.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" }, select: DETAILS }),
        draftContent(organizationId),
        publishedPaths(organizationId),
        storageUsed(organizationId),
      ]);
      const ids = [...new Set(rows.map((row) => row.uploadedById).filter(Boolean))];
      const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids }, organizationId }, select: { id: true, fullName: true } }) : [];
      const names = new Map(users.map((user) => [user.id, user.fullName]));
      return {
        images: rows.map(({ uploadedById, createdAt, ...row }) => ({
          ...row, uploadedAt: createdAt, uploadedBy: names.get(uploadedById) ?? null,
          uses: draft ? countUses(draft, row.path) : 0, published: published.has(row.path),
        })),
        storage: { used, limit: IMAGE_STORAGE_LIMIT_BYTES },
      };
    },

    /** Stores an upload. The same picture uploaded twice is kept once. */
    save: async ({ organizationId, userId }, bytes, fileName) => {
      const prepared = await prepareImage(bytes);
      const checksum = crypto.createHash("sha256").update(prepared.bytes).digest("hex");
      const existing = await prisma.portfolioImage.findFirst({ where: { organizationId, checksum }, select: DETAILS });
      if (existing) return { image: existing, created: false };
      const used = await storageUsed(organizationId);
      if (used + prepared.bytes.length > IMAGE_STORAGE_LIMIT_BYTES) {
        throw new PortfolioError(413, `Image storage is full (${Math.round(used / (1024 * 1024))} MB of 200 MB used). Delete images you no longer need, then try again.`);
      }
      const path = `${UPLOAD_PREFIX}${imageSlug(fileName)}-${checksum.slice(0, 10)}.webp`;
      const image = await prisma.portfolioImage.create({
        data: {
          organizationId, path, fileName: String(fileName || "image").replace(/[^\w .()-]+/g, "").trim().slice(0, 120) || "image",
          width: prepared.width, height: prepared.height, size: prepared.bytes.length,
          bytes: prepared.bytes, thumbnail: prepared.thumbnail, checksum, uploadedById: userId ?? null,
        },
        select: DETAILS,
      }).catch(async (error) => {
        // The same picture uploaded twice at once: keep the first.
        if (error?.code !== "P2002") throw error;
        return null;
      });
      if (!image) return { image: await prisma.portfolioImage.findFirst({ where: { organizationId, path }, select: DETAILS }), created: false };
      return { image, created: true };
    },

    read: async (organizationId, id, variant = "full") => {
      const row = await prisma.portfolioImage.findFirst({ where: { id, organizationId }, select: { bytes: true, thumbnail: true } });
      if (!row) throw new PortfolioError(404, "That image was not found.");
      return Buffer.from(variant === "thumbnail" ? row.thumbnail : row.bytes);
    },

    /** Deletes an image nothing uses: not the draft, and no publication that could be put back. */
    remove: async (organizationId, id) => {
      const row = await prisma.portfolioImage.findFirst({ where: { id, organizationId }, select: DETAILS });
      if (!row) throw new PortfolioError(404, "That image was not found.");
      const draft = await draftContent(organizationId);
      if (draft && countUses(draft, row.path)) throw new PortfolioError(409, "The draft uses this image. Choose another image there first.");
      if ((await publishedPaths(organizationId)).has(row.path)) throw new PortfolioError(409, "A publication uses this image, so it is kept for putting that publication back.");
      await prisma.portfolioImage.delete({ where: { id: row.id } });
      return row;
    },

    /** The uploaded images content uses, as saved with a publication. Fails if any is missing. */
    forContent: async (organizationId, content) => {
      const paths = uploadedImagePaths(content);
      if (!paths.length) return [];
      const rows = await prisma.portfolioImage.findMany({ where: { organizationId, path: { in: paths } }, select: { path: true, checksum: true } });
      const found = new Map(rows.map((row) => [row.path, row.checksum]));
      const missing = paths.filter((path) => !found.has(path));
      if (missing.length) throw new PortfolioError(422, `The draft uses an uploaded image that no longer exists (${missing.join(", ")}). Choose another image.`);
      return paths.map((path) => ({ path, checksum: found.get(path) }));
    },

    /** For the build: an image the snapshot lists, exactly as it was when published. */
    readForBuild: async (organizationId, listed, path) => {
      const entry = (Array.isArray(listed) ? listed : []).find((image) => image.path === path);
      if (!entry) throw new PortfolioError(404, "That snapshot does not use this image.");
      const row = await prisma.portfolioImage.findFirst({ where: { organizationId, path }, select: { bytes: true, checksum: true } });
      if (!row || row.checksum !== entry.checksum) throw new PortfolioError(404, "That image is no longer stored.");
      return Buffer.from(row.bytes);
    },
  };
};
