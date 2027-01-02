import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import sharp from "sharp";
import { IMAGE_MAX_UPLOAD_BYTES, IMAGE_STORAGE_LIMIT_BYTES, createPortfolioImages, imageSlug, prepareImage, sniffImageType, uploadedImagePaths } from "./portfolioImages.js";
import { createPortfolioPublishing, resolvePublishingConfig } from "./portfolioPublishing.js";
import { registerPortfolioRoutes } from "./portfolio.routes.js";
import { minimal } from "./portfolioTestContent.js";

const photo = ({ width = 40, height = 20, format = "jpeg", exif } = {}) => {
  let image = sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } });
  // A phone's rotation tag, then its location, camera and owner details.
  if (exif) image = image.withMetadata({ orientation: 6 }).withExif(exif);
  return image[format]().toBuffer();
};

// Location, camera and owner details, as a phone would write them.
const phoneExif = {
  IFD0: { Make: "PhoneMaker", Model: "Phone 15", Artist: "Nana", Copyright: "Nana" },
  IFD3: { GPSLatitudeRef: "N", GPSLatitude: "5/1 36/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "0/1 11/1 0/1" },
};

test("uploads are re-saved as WebP with no photo details, the right way up and at most 2400 px", async () => {
  const input = await photo({ exif: phoneExif });
  const inputMeta = await sharp(input).metadata();
  assert.equal(inputMeta.orientation, 6);
  assert.equal(input.includes(Buffer.from("PhoneMaker")), true);
  const prepared = await prepareImage(input);
  const meta = await sharp(prepared.bytes).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.exif, undefined);
  assert.equal(meta.xmp, undefined);
  assert.equal(meta.iptc, undefined);
  assert.equal(prepared.bytes.includes(Buffer.from("PhoneMaker")), false);
  // Orientation 6 means "turn a quarter right": the 40 x 20 photo is stored as 20 x 40.
  assert.deepEqual([prepared.width, prepared.height], [20, 40]);
  assert.equal((await sharp(prepared.thumbnail).metadata()).format, "webp");

  const wide = await prepareImage(await photo({ width: 5000, height: 100, format: "png" }));
  assert.deepEqual([wide.width, wide.height], [2400, 48]);
  assert.equal((await sharp(wide.thumbnail).metadata()).width, 320);
  const small = await prepareImage(await photo({ width: 30, height: 30, format: "webp" }));
  assert.deepEqual([small.width, small.height], [30, 30]);
});

test("only real JPEG, PNG and WebP images up to 15 MB are accepted", async () => {
  assert.equal(sniffImageType(await photo()), "jpeg");
  assert.equal(sniffImageType(await photo({ format: "png" })), "png");
  assert.equal(sniffImageType(await photo({ format: "webp" })), "webp");
  await assert.rejects(prepareImage(Buffer.alloc(0)), { status: 400 });
  await assert.rejects(prepareImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")), { status: 415 });
  await assert.rejects(prepareImage(Buffer.from("GIF89a....")), { status: 415 });
  await assert.rejects(prepareImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from("not really a photo")])), { status: 415, message: /could not be read/ });
  await assert.rejects(prepareImage(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(IMAGE_MAX_UPLOAD_BYTES)])), { status: 413 });
});

test("image addresses are readable and safe", () => {
  assert.equal(imageSlug("Team photo (1).JPG"), "team-photo-1");
  assert.equal(imageSlug("Café — Accra.png"), "cafe-accra");
  assert.equal(imageSlug("../../etc/passwd"), "etc-passwd");
  assert.equal(imageSlug(".png"), "image");
  assert.equal(imageSlug("a".repeat(80)).length, 50);
  assert.deepEqual(uploadedImagePaths({ a: "/imgs/uploads/x-1.webp", b: ["/imgs/site.png", { c: "/imgs/uploads/x-1.webp" }, "/imgs/uploads/y-2.webp"] }), ["/imgs/uploads/x-1.webp", "/imgs/uploads/y-2.webp"]);
});

