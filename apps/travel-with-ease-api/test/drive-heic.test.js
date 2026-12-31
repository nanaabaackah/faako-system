import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import express from "express";
import sharp from "sharp";
import { DriveReader } from "../src/media/drive.js";
import { MediaService } from "../src/media/service.js";
import { inspectHeifSource, matchesSourceShape, MAX_UPLOAD_BYTES } from "../src/media/images.js";
import { mediaRoutes } from "../src/media/routes.js";
import { createDriveScanner } from "../src/media/sync.js";
import { isAllowedPortalApiRoute } from "../src/portal/proxy.js";
import { hasPermission } from "../src/auth/permissions.js";

// Synthetic 1200 x 800 HEVC HEIC (a solid colour), made with macOS sips.
const heic = readFileSync(new URL("./fixtures/synthetic-drive-photo.heic", import.meta.url));
const md5 = (bytes) => createHash("md5").update(bytes).digest("hex");
const folderId = "synthetic_folder_123";
const fileId = "synthetic_heic_123";
const driveFile = (overrides = {}) => ({
  id: fileId,
  name: "IMG_0001.HEIC",
  mimeType: "image/heic",
  size: String(heic.length),
  version: "4",
  md5Checksum: md5(heic),
  parents: [folderId],
  trashed: false,
  capabilities: { canDownload: true },
  ...overrides,
});
const json = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
const reader = (fetcher) => {
  const instance = new DriveReader({ folderId }, fetcher);
  instance.accessToken = async () => "synthetic-not-a-real-token";
  return instance;
};
const jpeg = (width, height) =>
  sharp({ create: { width, height, channels: 3, background: "#2878c8" } }).jpeg().toBuffer();
const actor = { id: "synthetic-user", organisationId: "synthetic-org" };
const input = { fileId, version: "4", alt: "Synthetic converted photo" };

// A Drive stand-in that serves the fixture and records what was asked of it.
function fakeDrive(file = driveFile(), bytes = heic) {
  const calls = [];
  return {
    calls,
    config: { folderId },
    async metadata(id, options = {}) {
      calls.push(["metadata", id, options.convertible === true]);
      if (!options.convertible) throw Object.assign(new Error("unsupported"), { status: 400 });
      return file;
    },
    async download(value) {
      calls.push(["download", value.id]);
      return bytes;
    },
  };
}
function fakeDatabase(existing = []) {
  const statements = [];
  const client = { async query(sql, values) { statements.push({ sql, values }); return { rows: [] }; }, release() {} };
  return {
    statements,
    async query(sql, values) { statements.push({ sql, values }); return { rows: existing }; },
    async connect() { return client; },
  };
}
const fakeStore = () => {
  const objects = new Map();
  return { objects, async put(key, value) { objects.set(key, value); }, async remove(key) { objects.delete(key); } };
};

test("the server reads a HEIC photo's size without decoding it, and compares shapes", async () => {
  assert.deepEqual(await inspectHeifSource(heic), { width: 1200, height: 800 });
  await assert.rejects(inspectHeifSource(await jpeg(12, 8)), { status: 400 });
  await assert.rejects(inspectHeifSource(Buffer.from("not an image")), { status: 400 });
  const source = { width: 4032, height: 3024 };
  assert.equal(matchesSourceShape(source, { width: 4032, height: 3024 }), true);
  assert.equal(matchesSourceShape(source, { width: 2048, height: 1536 }), true, "scaled down");
  assert.equal(matchesSourceShape(source, { width: 3024, height: 4032 }), true, "rotation applied");
  assert.equal(matchesSourceShape(source, { width: 4032, height: 2268 }), false, "different photo");
  assert.equal(matchesSourceShape(source, { width: 1000, height: 1000 }), false);
});

test("Drive lists HEIC as importable through the CMS, and keeps it out of direct import", async () => {
  const drive = reader(async () => json({
    files: [
      driveFile(),
      driveFile({ id: "synthetic_heif_456", mimeType: "image/heif" }),
      driveFile({ id: "synthetic_heic_big", size: String(MAX_UPLOAD_BYTES + 1) }),
      driveFile({ id: "synthetic_avif_789", mimeType: "image/avif" }),
    ],
  }));
  const { items } = await drive.list();
  assert.deepEqual(items.map(({ id, eligible, conversion, syncEligible, reason }) => ({ id, eligible, conversion, syncEligible, reason })), [
    { id: fileId, eligible: true, conversion: "browser", syncEligible: false, reason: undefined },
    { id: "synthetic_heif_456", eligible: true, conversion: "browser", syncEligible: false, reason: undefined },
    { id: "synthetic_heic_big", eligible: false, conversion: undefined, syncEligible: false, reason: "This image is larger than the 8 MiB limit." },
    { id: "synthetic_avif_789", eligible: false, conversion: undefined, syncEligible: false, reason: "This image format is not supported." },
  ]);
  const metadataReader = reader(async (url) => {
    const id = url.pathname.split("/").at(-1);
    return json(id === fileId ? driveFile() : { id, name: "Root", mimeType: "application/vnd.google-apps.folder", parents: [], trashed: false });
  });
  await assert.rejects(metadataReader.metadata(fileId), { status: 400 });
  assert.equal((await metadataReader.metadata(fileId, { convertible: true })).mimeType, "image/heic");
});

