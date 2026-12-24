// Reports what Cloudflare Pages and Railway did for one commit, using only the
// results they post back to GitHub (check runs and commit statuses), so it needs
// no hosting credentials. Exits 1 if any deployment failed, and 2 if any is
// still running when the wait ends. Read-only: it never deploys or retries.
//
// Usage: node scripts/ci/deployment-report.mjs <commit> [--repo owner/name] [--wait-minutes N]
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CLOUDFLARE_PREFIX = "Cloudflare Pages: ";
const RAILWAY_SKIPPED = /^No deployment needed/i;

const fromCheckRun = (run) => {
  const target = run.name.slice(CLOUDFLARE_PREFIX.length);
  const detail = run.output?.title || run.conclusion || run.status;
  if (run.status !== "completed") return { provider: "Cloudflare", target, state: "pending", detail };
  if (run.conclusion === "success") return { provider: "Cloudflare", target, state: "deployed", detail };
  if (["skipped", "neutral"].includes(run.conclusion)) return { provider: "Cloudflare", target, state: "skipped", detail };
  return { provider: "Cloudflare", target, state: "failed", detail: `${run.conclusion}: ${detail}` };
};

const fromStatus = (status) => {
  const detail = status.description || status.state;
  const base = { provider: "Railway", target: status.context };
  if (status.state === "pending") return { ...base, state: "pending", detail };
  if (status.state === "success") return { ...base, state: RAILWAY_SKIPPED.test(detail) ? "skipped" : "deployed", detail };
  return { ...base, state: "failed", detail: `${status.state}: ${detail}` };
};

// GitHub lists every status update, newest first; only the latest per context counts.
const latestStatuses = (statuses) => {
  const seen = new Map();
  for (const status of statuses) if (!seen.has(status.context)) seen.set(status.context, status);
  return [...seen.values()];
};

export function summarizeDeployments({ checkRuns = [], statuses = [] }) {
  const entries = [
    ...checkRuns.filter((run) => run.name?.startsWith(CLOUDFLARE_PREFIX)).map(fromCheckRun),
    // Railway names its contexts "<project> - <service>"; other tools' statuses are ignored.
    ...latestStatuses(statuses).filter((status) => / - /.test(status.context ?? "")).map(fromStatus),
  ];
  return entries.sort((a, b) => a.provider.localeCompare(b.provider) || a.target.localeCompare(b.target));
}

export const exitCodeFor = (entries) => {
  if (entries.some((entry) => entry.state === "failed")) return 1;
  if (entries.some((entry) => entry.state === "pending")) return 2;
  return 0;
};

export const formatReport = (commit, entries) => {
  if (!entries.length) return `No Cloudflare or Railway results were reported for ${commit}.`;
  const width = Math.max(...entries.map((entry) => entry.target.length));
  const lines = entries.map((entry) => `${entry.state.toUpperCase().padEnd(8)} ${entry.provider.padEnd(10)} ${entry.target.padEnd(width)}  ${entry.detail}`);
  const counts = ["failed", "pending", "deployed", "skipped"]
    .map((state) => `${entries.filter((entry) => entry.state === state).length} ${state}`).join(", ");
  return [`Deployments for ${commit}: ${counts}`, ...lines].join("\n");
};

export const parseArguments = (args) => {
  const options = { commit: "", repo: process.env.GITHUB_REPOSITORY || "", waitMinutes: 0 };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--repo") options.repo = args[(index += 1)] || "";
    else if (args[index] === "--wait-minutes") options.waitMinutes = Number(args[(index += 1)]);
    else options.commit = args[index];
  }
  if (!options.commit) throw new Error("Name the commit to report on.");
  if (!Number.isFinite(options.waitMinutes) || options.waitMinutes < 0 || options.waitMinutes > 90) {
    throw new Error("--wait-minutes must be between 0 and 90.");
  }
  return options;
};

const gh = (...args) => JSON.parse(execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 1e7 }));

const fetchEntries = (repo, commit) => summarizeDeployments({
  checkRuns: gh(`repos/${repo}/commits/${commit}/check-runs?per_page=100`).check_runs,
  statuses: gh(`repos/${repo}/commits/${commit}/statuses?per_page=100`),
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseArguments(process.argv.slice(2));
    const repo = options.repo || execFileSync("gh", ["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"], { encoding: "utf8" }).trim();
    const deadline = Date.now() + options.waitMinutes * 60_000;
    let entries = fetchEntries(repo, options.commit);
    while (exitCodeFor(entries) === 2 && Date.now() < deadline) {
      await sleep(30_000);
      entries = fetchEntries(repo, options.commit);
    }
    console.log(formatReport(options.commit, entries));
    process.exitCode = exitCodeFor(entries);
  } catch (error) {
    console.error(`Deployment report failed: ${error.message}`);
    process.exitCode = 1;
  }
}
