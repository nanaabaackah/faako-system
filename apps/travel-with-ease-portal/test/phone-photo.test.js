import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitSize, imageAccept, isPhonePhoto, jpegName } from "../src/lib/phonePhoto.js";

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
  assert.match(library, /convertPhonePhoto/);
});

test("the CMS policy allows the decoder's blob worker without eval", () => {
  const headers = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
  assert.match(headers, /worker-src 'self' blob:/);
  assert.doesNotMatch(headers, /unsafe-eval/);
  assert.match(readFileSync(new URL("../src/lib/phonePhoto.js", import.meta.url), "utf8"), /import\("heic-to\/csp"\)/);
});
