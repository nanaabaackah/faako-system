import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { findWorkspaceRoot, getWorkspaceGraph } from "../workspace-graph.mjs";
import { getRailwayWatchPaths, serviceProfiles, run } from "./railway-watch-paths.mjs";

const root = findWorkspaceRoot();
const graph = getWorkspaceGraph(root);
const paths = (name) => getRailwayWatchPaths(graph, name).watchPatterns;
const matches = (patterns, file) => patterns.some((pattern) =>
  pattern.endsWith("/**") ? file.startsWith(pattern.slice(0, -2)) : file === pattern
);

test("all audited Railway profiles resolve to unique rooted patterns", () => {
  assert.equal(run([]).length, Object.keys(serviceProfiles).length);
  for (const service of Object.keys(serviceProfiles)) {
    const patterns = paths(service);
    assert.ok(patterns.length > 0);
    assert.equal(patterns.length, new Set(patterns).size);
    assert.ok(patterns.every((pattern) => pattern.startsWith("/")));
    assert.equal(matches(patterns, "/docs/deployment/dev-erp.md"), false);
    assert.equal(patterns.includes("/packages/**"), false);
  }
});

test("Dev ERP changes select Dev ERP but not unrelated services", () => {
  const file = "/apps/dev-erp/backend/server.js";
  for (const service of Object.keys(serviceProfiles)) {
    assert.equal(matches(paths(service), file), service === "dev-erp", service);
  }
  assert.ok(matches(paths("dev-erp"), "/packages/ui/src/index.ts"));
  assert.ok(matches(paths("dev-erp"), "/apps/dev-erp/prisma/migrations/new/migration.sql"));
  assert.ok(matches(paths("dev-erp"), "/pnpm-lock.yaml"));
});

test("TWE API retains embedded CMS build and approved public release dependencies", () => {
  for (const service of ["twe-api", "twe-publication-worker", "twe-notification-worker"]) {
    assert.ok(matches(paths(service), "/apps/travel-with-ease-portal/src/App.jsx"));
    assert.ok(matches(paths(service), "/apps/travel-with-ease-web/content/approved-public-release.json"));
    assert.ok(matches(paths(service), "/packages/ui/src/index.ts"));
    assert.equal(matches(paths(service), "/apps/dev-erp/backend/server.js"), false);
  }
});

test("TTNGH API is in the graph and analytics remains isolated", () => {
  assert.ok(matches(paths("ttngh-api"), "/services/ttngh-api/src/server.js"));
  assert.ok(matches(paths("ttngh-api"), "/packages/security/src/index.ts"));
  assert.equal(matches(paths("ttngh-api"), "/apps/ttngh/src/pages/index.astro"), false);
  assert.deepEqual(paths("reebs-analytics"), ["/services/reebs-analytics/**"]);
});

test("invalid service and invalid CLI fail closed", () => {
  assert.throws(() => paths("unknown"), /Unknown Railway service/);
  assert.throws(() => paths("constructor"), /Unknown Railway service/);
  assert.throws(() => run(["--service"]), /Usage/);
});

test("Railway launcher rejects missing or invalid selectors before running pnpm", () => {
  const env = { ...process.env };
  for (const key of ["RAILWAY_WORKSPACE", "RAILWAY_PACKAGE", "FAAKO_RAILWAY_WORKSPACE"]) delete env[key];
  for (const phase of ["build", "start"]) {
    const missing = spawnSync(process.execPath, ["scripts/railway-service.mjs", phase], { cwd: root, env, encoding: "utf8" });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Railway workspace is required/);
    const invalid = spawnSync(process.execPath, ["scripts/railway-service.mjs", phase], { cwd: root, env: { ...env, RAILWAY_WORKSPACE: "not-a-workspace" }, encoding: "utf8" });
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /Could not resolve Railway workspace/);
  }
});

test("TTNGH API's Railway config file watches exactly the generated paths", async () => {
  const { readFile } = await import("node:fs/promises");
  const config = JSON.parse(await readFile(new URL("../../services/ttngh-api/railway.json", import.meta.url), "utf8"));
  assert.deepEqual(config.build.watchPatterns, paths("ttngh-api"));
  for (const file of ["/services/ttngh-api/src/app.js", "/packages/security/src/index.js", "/pnpm-lock.yaml"]) {
    assert.ok(matches(config.build.watchPatterns, file), `${file} should redeploy TTNGH API`);
  }
  for (const file of ["/apps/ttngh/src/pages/index.astro", "/apps/dev-erp/src/main.tsx", "/docs/README.md"]) {
    assert.ok(!matches(config.build.watchPatterns, file), `${file} should not redeploy TTNGH API`);
  }
});
