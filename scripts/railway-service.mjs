import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { findWorkspaceRoot, getWorkspaceGraph } from "./workspace-graph.mjs";

const phase = String(process.argv[2] || "").trim();
const rootDir = findWorkspaceRoot();
const graph = getWorkspaceGraph(rootDir);

const readJson = (filePath) => JSON.parse(fs.readFileSync(filePath, "utf8"));

const requestedWorkspace =
  process.env.RAILWAY_WORKSPACE ||
  process.env.RAILWAY_PACKAGE ||
  process.env.FAAKO_RAILWAY_WORKSPACE;

const resolveWorkspace = (value) => {
  const normalized = String(value || "").trim();
  if (!normalized) return null;

  return graph.projects.find((project) => (project.kind !== "package" && (
    project.name === normalized ||
    project.dir === normalized ||
    project.dir === `apps/${normalized}` ||
    path.basename(project.dir) === normalized
  ))) || null;
};

if (!["build", "start"].includes(phase)) {
  console.error("Usage: node ./scripts/railway-service.mjs <build|start>");
  process.exit(1);
}

if (!String(requestedWorkspace || "").trim()) {
  console.error("Railway workspace is required. Set RAILWAY_WORKSPACE (or RAILWAY_PACKAGE / FAAKO_RAILWAY_WORKSPACE).");
  process.exit(1);
}

const project = resolveWorkspace(requestedWorkspace);
if (!project) {
  console.error(`Could not resolve Railway workspace "${requestedWorkspace}".`);
  console.error("Set RAILWAY_WORKSPACE to a workspace package name, app key, or apps/<app> path.");
  process.exit(1);
}

const manifest = readJson(path.join(rootDir, project.manifestPath));
const scripts = manifest.scripts || {};

const pickScript = (candidates) => candidates.find((scriptName) => scripts[scriptName]);

const buildScript =
  process.env.RAILWAY_BUILD_SCRIPT ||
  pickScript(["railway:build", "db:generate", "prisma:generate", "build:api"]);
const startScript =
  process.env.RAILWAY_START_SCRIPT ||
  pickScript([
    "railway:start",
    "server:with-migrate",
    "server:prod:with-migrate",
    "server:prod",
    "start:api",
    "server",
    "start",
  ]);

const runScript = (scriptName) => {
  const result = spawnSync(
    "pnpm",
    ["--filter", project.name, "run", scriptName],
    {
      cwd: rootDir,
      env: process.env,
      stdio: "inherit",
    },
  );

  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }

  return result.status ?? 1;
};

const runWorkspaceScript = (scriptName) => process.exit(runScript(scriptName));

if (phase === "build") {
  if (!buildScript) {
    console.log(`No Railway build script needed for ${project.name}.`);
    process.exit(0);
  }

  console.log(`Railway build: ${project.name} -> ${buildScript}`);
  runWorkspaceScript(buildScript);
}

// An app can name its server file in `railwayRuntime`. The preparation scripts
// run and exit, then the server loads in this process, so no package manager or
// launcher stays in memory beside it. RAILWAY_START_SCRIPT still wins.
const runtime = process.env.RAILWAY_START_SCRIPT ? null : manifest.railwayRuntime;
if (runtime) {
  const projectDir = path.join(rootDir, project.dir);
  for (const scriptName of runtime.prepare || []) {
    console.log(`Railway prepare: ${project.name} -> ${scriptName}`);
    const status = runScript(scriptName);
    if (status !== 0) process.exit(status);
  }
  console.log(`Railway start: ${project.name} -> ${runtime.entry}`);
  process.chdir(projectDir);
  await import(pathToFileURL(path.join(projectDir, runtime.entry)).href);
} else {
  if (!startScript) {
    console.error(`No Railway start script found for ${project.name}.`);
    console.error("Add one of: railway:start, server:with-migrate, server:prod, start:api, server, start.");
    process.exit(1);
  }

  console.log(`Railway start: ${project.name} -> ${startScript}`);
  runWorkspaceScript(startScript);
}
