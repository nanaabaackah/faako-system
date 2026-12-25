// Data retention (approved 25 Dec 2026). The database functions decide
// eligibility and holds; this service only finds candidates, counts them and
// calls those functions. Until TWE_RETENTION_ENABLED=true it counts only.
// Anonymising cannot be undone except from a backup taken before the run.
import { randomUUID } from "node:crypto";
import { z } from "zod";

export const retentionPeriods = Object.freeze({
  unsuccessfulEnquiryDays: 90,
  completedTripMonths: 12,
  stagingTestDataDays: 60,
  bookingAttachmentDays: 30,
  securityAuditMonths: 12,
  expiredSessionDays: 7,
});

export class RetentionError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

const holdInput = z.object({
  type: z.enum(["enquiry", "travel_plan"]),
  id: z.string().uuid(),
  hold: z.boolean(),
  reason: z.string().trim().min(1).max(500).optional(),
}).strict().refine(value => !value.hold || Boolean(value.reason), { message: "Give a reason for the hold." });

const today = "(now() AT TIME ZONE 'UTC')::date";
const enquiryHeld = "EXISTS (SELECT 1 FROM twe.enquiries h WHERE h.organisation_id = $1 AND h.id = %s AND h.retention_hold_at IS NOT NULL)";
const planHeld = "EXISTS (SELECT 1 FROM twe.travel_plans h WHERE h.organisation_id = $1 AND h.source_enquiry_id = e.id AND h.retention_hold_at IS NOT NULL)";

// Candidate queries mirror the database rules so counts match what a run
// would change. The functions re-check everything before anonymising.
const candidates = {
  unsuccessfulEnquiries: {
    table: "e", order: "e.closed_at, e.id",
    sql: `FROM twe.enquiries e WHERE e.organisation_id = $1 AND e.anonymised_at IS NULL AND e.retention_hold_at IS NULL
      AND e.status = 'closed' AND e.closed_at < now() - interval '90 days' AND NOT ${planHeld}
      AND NOT EXISTS (SELECT 1 FROM twe.travel_plans p WHERE p.organisation_id = $1 AND p.source_enquiry_id = e.id AND (p.stage = 'pack' OR p.status = 'accepted'))`,
  },
  completedTrips: {
    table: "p", order: "p.end_date, p.id",
    sql: `FROM twe.travel_plans p WHERE p.organisation_id = $1 AND p.anonymised_at IS NULL AND p.retention_hold_at IS NULL
      AND p.end_date < ${today} - interval '12 months'
      AND NOT (p.source_enquiry_id IS NOT NULL AND ${enquiryHeld.replace("%s", "p.source_enquiry_id")})`,
  },
  standaloneFeedback: {
    table: "r", order: "r.trip_end_date, r.id",
    sql: `FROM twe.feedback_requests r WHERE r.organisation_id = $1 AND r.environment = $2 AND r.plan_id IS NULL AND r.anonymised_at IS NULL
      AND r.trip_end_date < ${today} - interval '12 months'
      AND NOT (r.enquiry_id IS NOT NULL AND ${enquiryHeld.replace("%s", "r.enquiry_id")})`,
  },
  stagingEnquiries: {
    table: "e", order: "e.created_at, e.id", staging: true,
    sql: `FROM twe.enquiries e WHERE e.organisation_id = $1 AND $2 = 'staging' AND e.anonymised_at IS NULL AND e.retention_hold_at IS NULL
      AND e.created_at < now() - interval '60 days' AND NOT ${planHeld}`,
  },
  stagingPlans: {
    table: "p", order: "p.created_at, p.id", staging: true,
    sql: `FROM twe.travel_plans p WHERE p.organisation_id = $1 AND $2 = 'staging' AND p.anonymised_at IS NULL AND p.retention_hold_at IS NULL
      AND p.created_at < now() - interval '60 days'
      AND NOT (p.source_enquiry_id IS NOT NULL AND ${enquiryHeld.replace("%s", "p.source_enquiry_id")})`,
  },
  stagingFeedback: {
    table: "r", order: "r.created_at, r.id", staging: true,
    sql: `FROM twe.feedback_requests r WHERE r.organisation_id = $1 AND r.environment = $2 AND $2 = 'staging' AND r.plan_id IS NULL AND r.anonymised_at IS NULL
      AND r.created_at < now() - interval '60 days'
      AND NOT (r.enquiry_id IS NOT NULL AND ${enquiryHeld.replace("%s", "r.enquiry_id")})`,
  },
  bookingAttachments: {
    table: "d", order: "p.end_date, d.id",
    sql: `FROM twe.travel_documents d JOIN twe.travel_plans p ON p.organisation_id = d.organisation_id AND p.id = d.plan_id
      WHERE d.organisation_id = $1 AND d.status = 'available' AND p.retention_hold_at IS NULL
      AND p.end_date < ${today} - interval '30 days'
      AND NOT (p.source_enquiry_id IS NOT NULL AND ${enquiryHeld.replace("%s", "p.source_enquiry_id")})`,
  },
};