// A stand-in database for organisations 7 (the portfolio) and 9.
const fakeDatabase = ({ draft = minimal() } = {}) => {
  const db = { images: [], publications: [], draft, nextId: 1 };
  const pick = (row, select) => (select ? Object.fromEntries(Object.keys(select).filter((key) => key in row).map((key) => [key, row[key]])) : row);
  const matches = (row, where) => Object.entries(where).every(([key, value]) => (value && typeof value === "object" && "in" in value ? value.in.includes(row[key]) : row[key] === value));
  const prisma = {
    organization: { findFirst: async ({ where }) => (where.slug === "bynana-portfolio" ? { id: 7 } : null) },
    portfolioContent: { findUnique: async ({ where }) => (where.organizationId === 7 && db.draft ? { draft: db.draft, revision: 4 } : null) },
    portfolioDocument: { findUnique: async () => null },
    portfolioRevision: { findFirst: async () => ({ content: minimal() }) },
    portfolioImage: {
      aggregate: async ({ where }) => ({ _sum: { size: db.images.filter((row) => matches(row, where)).reduce((sum, row) => sum + row.size, 0) || null } }),
      findFirst: async ({ where, select }) => { const row = db.images.find((item) => matches(item, where)); return row ? pick(row, select) : null; },
      findMany: async ({ where, select }) => db.images.filter((row) => matches(row, where)).reverse().map((row) => pick(row, select)),
      create: async ({ data, select }) => {
        if (db.images.some((row) => row.organizationId === data.organizationId && row.path === data.path)) throw Object.assign(new Error("unique"), { code: "P2002" });
        const row = { id: db.nextId++, createdAt: new Date("2027-01-02T10:00:00Z"), ...data };
        db.images.push(row);
        return pick(row, select);
      },
      delete: async ({ where }) => { db.images = db.images.filter((row) => row.id !== where.id); },
    },
    portfolioPublication: {
      create: async ({ data }) => { const row = { id: db.publications.length + 1, createdAt: new Date(), ...data }; db.publications.push(row); return row; },
      update: async ({ where, data }) => Object.assign(db.publications.find((row) => row.id === where.id), data),
      findFirst: async ({ where }) => [...db.publications].reverse().find((row) => row.organizationId === where.organizationId && (!where.id || row.id === where.id) && (!where.target || row.target === where.target)) ?? null,
      findMany: async ({ where }) => db.publications.filter((row) => row.organizationId === where.organizationId),
    },
    user: { findMany: async () => [{ id: 3, fullName: "Ama Owusu" }] },
  };
  return { db, prisma };
};
const ama = { organizationId: 7, userId: 3 };

test("an upload is stored once, in its own organisation, within the storage limit", async () => {
  const { db, prisma } = fakeDatabase();
  const images = createPortfolioImages({ prisma });
  const bytes = await photo({ exif: phoneExif });
  const first = await images.save(ama, bytes, "Team photo.JPG");
  assert.equal(first.created, true);
  assert.match(first.image.path, /^\/imgs\/uploads\/team-photo-[0-9a-f]{10}\.webp$/);
  assert.equal(first.image.path.slice(-15, -5), first.image.checksum.slice(0, 10));
  assert.equal((await images.save(ama, bytes, "copy.jpg")).created, false);
  assert.equal(db.images.length, 1);

  // Another organisation never sees or reuses organisation 7's images.
  assert.equal((await images.list(9)).images.length, 0);
  await assert.rejects(images.read(9, first.image.id), { status: 404 });
  assert.equal((await images.save({ organizationId: 9, userId: 5 }, bytes, "theirs.jpg")).created, true);

  const listed = await images.list(7);
  assert.deepEqual(listed.storage, { used: first.image.size, limit: IMAGE_STORAGE_LIMIT_BYTES });
  assert.deepEqual([listed.images[0].uses, listed.images[0].published, listed.images[0].uploadedBy], [0, false, "Ama Owusu"]);
  assert.equal("bytes" in listed.images[0], false);
  assert.equal((await sharp(await images.read(7, first.image.id, "thumbnail")).metadata()).format, "webp");

  db.images[0].size = IMAGE_STORAGE_LIMIT_BYTES - 10;
  await assert.rejects(images.save(ama, await photo({ width: 50 }), "more.jpg"), { status: 413, message: /storage is full/ });
});

test("an image in use is kept: by the draft, or by any publication that could be put back", async () => {
  const { db, prisma } = fakeDatabase();
  const images = createPortfolioImages({ prisma });
  const { image } = await images.save(ama, await photo(), "portrait.jpg");
  db.draft.home.portraitImage = image.path;
  assert.equal((await images.list(7)).images[0].uses, 1);
  await assert.rejects(images.remove(7, image.id), { status: 409, message: /draft uses this image/ });
  db.draft = minimal();
  db.publications.push({ organizationId: 7, images: [{ path: image.path, checksum: image.checksum }] });
  await assert.rejects(images.remove(7, image.id), { status: 409, message: /publication uses this image/ });
  db.publications = [];
  await assert.rejects(images.remove(9, image.id), { status: 404 });
  assert.equal((await images.remove(7, image.id)).path, image.path);
  assert.equal(db.images.length, 0);
});

