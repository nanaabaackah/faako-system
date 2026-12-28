import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { getAffectedApps, getChangedFiles, getWorkspaceGraph, findWorkspaceRoot } from "../workspace-graph.mjs";
import { classifyImpact, run } from "./affected-surfaces.mjs";
import { getWatchPaths } from "./cloudflare-watch-paths.mjs";

const rootDir = findWorkspaceRoot();
const graph = getWorkspaceGraph(rootDir);
const impact = (...files) => {
  const affected = getAffectedApps({ rootDir, files });
  return classifyImpact({
    changedFiles: affected.changedFiles,
    affectedAppNames: affected.apps.map((app) => app.name),
    affectedServiceNames: affected.services.map((service) => service.name),
    isGlobalChange: affected.isGlobalChange,
  });
};

test("a DEV ERP change does not launch unrelated app browser suites", () => {
  const result = impact("apps/dev-erp/src/pages/Dashboard/Dashboard.jsx");
  assert.equal(result.dev_erp, true);
  assert.equal(result.faako_public, false);
  assert.equal(result.reebs_public, false);
  assert.equal(result.reebs_water, false);
  assert.equal(result.reebs_portal, false);
  assert.equal(result.twe, false);
  assert.deepEqual(result.affected_apps, ["@faako/dev-erp"]);
});

test("a TWE website change only selects TWE integration suite", () => {
  const result = impact("apps/travel-with-ease-web/src/pages/index.astro");
  assert.equal(result.twe, true);
  assert.equal(result.dev_erp, false);
  assert.equal(result.reebs_water, false);
});

test("a REEBS Portal edit triggers Water integration tests without treating every app as changed", () => {
  const result = impact("apps/reebs-portal/src/App.jsx");
  assert.equal(result.reebs_water, true);
  assert.equal(result.reebs_portal, true);
  assert.equal(result.twe, false);
  assert.equal(result.dev_erp, false);
});

test("shared Faako UI changes select real dependents and not every workspace", () => {
  const result = impact("packages/ui/src/index.ts");
  assert.equal(result.dev_erp, true);
  assert.equal(result.twe, true);
  assert.equal(result.javascript, true);
});

test("an unrelated documentation-only edit does not trigger application checks", () => {
  const result = impact("docs/apps/dev-erp/README.md");
  assert.equal(result.javascript, false);
  assert.deepEqual(result.affected_apps, []);
});

test("global lockfile edits fail open to all affected workspaces", () => {
  const result = impact("pnpm-lock.yaml");
  assert.equal(result.global, true);
  assert.equal(result.dev_erp, true);
  assert.equal(result.twe, true);
  assert.equal(result.reebs_water, true);
});

test("root build scripts use conservative global checks", () => {
  const result = impact("scripts/vite/build.mjs");
  assert.equal(result.global, true);
  assert.equal(result.dev_erp, true);
});

test("Cloudflare watch paths include app dependencies and skip unrelated apps", () => {
  const paths = getWatchPaths(graph, "@faako/dev-erp");
  assert.ok(paths.include.includes("apps/dev-erp/*"));
  assert.ok(paths.include.includes("packages/ui/*"));
  assert.equal(paths.include.includes("apps/reebs-website/*"), false);
  assert.equal(paths.include.includes("packages/water-domain/*"), false);
  assert.ok(paths.include.includes("pnpm-lock.yaml"));
  assert.ok(paths.include.includes("scripts/vite/*"));
  assert.equal(paths.include.includes("scripts/*"), false);
});

test("Cloudflare watch paths reject missing applications", () => {
  assert.throws(() => getWatchPaths(graph, "@faako/no-such-app"), /Unknown application/);
});

test("a TWE workflow-only change does not rebuild unrelated applications", () => {
  const result = impact(".github/workflows/travel-with-ease-foundation.yml");
  assert.equal(result.twe, true);
  assert.equal(result.javascript, false);
  assert.equal(result.dev_erp, false);
  assert.equal(result.reebs_water, false);
});

test("a TTNGH API change runs its own suite and the JavaScript gates", () => {
  const result = impact("services/ttngh-api/src/app.js");
  assert.equal(result.ttngh_api, true);
  assert.equal(result.javascript, true);
  assert.equal(result.ttngh, false);
  assert.deepEqual(result.affected_apps, []);
  assert.deepEqual(result.affected_services, ["@faako/ttngh-api"]);
});

test("a TTNGH website or Studio change runs only the TTNGH site suite", () => {
  for (const file of ["apps/ttngh/src/pages/index.astro", "apps/ttngh/studio/sanity.config.js"]) {
    const result = impact(file);
    assert.equal(result.ttngh, true);
    assert.equal(result.ttngh_api, false);
    assert.equal(result.twe, false);
    assert.equal(result.dev_erp, false);
  }
});

test("shared packages used by the TTNGH API trigger its database suite", () => {
  assert.equal(impact("packages/logger/src/index.js").ttngh_api, true);
  assert.equal(impact("packages/water-domain/src/index.js").ttngh_api, false);
});

test("a TTNGH workflow edit runs the suite it defines", () => {
  assert.equal(impact(".github/workflows/ttngh-site.yml").ttngh, true);
  assert.equal(impact(".github/workflows/ttngh-api.yml").ttngh_api, true);
});

test("shared lint, TypeScript and package-manager settings check every workspace", () => {
  for (const file of ["eslint.config.mjs", "tsconfig.package.json", ".npmrc"]) {
    const result = impact(file);
    assert.equal(result.global, true, file);
    assert.equal(result.javascript, true, file);
    assert.equal(result.ttngh_api, true, file);
  }
});

test("Notebook automation edits do not rebuild applications", () => {
  const result = impact("scripts/notebook/impact.mjs");
  assert.equal(result.global, false);
  assert.equal(result.javascript, false);
});

test("the first push of a branch checks everything", () => {
  const result = run(["--base", "0".repeat(40), "--head", "HEAD"]);
  assert.equal(result.global, true);
  assert.equal(result.twe, true);
  assert.equal(result.ttngh_api, true);
});

test("an unavailable base commit stops detection instead of reporting no impact", () => {
  assert.throws(() => run(["--base", "1".repeat(40), "--head", "HEAD"]), /not available/);
});

test("moved, deleted and unusually named files report every path involved", () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "faako-affected-"));
  // Husky exports GIT_* variables; drop them so this never touches the real repository.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
  const git = (...args) => execFileSync("git", [
    "-c", "user.name=ci", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false",
    "-c", "core.hooksPath=/dev/null", ...args,
  ], { cwd: repo, env, encoding: "utf8" }).trim();
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };
  try {
    git("init", "--quiet");
    write("apps/reebs-portal/Water.jsx", "export const water = 1;\n".repeat(20));
    write("apps/dev-erp/old.js", "export const old = 1;\n");
    git("add", "."); git("commit", "--quiet", "-m", "base");
    const base = git("rev-parse", "HEAD");
    fs.mkdirSync(path.join(repo, "apps/reebs-water"), { recursive: true });
    git("mv", "apps/reebs-portal/Water.jsx", "apps/reebs-water/Water.jsx");
    git("rm", "--quiet", "apps/dev-erp/old.js");
    write("apps/ttngh/café page.astro", "<p>Hi</p>\n");
    git("add", "."); git("commit", "--quiet", "-m", "change");
    assert.deepEqual(getChangedFiles({ rootDir: repo, baseRef: base }).changedFiles, [
      "apps/dev-erp/old.js",
      "apps/reebs-portal/Water.jsx",
      "apps/reebs-water/Water.jsx",
      "apps/ttngh/café page.astro",
    ]);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});