// Every query sends the environment; this keeps it typed where unused.
const typed = "AND $2::text IS NOT NULL";

const actions = {
  unsuccessfulEnquiries: ["twe.retention_anonymise_enquiry", "unsuccessful_enquiry"],
  completedTrips: ["twe.retention_anonymise_plan", "completed_trip"],
  standaloneFeedback: ["twe.retention_anonymise_feedback", "completed_trip"],
  stagingEnquiries: ["twe.retention_anonymise_enquiry", "staging_test_data"],
  stagingPlans: ["twe.retention_anonymise_plan", "staging_test_data"],
  stagingFeedback: ["twe.retention_anonymise_feedback", "staging_test_data"],
};

export class RetentionService {
  constructor(pool, organisationId, environment, { enabled = false, store = null } = {}) {
    if (!organisationId || !["development", "test", "staging", "production"].includes(environment))
      throw new Error("Retention requires an explicit tenant and environment.");
    Object.assign(this, { pool, organisationId, environment, enabled: enabled === true, store });
  }

  #applies(key) { return !candidates[key].staging || this.environment === "staging"; }

  async #count(key) {
    if (!this.#applies(key)) return 0;
    const { rows } = await this.pool.query(`SELECT count(*)::int AS count ${candidates[key].sql} ${typed}`, [this.organisationId, this.environment]);
    return rows[0].count;
  }

  async #ids(key, limit) {
    if (!this.#applies(key)) return [];
    const select = key === "bookingAttachments" ? "d.id, d.object_key" : `${candidates[key].table}.id`;
    const { rows } = await this.pool.query(`SELECT ${select} ${candidates[key].sql} ${typed} ORDER BY ${candidates[key].order} LIMIT $3`,
      [this.organisationId, this.environment, limit]);
    return rows;
  }

