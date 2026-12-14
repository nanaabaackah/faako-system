import path from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspaceRoot, getWorkspaceGraph, getTransitiveProjects } from "../workspace-graph.mjs";

const rootDir = findWorkspaceRoot(path.dirname(fileURLToPath(import.meta.url)));

// Service roles are explicit: a worker may have a different entrypoint from its API.
// Keep whole workspace paths until backend-only dependency boundaries are verified.
export const serviceProfiles = Object.freeze({
  "dev-erp": ["@faako/dev-erp"],
  "faako-api": ["@faako/faako-api"],
  "reebs-api": ["@faako/reebs-portal"],
  "stroane-api": ["@faako/stroane-web"],
  "ttngh-api": ["@faako/ttngh-api"],
  "twe-api": ["@faako/travel-with-ease-api"],
  "twe-publication-worker": ["@faako/travel-with-ease-api"],
  "twe-notification-worker": ["@faako/travel-with-ease-api"],
  "reebs-analytics": [],
});

const rootInputs = [
  "/package.json", "/pnpm-lock.yaml", "/pnpm-workspace.yaml", "/turbo.json",
  "/workspace-links.json", "/tsconfig.package.json", "/.npmrc", "/.pnpmfile.cjs",
  "/nixpacks.toml", "/scripts/railway-service.mjs", "/scripts/workspace-graph.mjs",
  "/scripts/vite/**",
];

export const getRailwayWatchPaths = (graph, service) => {
  if (!Object.hasOwn(serviceProfiles, service)) throw new Error(`Unknown Railway service: ${service}`);
  const roots = serviceProfiles[service];
  const patterns = service === "reebs-analytics"
    ? ["/services/reebs-analytics/**"]
    : [...rootInputs, ...getTransitiveProjects(graph, roots).map(({ dir }) => `/${dir}/**`)];
  return { service, workspaces: [...roots], watchPatterns: [...new Set(patterns)].sort() };
};

export const run = (args = process.argv.slice(2)) => {
  if (args.length && (args.length !== 2 || args[0] !== "--service" || !args[1])) {
    throw new Error("Usage: node scripts/ci/railway-watch-paths.mjs [--service <profile>]");
  }
  const graph = getWorkspaceGraph(rootDir);
  return (args.length ? [args[1]] : Object.keys(serviceProfiles)).map((service) => getRailwayWatchPaths(graph, service));
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(run(), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
