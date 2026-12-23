import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildVersionMarker, resolveBuildCommit } from "./versionMarker.js";

const sha = "d3076f4894c2b1a0e1f2a3b4c5d6e7f8a9b0c1d2";

test("the marker carries the package version and the Cloudflare commit", () => {
  assert.deepEqual(buildVersionMarker({ version: "0.9.1", env: { CF_PAGES_COMMIT_SHA: sha } }), {
    app: "reebs-water", version: "0.9.1", commit: sha,
  });
});

test("the commit falls back to CI and rejects anything that is not a commit id", () => {
  assert.equal(resolveBuildCommit({ GITHUB_SHA: sha.toUpperCase() }), sha);
  assert.equal(resolveBuildCommit({ CF_PAGES_COMMIT_SHA: "main", GITHUB_SHA: "" }), null);
  assert.equal(resolveBuildCommit({ CF_PAGES_COMMIT_SHA: "<script>" }), null);
  assert.equal(resolveBuildCommit({}), null);
});

test("the Water package uses SemVer and /version.json is never cached", () => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  assert.notEqual(version, "0.0.0");
  const headers = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
  assert.match(headers, /^\/version\.json\n {2}Cache-Control: no-store/m);
});