  async #audit(fn, dryRun, limit) {
    const { rows } = await this.pool.query(`SELECT ${fn}($1, $2, $3, $4) AS count`, [this.organisationId, this.environment, dryRun, limit]);
    return rows[0].count;
  }

  // What a run would change now, plus the records staff have put on hold.
  async summary() {
    const due = {};
    for (const key of Object.keys(candidates)) due[key] = await this.#count(key);
    due.securityAuditEvents = await this.#audit("twe.retention_security_audit", true, 1000);
    due.expiredSessions = await this.#audit("twe.retention_staff_sessions", true, 1000);
    const holds = (await this.pool.query(
      `SELECT 'enquiry' AS type, e.id, COALESCE(e.contact->>'name', 'Enquiry') AS label, e.retention_hold_reason AS reason, e.retention_hold_at AS held_at
       FROM twe.enquiries e WHERE e.organisation_id = $1 AND e.retention_hold_at IS NOT NULL
       UNION ALL
       SELECT 'travel_plan', p.id, p.reference || ' · ' || p.title, p.retention_hold_reason, p.retention_hold_at
       FROM twe.travel_plans p WHERE p.organisation_id = $1 AND p.retention_hold_at IS NOT NULL
       ORDER BY held_at DESC LIMIT 100`, [this.organisationId])).rows
      .map(row => ({ type: row.type, id: row.id, label: row.label, reason: row.reason, heldAt: row.held_at }));
    const anonymised = (await this.pool.query(
      `SELECT (SELECT count(*)::int FROM twe.enquiries WHERE organisation_id = $1 AND anonymised_at IS NOT NULL) AS enquiries,
              (SELECT count(*)::int FROM twe.travel_plans WHERE organisation_id = $1 AND anonymised_at IS NOT NULL) AS plans`,
      [this.organisationId])).rows[0];
    return { enabled: this.enabled, environment: this.environment, periods: retentionPeriods, due, holds, anonymised,
      attachmentsNeedStorage: due.bookingAttachments > 0 && !this.store };
  }

  // One bounded batch per category. Each record is its own transaction, so a
  // failure leaves earlier records done and later ones for the next run.
  async run({ dryRun = !this.enabled, batchSize = 50 } = {}) {
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 200) throw new Error("Invalid retention batch.");
    if (!dryRun && !this.enabled) throw new Error("Retention is not enabled for this environment.");
    const result = { dryRun };
    for (const [key, [fn, reason]] of Object.entries(actions)) {
      if (dryRun) { result[key] = await this.#count(key); continue; }
      let done = 0;
      for (const { id } of await this.#ids(key, batchSize)) {
        const { rows } = await this.pool.query(`SELECT ${fn}($1, $2, $3, $4) AS done`, [this.organisationId, this.environment, id, reason]);
        if (rows[0].done) done += 1;
      }
      result[key] = done;
    }
    result.bookingAttachments = dryRun || !this.store ? await this.#count("bookingAttachments") : await this.#removeAttachments(batchSize);
    result.securityAuditEvents = await this.#audit("twe.retention_security_audit", dryRun, 500);
    result.expiredSessions = await this.#audit("twe.retention_staff_sessions", dryRun, 500);
    return result;
  }

  // The private object goes first; the record is marked deleted only after
  // storage confirms, so a failed delete is retried on the next run.
  async #removeAttachments(limit) {
    let removed = 0;
    for (const { id, object_key: key } of await this.#ids("bookingAttachments", limit)) {
      await this.store.remove(key);
      const changed = await this.pool.query(
        "UPDATE twe.travel_documents SET status = 'deleted', deleted_at = now() WHERE organisation_id = $1 AND id = $2 AND status = 'available'",
        [this.organisationId, id]);
      removed += changed.rowCount;
    }
    return removed;
  }

  async setHold(input, actor, requestId) {
    const data = holdInput.safeParse(input);
    if (!data.success) throw new RetentionError(400, "validation_error", data.error.issues[0]?.message || "Check the hold.");
    const { type, id, hold, reason } = data.data;
    const table = type === "enquiry" ? "twe.enquiries" : "twe.travel_plans";
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const changed = await client.query(
        `UPDATE ${table} SET retention_hold_reason = $3, retention_hold_by = $4, retention_hold_at = CASE WHEN $5 THEN now() ELSE NULL END
         WHERE organisation_id = $1 AND id = $2 AND anonymised_at IS NULL
         RETURNING retention_hold_reason AS reason, retention_hold_at AS held_at`,
        [this.organisationId, id, hold ? reason : null, hold ? actor.id : null, hold]);
      if (!changed.rowCount) throw new RetentionError(404, "not_found", "Record not found, or its personal details were already removed.");
      await client.query("INSERT INTO twe.audit_records (id, organisation_id, actor_id, action, record_id, request_id) VALUES ($1, $2, $3, $4, $5, $6)",
        [randomUUID(), this.organisationId, actor.id, hold ? "retention.hold_set" : "retention.hold_released", id, requestId]);
      await client.query("COMMIT");
      return { type, id, hold: changed.rows[0].held_at ? { reason: changed.rows[0].reason, heldAt: changed.rows[0].held_at } : null };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally { client.release(); }
  }
}
