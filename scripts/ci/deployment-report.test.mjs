import assert from "node:assert/strict";
import test from "node:test";
import { exitCodeFor, formatReport, parseArguments, summarizeDeployments } from "./deployment-report.mjs";

const run = (name, conclusion, title, status = "completed") => ({ name, status, conclusion, output: { title } });
const state = (entries, target) => entries.find((entry) => entry.target === target)?.state;

// Shaped like the results GitHub holds for b1408988f, where TTNGH's production build failed.
const failingRelease = {
  checkRuns: [
    run("Cloudflare Pages: dev-erp", "success", "Deployed successfully"),
    run("Cloudflare Pages: ttngh", "failure", "Building"),
    run("Required monorepo checks", "success", "ok"),
  ],
  statuses: [
    { context: "TTNGH - TTNGH API", state: "success", description: "Success - api.thethrivingnetworkgh.org" },
    { context: "baaba - REEBS API", state: "success", description: "No deployment needed - watched paths not modified" },
  ],
};

test("a failed Pages build is reported and fails the report", () => {
  const entries = summarizeDeployments(failingRelease);
  assert.equal(state(entries, "ttngh"), "failed");
  assert.equal(state(entries, "dev-erp"), "deployed");
  assert.equal(exitCodeFor(entries), 1);
  assert.match(formatReport("b1408988f", entries), /^FAILED\s+Cloudflare\s+ttngh\s+failure: Building$/m);
});

test("Railway services skipped by watch paths count as skipped, not deployed", () => {
  const entries = summarizeDeployments(failingRelease);
  assert.equal(state(entries, "baaba - REEBS API"), "skipped");
  assert.equal(state(entries, "TTNGH - TTNGH API"), "deployed");
});

test("GitHub Actions checks and non-Railway statuses are ignored", () => {
  const entries = summarizeDeployments({ ...failingRelease, statuses: [...failingRelease.statuses, { context: "ci/other", state: "failure" }] });
  assert.equal(entries.length, 4);
  assert.ok(!entries.some((entry) => entry.target === "Required monorepo checks"));
});

test("only the newest status per Railway service counts", () => {
  const entries = summarizeDeployments({ statuses: [
    { context: "twe - TWE_API", state: "success", description: "Success - api.travelwitheasegh.com" },
    { context: "twe - TWE_API", state: "pending", description: "Deploying" },
  ] });
  assert.deepEqual(entries.map((entry) => entry.state), ["deployed"]);
});

test("unfinished deployments return 2; a clean release returns 0", () => {
  assert.equal(exitCodeFor(summarizeDeployments({ checkRuns: [run("Cloudflare Pages: water", null, "Building", "in_progress")] })), 2);
  assert.equal(exitCodeFor(summarizeDeployments({ statuses: [{ context: "TTNGH - TTNGH API", state: "error", description: "Crashed" }] })), 1);
  assert.equal(exitCodeFor(summarizeDeployments({ checkRuns: [run("Cloudflare Pages: water", "success", "Deployed successfully")] })), 0);
  assert.match(formatReport("abc", []), /No Cloudflare or Railway results/);
});

test("arguments are validated", () => {
  assert.deepEqual(parseArguments(["abc123", "--repo", "o/r", "--wait-minutes", "15"]), { commit: "abc123", repo: "o/r", waitMinutes: 15 });
  assert.throws(() => parseArguments([]), /Name the commit/);
  assert.throws(() => parseArguments(["abc", "--wait-minutes", "500"]), /between 0 and 90/);
});