test("downloading a HEIC original keeps the revision, type and checksum checks", async () => {
  for (const mode of ["ok", "type", "checksum"]) {
    const drive = reader(async (url) => {
      if (url.searchParams.get("alt") !== "media") return json(driveFile());
      const body = mode === "checksum" ? Buffer.concat([heic.subarray(0, -1), Buffer.from([0])]) : heic;
      return new Response(body, { headers: { "content-type": mode === "type" ? "text/html" : "image/heic" } });
    });
    const download = drive.download(await drive.metadata(fileId, { convertible: true }));
    if (mode === "ok") assert.equal(md5(await download), md5(heic));
    else await assert.rejects(download, { status: mode === "type" ? 503 : 409 });
  }
});

test("the HEIC source is read only for a real HEIF photo, two at a time", async () => {
  const drive = fakeDrive();
  const service = new MediaService(fakeDatabase(), "synthetic-org", fakeStore(), null, drive);
  const source = await service.driveSource(fileId);
  assert.equal(source.mimeType, "image/heic");
  assert.equal(md5(source.bytes), md5(heic));
  assert.deepEqual(drive.calls, [["metadata", fileId, true], ["download", fileId]]);
  assert.equal(service.driveSourceReads, 0);
  const disguised = new MediaService(fakeDatabase(), "synthetic-org", fakeStore(), null, fakeDrive(driveFile(), await jpeg(12, 8)));
  await assert.rejects(disguised.driveSource(fileId), { status: 400 });
  assert.equal(disguised.driveSourceReads, 0);
  service.driveSourceReads = 2;
  await assert.rejects(service.driveSource(fileId), { status: 429 });
  await assert.rejects(new MediaService(fakeDatabase(), "synthetic-org", null, null, drive).driveSource(fileId), { status: 503 });
});

test("a converted HEIC is stored with the Drive original's revision and checksum", async () => {
  const database = fakeDatabase();
  const store = fakeStore();
  const drive = fakeDrive();
  const service = new MediaService(database, "synthetic-org", store, null, drive);
  const result = await service.importConvertedDrive(input, await jpeg(600, 400), "image/jpeg", actor, "synthetic-request");
  assert.equal(result.unchanged, false);
  assert.deepEqual([result.width, result.height], [600, 400]);
  assert.deepEqual(drive.calls, [["metadata", fileId, true], ["download", fileId]]);
  const insert = database.statements.find(({ sql }) => sql.includes("INSERT INTO twe.media"));
  assert.deepEqual(insert.values.slice(10, 14), [folderId, fileId, "4", md5(heic)]);
  assert.equal(insert.values[6], "Synthetic converted photo");
  const audit = database.statements.find(({ sql }) => sql.includes("twe.audit_records"));
  assert.equal(audit.values[3], "media.drive_imported");
  assert.equal(store.objects.size, 3);
  assert.equal(service.driveImporting, false);
});

test("a converted HEIC is refused when it is not a matching JPEG, and nothing is stored", async () => {
  const cases = [
    [await jpeg(600, 600), "image/jpeg", 400, /does not match the Drive original/],
    [await sharp({ create: { width: 600, height: 400, channels: 3, background: "#000" } }).png().toBuffer(), "image/jpeg", 400, /do not match the selected image type/],
    [await jpeg(600, 400), "image/png", 400, /as a JPEG/],
    [Buffer.alloc(0), "image/jpeg", 413, /8 MiB/],
  ];
  for (const [bytes, type, status, message] of cases) {
    const store = fakeStore();
    const service = new MediaService(fakeDatabase(), "synthetic-org", store, null, fakeDrive());
    await assert.rejects(service.importConvertedDrive(input, bytes, type, actor, "synthetic-request"), (error) => {
      assert.equal(error.status, status);
      assert.match(error.message, message);
      return true;
    });
    assert.equal(store.objects.size, 0);
    assert.equal(service.driveImporting, false);
  }
  const service = new MediaService(fakeDatabase(), "synthetic-org", fakeStore(), null, fakeDrive());
  await assert.rejects(service.importConvertedDrive({ ...input, version: "3" }, await jpeg(600, 400), "image/jpeg", actor), { status: 409 });
  await assert.rejects(service.importConvertedDrive(input, await jpeg(600, 400), "image/jpeg", { ...actor, organisationId: "other-org" }), { status: 403 });
  service.driveImporting = true;
  await assert.rejects(service.importConvertedDrive(input, await jpeg(600, 400), "image/jpeg", actor), { status: 429 });
});

