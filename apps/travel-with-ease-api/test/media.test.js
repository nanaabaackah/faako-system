import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import sharp from "sharp";
import { prepareImage, prepareImagePreview, prepareLogoBackground, cropStoredLogo, MAX_INPUT_PIXELS, MAX_UPLOAD_BYTES } from "../src/media/images.js";
import { MediaService } from "../src/media/service.js";
import { readR2Config } from "../src/media/r2.js";
import { createApp, createLimiter } from "../src/app.js";
import { createStaffAuth } from "../src/auth/routes.js";
import { importDriveBatch } from "../src/media/routes.js";
import { ContentError } from "../src/content/schema.js";

const fixture = () => sharp({ create: { width: 32, height: 24, channels: 3, background: "#010c33" } }).png().toBuffer();

test("media decodes and re-encodes bounded images without enlargement or original metadata", async () => {
  const bytes = await fixture();
  const outputs = await prepareImage(bytes, "image/png");
  assert.deepEqual(outputs.map((item) => item.variant), [640, 1280, 1920]);
  for (const output of outputs) {
    const metadata = await sharp(output.bytes).metadata();
    assert.equal(metadata.format, "webp");
    assert.equal(metadata.width, 32);
    assert.equal(metadata.height, 24);
    assert.equal(metadata.exif, undefined);
  }
  for (const [input, type] of [[bytes, "image/jpeg"], [bytes, "image/svg+xml"], [Buffer.from("not an image"), "image/png"]]) {
    await assert.rejects(prepareImage(input, type), { status: 400 });
  }
  await assert.rejects(prepareImage(Buffer.alloc(MAX_UPLOAD_BYTES + 1), "image/png"), { status: 413 });
});

test("transparent mockups retain alpha without enlarging low-resolution images",async()=>{
  const bytes=await sharp({create:{width:32,height:24,channels:4,background:{r:1,g:12,b:51,alpha:.4}}}).png().withMetadata().toBuffer();
  for(const output of await prepareImage(bytes,'image/png')){
    const meta=await sharp(output.bytes).metadata();
    assert.equal(meta.hasAlpha,true);assert.equal(meta.width,32);
    assert.equal(meta.exif,undefined);
  }
});

test("logo cleanup removes only a uniform edge-connected background", async () => {
  const mark = await sharp({ create: { width: 120, height: 80, channels: 3, background: "white" } })
    .composite([
      { input: await sharp({ create: { width: 60, height: 40, channels: 3, background: "#010c33" } }).png().toBuffer(), left: 30, top: 20 },
      { input: await sharp({ create: { width: 16, height: 16, channels: 3, background: "white" } }).png().toBuffer(), left: 52, top: 32 },
    ])
    .png()
    .toBuffer();
  const result = await prepareLogoBackground(mark, "image/png");
  assert.equal(result.changed, true);
  const { data, info } = await sharp(result.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = (x, y) => data[(y * info.width + x) * info.channels + 3];
  assert.equal(alpha(0, 0), 0);
  assert.equal(alpha(60, 40), 255, "enclosed white logo detail must be preserved");
});

test("logo cleanup preserves existing transparency and non-uniform photography", async () => {
  const transparent = await sharp({ create: { width: 40, height: 40, channels: 4, background: { r: 1, g: 12, b: 51, alpha: 0.5 } } }).png().toBuffer();
  assert.deepEqual(await prepareLogoBackground(transparent, "image/png"), {
    changed: false,
    reason: "already_transparent",
  });
  const photo = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#010c33" } })
    .composite([{ input: await sharp({ create: { width: 40, height: 20, channels: 3, background: "#dfb65b" } }).png().toBuffer(), top: 20, left: 0 }])
    .png().toBuffer();
  assert.deepEqual(await prepareLogoBackground(photo, "image/png"), {
    changed: false,
    reason: "background_not_uniform",
  });
});

test("logo upload retains the original and offers a separate safe processed asset", async () => {
  const service = new MediaService(null, "synthetic-org", {});
  const uploads = [];
  service.upload = async (bytes, type, metadata) => {
    uploads.push({ bytes, type, metadata });
    return { id: `asset-${uploads.length}`, alt_text: metadata.alt, width: 120, height: 80 };
  };
  const mark = await sharp({ create: { width: 120, height: 80, channels: 3, background: "white" } })
    .composite([{ input: await sharp({ create: { width: 60, height: 40, channels: 3, background: "#010c33" } }).png().toBuffer(), left: 30, top: 20 }])
    .png().toBuffer();
  const result = await service.uploadLogo(mark, "image/png", { alt: "TWE logo" }, { id: "staff" }, "request");
  assert.equal(result.original.id, "asset-1");
  assert.equal(result.processed.id, "asset-2");
  assert.equal(result.background, "uniform_background_removed");
  assert.equal(uploads[0].type, "image/png");
  assert.equal(uploads[1].type, "image/webp");
  assert.match(uploads[1].metadata.alt, /transparent background/);
});

test("smartphone JPEGs apply EXIF orientation, normalise colour and remove private metadata", async () => {
  const bytes = await sharp({
    create: { width: 3024, height: 4032, channels: 3, background: "#c89f62" },
  })
    .jpeg({ quality: 88 })
    .withMetadata({ orientation: 6, density: 72 })
    .toBuffer();
  const outputs = await prepareImage(bytes, "IMAGE/JPEG; charset=binary");
  const metadata = await sharp(outputs.at(-1).bytes).metadata();
  assert.equal(metadata.width, 1920);
  assert.equal(metadata.height, 1440);
  assert.equal(metadata.space, "srgb");
  assert.equal(metadata.orientation, undefined);
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.icc, undefined);
});

