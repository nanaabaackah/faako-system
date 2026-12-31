import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// PostgreSQL requires UPDATE privilege for every row-lock clause
// (FOR UPDATE / NO KEY UPDATE / SHARE / KEY SHARE). The hosted API runs as a
// restricted role, and append-only history tables intentionally lack UPDATE.
// Locking one of them works in owner-role tests but fails in production, so
// every lock target must be a table the runtime role may update.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = (file) => fs.readFileSync(path.join(root, file), "utf8");

// Locks on dynamically named tables, keyed by file and the table expression.
const dynamicTargets = {
  "src/travel-plans/amendment-publication.js|twe.${table}": ["proposal_shares", "travel_pack_shares"],
  // TripCloseout.plan() reads twe.travel_plans p; the actions pass this lock clause in.
  "src/travel-plans/closeout.js|p": ["travel_plans"],
  "src/travel-plans/recipient-verification.js|${this.verificationTable}": ["proposal_verifications", "travel_pack_verifications"],
  "src/travel-plans/repository.js|twe.${table}": ["enquiries", "travel_plan_templates"],
  "src/travel-plans/retention.js|v": ["proposal_verifications", "travel_pack_verifications"],
};

function updatableTables() {
  const tables = new Set();
  for (const [, privileges, list] of source("src/db/runtime-grants.js").matchAll(/GRANT ([A-Z, ]+) ON ([a-z_., ]+) TO/g)) {
    if (!privileges.split(",").map((value) => value.trim()).includes("UPDATE")) continue;
    for (const table of list.split(",")) tables.add(table.trim().replace(/^twe\./, ""));
  }
  return tables;
}

function sourceFiles(directory = "src") {
  return fs.readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(relative) : relative.endsWith(".js") ? [relative] : [];
  });
}

function lockTargets(file) {
  const text = source(file);
  const targets = [];
  for (const match of text.matchAll(/FOR (?:NO KEY UPDATE|KEY SHARE|UPDATE|SHARE)(?: OF ([a-z_]+))?/g)) {
    const before = text.slice(Math.max(0, match.index - 1500), match.index);
    const line = text.slice(0, match.index).split("\n").length;
    let expression = null;
    if (match[1]) {
      const aliased = [...before.matchAll(new RegExp(`twe\\.([a-z_]+)\\s+(?:AS\\s+)?${match[1]}\\b`, "g"))].at(-1);
      expression = aliased ? aliased[1] : match[1];
    } else {
      const from = [...before.matchAll(/FROM\s+(twe\.[a-z_]+|twe\.\$\{[^}]+\}|\$\{[^}]+\})/g)].at(-1);
      expression = from ? from[1].replace(/^twe\.(?=[a-z_])/, "") : null;
    }
    const tables = dynamicTargets[`${file}|${expression}`] || (/^[a-z_]+$/.test(expression || "") && expression !== match[1] ? [expression] : null);
    targets.push({ file, line, clause: match[0], expression, tables });
  }
  return targets;
}

test("every row lock targets a table the restricted runtime role may update", () => {
  const updatable = updatableTables();
  assert.ok(updatable.has("travel_plans") && !updatable.has("travel_plan_revisions"), "grant parser must read the reviewed grants");
  const locks = sourceFiles().flatMap(lockTargets);
  assert.ok(locks.length > 50, "lock scanner must find the existing lock clauses");
  const unresolved = locks.filter((lock) => !lock.tables);
  assert.deepEqual(unresolved.map(({ file, line, expression }) => `${file}:${line} ${expression}`), [], "add new dynamic lock targets to dynamicTargets");
  const denied = locks.flatMap((lock) => lock.tables.filter((table) => !updatable.has(table)).map((table) => `${lock.file}:${lock.line} ${lock.clause} on ${table}`));
  assert.deepEqual(denied, []);
});
