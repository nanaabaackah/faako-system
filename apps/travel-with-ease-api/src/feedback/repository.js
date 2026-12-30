import { randomUUID } from "node:crypto";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { FeedbackError, reviewDisplayName, firstName } from "./schema.js";

// A trip counts as finished at the end of its approved end date, Ghana time
// (UTC), the same boundary the travel pack link uses.
const finishedAt = "((p.end_date + 1)::timestamp AT TIME ZONE 'UTC')";
const MAX_VERSIONS = 10;
const BATCH = 50;

export const feedbackDefaults = Object.freeze({
  enabled: false, activated_at: null, request_delay_hours: 48, reminder_interval_days: 7, max_reminders: 1,
  link_validity_days: 30, follow_up_threshold: 3, recipient_staff_ids: [], version: 0,
});

export const settingsView = row => ({
  enabled: row.enabled, activatedAt: row.activated_at, requestDelayHours: row.request_delay_hours,
  reminderIntervalDays: row.reminder_interval_days, maxReminders: row.max_reminders,
  linkValidityDays: row.link_validity_days, followUpThreshold: row.follow_up_threshold,
  recipientStaffIds: row.recipient_staff_ids || [], version: row.version,
});

// Latest response, publication and follow-up state for each request.
const requestColumns = `r.*, r.trip_end_date::text AS trip_end_date, p.reference AS plan_reference, p.stage AS plan_stage,
  resp.id AS response_id, resp.version AS response_version, resp.rating, resp.review, resp.private_note, resp.publish_consent,
  resp.display_name_choice, resp.submitted_at AS response_submitted_at,
  pub.status AS publication_status, pub.published_at, pub.display_name AS publication_display_name, pub.live AS publication_live,
  pub.published_response_id, pj.status AS publication_job_status,
  fu.status AS follow_up_status`;
const requestJoins = `LEFT JOIN twe.travel_plans p ON p.organisation_id=r.organisation_id AND p.id=r.plan_id
  LEFT JOIN LATERAL (SELECT * FROM twe.feedback_responses x WHERE x.organisation_id=r.organisation_id AND x.request_id=r.id ORDER BY x.version DESC LIMIT 1) resp ON true
  LEFT JOIN twe.review_publications pub ON pub.organisation_id=r.organisation_id AND pub.environment=r.environment AND pub.request_id=r.id
  LEFT JOIN twe.publication_jobs pj ON pj.organisation_id=pub.organisation_id AND pj.id=pub.publication_job_id
  LEFT JOIN LATERAL (SELECT f.status FROM twe.feedback_followups f WHERE f.organisation_id=r.organisation_id AND f.request_id=r.id AND f.status<>'note' ORDER BY f.created_at DESC LIMIT 1) fu ON true`;

export function requestView(row) {
  return {
    id: row.id, planId: row.plan_id, planReference: row.plan_reference || null, enquiryId: row.enquiry_id,
    source: row.source, recipientName: row.recipient_name, recipientEmail: row.recipient_email,
    tripLabel: row.trip_label, destination: row.destination, tripEndDate: row.trip_end_date,
    status: row.status, dueAt: row.due_at, sentAt: row.sent_at, expiresAt: row.expires_at,
    remindersSent: row.reminders_sent, submittedAt: row.submitted_at, cancelledAt: row.cancelled_at,
    response: row.response_id ? {
      id: row.response_id, version: row.response_version, rating: row.rating, review: row.review,
      privateNote: row.private_note, publishConsent: row.publish_consent, displayName: row.display_name_choice,
      submittedAt: row.response_submitted_at,
    } : null,
    publication: row.publication_status ? {
      status: row.publication_status, publishedAt: row.published_at, displayName: row.publication_display_name,
      live: Boolean(row.publication_live), job: row.publication_job_status || null,
      // The website shows an earlier answer, or one the traveller withdrew.
      outdated: Boolean(row.publication_live && row.published_response_id !== row.response_id),
      needsRemoval: Boolean(row.publication_live && ["withdrawn", "unpublished"].includes(row.publication_status)),
    } : null,
    followUp: row.follow_up_status || null,
  };
}

export class FeedbackRepository {
  constructor(pool, organisationId, environment, { capabilities = null, templates = null } = {}) {
    Object.assign(this, { pool, organisationId, environment, capabilities, templates });
  }

  async settings(client = this.pool) {
    const { rows } = await client.query("SELECT * FROM twe.feedback_settings WHERE organisation_id=$1 AND environment=$2", [this.organisationId, this.environment]);
    return rows[0] || { ...feedbackDefaults };
  }