test("an already imported HEIC revision is returned without downloading it again", async () => {
  const drive = fakeDrive();
  const service = new MediaService(fakeDatabase([{ id: "existing-asset", archived_at: null, source_checksum: md5(heic) }]), "synthetic-org", fakeStore(), null, drive);
  assert.deepEqual(await service.importConvertedDrive(input, await jpeg(600, 400), "image/jpeg", actor), { id: "existing-asset", unchanged: true });
  assert.deepEqual(drive.calls, [["metadata", fileId, true]]);
});

test("automatic sync leaves HEIC photos for staff to import", async () => {
  const imports = [];
  const scanner = createDriveScanner({
    drive: { config: { folderId: "root" } },
    async listDrive() {
      return { items: [
        { id: "jpeg", version: "1", eligible: true, syncEligible: true },
        { id: "heic", version: "1", eligible: true, conversion: "browser", syncEligible: false },
        { id: "heic-done", version: "1", eligible: true, conversion: "browser", syncEligible: false, importedId: "asset" },
      ], folders: [], nextPageToken: "" };
    },
    async syncDrive(item) { imports.push(item.fileId); return { id: item.fileId }; },
  });
  await scanner.step();
  assert.deepEqual(imports, ["jpeg"]);
  assert.equal(scanner.status().notEligible, 1);
  assert.equal(scanner.status().needsDescription, 0);
});

