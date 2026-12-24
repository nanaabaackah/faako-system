import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";

const auditHelpers = await import("./auditHelpers.js");
const functionsDir = new URL("./", import.meta.url);

const readHandlerSources = async () => {
  const entries = await readdir(functionsDir, { recursive: true });
  const files = entries.filter((name) => name.endsWith(".js") && !name.endsWith(".test.js"));
  return Promise.all(files.map(async (name) => ({
    name,
    source: await readFile(new URL(name, functionsDir), "utf8"),
  })));
};

test("RB-01: the history backfill helper no longer exists", () => {
  assert.equal("backfillAuditDefaults" in auditHelpers, false);
});

test("RB-01: no handler fills missing creator, assignee or performer from the current user", async () => {
  // Filling a NULL attribution column from whoever made the request rewrites history
  // (and, with an unbracketed OR chain, other organisations' rows).
  const inferredAttribution = /"(createdByUserId|assignedUserId|performedByUserId|lastUpdatedByUserId)"\s*=\s*COALESCE\(\s*"\1"\s*,\s*\$\d+\s*\)/;
  const offenders = (await readHandlerSources())
    .filter(({ source }) => source.includes("backfillAuditDefaults") || inferredAttribution.test(source))
    .map(({ name }) => name);
  assert.deepEqual(offenders, []);
});
