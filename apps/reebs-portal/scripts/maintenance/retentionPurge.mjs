#!/usr/bin/env node

// REEBS v1.0.0 retention clean-up (owner decision, 27 Dec 2026): a dry-run
// script, never scheduled. By default it only counts what it would remove,
// inside a READ ONLY transaction. It deletes only with --apply plus
// --confirm-<APP_ENV>, and whether to run that in production is a separate
// owner decision.
//
// It removes only short-lived operational rows:
//   - sign-in sessions that expired or were revoked more than 30 days ago;
//   - rate-limit windows not touched for a day (the longest window is 15 minutes);
//   - invitations never accepted that expired or were revoked more than 30 days ago;
//   - Railway deploy events in the audit log older than 60 days.
// It never touches stock movements, products, settings, users, accepted
// invitations or any other audit entry. Each rule names one table and its own
// WHERE clause; tests hold the list to exactly these four.
//
//   node scripts/maintenance/retentionPurge.mjs                          count only
//   node scripts/maintenance/retentionPurge.mjs --apply --confirm-<APP_ENV>

import path from "node:path";
import { fileURLToPath } from "node:url";

const DAY_MS = 24 * 60 * 60 * 1000;
const APPLY_FLAG = "--apply";
const DEPLOYED = new Set(["production", "staging"]);
const AUDIT_ACTION = "RETENTION_PURGE";

// $1 = organisation id, $2 = cut-off timestamp. Rules without an organisation
// column say why in `scope`.
export const RETENTION_RULES = Object.freeze([
  Object.freeze({
    key: "expiredSessions",
    table: "userSession",
    keepDays: 30,
    scope: "organisation",
    where: `"organizationId" = $1 AND ("expiresAt" < $2 OR "revokedAt" < $2)`,
  }),
  Object.freeze({
    key: "staleRateLimitWindows",
    table: "apiRateLimitWindow",
    keepDays: 1,
    scope: "database (the table has no organisation; rows are keyed by scope and caller)",
    where: `"updatedAt" < $2`,
  }),
  Object.freeze({
    key: "lapsedInvitations",
    table: "userInvitation",
    keepDays: 30,
    scope: "organisation",
    where: `"organizationId" = $1 AND "acceptedAt" IS NULL AND ("expiresAt" < $2 OR "revokedAt" < $2)`,
  }),
  Object.freeze({
    key: "oldRailwayDeployEvents",
    table: "auditLog",
    keepDays: 60,
    scope: "system events (Railway webhooks are stored without an organisation)",
    where: `"organizationId" IS NULL AND "source" = 'railway' AND "action" LIKE 'RAILWAY\\_%' AND "createdAt" < $2`,
  }),
]);

const cleanText = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");

export const cutoffFor = (rule, now = new Date()) => new Date(now.getTime() - rule.keepDays * DAY_MS);

const ruleUsesOrganisation = (rule) => rule.where.includes("$1");

const ruleQuery = (verb, rule) => {
  // The $1 parameter is always sent so every rule has the same signature;
  // rules that don't filter on it still need Postgres to know its type.
  const guard = ruleUsesOrganisation(rule) ? "" : " AND $1::int IS NOT NULL";
  return `${verb} FROM "${rule.table}" WHERE ${rule.where}${guard}`;
};

export const countQuery = (rule) => ruleQuery("SELECT count(*)::int AS n", rule);
export const deleteQuery = (rule) => ruleQuery("DELETE", rule);

export const resolveTarget = (env = process.env) => {
  const environment = cleanText(env.APP_ENV).toLowerCase();
  if (!["production", "staging", "development"].includes(environment)) {
    throw new Error("Retention purge refused: APP_ENV must be production, staging or development.");
  }
  if (DEPLOYED.has(environment) && cleanText(env.RAILWAY_ENVIRONMENT_NAME).toLowerCase() !== environment) {
    throw new Error(`Retention purge refused: run it inside the Railway ${environment} service (RAILWAY_ENVIRONMENT_NAME must be ${environment}).`);
  }
  const organizationId = Number(env.REEBS_PUBLIC_ORGANIZATION_ID || env.PUBLIC_ORGANIZATION_ID);
  if (!Number.isSafeInteger(organizationId) || organizationId <= 0) {
    throw new Error("Retention purge refused: REEBS_PUBLIC_ORGANIZATION_ID or PUBLIC_ORGANIZATION_ID must be a positive integer.");
  }
  return { environment, organizationId };
};