test("media validation returns specific safe guidance without decoder internals", async () => {
  const png = await fixture();
  await assert.rejects(prepareImage(png, "image/jpeg"), {
    status: 400,
    message: "The file contents do not match the selected image type.",
  });
  await assert.rejects(prepareImage(Buffer.from("not an image"), "image/jpeg"), error => {
    assert.equal(error.status, 400);
    assert.match(error.message, /could not be decoded/i);
    assert.doesNotMatch(error.message, /vips|sharp|buffer|header/i);
    return true;
  });
  assert.equal(MAX_INPUT_PIXELS, 24_000_000);
});

test("private Drive previews are bounded metadata-free WebP thumbnails", async () => {
  const preview = await prepareImagePreview(await fixture(), "image/png");
  const metadata = await sharp(preview).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 32);
  assert.equal(metadata.height, 24);
  assert.equal(metadata.exif, undefined);
  await assert.rejects(prepareImagePreview(Buffer.from("invalid"), "image/png"), { status: 400 });
});

test("Drive batch import reports each item independently and preserves idempotent results", async () => {
  const calls = [];
  const service = {
    async importDrive(item, staff, requestId) {
      calls.push({ item, staff, requestId });
      if (item.fileId === "invalid") {
        throw new ContentError(409, "content_conflict", "The Drive image changed. Refresh and retry.");
      }
      if (item.fileId === "unexpected") throw new Error("private provider detail");
      return { id: `${item.fileId}-asset`, unchanged: item.fileId === "repeat" };
    },
  };
  const staff = { id: "synthetic-staff" };
  const items = ["new", "repeat", "invalid", "unexpected"].map(fileId => ({ fileId, version: "1", alt: fileId }));
  const results = await importDriveBatch(service, items, staff, "batch-request");
  assert.deepEqual(results.map(({ fileId, status }) => ({ fileId, status })), [
    { fileId: "new", status: "imported" },
    { fileId: "repeat", status: "unchanged" },
    { fileId: "invalid", status: "failed" },
    { fileId: "unexpected", status: "failed" },
  ]);
  assert.equal(results[2].message, "The Drive image changed. Refresh and retry.");
  assert.equal(results[3].message, "This image could not be imported. Refresh the folder and retry.");
  assert.doesNotMatch(results[3].message, /private provider detail/);
  assert.equal(calls.length, items.length);
  assert.ok(calls.every(call => call.staff === staff && call.requestId === "batch-request"));
});

test("R2 is optional, rejects partial configuration and enforces environment bucket isolation", () => {
  assert.equal(readR2Config({}), null);
  assert.throws(() => readR2Config({ TWE_R2_PRIVATE_BUCKET: "twe-development-media" }));
  const env = { APP_ENV: "test", TWE_R2_ACCOUNT_ID: "a".repeat(32), TWE_R2_ACCESS_KEY_ID: "synthetic", TWE_R2_SECRET_ACCESS_KEY: "synthetic", TWE_R2_PRIVATE_BUCKET: "twe-test-media" };
  assert.equal(readR2Config(env).bucket, "twe-test-media");
  assert.throws(() => readR2Config({ ...env, TWE_R2_PRIVATE_BUCKET: "twe-production-media" }));
});