test("publishing records the uploaded images; the build gets exactly those, unchanged", async () => {
  const { db, prisma } = fakeDatabase();
  const images = createPortfolioImages({ prisma });
  const config = resolvePublishingConfig({ PORTFOLIO_DEPLOY_HOOK_LIVE: "https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/abc", PORTFOLIO_BUILD_TOKEN: "build-secret" });
  const publishing = createPortfolioPublishing({ prisma, config, fetchImpl: async () => ({ ok: true }), portfolioImages: images });
  const { image } = await images.save(ama, await photo(), "portrait.jpg");
  const other = (await images.save(ama, await photo({ width: 60 }), "unpublished.jpg")).image;

  db.draft.home.portraitImage = "/imgs/uploads/gone-0123456789.webp";
  await assert.rejects(publishing.publish(ama, "live", 4), { status: 422, message: /no longer exists/ });
  assert.equal(db.publications.length, 0);

  db.draft.home.portraitImage = image.path;
  await publishing.publish(ama, "live", 4);
  assert.deepEqual(db.publications[0].images, [{ path: image.path, checksum: image.checksum }]);
  const served = await publishing.imageForBuild("live", "build-secret", image.path);
  assert.deepEqual(served, db.images.find((row) => row.id === image.id).bytes);
  await assert.rejects(publishing.imageForBuild("live", "build-secret", other.path), { status: 404 });
  await assert.rejects(publishing.imageForBuild("live", "wrong", image.path), { status: 401 });

  await publishing.republish(ama, 1);
  assert.deepEqual(db.publications[1].images, db.publications[0].images);
});

test("image routes upload, list, show, delete with an audit, and the build route needs the secret", async (t) => {
  const { prisma } = fakeDatabase();
  const images = createPortfolioImages({ prisma });
  const config = resolvePublishingConfig({ PORTFOLIO_DEPLOY_HOOK_LIVE: "https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/abc", PORTFOLIO_BUILD_TOKEN: "build-secret" });
  const publishing = createPortfolioPublishing({ prisma, config, fetchImpl: async () => ({ ok: true }), portfolioImages: images });
  const audits = [];
  const app = express();
  app.use(express.json());
  const signedIn = (req, _res, next) => { req.user = ama; next(); };
  registerPortfolioRoutes(app, { authMiddleware: signedIn, requireAdmin: (_req, _res, next) => next(), portfolioImages: images, portfolioPublishing: publishing, auditAdminChange: async (_req, entry) => audits.push(entry) });
  const server = await new Promise((resolve) => { const listening = app.listen(0, "127.0.0.1", () => resolve(listening)); });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const upload = (body, type = "image/jpeg") => fetch(`${base}/portfolio/images`, { method: "POST", headers: { "Content-Type": type, "X-File-Name": "Team photo.jpg" }, body });

  const bytes = await photo({ exif: phoneExif });
  const created = await upload(bytes);
  assert.equal(created.status, 201);
  const { image } = await created.json();
  assert.equal(audits[0].action, "PORTFOLIO_IMAGE_UPLOADED");
  assert.equal((await upload(bytes)).status, 200);
  assert.equal(audits.length, 1);
  assert.equal((await upload(Buffer.from("<svg/>"), "image/svg+xml")).status, 415);
  assert.equal((await upload(Buffer.from("plain"), "text/plain")).status, 415);

  const list = await (await fetch(`${base}/portfolio/images`)).json();
  assert.equal(list.images[0].path, image.path);
  const thumbnail = await fetch(`${base}/portfolio/images/${image.id}/file?size=thumbnail`);
  assert.equal(thumbnail.headers.get("content-type"), "image/webp");
  assert.equal(thumbnail.headers.get("x-content-type-options"), "nosniff");
  assert.equal((await sharp(Buffer.from(await thumbnail.arrayBuffer())).metadata()).exif, undefined);
  assert.equal((await fetch(`${base}/portfolio/images/abc/file`)).status, 400);

  assert.equal((await fetch(`${base}/public/portfolio/snapshot/image?target=live&path=${encodeURIComponent(image.path)}`)).status, 401);

  const removed = await fetch(`${base}/portfolio/images/${image.id}`, { method: "DELETE" });
  assert.equal(removed.status, 200);
  assert.equal(audits[1].action, "PORTFOLIO_IMAGE_DELETED");
  assert.equal((await fetch(`${base}/portfolio/images/${image.id}/file`)).status, 404);
});
