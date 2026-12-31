import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitSize, imageAccept, imageProblem, isImageFile, isPhonePhoto, jpegName, needsPreparation, prepareImage, renamed } from "../src/lib/phonePhoto.js";

test("phone photos are recognised by type or extension", () => {
  assert.equal(isPhonePhoto({ type: "image/heic", name: "IMG_1.HEIC" }), true);
  assert.equal(isPhonePhoto({ type: "image/heif-sequence", name: "x" }), true);
  assert.equal(isPhonePhoto({ type: "", name: "IMG_2.heif" }), true);
  assert.equal(isPhonePhoto({ type: "image/jpeg", name: "IMG_3.jpg" }), false);
  assert.equal(jpegName("IMG_1.HEIC"), "IMG_1.jpg");
  assert.equal(jpegName(".heic"), "photo.jpg");
});

test("converted photos fit the API's size limits", () => {
  assert.deepEqual(fitSize(4032, 3024), { width: 4032, height: 3024 });
  const large = fitSize(8064, 6048);
  assert.ok(Math.max(large.width, large.height) <= 4096 && large.width * large.height <= 20_000_000);
  assert.equal(Math.round(large.width / large.height * 100), 133);
});

test("iPhone and iPad browsers keep their own HEIC to JPEG conversion", () => {
  assert.doesNotMatch(imageAccept({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" }), /heic/);
  assert.doesNotMatch(imageAccept({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 5 }), /heic/);
  assert.match(imageAccept({ userAgent: "Mozilla/5.0 (Windows NT 10.0)", platform: "Win32", maxTouchPoints: 0 }), /image\/heic/);
});

test("every image picker offers upload from the device", () => {
  const library = readFileSync(new URL("../src/components/MediaLibrary.jsx", import.meta.url), "utf8");
  assert.match(library, /\{canWrite && <form data-tour="media-upload"/);
  assert.match(library, /"Upload from device"/);
  assert.match(library, /prepareImage\(file, \{ keepTransparency: assetKind === "brand" \}\)/);
  assert.doesNotMatch(library, /JPEG, PNG, WebP or HEIC image up to 8 MiB/);
  for (const file of ["AccountSettings.jsx", "BookingAttachments.jsx"]) assert.match(readFileSync(new URL("../src/components/" + file, import.meta.url), "utf8"), /prepareImage\(file,/, file);
});

test("the CMS policy allows the decoder's blob worker without eval", () => {
  const headers = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
  assert.match(headers, /worker-src 'self' blob:/);
  assert.doesNotMatch(headers, /unsafe-eval/);
  assert.match(readFileSync(new URL("../src/lib/phonePhoto.js", import.meta.url), "utf8"), /import\("heic-to\/csp"\)/);
});

test("only images the API can't take are prepared", () => {
  const MiB = 1024 * 1024;
  assert.equal(needsPreparation({ type: "image/jpeg", size: 3 * MiB }), false);
  assert.equal(needsPreparation({ type: "image/jpeg", size: 12 * MiB }), true, "48 MP iPhone JPEG");
  assert.equal(needsPreparation({ type: "", name: "IMG_1.jpg", size: MiB }), true, "file without a type");
  assert.equal(needsPreparation({ type: "image/gif", size: MiB }), true);
  assert.equal(needsPreparation({ type: "image/webp", size: MiB }, { types: ["image/jpeg", "image/png"] }), true);
  assert.equal(needsPreparation({ type: "image/png", size: 4 * MiB }, { maxBytes: 3 * MiB }), true);
  assert.equal(isImageFile({ type: "", name: "IMG_2.HEIC" }), true);
  assert.equal(isImageFile({ type: "application/pdf", name: "ticket.pdf" }), false);
  assert.equal(renamed("IMG_4.PNG", "image/jpeg"), "IMG_4.jpg");
  assert.equal(renamed("logo.png", "image/webp"), "logo.webp");
  assert.match(imageProblem(new Error("unreadable")), /couldn't be read/);
  assert.match(imageProblem(new Error("too_large"), "3 MiB"), /smaller than 3 MiB/);
});

test("a large photo is resized and re-encoded under the limit", async () => {
  const MiB = 1024 * 1024;
  const sizes = [];
  const canvas = () => ({ width: 0, height: 0, getContext: () => ({ clearRect() {}, fillRect() {}, drawImage() {}, fillStyle: "" }),
    toBlob(resolve, type) { sizes.push(this.width); resolve(new Blob([new Uint8Array(this.width > 3000 ? 9 * MiB : MiB)], { type })); } });
  globalThis.document = { createElement: canvas };
  try {
    const original = new File([new Uint8Array(12 * MiB)], "IMG_5.jpeg", { type: "image/jpeg" });
    const bitmap = { width: 8064, height: 6048, close() { bitmap.closed = true; } };
    const prepared = await prepareImage(original, { decode: async () => bitmap });
    assert.equal(prepared.type, "image/jpeg");
    assert.equal(prepared.name, "IMG_5.jpg");
    assert.ok(prepared.size <= 8 * MiB);
    assert.ok(Math.max(...sizes) <= 4096 && sizes.at(-1) <= 3072, "scaled down until it fits");
    assert.equal(bitmap.closed, true);
    const small = new File([new Uint8Array(MiB)], "ok.png", { type: "image/png" });
    assert.equal(await prepareImage(small), small, "accepted files pass through");
    await assert.rejects(prepareImage(new File([new Uint8Array(4)], "x.gif", { type: "image/gif" }), { decode: async () => { throw new Error("bad"); } }), /unreadable/);
  } finally {
    delete globalThis.document;
  }
});

test("Drive HEIC photos are converted in the browser and checked by the API", () => {
  const library = readFileSync(new URL("../src/components/MediaLibrary.jsx", import.meta.url), "utf8");
  assert.match(library, /api\.get\(`\/api\/agent\/media\/drive\/\$\{encodeURIComponent\(item\.id\)\}\/source`, \{ responseMode: "blob" \}\)/);
  assert.match(library, /prepareImage\(new File\(\[source\], item\.name, \{ type: item\.mimeType \}\), \{ maxEdge: DRIVE_CONVERSION_EDGE \}\)/);
  assert.match(library, /const DRIVE_CONVERSION_EDGE = 2560;/);
  assert.match(library, /\/import-converted\?version=\$\{encodeURIComponent\(item\.version\)\}/);
  assert.match(library, /"X-CSRF-Token": session\.csrfToken/);
  // Every Drive photo, HEIC included, lazy-loads its preview before selection.
  assert.match(library, /<AssetThumbnail api=\{api\} id=\{item\.id\} configured=\{driveConfigured\} drive\/>/);
  assert.doesNotMatch(library, /item\.conversion !== "browser"/);
  assert.doesNotMatch(library, /HEIC\/HEIF must be exported as JPEG first/);
});

test("a Drive HEIC converted at 2560 px still fills the largest library size", () => {
  // The API keeps 640, 1280 and 1920 px wide versions.
  assert.deepEqual(fitSize(3024, 4032, 2560), { width: 1920, height: 2560 });
  assert.deepEqual(fitSize(4032, 3024, 2560), { width: 2560, height: 1920 });
  assert.deepEqual(fitSize(8064, 6048, 2560), { width: 2560, height: 1920 }, "48 MP");
  assert.deepEqual(fitSize(1600, 1200, 2560), { width: 1600, height: 1200 }, "never enlarged");
});