  async updateSettings(input, actor, requestId) {
    return transaction(this.pool, async client => {
      const current = (await client.query("SELECT * FROM twe.feedback_settings WHERE organisation_id=$1 AND environment=$2 FOR UPDATE", [this.organisationId, this.environment])).rows[0];
      if ((current?.version ?? 0) !== input.expectedVersion) throw new FeedbackError(409, "conflict", "These settings changed. Reload before saving.");
      const staff = input.recipientStaffIds.length ? (await client.query("SELECT id FROM twe.staff_users WHERE organisation_id=$1 AND id=ANY($2::uuid[]) AND active", [this.organisationId, input.recipientStaffIds])).rows : [];
      if (staff.length !== new Set(input.recipientStaffIds).size) throw new FeedbackError(400, "validation_error", "Choose active staff members.");
      // Re-enabling starts a new activation, so trips that ended while it was off are never emailed automatically.
      const activatedAt = input.enabled ? (current?.enabled ? current.activated_at : new Date()) : current?.activated_at || null;
      const { rows } = await client.query(`INSERT INTO twe.feedback_settings(organisation_id,environment,enabled,activated_at,request_delay_hours,reminder_interval_days,max_reminders,link_validity_days,follow_up_threshold,recipient_staff_ids,version,updated_by,updated_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,$11,now())
        ON CONFLICT (organisation_id,environment) DO UPDATE SET enabled=EXCLUDED.enabled,activated_at=EXCLUDED.activated_at,request_delay_hours=EXCLUDED.request_delay_hours,
          reminder_interval_days=EXCLUDED.reminder_interval_days,max_reminders=EXCLUDED.max_reminders,link_validity_days=EXCLUDED.link_validity_days,
          follow_up_threshold=EXCLUDED.follow_up_threshold,recipient_staff_ids=EXCLUDED.recipient_staff_ids,version=twe.feedback_settings.version+1,updated_by=EXCLUDED.updated_by,updated_at=now()
        RETURNING *`, [this.organisationId, this.environment, input.enabled, activatedAt, input.requestDelayHours, input.reminderIntervalDays, input.maxReminders,
        input.linkValidityDays, input.followUpThreshold, [...new Set(input.recipientStaffIds)], actor.id]);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "feedback.settings_updated", requestId });
      return settingsView(rows[0]);
    });
  }

  async staffOptions() {
    const { rows } = await this.pool.query(`SELECT u.id,u.role,coalesce(nullif(trim(coalesce(sp.preferred_name,sp.first_name,'')||' '||coalesce(sp.last_name,'')),''),'Staff member') AS name
      FROM twe.staff_users u LEFT JOIN twe.staff_profiles sp ON sp.organisation_id=u.organisation_id AND sp.user_id=u.id
      WHERE u.organisation_id=$1 AND u.active ORDER BY name`, [this.organisationId]);
    return rows.map(row => ({ id: row.id, role: row.role, name: row.name }));
  }

  // ---------- scheduling (notification worker, hourly) ----------

  async runSchedule() {
    const result = { moved: 0, cancelled: 0, created: 0, sent: 0, reminders: 0, expired: 0 };
    const settings = await this.settings();
    await transaction(this.pool, async client => {
      // Approved date changes move automatic requests that haven't gone out yet.
      result.moved = (await client.query(`UPDATE twe.feedback_requests r SET trip_end_date=p.end_date,trip_label=p.title,destination=p.destination,
          due_at=${finishedAt}+make_interval(hours=>$3),updated_at=now()
        FROM twe.travel_plans p WHERE r.organisation_id=$1 AND r.environment=$2 AND r.status='scheduled' AND r.source='automatic'
          AND p.organisation_id=r.organisation_id AND p.id=r.plan_id
          AND (r.trip_end_date<>p.end_date OR r.due_at<>${finishedAt}+make_interval(hours=>$3))`,
      [this.organisationId, this.environment, settings.request_delay_hours])).rowCount;
      // Cancelled or archived trips stop receiving feedback emails.
      const cancelled = await client.query(`UPDATE twe.feedback_requests r SET status='cancelled',cancelled_at=now(),updated_at=now()
        FROM twe.travel_plans p WHERE r.organisation_id=$1 AND r.environment=$2 AND r.status IN ('scheduled','sent')
          AND p.organisation_id=r.organisation_id AND p.id=r.plan_id AND (p.cancelled_at IS NOT NULL OR p.archived_at IS NOT NULL OR p.status='archived')
        RETURNING r.id`, [this.organisationId, this.environment]);
      result.cancelled = cancelled.rowCount;
      if (cancelled.rowCount) await this.#cancelQueued(client, cancelled.rows.map(row => row.id));
    });
    if (!settings.enabled || !settings.activated_at) {
      result.expired = await this.#expire();
      return result;
    }
    result.created = await this.#createDue(settings);
    result.sent = await this.#sendDue(settings);
    result.reminders = await this.#remind(settings);
    result.expired = await this.#expire();
    return result;
  }

  // Each traveller who received the final travel pack; with no pack sent, each
  // participant who accepted the approved group proposal.
  async #createDue(settings) {
    const { rowCount } = await this.pool.query(`WITH finished AS (
        SELECT p.* FROM twe.travel_plans p WHERE p.organisation_id=$1 AND p.archived_at IS NULL AND p.cancelled_at IS NULL AND p.status<>'archived'
          AND ${finishedAt}<=now() AND ${finishedAt}>$3
          AND (p.stage='pack' OR p.status='accepted')
      ), pack_recipients AS (
        SELECT DISTINCT ON (f.id,s.recipient_email) f.id AS plan_id,s.recipient_email AS email,s.recipient_name AS name
        FROM finished f JOIN twe.travel_pack_shares s ON s.organisation_id=f.organisation_id AND s.plan_id=f.id AND s.environment=$2 AND s.first_sent_at IS NOT NULL
        ORDER BY f.id,s.recipient_email,s.created_at DESC
      ), proposal_recipients AS (
        SELECT DISTINCT ON (f.id,pp.email) f.id AS plan_id,pp.email,pp.name
        FROM finished f
        JOIN twe.proposal_participants pp ON pp.organisation_id=f.organisation_id AND pp.plan_id=f.id
          AND pp.revision_id=CASE WHEN f.stage='proposal' THEN f.approved_revision_id ELSE f.proposal_snapshot_revision_id END
        JOIN twe.proposal_participant_decisions d ON d.organisation_id=pp.organisation_id AND d.plan_id=pp.plan_id AND d.revision_id=pp.revision_id AND d.participant_id=pp.id AND d.decision='accepted'
        WHERE NOT EXISTS (SELECT 1 FROM pack_recipients pr WHERE pr.plan_id=f.id)
        ORDER BY f.id,pp.email
      ), recipients AS (SELECT * FROM pack_recipients UNION ALL SELECT * FROM proposal_recipients)
      INSERT INTO twe.feedback_requests(id,organisation_id,environment,plan_id,source,recipient_email,recipient_name,trip_label,destination,trip_end_date,status,due_at)
      SELECT gen_random_uuid(),$1,$2,f.id,'automatic',x.email,x.name,f.title,f.destination,f.end_date,'scheduled',${finishedAt}+make_interval(hours=>$4)
      FROM recipients x JOIN finished f ON f.id=x.plan_id JOIN twe.travel_plans p ON p.organisation_id=f.organisation_id AND p.id=f.id
      WHERE NOT EXISTS (SELECT 1 FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND r.plan_id=f.id AND r.recipient_email=x.email)
      LIMIT 200
      ON CONFLICT DO NOTHING`, [this.organisationId, this.environment, settings.activated_at, settings.request_delay_hours]);
    return rowCount;
  }

  async #sendDue(settings) {
    return transaction(this.pool, async client => {
      const { rows } = await client.query(`SELECT r.* FROM twe.feedback_requests r
        WHERE r.organisation_id=$1 AND r.environment=$2 AND r.status='scheduled' AND r.source='automatic' AND r.due_at<=now()
        ORDER BY r.due_at,r.id LIMIT ${BATCH} FOR UPDATE OF r SKIP LOCKED`, [this.organisationId, this.environment]);
      for (const request of rows) await this.#markSent(client, request, settings, false);
      return rows.length;
    });
  }

  async #remind(settings) {
    if (settings.max_reminders < 1) return 0;
    return transaction(this.pool, async client => {
      const { rows } = await client.query(`SELECT r.* FROM twe.feedback_requests r
        WHERE r.organisation_id=$1 AND r.environment=$2 AND r.status='sent' AND r.next_reminder_at<=now() AND r.expires_at>now() AND r.reminders_sent<$3
        ORDER BY r.next_reminder_at,r.id LIMIT ${BATCH} FOR UPDATE OF r SKIP LOCKED`, [this.organisationId, this.environment, settings.max_reminders]);
      for (const request of rows) {
        const count = request.reminders_sent + 1;
        await client.query(`UPDATE twe.feedback_requests SET reminders_sent=$3,
            next_reminder_at=CASE WHEN $3<$4 THEN now()+make_interval(days=>$5) ELSE NULL END,updated_at=now()
          WHERE organisation_id=$1 AND id=$2`, [this.organisationId, request.id, count, settings.max_reminders, settings.reminder_interval_days]);
        await this.#enqueue(client, request, "reminder", request.generation * 10 + count);
      }
      return rows.length;
    });
  }

  async #expire() {
    const { rowCount } = await this.pool.query(`UPDATE twe.feedback_requests SET status='expired',next_reminder_at=NULL,updated_at=now()
      WHERE organisation_id=$1 AND environment=$2 AND status='sent' AND expires_at<=now()`, [this.organisationId, this.environment]);
    return rowCount;
  }

  async #markSent(client, request, settings, resend) {
    const generation = resend ? request.generation + 1 : request.generation;
    const { rows } = await client.query(`UPDATE twe.feedback_requests SET status='sent',generation=$3,sent_at=now(),
        expires_at=now()+make_interval(days=>$4),reminders_sent=0,
        next_reminder_at=CASE WHEN $5>0 THEN now()+make_interval(days=>$6) ELSE NULL END,updated_at=now()
      WHERE organisation_id=$1 AND id=$2 RETURNING *`,
    [this.organisationId, request.id, generation, settings.link_validity_days, settings.max_reminders, settings.reminder_interval_days]);
    if (resend) await this.#cancelQueued(client, [request.id], ["request", "reminder"]);
    await this.#enqueue(client, rows[0], "request", generation);
    return rows[0];
  }

  async #enqueue(client, request, kind, sequence) {
    const exists = await client.query("SELECT 1 FROM twe.feedback_outbox WHERE organisation_id=$1 AND environment=$2 AND request_id=$3 AND kind=$4 AND sequence=$5",
      [this.organisationId, this.environment, request.id, kind, sequence]);
    if (exists.rowCount) return false;
    const slug = { request: "feedback-request", reminder: "feedback-reminder", thanks: "feedback-thanks", staff: "feedback-staff" }[kind];
    const subject = { request: "How was your trip?", reminder: "A quick reminder about your trip", thanks: "Thank you for your feedback", staff: "New traveller feedback" }[kind];
    const messageId = randomUUID();
    await client.query(`INSERT INTO twe.communication_messages(id,organisation_id,environment,business_record_type,business_record_id,recipient_email,recipient_name,template_key,subject)
      VALUES($1,$2,$3,'feedback',$4,$5,$6,$7,$8)`, [messageId, this.organisationId, this.environment, request.id,
      kind === "staff" ? "notifications@travelwitheasegh.com" : request.recipient_email, kind === "staff" ? "Travel With Ease staff" : request.recipient_name, slug, subject]);
    await client.query(`INSERT INTO twe.feedback_outbox(id,organisation_id,environment,request_id,kind,sequence,message_id) VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [randomUUID(), this.organisationId, this.environment, request.id, kind, sequence, messageId]);
    return true;
  }

  async #cancelQueued(client, requestIds, kinds = ["request", "reminder"]) {
    await client.query(`UPDATE twe.feedback_outbox SET delivery_status='cancelled',lease_token=NULL,lease_until=NULL
      WHERE organisation_id=$1 AND environment=$2 AND request_id=ANY($3::uuid[]) AND kind=ANY($4::text[]) AND delivery_status='pending'`,
    [this.organisationId, this.environment, requestIds, kinds]);
  }

  // ---------- traveller submissions ----------

  async #lockRequest(client, id) {
    return (await client.query("SELECT r.*,r.trip_end_date::text AS trip_end_date FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND r.id=$3 FOR UPDATE",
      [this.organisationId, this.environment, id])).rows[0];
  }

  #tokenRequest(request, token) {
    if (!this.capabilities || !request || !this.capabilities.verify(request, token) || !["sent", "submitted"].includes(request.status))
      throw new FeedbackError(410, "link_unavailable", "This feedback link has expired or been replaced.");
  }

  async #ownResponse(client, requestId) {
    return (await client.query("SELECT rating,review,publish_consent,display_name_choice,submitted_at,version FROM twe.feedback_responses WHERE organisation_id=$1 AND request_id=$2 ORDER BY version DESC LIMIT 1",
      [this.organisationId, requestId])).rows[0] || null;
  }

  // Only what the traveller needs: their first name, the trip and their own answer.
  #clientView(request, response) {
    return {
      firstName: firstName(request.recipient_name), tripLabel: request.trip_label, destination: request.destination,
      expiresAt: request.expires_at,
      response: response ? { rating: response.rating, review: response.review, publishConsent: response.publish_consent,
        displayName: response.display_name_choice, submittedAt: response.submitted_at } : null,
    };
  }

  async contextForToken(requestId, token) {
    return transaction(this.pool, async client => {
      const request = await this.#lockRequest(client, requestId);
      this.#tokenRequest(request, token);
      return this.#clientView(request, await this.#ownResponse(client, request.id));
    });
  }

  async submitWithToken(requestId, token, input, requestIdHeader) {
    return transaction(this.pool, async client => {
      const request = await this.#lockRequest(client, requestId);
      this.#tokenRequest(request, token);
      return this.#submit(client, request, input, "link", requestIdHeader);
    });
  }

  async withdrawWithToken(requestId, token, requestIdHeader) {
    return transaction(this.pool, async client => {
      const request = await this.#lockRequest(client, requestId);
      this.#tokenRequest(request, token);
      await this.#withdraw(client, request, requestIdHeader);
      return this.#clientView(request, await this.#ownResponse(client, request.id));
    });
  }

  // Inside a verified travel pack: the plan and share come from pack access.
  async packState(client, packPlan, share) {
    const settings = await this.settings(client);
    const plan = (await client.query("SELECT id,title,destination,end_date::text AS end_date,cancelled_at FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2",
      [this.organisationId, packPlan.id])).rows[0];
    const finished = Date.parse(plan.end_date + "T00:00:00Z") + 86_400_000 <= Date.now();
    if (!settings.enabled || !finished || plan.cancelled_at) return { available: false };
    const request = (await client.query("SELECT r.*,r.trip_end_date::text AS trip_end_date FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND r.plan_id=$3 AND r.recipient_email=$4 AND r.status<>'cancelled'",
      [this.organisationId, this.environment, plan.id, share.recipient_email])).rows[0];
    const response = request ? await this.#ownResponse(client, request.id) : null;
    return { available: true, ...this.#clientView(request || { recipient_name: share.recipient_name, trip_label: plan.title, destination: plan.destination, expires_at: share.expires_at }, response) };
  }

  async submitFromPack(client, plan, share, input, requestIdHeader) {
    const state = await this.packState(client, plan, share);
    if (!state.available) throw new FeedbackError(409, "feedback_unavailable", "Feedback opens after your trip.");
    const settings = await this.settings(client);
    await client.query(`INSERT INTO twe.feedback_requests(id,organisation_id,environment,plan_id,source,recipient_email,recipient_name,trip_label,destination,trip_end_date,status,due_at)
      SELECT gen_random_uuid(),$1,$2,p.id,'automatic',$4,$5,p.title,p.destination,p.end_date,'scheduled',${finishedAt}+make_interval(hours=>$6)
      FROM twe.travel_plans p WHERE p.organisation_id=$1 AND p.id=$3
        AND NOT EXISTS (SELECT 1 FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND r.plan_id=$3 AND r.recipient_email=$4 AND r.status<>'cancelled')
      ON CONFLICT DO NOTHING`, [this.organisationId, this.environment, plan.id, share.recipient_email, share.recipient_name, settings.request_delay_hours]);
    const id = (await client.query("SELECT id FROM twe.feedback_requests WHERE organisation_id=$1 AND environment=$2 AND plan_id=$3 AND recipient_email=$4 AND status<>'cancelled'",
      [this.organisationId, this.environment, plan.id, share.recipient_email])).rows[0].id;
    const request = await this.#lockRequest(client, id);
    if (request.status === "expired") throw new FeedbackError(410, "link_unavailable", "Feedback for this trip has closed.");
    return this.#submit(client, request, input, "pack", requestIdHeader);
  }

  async #submit(client, request, input, via, requestIdHeader) {
    const repeat = (await client.query("SELECT 1 FROM twe.feedback_responses WHERE organisation_id=$1 AND request_id=$2 AND idempotency_key=$3", [this.organisationId, request.id, input.idempotencyKey])).rowCount;
    const previous = await this.#ownResponse(client, request.id);
    if (repeat) return this.#clientView(request, previous);
    if ((previous?.version || 0) >= MAX_VERSIONS) throw new FeedbackError(409, "correction_limit", "Your feedback has already been updated several times. Reply to our email to change it.");
    const settings = await this.settings(client);
    const version = (previous?.version || 0) + 1;
    const responseId = randomUUID();
    await client.query(`INSERT INTO twe.feedback_responses(id,organisation_id,request_id,version,rating,review,private_note,publish_consent,display_name_choice,idempotency_key,submitted_via)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [responseId, this.organisationId, request.id, version, input.rating, input.review || null, input.privateNote || null,
      Boolean(input.publishConsent && input.review), input.displayName, input.idempotencyKey, via]);
    await client.query(`UPDATE twe.feedback_requests SET status='submitted',submitted_at=COALESCE(submitted_at,now()),next_reminder_at=NULL,updated_at=now()
      WHERE organisation_id=$1 AND id=$2`, [this.organisationId, request.id]);
    // Reminders stop as soon as feedback arrives.
    await this.#cancelQueued(client, [request.id], ["reminder"]);
    const low = input.rating <= settings.follow_up_threshold;
    if (low && (!previous || previous.rating > settings.follow_up_threshold))
      await client.query("INSERT INTO twe.feedback_followups(id,organisation_id,request_id,status) VALUES($1,$2,$3,'follow_up')", [randomUUID(), this.organisationId, request.id]);
    await this.#syncPublication(client, request, responseId, input);
    if (!previous) {
      await this.#enqueue(client, request, "thanks", 1);
      await this.#enqueue(client, request, "staff", 1);
    }
    await appendAudit(client, { organisationId: this.organisationId, action: previous ? "feedback.corrected" : "feedback.submitted", recordId: request.id, requestId: requestIdHeader });
    return this.#clientView(request, await this.#ownResponse(client, request.id));
  }

  // Consent opens moderation; a correction sends a review back for approval;
  // removing consent withdraws it. Nothing is published from here.
  async #syncPublication(client, request, responseId, input) {
    const existing = (await client.query("SELECT * FROM twe.review_publications WHERE organisation_id=$1 AND environment=$2 AND request_id=$3 FOR UPDATE",
      [this.organisationId, this.environment, request.id])).rows[0];
    const consent = Boolean(input.publishConsent && input.review);
    if (consent) {
      const displayName = reviewDisplayName(request.recipient_name, input.displayName);
      if (!existing) await client.query(`INSERT INTO twe.review_publications(id,organisation_id,environment,request_id,response_id,display_name,destination)
        VALUES($1,$2,$3,$4,$5,$6,$7)`, [randomUUID(), this.organisationId, this.environment, request.id, responseId, displayName, request.destination]);
      // A correction to a published review goes back for approval; the
      // website keeps the approved wording until staff decide.
      else await client.query(`UPDATE twe.review_publications SET response_id=$4,display_name=$5,status='awaiting_approval',
          withdrawn_at=NULL,updated_at=now() WHERE organisation_id=$1 AND environment=$2 AND id=$3`,
      [this.organisationId, this.environment, existing.id, responseId, displayName]);
    } else if (existing && ["awaiting_approval", "published"].includes(existing.status)) {
      await client.query("UPDATE twe.review_publications SET status='withdrawn',withdrawn_at=now(),updated_at=now() WHERE organisation_id=$1 AND environment=$2 AND id=$3",
        [this.organisationId, this.environment, existing.id]);
    }
  }

  async #withdraw(client, request, requestIdHeader) {
    const result = await client.query(`UPDATE twe.review_publications SET status='withdrawn',withdrawn_at=now(),updated_at=now()
      WHERE organisation_id=$1 AND environment=$2 AND request_id=$3 AND status IN ('awaiting_approval','published','unpublished')`, [this.organisationId, this.environment, request.id]);
    if (result.rowCount) await appendAudit(client, { organisationId: this.organisationId, action: "feedback.consent_withdrawn", recordId: request.id, requestId: requestIdHeader });
  }

  // ---------- staff ----------

  async list(filters) {
    const values = [this.organisationId, this.environment];
    const where = ["r.organisation_id=$1", "r.environment=$2"];
    const add = (sql, value) => { values.push(value); where.push(sql.replaceAll("?", "$" + values.length)); };
    if (filters.view === "pending") where.push("r.status IN ('scheduled','sent')");
    if (filters.view === "awaiting_approval") where.push("(pub.status='awaiting_approval' OR (pub.live AND pub.status IN ('withdrawn','unpublished')))");
    if (filters.view === "published") where.push("pub.live");
    if (filters.view === "private") where.push("resp.private_note IS NOT NULL");
    if (filters.view === "follow_up") where.push("fu.status='follow_up'");
    if (filters.q) add("(r.recipient_name ILIKE ? OR r.recipient_email ILIKE ? OR r.trip_label ILIKE ? OR p.reference ILIKE ?)", "%" + filters.q.replace(/[\\%_]/g, "\\$&") + "%");
    if (filters.planId) add("r.plan_id=?", filters.planId);
    if (filters.destination) add("r.destination ILIKE ?", "%" + filters.destination.replace(/[\\%_]/g, "\\$&") + "%");
    if (filters.rating) add("resp.rating=?", filters.rating);
    if (filters.status) add("r.status=?", filters.status);
    if (filters.publication) add("pub.status=?", filters.publication);
    if (filters.from) add("COALESCE(r.submitted_at,r.created_at)>=?::date", filters.from);
    if (filters.to) add("COALESCE(r.submitted_at,r.created_at)<?::date+1", filters.to);
    const base = `FROM twe.feedback_requests r ${requestJoins} WHERE ${where.join(" AND ")}`;
    const total = Number((await this.pool.query(`SELECT count(*) ${base}`, values)).rows[0].count);
    const { rows } = await this.pool.query(`SELECT ${requestColumns} ${base} ORDER BY COALESCE(r.submitted_at,r.sent_at,r.due_at) DESC,r.id LIMIT ${filters.limit} OFFSET ${filters.offset}`, values);
    return { items: rows.map(requestView), total };
  }

  async detail(id) {
    const row = (await this.pool.query(`SELECT ${requestColumns} FROM twe.feedback_requests r ${requestJoins} WHERE r.organisation_id=$1 AND r.environment=$2 AND r.id=$3`,
      [this.organisationId, this.environment, id])).rows[0];
    if (!row) throw new FeedbackError(404, "not_found", "Feedback not found.");
    const versions = (await this.pool.query("SELECT version,rating,review,private_note,publish_consent,display_name_choice,submitted_via,submitted_at,private_note_purged_at FROM twe.feedback_responses WHERE organisation_id=$1 AND request_id=$2 ORDER BY version DESC",
      [this.organisationId, id])).rows.map(item => ({ version: item.version, rating: item.rating, review: item.review, privateNote: item.private_note, publishConsent: item.publish_consent,
      displayName: item.display_name_choice, via: item.submitted_via, submittedAt: item.submitted_at, privateNotePurgedAt: item.private_note_purged_at }));
    const followUps = (await this.pool.query(`SELECT f.status,f.note,f.created_at,coalesce(nullif(trim(coalesce(sp.preferred_name,sp.first_name,'')||' '||coalesce(sp.last_name,'')),''),CASE WHEN f.actor_id IS NULL THEN 'System' ELSE 'Staff member' END) AS actor
      FROM twe.feedback_followups f LEFT JOIN twe.staff_profiles sp ON sp.organisation_id=f.organisation_id AND sp.user_id=f.actor_id
      WHERE f.organisation_id=$1 AND f.request_id=$2 ORDER BY f.created_at DESC`, [this.organisationId, id])).rows
      .map(item => ({ status: item.status, note: item.note, createdAt: item.created_at, actor: item.actor }));
    const emails = (await this.pool.query(`SELECT m.id,m.template_key,m.subject,m.status,m.created_at,m.status_updated_at FROM twe.communication_messages m
      WHERE m.organisation_id=$1 AND m.environment=$2 AND m.business_record_type='feedback' AND m.business_record_id=$3 ORDER BY m.created_at DESC`,
    [this.organisationId, this.environment, id])).rows.map(item => ({ id: item.id, template: item.template_key, subject: item.subject, status: item.status, createdAt: item.created_at, updatedAt: item.status_updated_at }));
    return { ...requestView(row), versions, followUps, emails };
  }

  async planRecipients(planId) {
    const plan = (await this.pool.query("SELECT id,reference,title,stage,status,end_date::text AS end_date,cancelled_at,archived_at,approved_revision_id,proposal_snapshot_revision_id FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2",
      [this.organisationId, planId])).rows[0];
    if (!plan) throw new FeedbackError(404, "not_found", "Travel plan not found.");
    const { rows: requests } = await this.pool.query(`SELECT ${requestColumns} FROM twe.feedback_requests r ${requestJoins} WHERE r.organisation_id=$1 AND r.environment=$2 AND r.plan_id=$3 ORDER BY r.recipient_name`,
      [this.organisationId, this.environment, planId]);
    const { rows: travellers } = await this.pool.query(`SELECT DISTINCT ON (email) email,name FROM (
        SELECT s.recipient_email AS email,s.recipient_name AS name,s.created_at FROM twe.travel_pack_shares s WHERE s.organisation_id=$1 AND s.plan_id=$2 AND s.environment=$3 AND s.first_sent_at IS NOT NULL
        UNION ALL
        SELECT pp.email,pp.name,pp.created_at FROM twe.proposal_participants pp
        JOIN twe.proposal_participant_decisions d ON d.organisation_id=pp.organisation_id AND d.plan_id=pp.plan_id AND d.revision_id=pp.revision_id AND d.participant_id=pp.id AND d.decision='accepted'
        WHERE pp.organisation_id=$1 AND pp.plan_id=$2
      ) t ORDER BY email,created_at DESC`, [this.organisationId, planId, this.environment]);
    const finished = Date.parse(plan.end_date + "T00:00:00Z") + 86_400_000 <= Date.now();
    const live = requests.filter(row => row.status !== "cancelled");
    return {
      tripFinished: finished, cancelled: Boolean(plan.cancelled_at),
      requests: requests.map(requestView),
      notRequested: travellers.filter(person => !live.some(row => row.recipient_email === person.email)).map(person => ({ email: person.email, name: person.name })),
    };
  }

  async sendForPlan(planId, email, actor, requestId) {
    return transaction(this.pool, async client => {
      const plan = (await client.query("SELECT id,title,destination,end_date::text AS end_date,cancelled_at,archived_at FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2 FOR UPDATE",
        [this.organisationId, planId])).rows[0];
      if (!plan) throw new FeedbackError(404, "not_found", "Travel plan not found.");
      if (plan.cancelled_at || plan.archived_at) throw new FeedbackError(409, "trip_cancelled", "This trip is cancelled or archived.");
      if (Date.parse(plan.end_date + "T00:00:00Z") + 86_400_000 > Date.now()) throw new FeedbackError(409, "trip_not_finished", "Feedback can be requested once the trip has ended.");
      const recipients = await this.planRecipients(planId);
      const person = recipients.notRequested.find(item => item.email === email);
      if (!person) throw new FeedbackError(409, "already_requested", "This traveller already has a feedback request. Resend it instead.");
      const settings = await this.settings(client);
      const id = randomUUID();
      await client.query(`INSERT INTO twe.feedback_requests(id,organisation_id,environment,plan_id,source,recipient_email,recipient_name,trip_label,destination,trip_end_date,status,due_at,created_by)
        VALUES($1,$2,$3,$4,'manual',$5,$6,$7,$8,$9,'scheduled',now(),$10)`, [id, this.organisationId, this.environment, planId, person.email, person.name, plan.title, plan.destination, plan.end_date, actor.id]);
      const sent = await this.#markSent(client, await this.#lockRequest(client, id), settings, false);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "feedback.request_sent", recordId: id, requestId });
      return requestView(sent);
    });
  }

  async createStandalone(input, actor, requestId) {
    if (Date.parse(input.tripEndDate + "T00:00:00Z") + 86_400_000 > Date.now()) throw new FeedbackError(400, "validation_error", "Choose a trip that has ended.");
    return transaction(this.pool, async client => {
      if (input.enquiryId && !(await client.query("SELECT 1 FROM twe.enquiries WHERE organisation_id=$1 AND id=$2", [this.organisationId, input.enquiryId])).rowCount)
        throw new FeedbackError(404, "not_found", "Enquiry not found.");
      const settings = await this.settings(client);
      const id = randomUUID();
      try {
        await client.query("SAVEPOINT standalone");
        await client.query(`INSERT INTO twe.feedback_requests(id,organisation_id,environment,enquiry_id,source,recipient_email,recipient_name,trip_label,destination,trip_end_date,status,due_at,created_by)
          VALUES($1,$2,$3,$4,'standalone',$5,$6,$7,$8,$9,'scheduled',now(),$10)`, [id, this.organisationId, this.environment, input.enquiryId || null,
          input.recipientEmail.toLowerCase(), input.recipientName, input.tripLabel, input.destination || null, input.tripEndDate, actor.id]);
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT standalone");
        if (error?.code === "23505") throw new FeedbackError(409, "already_requested", "This traveller already has a feedback request for that trip.");
        throw error;
      }
      const sent = await this.#markSent(client, await this.#lockRequest(client, id), settings, false);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "feedback.request_sent", recordId: id, requestId });
      return requestView(sent);
    });
  }

  async act(id, action, actor, requestId) {
    return transaction(this.pool, async client => {
      const request = await this.#lockRequest(client, id);
      if (!request) throw new FeedbackError(404, "not_found", "Feedback not found.");
      const settings = await this.settings(client);
      if (action === "send") {
        if (request.status !== "scheduled") throw new FeedbackError(409, "conflict", "This request has already been sent.");
        await this.#markSent(client, request, settings, false);
      } else if (action === "resend") {
        if (!["sent", "expired"].includes(request.status)) throw new FeedbackError(409, "conflict", request.status === "submitted" ? "This traveller has already replied." : "Only sent requests can be resent.");
        await this.#markSent(client, request, settings, true);
      } else if (action === "cancel") {
        if (!["scheduled", "sent"].includes(request.status)) throw new FeedbackError(409, "conflict", "Only pending requests can be cancelled.");
        await client.query("UPDATE twe.feedback_requests SET status='cancelled',cancelled_at=now(),cancelled_by=$3,next_reminder_at=NULL,updated_at=now() WHERE organisation_id=$1 AND id=$2",
          [this.organisationId, id, actor.id]);
        await this.#cancelQueued(client, [id]);
      }
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "feedback.request_" + action, recordId: id, requestId });
      return null;
    }).then(() => this.detail(id));
  }

  async addFollowUp(id, input, actor, requestId) {
    await transaction(this.pool, async client => {
      if (!await this.#lockRequest(client, id)) throw new FeedbackError(404, "not_found", "Feedback not found.");
      await client.query("INSERT INTO twe.feedback_followups(id,organisation_id,request_id,status,note,actor_id) VALUES($1,$2,$3,$4,$5,$6)",
        [randomUUID(), this.organisationId, id, input.status, input.note || null, actor.id]);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "feedback.follow_up_" + input.status, recordId: id, requestId });
    });
    return this.detail(id);
  }

  async setTripCancelled(planId, cancelled, actor, requestId) {
    return transaction(this.pool, async client => {
      const plan = (await client.query("SELECT id,cancelled_at FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2 FOR UPDATE", [this.organisationId, planId])).rows[0];
      if (!plan) throw new FeedbackError(404, "not_found", "Travel plan not found.");
      if (Boolean(plan.cancelled_at) === cancelled) return { cancelled };
      await client.query("UPDATE twe.travel_plans SET cancelled_at=$3,cancelled_by=$4,updated_at=now() WHERE organisation_id=$1 AND id=$2",
        [this.organisationId, planId, cancelled ? new Date() : null, cancelled ? actor.id : null]);
      if (cancelled) {
        const { rows } = await client.query(`UPDATE twe.feedback_requests SET status='cancelled',cancelled_at=now(),cancelled_by=$3,next_reminder_at=NULL,updated_at=now()
          WHERE organisation_id=$1 AND environment=$4 AND plan_id=$2 AND status IN ('scheduled','sent') RETURNING id`, [this.organisationId, planId, actor.id, this.environment]);
        if (rows.length) await this.#cancelQueued(client, rows.map(row => row.id));
      }
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: cancelled ? "travel_plan.trip_cancelled" : "travel_plan.trip_restored", recordId: planId, requestId });
      return { cancelled };
    });
  }

  // Response rate counts unique travellers who were asked, not emails sent.
  async summary({ from, to } = {}) {
    const values = [this.organisationId, this.environment, from || null, to || null];
    const period = (column) => `($3::date IS NULL OR ${column}>=$3::date) AND ($4::date IS NULL OR ${column}<$4::date+1)`;
    const current = `SELECT DISTINCT ON (x.request_id) x.* FROM twe.feedback_responses x WHERE x.organisation_id=$1 ORDER BY x.request_id,x.version DESC`;
    const head = (await this.pool.query(`WITH cur AS (${current})
      SELECT
        (SELECT round(avg(c.rating)::numeric,2) FROM cur c JOIN twe.feedback_requests r ON r.id=c.request_id WHERE r.environment=$2 AND ${period("r.submitted_at")}) AS average,
        (SELECT count(*) FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND r.status='submitted' AND ${period("r.submitted_at")}) AS received,
        (SELECT count(DISTINCT (coalesce(r.plan_id::text,r.trip_label),r.recipient_email)) FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND r.status<>'cancelled' AND (r.sent_at IS NOT NULL OR r.submitted_at IS NOT NULL) AND ${period("coalesce(r.sent_at,r.submitted_at)")}) AS asked,
        (SELECT count(DISTINCT (coalesce(r.plan_id::text,r.trip_label),r.recipient_email)) FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND r.status='submitted' AND ${period("coalesce(r.sent_at,r.submitted_at)")}) AS answered,
        (SELECT count(*) FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND r.status IN ('scheduled','sent')) AS pending,
        (SELECT count(*) FROM twe.review_publications pub WHERE pub.organisation_id=$1 AND pub.environment=$2 AND pub.status='awaiting_approval') AS awaiting,
        (SELECT count(*) FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2
          AND (SELECT f.status FROM twe.feedback_followups f WHERE f.organisation_id=r.organisation_id AND f.request_id=r.id AND f.status<>'note' ORDER BY f.created_at DESC LIMIT 1)='follow_up') AS follow_up`, values)).rows[0];
    const distribution = (await this.pool.query(`WITH cur AS (${current}) SELECT c.rating,count(*)::int AS count FROM cur c JOIN twe.feedback_requests r ON r.id=c.request_id
      WHERE r.environment=$2 AND ${period("r.submitted_at")} GROUP BY c.rating`, values)).rows;
    const trend = (await this.pool.query(`SELECT to_char(date_trunc('month',m),'YYYY-MM') AS month,
        (SELECT count(*)::int FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND date_trunc('month',r.sent_at)=m) AS requested,
        (SELECT count(*)::int FROM twe.feedback_requests r WHERE r.organisation_id=$1 AND r.environment=$2 AND date_trunc('month',r.submitted_at)=m) AS responded
      FROM generate_series(date_trunc('month',COALESCE($3::date,now()-interval '11 months')),date_trunc('month',COALESCE($4::date,now())),interval '1 month') m`, values)).rows;
    const byDestination = (await this.pool.query(`WITH cur AS (${current}) SELECT coalesce(r.destination,'Not set') AS label,count(*)::int AS count,round(avg(c.rating)::numeric,2) AS average
      FROM cur c JOIN twe.feedback_requests r ON r.id=c.request_id WHERE r.environment=$2 AND ${period("r.submitted_at")} GROUP BY 1 ORDER BY count DESC,label LIMIT 12`, values)).rows;
    const byTrip = (await this.pool.query(`WITH cur AS (${current}) SELECT r.trip_label AS label,r.plan_id,count(*)::int AS count,round(avg(c.rating)::numeric,2) AS average
      FROM cur c JOIN twe.feedback_requests r ON r.id=c.request_id WHERE r.environment=$2 AND ${period("r.submitted_at")} GROUP BY 1,2 ORDER BY count DESC,label LIMIT 12`, values)).rows;
    const asked = Number(head.asked), answered = Number(head.answered);
    return {
      averageRating: head.average === null ? null : Number(head.average), received: Number(head.received),
      responseRate: asked ? Math.round(answered / asked * 1000) / 10 : null, asked, answered,
      pending: Number(head.pending), awaitingApproval: Number(head.awaiting), followUp: Number(head.follow_up),
      distribution: [1, 2, 3, 4, 5].map(rating => ({ rating, count: distribution.find(row => row.rating === rating)?.count || 0 })),
      trend, byDestination: byDestination.map(row => ({ ...row, average: Number(row.average) })),
      byTrip: byTrip.map(row => ({ label: row.label, planId: row.plan_id, count: row.count, average: Number(row.average) })),
    };
  }

  // Daily: private notes older than 24 months go, unless follow-up is open.
  async retention() {
    const purged = (await this.pool.query(`UPDATE twe.feedback_responses x SET private_note=NULL,private_note_purged_at=now()
      FROM twe.feedback_requests r WHERE x.organisation_id=$1 AND r.organisation_id=x.organisation_id AND r.id=x.request_id AND r.environment=$2
        AND x.private_note IS NOT NULL AND x.submitted_at<now()-interval '24 months'
        AND COALESCE((SELECT f.status FROM twe.feedback_followups f WHERE f.organisation_id=r.organisation_id AND f.request_id=r.id AND f.status<>'note' ORDER BY f.created_at DESC LIMIT 1),'')<>'follow_up'`,
    [this.organisationId, this.environment])).rowCount;
    const pruned = (await this.pool.query(`DELETE FROM twe.feedback_outbox WHERE organisation_id=$1 AND environment=$2 AND delivery_status IN ('sent','failed','cancelled') AND created_at<now()-interval '180 days'`,
      [this.organisationId, this.environment])).rowCount;
    return { purged, pruned };
  }
}
