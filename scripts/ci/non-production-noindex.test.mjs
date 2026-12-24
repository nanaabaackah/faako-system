import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { applyNonProductionNoindex, NOINDEX_VALUE } from "../vite/nonProductionNoindex.mjs";

const withDist = async (files, run) => {
  const dir = await mkdtemp(path.join(tmpdir(), "noindex-"));
  try {
    for (const [name, body] of Object.entries(files)) await writeFile(path.join(dir, name), body);
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
const read = (dir, name) => readFile(path.join(dir, name), "utf8");
const original = { _headers: "/*\n  X-Frame-Options: DENY\n", "robots.txt": "User-agent: *\nAllow: /\n" };

test("production branch builds keep their indexing rules", () => withDist(original, async (dir) => {
  assert.equal(await applyNonProductionNoindex(dir, { CF_PAGES: "1", CF_PAGES_BRANCH: "main" }), false);
  assert.equal(await read(dir, "_headers"), original._headers);
  assert.equal(await read(dir, "robots.txt"), original["robots.txt"]);
}));

test("local builds are untouched", () => withDist(original, async (dir) => {
  assert.equal(await applyNonProductionNoindex(dir, { CF_PAGES_BRANCH: "develop" }), false);
  assert.equal(await read(dir, "robots.txt"), original["robots.txt"]);
}));

test("staging and preview branches become non-indexable and keep existing headers", () => withDist(original, async (dir) => {
  assert.equal(await applyNonProductionNoindex(dir, { CF_PAGES: "1", CF_PAGES_BRANCH: "develop" }), true);
  const headers = await read(dir, "_headers");
  assert.ok(headers.startsWith(`/*\n  X-Robots-Tag: ${NOINDEX_VALUE}\n`));
  assert.ok(headers.endsWith(original._headers));
  assert.equal(await read(dir, "robots.txt"), "User-agent: *\nDisallow: /\n");
}));

test("a missing _headers file is created", () => withDist({}, async (dir) => {
  await applyNonProductionNoindex(dir, { CF_PAGES: "1", CF_PAGES_BRANCH: "feature/x" });
  assert.match(await read(dir, "_headers"), /X-Robots-Tag: noindex/);
}));

test("an unknown Pages branch fails the build instead of guessing", () => withDist(original, async (dir) => {
  await assert.rejects(applyNonProductionNoindex(dir, { CF_PAGES: "1" }), /CF_PAGES_BRANCH is missing/);
  assert.equal(await read(dir, "robots.txt"), original["robots.txt"]);
}));
