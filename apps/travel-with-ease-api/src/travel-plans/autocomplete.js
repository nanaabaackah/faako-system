import { randomUUID } from "node:crypto";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { TripCloseout } from "./closeout.js";
import { autoCompleteAtSql, tripLifecycleSql } from "./lifecycle.js";

// Once a day, finished trips that nothing blocks are completed automatically
// after the Owner's number of days (default 14). Warnings never stop it. Until
// TWE_TRIP_AUTOCOMPLETE_ENABLED=true in an environment it only counts.
export const AUTOCOMPLETE_BATCH = 200;
export const DIGEST_REFERENCE_LIMIT = 50;
const SYSTEM_REQUEST = "trip-autocomplete";

const dueSql = `FROM twe.travel_plans p WHERE p.organisation_id=$1 AND p.archived_at IS NULL AND p.anonymised_at IS NULL
  AND ${tripLifecycleSql("p")}='awaiting_closeout' AND now() >= ${autoCompleteAtSql("p")}`;

export class TripAutoComplete {
  constructor(pool, organisationId, environment, { enabled = false } = {}) {
    if (!organisationId || !["development", "test", "staging", "production"].includes(environment)) throw new Error("Automatic completion requires an explicit tenant and environment.");
    Object.assign(this, { pool, organisationId, environment, enabled: enabled === true, closeout: new TripCloseout(pool, organisationId, environment) });
  }

  async #due() {
    const { rows } = await this.pool.query(`SELECT p.reference ${dueSql} ORDER BY p.end_date,p.id LIMIT $2`, [this.organisationId, AUTOCOMPLETE_BATCH]);
    return rows.map(row => row.reference);
  }

  // Locks the plan, re-checks everything, and completes it only when nothing
  // blocks. Returns completed, blocked or skipped (already changed).
  async #completeOne(reference, dryRun) {
    return transaction(this.pool, async client => {
      const plan = await this.closeout.plan(client, reference, dryRun ? "" : "FOR UPDATE OF p");
      if (plan.lifecycle !== "awaiting_closeout" || !plan.closeout_overdue || plan.anonymised_at) return "skipped";
      const items = await this.closeout.evaluate(client, plan);
      if (items.some(item => item.state === "blocking")) return "blocked";
      if (dryRun) return "completed";
      const changed = await client.query(`UPDATE twe.travel_plans SET completed_at=now(),completion_method='auto',completed_by=NULL,completion_note=NULL,
          auto_complete_not_before=NULL,updated_at=now()
        WHERE organisation_id=$1 AND id=$2 AND completed_at IS NULL AND cancelled_at IS NULL AND archived_at IS NULL`, [this.organisationId, plan.id]);
      if (!changed.rowCount) return "skipped";
      await client.query(`INSERT INTO twe.travel_plan_closeout_events(id,organisation_id,plan_id,event,method,request_id)
        VALUES($1,$2,$3,'trip_completed','auto',$4)`, [randomUUID(), this.organisationId, plan.id, SYSTEM_REQUEST]);
      await appendAudit(client, { organisationId: this.organisationId, action: "travel_plan.trip_completed", recordId: plan.id, requestId: SYSTEM_REQUEST });
      return "completed";
    });
  }

  // Counting runs change nothing and can repeat. A real run claims today
  // (UTC) first, so a restart or a second worker does nothing.
  async run({ dryRun = !this.enabled } = {}) {
    if (!dryRun && !this.enabled) throw new Error("Automatic completion is not enabled for this environment.");
    let runDate = null;
    if (!dryRun) {
      runDate = await transaction(this.pool, async client => {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`twe-trip-autocomplete:${this.organisationId}:${this.environment}`]);
        const { rows } = await client.query(`INSERT INTO twe.trip_autocomplete_runs(organisation_id,environment,run_date)
          VALUES($1,$2,(now() AT TIME ZONE 'UTC')::date) ON CONFLICT DO NOTHING RETURNING run_date::text`, [this.organisationId, this.environment]);
        return rows[0]?.run_date || null;
      });
      if (!runDate) return { dryRun, skipped: true };
    }
    const outcome = { completed: [], blocked: [], skipped: 0, failed: 0 };
    for (const reference of await this.#due()) {
      try {
        const result = await this.#completeOne(reference, dryRun);
        if (result === "skipped") outcome.skipped += 1; else outcome[result].push(reference);
      } catch {
        // One plan can't stop the rest; the next run retries it.
        outcome.failed += 1;
      }
    }
    const summary = { dryRun, completed: outcome.completed.length, blocked: outcome.blocked.length, skipped: outcome.skipped, failed: outcome.failed };
    if (dryRun) return summary;
    summary.notified = await transaction(this.pool, async client => {
      await client.query("UPDATE twe.trip_autocomplete_runs SET finished_at=now(),completed=$4,blocked=$5 WHERE organisation_id=$1 AND environment=$2 AND run_date=$3",
        [this.organisationId, this.environment, runDate, summary.completed, summary.blocked]);
      if (!summary.completed && !summary.blocked) return 0;
      // One summary per active Owner, by reference only.
      const { rowCount } = await client.query(`INSERT INTO twe.trip_closeout_digests(id,organisation_id,environment,run_date,recipient_id,completed_references,blocked_references,completed_total,blocked_total)
        SELECT gen_random_uuid(),u.organisation_id,$2,$3::date,u.id,$4::text[],$5::text[],$6,$7 FROM twe.staff_users u
        WHERE u.organisation_id=$1 AND u.active AND u.role='owner' ON CONFLICT DO NOTHING`,
      [this.organisationId, this.environment, runDate, outcome.completed.slice(0, DIGEST_REFERENCE_LIMIT), outcome.blocked.slice(0, DIGEST_REFERENCE_LIMIT), summary.completed, summary.blocked]);
      return rowCount;
    });
    return summary;
  }
}
