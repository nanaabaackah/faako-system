import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve("dist");
assert.ok(existsSync(root), "Run the production build first");
const headerLogo = join(root, "images/brand/ttngh-logo-header.webp");
assert.ok(existsSync(headerLogo), "Header logo WebP must be generated with the build");
assert.ok(statSync(headerLogo).size < statSync("public/ttngh-logo-transparent.png").size, "Header logo must be smaller than the source PNG");
const files = readdirSync(root, { recursive: true }).filter(file => file.endsWith(".html"));
const headers = readFileSync(join(root, "_headers"), "utf8");
assert.match(headers, /Content-Security-Policy: frame-ancestors 'none'/, "deployed headers must prevent framing");
assert.doesNotMatch(headers, /unsafe-inline/, "deployed headers must not allow unsafe inline code");
const titles = new Set();
const descriptions = new Set();
for (const file of files) {
  const html = readFileSync(join(root, file), "utf8");
  const csp = html.match(/<meta http-equiv="content-security-policy" content="([^"]+)"/)?.[1];
  assert.ok(csp, `${file}: missing build-generated CSP`);
  assert.match(csp, /script-src[^;]*'sha256-/, `${file}: CSP must hash inline scripts`);
  assert.match(csp, /style-src[^;]*'sha256-/, `${file}: CSP must hash inline styles`);
  assert.doesNotMatch(csp, /unsafe-inline/, `${file}: CSP must not allow unsafe inline code`);
  assert.doesNotMatch(html, /<[a-z][^>]*\sstyle=/i, `${file}: inline style attribute`);
  assert.equal((html.match(/<h1\b/g) || []).length, 1, `${file}: expected one H1`);
  const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert.ok(title && !titles.has(title), `${file}: missing/duplicate title`);
  assert.ok(description && !descriptions.has(description), `${file}: missing/duplicate description`);
  titles.add(title);
  descriptions.add(description);
  assert.match(html, /<link rel="canonical" href="https:\/\//, `${file}: canonical`);
  assert.match(html, /<meta property="og:image" content="https:\/\//, `${file}: OG image`);
  assert.match(html, /<link rel="canonical" href="https:\/\/thethrivingnetworkgh\.org(?:\/|\")/, `${file}: production canonical`);
  assert.match(html, /<meta property="og:url" content="https:\/\/thethrivingnetworkgh\.org(?:\/|\")/, `${file}: production share URL`);
  for (const property of ["og:image:width", "og:image:height"]) assert.match(html, new RegExp(`<meta property="${property}" content="[1-9][0-9]*"`), `${file}: actual image dimensions`);
  for (const property of ["og:site_name","og:title","og:description","og:image:alt"]) assert.match(html, new RegExp(`<meta property="${property}" content="[^"]+"`), `${file}: ${property}`);
  assert.match(html, /<meta name="twitter:image:alt" content="[^"]+"/, `${file}: Twitter alt`);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image"/, `${file}: Twitter card`);
  for (const tag of html.matchAll(/<(?:meta|link)\b[^>]*(?:og:|twitter:|rel="canonical")[^>]*>/g)) assert.ok(!tag[0].includes("preview.thethrivingnetworkgh.org"), `${file}: preview leakage`);
  for (const asset of ["/favicon.svg","/favicon.ico","/favicon_io/apple-touch-icon.png"]) assert.ok(html.includes(`href="${asset}"`), `${file}: ${asset}`);
  if (process.env.EXPECT_NOINDEX === "true") assert.match(html, /<meta name="robots" content="noindex, nofollow"/, `${file}: preview must be noindex`);
  for (const match of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
    const data = JSON.parse(match[1]);
    assert.ok(data["@graph"].some(item => item["@type"] === "WebPage"));
  }
  for (const match of html.matchAll(/(?:href|src)="(\/[^"?#]*)(?:[?#][^"]*)?"/g)) {
    const path = decodeURI(match[1]);
    assert.ok(existsSync(join(root, path)) || existsSync(join(root, path, "index.html")), `${file}: missing local target ${path}`);
  }
  for (const match of html.matchAll(/<img\b[^>]*>/g)) {
    // Astro can serialize an intentional empty alt as a bare HTML attribute.
    assert.match(match[0], /\balt(?:=|\s|>)/, `${file}: missing alt`);
  }
}
console.log(`Verified ${files.length} HTML pages: unique metadata, one H1, JSON-LD, local assets and destinations.`);