test("HEIC routes need media access, CSRF for the import, and valid input", async (context) => {
  let role = "editor";
  const received = [];
  const service = {
    async driveSource(id) { received.push(["source", id]); return { bytes: heic, mimeType: "image/heic" }; },
    async importConvertedDrive(value, bytes, type, staff) { received.push(["import", value, bytes.length, type, staff.role]); return { id: "synthetic-asset", unchanged: false }; },
  };
  const auth = {
    requirePermission: (permission) => (req, res, next) => {
      req.staff = { id: "synthetic-user", role, organisationId: "synthetic-org" };
      return hasPermission(req.staff, permission, "synthetic-org") ? next() : res.sendStatus(403);
    },
    requireMutation: (req, res, next) => (req.get("X-CSRF-Token") === "synthetic-csrf" ? next() : res.sendStatus(403)),
  };
  const app = express();
  app.use(express.json());
  app.use(mediaRoutes({ service, auth }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const source = await fetch(`${origin}/drive/${fileId}/source`);
  assert.equal(source.status, 200);
  assert.equal(source.headers.get("content-type"), "image/heic");
  assert.equal(source.headers.get("cache-control"), "private, no-store");
  assert.match(source.headers.get("content-disposition"), /^attachment/);
  assert.equal(md5(Buffer.from(await source.arrayBuffer())), md5(heic));
  assert.equal((await fetch(`${origin}/drive/bad/source`)).status, 400);
  const body = await jpeg(60, 40);
  const send = (path, headers = {}) => fetch(origin + path, { method: "POST", body, headers: { "Content-Type": "image/jpeg", "X-CSRF-Token": "synthetic-csrf", "X-Media-Alt": encodeURIComponent("Fishing boats at dawn"), ...headers } });
  assert.equal((await send(`/drive/${fileId}/import-converted?version=4`)).status, 201);
  assert.deepEqual(received.at(-1), ["import", { fileId, version: "4", alt: "Fishing boats at dawn", rights: "TWE-owned photography; supplied by Travel With Ease." }, body.length, "image/jpeg", "editor"]);
  assert.equal((await send(`/drive/${fileId}/import-converted?version=4`, { "X-CSRF-Token": "wrong" })).status, 403);
  assert.equal((await send(`/drive/${fileId}/import-converted?version=latest`)).status, 400);
  assert.equal((await send(`/drive/${fileId}/import-converted?version=4`, { "X-Media-Alt": "" })).status, 400);
  assert.equal((await send(`/drive/${fileId}/import-converted?version=4`, { "X-Media-Alt": "%E0%A4%A" })).status, 400);
  role = "viewer";
  assert.equal((await fetch(`${origin}/drive/${fileId}/source`)).status, 403);
  assert.equal((await send(`/drive/${fileId}/import-converted?version=4`)).status, 403);
  assert.equal(received.filter(([kind]) => kind === "import").length, 1);
});

test("the portal proxy allows only the two HEIC routes", () => {
  assert.equal(isAllowedPortalApiRoute("GET", `/api/agent/media/drive/${fileId}/source`), true);
  assert.equal(isAllowedPortalApiRoute("POST", `/api/agent/media/drive/${fileId}/import-converted`), true);
  assert.equal(isAllowedPortalApiRoute("POST", `/api/agent/media/drive/${fileId}/source`), false);
  assert.equal(isAllowedPortalApiRoute("GET", `/api/agent/media/drive/${fileId}/import-converted`), false);
  assert.equal(isAllowedPortalApiRoute("GET", "/api/agent/media/drive/bad/source"), false);
  assert.equal(isAllowedPortalApiRoute("POST", "/api/agent/media/drive/../upload/import-converted"), false);
});

const thumbnailLink = "https://lh3.googleusercontent.com/drive-storage/synthetic-thumbnail=s220";

test("a HEIC preview uses Drive's own thumbnail, fetched with the token and no redirects", async () => {
  const thumbnail = await jpeg(220, 165);
  const requests = [];
  const drive = reader(async (url, options) => {
    requests.push({ url: String(url), options });
    if (url.hostname === "lh3.googleusercontent.com")
      return new Response(thumbnail, { headers: { "content-type": "image/jpeg" } });
    return json(driveFile({ thumbnailLink }));
  });
  const service = new MediaService(fakeDatabase(), "synthetic-org", fakeStore(), null, drive);
  const preview = await service.previewDrive(fileId);
  const metadata = await sharp(preview).metadata();
  assert.equal(metadata.format, "webp");
  assert.deepEqual([metadata.width, metadata.height], [220, 165]);
  const fetched = requests.find(({ url }) => url.startsWith("https://lh3."));
  assert.equal(fetched.url, "https://lh3.googleusercontent.com/drive-storage/synthetic-thumbnail=s480");
  assert.equal(fetched.options.redirect, "error");
  assert.equal(fetched.options.headers.Authorization, "Bearer synthetic-not-a-real-token");
  assert.equal(requests.some(({ url }) => url.includes("alt=media")), false, "the HEIC itself is not downloaded");
});

test("a HEIC preview is refused, without fetching, unless Drive gave a Google thumbnail link", async () => {
  for (const link of [undefined, "not a url", "http://lh3.googleusercontent.com/x=s220", "https://untrusted.invalid/x=s220",
    "https://lh3.googleusercontent.com.untrusted.invalid/x", "https://user:pass@lh3.googleusercontent.com/x", "https://lh3.googleusercontent.com:8443/x"]) {
    let thumbnailFetches = 0;
    const drive = reader(async (url) => {
      if (url.hostname !== "www.googleapis.com") { thumbnailFetches++; return new Response("unexpected"); }
      return json(driveFile(link ? { thumbnailLink: link } : {}));
    });
    await assert.rejects(new MediaService(fakeDatabase(), "synthetic-org", fakeStore(), null, drive).previewDrive(fileId), { status: 404 }, String(link));
    assert.equal(thumbnailFetches, 0, String(link));
  }
});

test("a failed, redirected or non-image Drive thumbnail gives no preview", async () => {
  for (const reply of [
    () => new Response("missing", { status: 404, headers: { "content-type": "text/html" } }),
    () => new Response("<html>", { headers: { "content-type": "text/html" } }),
    () => { throw new TypeError("redirect mode is set to error"); },
  ]) {
    const drive = reader(async (url) => (url.hostname === "lh3.googleusercontent.com" ? reply() : json(driveFile({ thumbnailLink }))));
    await assert.rejects(new MediaService(fakeDatabase(), "synthetic-org", fakeStore(), null, drive).previewDrive(fileId), { status: 404 });
  }
});

test("JPEG previews still come from the file itself, and thumbnail links never reach the browser", async () => {
  const photo = await jpeg(64, 48);
  const requests = [];
  const drive = reader(async (url) => {
    requests.push(String(url));
    if (url.searchParams.get("alt") === "media") return new Response(photo, { headers: { "content-type": "image/jpeg" } });
    if (url.searchParams.has("q")) return json({ files: [driveFile({ thumbnailLink })] });
    return json(driveFile({ mimeType: "image/jpeg", size: String(photo.length), md5Checksum: md5(photo), thumbnailLink }));
  });
  const preview = await new MediaService(fakeDatabase(), "synthetic-org", fakeStore(), null, drive).previewDrive(fileId);
  assert.equal((await sharp(preview).metadata()).format, "webp");
  assert.equal(requests.some((url) => url.startsWith("https://lh3.")), false);
  const { items } = await drive.list();
  assert.equal(JSON.stringify(items).includes("googleusercontent"), false);
});
