import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { apiOrigin, completeSecurityHeaders, inlineScriptHashes, writeSecurityHeaders } from "../scripts/security-headers.mjs";

const source = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
const hash = code => `'sha256-${createHash("sha256").update(code).digest("base64")}'`;
const policies = headers => headers.split("\n").filter(line => line.includes("Content-Security-Policy:"));

test("the website policy names every source and never allows unreviewed inline scripts", () => {
  const [site, ...documents] = policies(source);
  assert.doesNotMatch(site, /localhost|connect-src[^;]*https:[ ;]/);
  assert.doesNotMatch(site.match(/script-src[^;]*/)[0], /unsafe/);
  // Both policies apply to private documents, so neither page can reach analytics.
  assert.equal(documents.length, 4);
  for (const policy of documents) assert.doesNotMatch(policy, /google|unsafe|https:/);
});

test("each build adds only its own inline scripts and API", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "twe-headers-"));
  await mkdir(path.join(directory, "about"));
  await writeFile(path.join(directory, "_headers"), source);
  await writeFile(path.join(directory, "index.html"), '<script>one()</script><script type="application/ld+json">{}</script><script type="module" src="/a.js"></script>');
  await writeFile(path.join(directory, "about", "index.html"), '<script>one()</script><script type="module">two()</script>');
  await writeSecurityHeaders(directory, "https://api.example.test/path");
  const headers = policies(await readFile(path.join(directory, "_headers"), "utf8"));
  assert.equal(headers.length, 5);
  for (const policy of headers) {
    assert.deepEqual([...policy.matchAll(/'sha256-[^']+'/g)].map(String).sort(), [hash("one()"), hash("two()")].sort());
    assert.match(policy, /connect-src 'self' https:\/\/api\.example\.test[ ;]/);
  }
});

test("invalid or oversized policies stop the build", () => {
  assert.equal(apiOrigin(""), "");
  assert.throws(() => apiOrigin("javascript:alert(1)"));
  assert.deepEqual(inlineScriptHashes("<script>a\r\nb</script>"), [hash("a\nb")]);
  assert.throws(() => completeSecurityHeaders(source, { hashes: Array.from({ length: 40 }, (_, index) => hash(String(index))), api: "" }), /longer than Cloudflare/);
});