test("failed media uploads clean up candidate objects and release processing capacity", async () => {
  const attempted = [], removed = [];
  const store = { async put(key) { attempted.push(key); if (attempted.length === 2) throw new Error("synthetic storage failure"); }, async remove(key) { removed.push(key); } };
  const service = new MediaService(null, "synthetic-org", store);
  await assert.rejects(service.upload(await fixture(), "image/png", { alt: "Synthetic fixture", rights: "Generated test fixture" }, { id: "synthetic-user", organisationId: "synthetic-org" }, "test-request"), /synthetic storage failure/);
  assert.deepEqual(removed, attempted);
  assert.equal(service.processing, 0);
  await assert.rejects(service.upload(null, null, {}, { organisationId: "other-org" }), { status: 403 });
});

test("replacement lookups reserve capacity and release it when lookup fails", async () => {
  const lookups = [];
  const service = new MediaService({ query: () => new Promise((resolve) => lookups.push(resolve)) }, "synthetic-org", {});
  const upload = () => service.upload(null, "image/png", { alt: "Synthetic fixture", rights: "Generated test fixture" }, { id: "synthetic-user", organisationId: "synthetic-org" }, "test-request", "synthetic-replacement");
  const first = assert.rejects(upload(), { status: 404 });
  const second = assert.rejects(upload(), { status: 404 });
  assert.equal(service.processing, 2);
  await assert.rejects(upload(), { status: 429 });
  assert.equal(lookups.length, 2);
  for (const resolve of lookups) resolve({ rows: [] });
  await Promise.all([first, second]);
  assert.equal(service.processing, 0);
});

test("media requires staff sessions and upload CORS retains exact origin checks", async (context) => {
  assert.throws(() => createApp({ mediaService: {} }), /Media requires staff sessions/);
  const auth = createStaffAuth({ limiter: createLimiter({ limit: 10, windowMs: 60_000 }) });
  const server = createApp({ mediaService: {}, staffAuth: auth, allowedOrigins: ["http://localhost:5188"] }).listen(0, "127.0.0.1");
  await once(server, "listening"); context.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/agent/media`;
  assert.equal((await fetch(base)).status, 401);
  assert.equal((await fetch(base + "/drive")).status, 401);
  assert.equal((await fetch(base + "/drive/import", { method: "POST", body: "{}" })).status, 401);
  assert.equal((await fetch(base + "/upload", { method: "POST", body: "invalid" })).status, 401);
  const preflight = await fetch(base + "/upload", { method: "OPTIONS", headers: { origin: "http://localhost:5188" } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "http://localhost:5188");
  assert.match(preflight.headers.get("access-control-allow-headers"), /X-Media-Alt, X-Media-Rights/);
  const foreign = await fetch(base + "/upload", { method: "OPTIONS", headers: { origin: "https://untrusted.invalid" } });
  assert.equal(foreign.headers.get("access-control-allow-origin"), null);
});


test("logo crop uses the selected rectangle and preserves alpha and source dimensions", async () => {
  const original = await sharp({ create: { width: 100, height: 80, channels: 4, background: { r: 12, g: 20, b: 50, alpha: .4 } } }).webp({ lossless: true }).toBuffer();
  const result = await cropStoredLogo(original, { left: 10, right: 20, top: 25, bottom: 0 });
  const meta = await sharp(result).metadata();
  assert.equal(meta.width, 70);
  assert.equal(meta.height, 60);
  assert.equal(meta.hasAlpha, true);
  assert.equal((await sharp(original).metadata()).width, 100);
  await assert.rejects(cropStoredLogo(original, { left: 60, right: 40, top: 0, bottom: 0 }), { status: 400 });
});

test("logo crop creates a new asset from the largest derivative and restricts authority", async () => {
  const bytes = await sharp({ create: { width: 100, height: 80, channels: 4, background: "transparent" } }).webp().toBuffer();
  const service = new MediaService(null, "org", { get: async key => { assert.equal(key, "large"); return bytes; } });
  service.get = async () => ({ derivatives: [{ key: "small" }, { key: "large" }], alt_text: "Logo", rights: "TWE" });
  service.upload = async (buffer, type, metadata, actor, requestId, replaceId) => {
    assert.equal(type, "image/webp");
    assert.equal(metadata.rights, "TWE");
    assert.equal(replaceId, "original");
    assert.equal((await sharp(buffer).metadata()).width, 80);
    return { id: "new" };
  };
  const margins = { left: 10, right: 10, top: 0, bottom: 0 };
  await assert.rejects(service.cropLogo("original", margins, { organisationId: "org", role: "editor" }, "request"), { status: 403 });
  assert.equal((await service.cropLogo("original", margins, { organisationId: "org", role: "platform_admin" }, "request")).id, "new");
});
