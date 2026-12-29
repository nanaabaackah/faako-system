import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { isReebsModuleActive } from "@faako/config";

process.env.REEBS_SKIP_ENV_FILES = "true";

const { REEBS_HANDLER_MODULES } = await import("./moduleGate.js");

// RB-05: schema belongs to reviewed Prisma migrations, not to requests.
// Handlers used to run CREATE/ALTER statements on reads, sign-in and stock
// adjustments; 20261224160000_request_time_schema_baseline took those over.
//
// The files below still do it. Each belongs to a module that is switched off
// in v1.0.0 (so the gate refuses its requests), or to Water, which is excluded
// from v1.0.0 changes. Move a file's DDL into a migration when its module is
// rebuilt, then remove it from this list. The list may only shrink.
const PENDING_REQUEST_TIME_DDL = Object.freeze({
  "invoice-documents.js": "invoicing",
  "marketing.js": "marketing",
  "timesheets.js": "people",
  "deliveries.js": "delivery",
  "documents.js": "documents",
  "accounting-config.js": "accounting",
  "accounting-history.js": "accounting",
  "accounting-import.js": "accounting",
  "financials.js": "accounting",
  "expenses.js": "expenses",
  "_shared/accountingExtensions.js": "accounting",
  "water-momo-webhook.js": "water (excluded from v1.0.0)",
});

const DDL_PATTERN = /\b(?:CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX|TYPE|SEQUENCE)|ALTER\s+(?:TABLE|TYPE)|DROP\s+(?:TABLE|INDEX|COLUMN))\b/i;

const functionsDir = new URL("./functions/", import.meta.url);

const listSourceFiles = async () => {
  const files = [];
  for (const entry of await readdir(functionsDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".js") || entry.name.endsWith(".test.js")) continue;
    const absolute = path.join(entry.parentPath ?? entry.path, entry.name);
    files.push(path.relative(fileURLToPath(functionsDir), absolute).split(path.sep).join("/"));
  }
  return files.sort();
};

const filesWithDdl = async () => {
  const found = [];
  for (const file of await listSourceFiles()) {
    const source = await readFile(new URL(file, functionsDir), "utf8");
    if (DDL_PATTERN.test(source)) found.push(file);
  }
  return found;
};

test("RB-05: no request handler outside the pending list creates or alters schema", async () => {
  const offenders = (await filesWithDdl()).filter((file) => !(file in PENDING_REQUEST_TIME_DDL));
  assert.deepEqual(offenders, [], "move this DDL into a Prisma migration instead of running it per request");
});

test("RB-05: the pending list only names files that still run DDL", async () => {
  const withDdl = new Set(await filesWithDdl());
  const stale = Object.keys(PENDING_REQUEST_TIME_DDL).filter((file) => !withDdl.has(file));
  assert.deepEqual(stale, [], "remove files from PENDING_REQUEST_TIME_DDL once their DDL is migrated");
});

test("RB-05: every pending handler is refused by the v1.0.0 module gate, or is Water", () => {
  const reachable = Object.keys(PENDING_REQUEST_TIME_DDL)
    .filter((file) => !file.startsWith("_shared/"))
    .map((file) => file.replace(/\.js$/, ""))
    .filter((name) => !name.startsWith("water"))
    .filter((name) => {
      const module = REEBS_HANDLER_MODULES[name];
      return module === "platform" || isReebsModuleActive(module);
    });
  assert.deepEqual(reachable, [], "an active handler must not run request-time DDL");
});

test("RB-05: the schema baseline migration exists and only adds", async () => {
  const sql = await readFile(
    new URL("../prisma/migrations/20261224160000_request_time_schema_baseline/migration.sql", import.meta.url),
    "utf8"
  );
  const statements = sql.replace(/--.*$/gm, "");
  assert.doesNotMatch(statements, /\bDROP\s+(TABLE|COLUMN|CONSTRAINT)\b/i);
  assert.doesNotMatch(statements, /\b(DELETE\s+FROM|UPDATE\s+"|TRUNCATE)\b/i, "no data changes");
  for (const match of statements.matchAll(/\bCREATE\s+(?:UNIQUE\s+)?(TABLE|INDEX)\s+(\S+)/gi)) {
    assert.equal(match[2].toUpperCase(), "IF", `${match[0]} must use IF NOT EXISTS`);
  }
  // The only index it replaces is the old variant key, and only when it lacks variantName.
  assert.equal((statements.match(/DROP INDEX/gi) || []).length, 1);
  assert.match(statements, /indexdef NOT LIKE '%variantName%'/);
});
