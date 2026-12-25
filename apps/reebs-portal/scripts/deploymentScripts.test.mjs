import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("generic Railway scripts preserve platform-supplied APP_ENV", () => {
  for (const scriptName of [
    "start",
    "server",
    "server:with-migrate",
    "railway:build",
    "railway:start",
    "db:generate",
    "db:deploy",
  ]) {
    assert.doesNotMatch(manifest.scripts[scriptName], /APP_ENV\s*=/, scriptName);
  }
  assert.match(manifest.scripts["server:with-migrate"], /db:deploy/);
});

test("Railway start runs the API directly; the pre-deploy step owns migrations", () => {
  // Each nested `pnpm run` stays resident (~68 MB), and migrations already run
  // once per deploy in Railway's pre-deploy command (db:deploy:<env>).
  assert.equal(manifest.scripts.start, "node backend/server.js");
  assert.doesNotMatch(manifest.scripts.start, /pnpm|prisma|db:deploy|db:generate/);
});

test("local development scripts remain explicitly development-scoped", () => {
  assert.match(manifest.scripts["dev:backend"], /APP_ENV=development/);
  assert.match(manifest.scripts["predeploy:local"], /db:generate:dev/);
  assert.match(manifest.scripts["predeploy:local"], /db:deploy:dev/);
});