// The target is checked after runtimeEnv.js has loaded the local env files, so
// the environment and organisation checked are the ones the connection uses.
// A local .env.development loads with override, so it must not be allowed to
// change an APP_ENV the operator set on the command line.
export const resolveLoadedTarget = ({ requestedEnvironment, runtimeEnvironment, env = process.env }) => {
  const requested = cleanText(requestedEnvironment).toLowerCase();
  const runtime = cleanText(runtimeEnvironment).toLowerCase();
  const target = resolveTarget(env);
  if (target.environment !== runtime) {
    throw new Error(`Retention purge refused: APP_ENV is ${target.environment} but the runtime resolved ${runtime || "nothing"}.`);
  }
  if (requested && requested !== target.environment) {
    throw new Error(`Retention purge refused: APP_ENV was ${requested} on the command line but the env files changed it to ${target.environment}.`);
  }
  return target;
};

export const parseMode = (argv, environment) => {
  const apply = argv.includes(APPLY_FLAG);
  const confirmFlag = `--confirm-${environment}`;
  if (apply && !argv.includes(confirmFlag)) {
    throw new Error(`Retention purge refused: ${confirmFlag} is required with ${APPLY_FLAG}.`);
  }
  const unknown = argv.filter((argument) => argument !== APPLY_FLAG && !argument.startsWith("--confirm-"));
  if (unknown.length) throw new Error(`Retention purge refused: unknown argument ${unknown[0]}.`);
  return { apply, confirmFlag };
};

const describe = (rule, now) => ({
  rule: rule.key,
  table: rule.table,
  olderThan: cutoffFor(rule, now).toISOString(),
  scope: rule.scope,
});

// Read-only: how many rows each rule would remove.
export const planRetention = async (client, organizationId, { now = new Date(), rules = RETENTION_RULES } = {}) => {
  await client.query("BEGIN READ ONLY");
  try {
    const plan = [];
    for (const rule of rules) {
      const { rows } = await client.query(countQuery(rule), [organizationId, cutoffFor(rule, now)]);
      plan.push({ ...describe(rule, now), wouldRemove: rows[0].n });
    }
    return plan;
  } finally {
    await client.query("ROLLBACK");
  }
};

// One transaction: every rule's delete and one audit entry, or nothing.
export const applyRetention = async (
  client,
  organizationId,
  { writeAuditLog, environment, now = new Date(), rules = RETENTION_RULES }
) => {
  await client.query("BEGIN");
  try {
    const removed = {};
    for (const rule of rules) {
      const result = await client.query(deleteQuery(rule), [organizationId, cutoffFor(rule, now)]);
      removed[rule.key] = result.rowCount;
    }
    const total = Object.values(removed).reduce((sum, count) => sum + count, 0);
    if (total > 0) {
      await writeAuditLog(client, {
        organizationId,
        action: AUDIT_ACTION,
        targetType: "retention",
        source: "script",
        category: "security",
        severity: "info",
        status: "success",
        actorType: "system",
        actorLabel: "retentionPurge",
        environment,
        summary: `Retention clean-up removed ${total} expired operational rows.`,
        metadata: { removed, keepDays: Object.fromEntries(rules.map((rule) => [rule.key, rule.keepDays])) },
      });
    }
    await client.query("COMMIT");
    return { removed, total };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};

const main = async (argv = process.argv.slice(2)) => {
  const requestedEnvironment = process.env.APP_ENV;
  const runtime = await import("../../runtimeEnv.js");
  const { DATABASE_URL, resolvePgSslConfig } = runtime;
  const { environment, organizationId } = resolveLoadedTarget({
    requestedEnvironment,
    runtimeEnvironment: runtime.APP_ENV,
  });
  const { apply, confirmFlag } = parseMode(argv, environment);

  const { Client } = (await import("pg")).default;
  console.error("Database host:", new URL(DATABASE_URL).host);
  const client = new Client({
    connectionString: DATABASE_URL,
    ssl: resolvePgSslConfig(),
    application_name: "reebs-retention-purge",
  });
  await client.connect();
  try {
    const now = new Date();
    const plan = await planRetention(client, organizationId, { now });
    console.log(JSON.stringify({ mode: apply ? "apply" : "count", environment, organizationId, plan }, null, 2));
    if (!apply) {
      console.log(`Count only, nothing removed. To remove: ${APPLY_FLAG} ${confirmFlag}`);
      return;
    }
    const { writeAuditLog } = await import("../../backend/functions/_shared/auditLog.js");
    const result = await applyRetention(client, organizationId, { writeAuditLog, environment, now });
    console.log(JSON.stringify({ applied: true, ...result }, null, 2));
  } finally {
    await client.end().catch(() => {});
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
