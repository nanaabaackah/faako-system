import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { amendmentEligible, amendmentTransition,mergeProposalIntoPack } from "./amendments.js";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { enqueueReviewNotification } from "../notifications/review-notifications.js";
import { hasPermission } from "../auth/permissions.js";
import { TravelPlanPayments, assertPackDeposit, assertPackDelivery, ledgerAmountSql } from "./payments.js";
import { ProposalParticipants, assertGroupAccepted } from "./participants.js";
import { TravelPlanError, travelPlanBodySchema, travelPlanReferences } from "./schema.js";
import { chosenOptionIds, conversionSummary, packBodyFromProposal } from "./conversion.js";
import { assertTripOpen, confirmedTripSql, lifecycleColumns, tripLifecycleSql, tripOverdueSql, TRIP_LIFECYCLES } from "./lifecycle.js";
import { ProposalGroupOnlyError, assertProposalAllowed, enquiryIsGroup, proposalAllowed, proposalAllowedSql, groupTripSql, groupTripSwitchableSql, groupTravellersSql } from "./trip-type.js";

const referenceFor = (id) => `TP-${id.replaceAll("-", "").slice(0, 12).toUpperCase()}`;

// A group status of "declined" or "viewed" can hide that somebody asked for
// changes to the current version. Stored statuses are unchanged; staff see this.
const changesRequested = `(p.stage='proposal' AND p.status IN ('sent','viewed','declined') AND EXISTS (
  SELECT 1 FROM twe.proposal_participant_decisions d WHERE d.organisation_id=p.organisation_id AND d.plan_id=p.id
    AND d.revision_id=p.approved_revision_id AND d.decision='changes_requested'))`;

export class TravelPlanRepository {
  constructor(pool, organisationId) { this.pool = pool; this.organisationId = organisationId; }

  assertActor(actor) {
    if (!actor?.id || actor.organisationId !== this.organisationId) throw new TravelPlanError(403, "permission_error", "Organisation access denied.");
  }

  async requirePlanningDeposit(client, plan) {
    if (plan.stage !== "pack") return;
    const { summary } = await new TravelPlanPayments(this.pool, this.organisationId).state(client, plan.id);
    assertPackDeposit(plan, summary);
  }

  // Delivery callers must hold the same plan row lock until their transaction commits.
  async requirePackDelivery(client, plan) {
    assertPackDelivery(plan, { fullyPaid: true });
    const { summary } = await new TravelPlanPayments(this.pool, this.organisationId).state(client, plan.id);
    assertPackDelivery(plan, summary);
  }

  async validateSource(client, sourceKind, sourceId) {
    if (sourceKind === "scratch") return { sourceEnquiryId: null, sourceTemplateId: null };
    const table = sourceKind === "enquiry" ? "enquiries" : "travel_plan_templates";
    const condition = sourceKind === "template" ? " AND approved_revision_id IS NOT NULL AND archived_at IS NULL" : "";
    const result = await client.query(`SELECT id FROM twe.${table} WHERE organisation_id=$1 AND id=$2${condition} FOR SHARE`, [this.organisationId, sourceId]);
    if (!result.rowCount) throw new TravelPlanError(404, "not_found", sourceKind === "enquiry" ? "Enquiry not found." : "Approved template not found.");
    return { sourceEnquiryId: sourceKind === "enquiry" ? sourceId : null, sourceTemplateId: sourceKind === "template" ? sourceId : null };
  }

  async validateReferences(client, body, planId=null,stage=null) {
    const { mediaIds, documentIds } = travelPlanReferences(body);
    if (mediaIds.length) {
      const result = await client.query("SELECT id FROM twe.media WHERE organisation_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL AND ($3::text IS DISTINCT FROM 'pack' OR asset_kind='photo') FOR SHARE", [this.organisationId, mediaIds,stage]);
      if (result.rowCount !== mediaIds.length) throw new TravelPlanError(400, "validation_error", "Choose available images from this organisation.");
    }
    if (documentIds.length) {
      if(!planId||stage!=="pack")throw new TravelPlanError(400,"validation_error","Booking attachments belong to an existing travel pack.");
      const result = await client.query("SELECT id,classification FROM twe.travel_documents WHERE organisation_id=$1 AND id=ANY($2::uuid[]) AND plan_id=$3 AND booking_kind IS NOT NULL AND status='available' AND classification='standard' FOR SHARE", [this.organisationId, documentIds,planId]);
      if (result.rowCount !== documentIds.length) throw new TravelPlanError(400, "validation_error", "Choose available travel documents from this organisation.");
      const classifications = new Map(result.rows.map((row) => [row.id, row.classification]));
      for (const section of body.sections.filter((item) => item.type === "documents")) for (const item of section.content.items) {
        if (item.classification !== "standard" || classifications.get(item.documentId) !== item.classification) throw new TravelPlanError(400, "validation_error", "Only standard travel booking attachments are permitted.");
      }
    }
  }

  async create({ sourceKind, sourceId, body, stage = "proposal" }, actor, requestId) {
    this.assertActor(actor);
    if (!['proposal','pack'].includes(stage)) throw new TravelPlanError(400, "validation_error", "Choose a valid plan type.");
    const validated = travelPlanBodySchema.parse(body);
    return transaction(this.pool, async (client) => {
      const source = await this.validateSource(client, sourceKind, sourceId);
      if (stage === "proposal" && source.sourceEnquiryId && !await enquiryIsGroup(client, this.organisationId, source.sourceEnquiryId)) throw new ProposalGroupOnlyError(source.sourceEnquiryId);
      await this.validateReferences(client, validated,null,stage);
      const planId = randomUUID();
      const revisionId = randomUUID();
      const reference = referenceFor(planId);
      await client.query(`INSERT INTO twe.travel_plans
        (id,organisation_id,reference,source_kind,source_enquiry_id,source_template_id,title,destination,start_date,end_date,currency,version,created_by,updated_by,stage)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,1,$12,$12,$13)`,
      [planId, this.organisationId, reference, sourceKind, source.sourceEnquiryId, source.sourceTemplateId, validated.trip.title, validated.trip.destination, validated.trip.startDate, validated.trip.endDate, validated.trip.currency, actor.id, stage]);
      await client.query("INSERT INTO twe.travel_plan_revisions(id,organisation_id,plan_id,version,stage,body,created_by) VALUES($1,$2,$3,1,$4,$5,$6)", [revisionId, this.organisationId, planId, stage, validated, actor.id]);
      await client.query("UPDATE twe.travel_plans SET draft_revision_id=$1 WHERE organisation_id=$2 AND id=$3", [revisionId, this.organisationId, planId]);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "travel_plan.created", recordId: planId, requestId });
      return { id: planId, reference, stage, status: "draft", version: 1, body: validated };
    });
  }

  async summary() {
    const result = await this.pool.query(
      "SELECT stage,status,count(*)::int AS count FROM twe.travel_plans WHERE organisation_id=$1 AND archived_at IS NULL GROUP BY stage,status",
      [this.organisationId],
    );
    const counts = { proposal: { total: 0, statuses: {} }, pack: { total: 0, statuses: {} } };
    for (const row of result.rows) {
      if (!Object.hasOwn(counts, row.stage)) continue;
      counts[row.stage].total += row.count;
      counts[row.stage].statuses[row.status] = row.count;
    }
    // Trips by lifecycle, and how many are past their automatic completion date.
    const lifecycle = await this.pool.query(`SELECT ${tripLifecycleSql("p")} AS lifecycle,count(*)::int AS count,count(*) FILTER (WHERE ${tripOverdueSql("p")})::int AS overdue
      FROM twe.travel_plans p WHERE p.organisation_id=$1 AND p.archived_at IS NULL GROUP BY 1`, [this.organisationId]);
    counts.lifecycle = { ...Object.fromEntries(TRIP_LIFECYCLES.map(key => [key, 0])), overdue: 0 };
    for (const row of lifecycle.rows) {
      if (!Object.hasOwn(counts.lifecycle, row.lifecycle) || row.lifecycle === "overdue") continue;
      counts.lifecycle[row.lifecycle] = row.count;
      counts.lifecycle.overdue += row.overdue;
    }
    return counts;
  }

  // What staff should act on next, for the dashboard. Organisation-scoped and
  // read-only; each list is capped so the dashboard stays light.
  async attention({ limit = 6, upcomingDays = 30 } = {}) {
    const columns = "p.reference,p.stage,p.status,p.amendment_status,p.title,p.destination,p.start_date::text AS start_date,p.end_date::text AS end_date,p.related_pack_id IS NOT NULL AS has_pack";
    const live = "p.organisation_id=$1 AND p.archived_at IS NULL";
    const query = async (where, order, { extra = "", joins = "", values = [] } = {}) => {
      const { rows } = await this.pool.query(`SELECT ${columns}${extra}, count(*) OVER()::int AS total FROM twe.travel_plans p ${joins}
        WHERE ${live} AND ${where} ORDER BY ${order} LIMIT $2`, [this.organisationId, limit, ...values]);
      return { total: rows[0]?.total ?? 0, items: rows.map(row => { const item = { ...row }; delete item.total; return item; }) };
    };
    const ledgerJoins = `JOIN LATERAL (SELECT ft.currency,ft.fee_minor,ft.deposit_minor FROM twe.travel_plan_fee_terms ft
            WHERE ft.organisation_id=p.organisation_id AND ft.plan_id=p.id ORDER BY ft.version DESC LIMIT 1) t ON true
          LEFT JOIN LATERAL (SELECT sum(${ledgerAmountSql("pp")}) AS amount
            FROM twe.travel_plan_payments pp WHERE pp.organisation_id=p.organisation_id AND pp.plan_id=p.id) paid ON true`;
    const [reviews, responses, payments, upcoming, credit, closeout] = await Promise.all([
      query("(p.status='ready_for_review' OR p.amendment_status='ready_for_review')", "p.updated_at ASC,p.id"),
      query(`(${changesRequested} OR (p.stage='proposal' AND p.status='accepted' AND p.amendment_status IS NULL))`, "p.client_updated_at DESC NULLS LAST,p.updated_at DESC,p.id",
        { extra: `,${changesRequested} AS changes_requested` }),
      query("p.status NOT IN ('declined','expired') AND t.fee_minor > COALESCE(paid.amount,0)", "p.start_date ASC NULLS LAST,p.id", {
        extra: ",t.currency,t.fee_minor::text AS fee_minor,t.deposit_minor::text AS deposit_minor,COALESCE(paid.amount,0)::text AS paid_minor",
        joins: ledgerJoins,
      }),
      query("p.start_date BETWEEN current_date AND current_date + $3::int AND (p.stage='pack' OR p.status='accepted')", "p.start_date ASC,p.id", { values: [upcomingDays] }),
      // Money held above the planning fee is owed back or agreed as credit whatever the
      // plan's status, so declined and expired plans are listed too.
      query("COALESCE(paid.amount,0) > t.fee_minor", "p.updated_at ASC,p.id", {
        extra: ",t.currency,(COALESCE(paid.amount,0) - t.fee_minor)::text AS credit_minor",
        joins: ledgerJoins,
      }),
      // Finished trips waiting to be closed out; those past the automatic
      // completion date (something blocks them) come first.
      query(`${tripLifecycleSql("p")}='awaiting_closeout'`, `${tripOverdueSql("p")} DESC,p.end_date ASC,p.id`, { extra: `,${tripOverdueSql("p")} AS overdue` }),
    ]);
    return {
      reviews, responses, upcoming, closeout,
      payments: { total: payments.total, items: payments.items.map(({ fee_minor, deposit_minor, paid_minor, ...row }) => {
        const fee = Number(fee_minor), deposit = Number(deposit_minor), paid = Number(paid_minor);
        return { ...row, balanceMinor: Math.max(0, fee - paid), awaitingDeposit: paid < deposit };
      }) },
      credit: { total: credit.total, items: credit.items.map(({ credit_minor, ...row }) => ({ ...row, creditMinor: Number(credit_minor) })) },
    };
  }

  async list({ stage, status, lifecycle, overdue, trips, limit = 50, offset = 0 } = {}) {
    const values = [this.organisationId];
    const clauses = ["p.organisation_id=$1", "p.archived_at IS NULL"];
    if (stage) { values.push(stage); clauses.push(`p.stage=$${values.length}`); }
    if (lifecycle) { values.push(lifecycle); clauses.push(`${tripLifecycleSql("p")}=$${values.length}`); }
    if (overdue) clauses.push(tripOverdueSql("p"));
    if (trips) clauses.push(confirmedTripSql("p"));
    // Filters match the label staff see, so each proposal appears under one status.
    if (status === "changes_requested") clauses.push(changesRequested);
    else if (status) { values.push(status); clauses.push(`p.status=$${values.length}`, `NOT ${changesRequested}`); }
    values.push(limit, offset);
    const result = await this.pool.query(`SELECT p.id,p.reference,p.stage,p.status,p.source_kind,p.title,p.destination,p.start_date::text AS start_date,p.end_date::text AS end_date,p.currency,p.version,p.updated_at,p.anonymised_at,p.retention_hold_at,
      p.amendment_status,p.client_updated_at,p.related_pack_id,p.approved_revision_id IS NOT NULL AS has_approved_revision,${changesRequested} AS changes_requested,
      ${lifecycleColumns("p")}
      FROM twe.travel_plans p WHERE ${clauses.join(" AND ")} ORDER BY p.updated_at DESC,p.id DESC LIMIT $${values.length - 1} OFFSET $${values.length}`, values);
    return result.rows;
  }

  async get(reference) {
    const result = await this.pool.query(`SELECT p.id,p.reference,p.stage,p.status,p.source_kind,p.source_enquiry_id,p.source_template_id,p.title,p.destination,p.start_date::text AS start_date,p.end_date::text AS end_date,p.currency,p.version,
      p.draft_revision_id,p.approved_revision_id,p.proposal_snapshot_revision_id,p.amendment_status,p.amendment_base_revision_id,p.related_pack_id,p.applied_proposal_id,p.applied_proposal_revision_id,p.client_updated_at,p.created_at,p.updated_at,p.anonymised_at,p.retention_hold_reason,p.retention_hold_at,r.body,${changesRequested} AS changes_requested,
      ${proposalAllowedSql("p")} AS proposal_allowed,
      ${groupTripSql("p")} AS group_trip, ${groupTravellersSql("p")} AS group_travellers,
      p.group_trip_marked, ${groupTripSwitchableSql("p")} AS group_trip_switchable,
      EXISTS (SELECT 1 FROM twe.proposal_shares s WHERE s.organisation_id=p.organisation_id AND s.plan_id=p.id) AS proposal_shared,
      ${lifecycleColumns("p")},p.completed_by,p.completion_note,p.cancelled_by,p.cancellation_reason,p.auto_complete_not_before
      FROM twe.travel_plans p JOIN twe.travel_plan_revisions r ON r.organisation_id=p.organisation_id AND r.plan_id=p.id AND r.id=p.draft_revision_id
      WHERE p.organisation_id=$1 AND p.reference=$2 AND p.archived_at IS NULL`, [this.organisationId, reference]);
    return result.rows[0] || null;
  }

  async history(reference) {
    const result = await this.pool.query(`SELECT r.version,r.stage,r.created_at,p.preferred_name,p.first_name,p.last_name
      FROM twe.travel_plan_revisions r JOIN twe.travel_plans t ON t.organisation_id=r.organisation_id AND t.id=r.plan_id
      LEFT JOIN twe.staff_profiles p ON p.organisation_id=r.organisation_id AND p.user_id=r.created_by
      WHERE t.organisation_id=$1 AND t.reference=$2 ORDER BY r.version DESC LIMIT 100`, [this.organisationId, reference]);
    return result.rows.map((row) => ({ version: row.version, stage: row.stage, created_at: row.created_at, actorName: row.preferred_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || "Staff member" }));
  }

  async startAmendment(reference, expectedVersion, actor, requestId) {
    this.assertActor(actor);
    if (!hasPermission(actor,"plans.write",this.organisationId)) throw new TravelPlanError(403,"permission_error","Editing requires travel plan write access.");
    return transaction(this.pool, async client => {
      const plan=(await client.query("SELECT id,stage,status,version,approved_revision_id,amendment_status FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL AND anonymised_at IS NULL FOR UPDATE",[this.organisationId,reference])).rows[0];
      this.assertTransition(plan,expectedVersion,plan?.status);
      await assertTripOpen(client,this.organisationId,plan.id);
      if (!amendmentEligible(plan)) throw new TravelPlanError(409,"conflict","This travel plan cannot be updated in its current state.");
      if (plan.stage==="proposal") await assertProposalAllowed(client,this.organisationId,plan.id);
      await this.requirePlanningDeposit(client,plan);
      const current=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,plan.approved_revision_id])).rows[0];
      if (!current) throw new TravelPlanError(409,"conflict","The approved revision is unavailable.");
      const version=plan.version+1, revisionId=randomUUID();
      const body=travelPlanBodySchema.parse(current.body);
      await client.query("INSERT INTO twe.travel_plan_revisions(id,organisation_id,plan_id,version,stage,body,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)",[revisionId,this.organisationId,plan.id,version,plan.stage,body,actor.id]);
      await client.query("UPDATE twe.travel_plans SET draft_revision_id=$3,version=$4,amendment_status='draft',amendment_base_revision_id=approved_revision_id,updated_by=$5,updated_at=now() WHERE organisation_id=$1 AND id=$2",[this.organisationId,plan.id,revisionId,version,actor.id]);
      await this.recordTransition(client,{...plan,status:"amendment_not_started"},{stage:plan.stage,status:"amendment_draft",revisionId},actor,requestId);
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.amendment_started",recordId:plan.id,requestId});
      return {reference,stage:plan.stage,status:plan.status,amendment_status:"draft",version,body,draft_revision_id:revisionId,approved_revision_id:plan.approved_revision_id};
    });
  }

  async startProposalAfterPack(reference,expectedVersion,actor,requestId) {
    this.assertActor(actor);
    if(!hasPermission(actor,"plans.write",this.organisationId))throw new TravelPlanError(403,"permission_error","Editing requires travel plan write access.");
    return transaction(this.pool,async client=>{
      const pack=(await client.query("SELECT * FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL AND anonymised_at IS NULL FOR UPDATE",[this.organisationId,reference])).rows[0];
      this.assertTransition(pack,expectedVersion,["approved","delivered"]);
      await assertTripOpen(client,this.organisationId,pack.id);
      if(pack.stage!=="pack"||!pack.proposal_snapshot_revision_id)throw new TravelPlanError(409,"conflict","This Travel Pack was not created from a group proposal.");
      await assertProposalAllowed(client,this.organisationId,pack.id);
      const existing=(await client.query("SELECT reference FROM twe.travel_plans WHERE organisation_id=$1 AND related_pack_id=$2 AND archived_at IS NULL ORDER BY created_at DESC LIMIT 1 FOR SHARE",[this.organisationId,pack.id])).rows[0];
      if(existing)throw new TravelPlanError(409,"conflict",`Continue the linked proposal ${existing.reference}.`);
      const source=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,pack.id,pack.proposal_snapshot_revision_id])).rows[0];
      if(!source)throw new TravelPlanError(409,"conflict","The accepted proposal revision is unavailable.");
      const body=travelPlanBodySchema.parse(source.body),planId=randomUUID(),revisionId=randomUUID(),newReference=referenceFor(planId);
      await client.query(`INSERT INTO twe.travel_plans
        (id,organisation_id,reference,stage,status,source_kind,source_enquiry_id,source_template_id,related_pack_id,title,destination,start_date,end_date,currency,version,created_by,updated_by)
        VALUES($1,$2,$3,'proposal','draft',$4,$5,$6,$7,$8,$9,$10,$11,$12,1,$13,$13)`,[planId,this.organisationId,newReference,pack.source_kind,pack.source_enquiry_id,pack.source_template_id,pack.id,body.trip.title,body.trip.destination,body.trip.startDate,body.trip.endDate,body.trip.currency,actor.id]);
      await client.query("INSERT INTO twe.travel_plan_revisions(id,organisation_id,plan_id,version,stage,body,created_by) VALUES($1,$2,$3,1,'proposal',$4,$5)",[revisionId,this.organisationId,planId,body,actor.id]);
      await client.query("UPDATE twe.travel_plans SET draft_revision_id=$3 WHERE organisation_id=$1 AND id=$2",[this.organisationId,planId,revisionId]);
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.post_pack_proposal_started",recordId:planId,requestId});
      return {id:planId,reference:newReference,stage:"proposal",status:"draft",version:1,body,related_pack_id:pack.id};
    });
  }

  async changeAmendment(reference,expectedVersion,action,actor,requestId) {
    this.assertActor(actor);
    return transaction(this.pool,async client=>{
      const plan=(await client.query("SELECT id,stage,status,version,approved_revision_id,draft_revision_id,amendment_status,updated_by FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL AND anonymised_at IS NULL FOR UPDATE",[this.organisationId,reference])).rows[0];
      this.assertTransition(plan,expectedVersion,plan?.status);
      await assertTripOpen(client,this.organisationId,plan.id);
      const canWrite=hasPermission(actor,"plans.write",this.organisationId);
      const canReview=hasPermission(actor,"plans.review.submit",this.organisationId);
      const canApprove=hasPermission(actor,"plans.approve",this.organisationId);
      const next=amendmentTransition(plan.amendment_status,action,{canWrite,canReview,canApprove});
      if (!next.allowed) throw new TravelPlanError(next.status,next.status===403?"permission_error":"conflict",next.message);
      if (action==="review"||action==="approve") await this.requirePlanningDeposit(client,plan);
      const draft=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,plan.draft_revision_id])).rows[0];
      const approved=(await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3",[this.organisationId,plan.id,plan.approved_revision_id])).rows[0];
      if (!draft||!approved) throw new TravelPlanError(409,"conflict","The revision is unavailable.");
      if (action==="review"||action==="approve") {
        const validated=travelPlanBodySchema.parse(draft.body);
        if(isDeepStrictEqual(validated,travelPlanBodySchema.parse(approved.body))) throw new TravelPlanError(409,"conflict","Make a change before submitting this update.");
        await this.validateReferences(client,validated,plan.id,plan.stage);
      }
      const revisionId=action==="discard"?plan.approved_revision_id:plan.draft_revision_id;
      await client.query("UPDATE twe.travel_plans SET amendment_status=$3::text,draft_revision_id=$4,amendment_base_revision_id=CASE WHEN $3::text IS NULL THEN NULL ELSE amendment_base_revision_id END,updated_by=$5,updated_at=now() WHERE organisation_id=$1 AND id=$2",[this.organisationId,plan.id,next.state,revisionId,actor.id]);
      await this.recordTransition(client,{...plan,status:"amendment_"+plan.amendment_status},{stage:plan.stage,status:next.state?"amendment_"+next.state:"amendment_discarded",revisionId},actor,requestId);
      await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.amendment_"+action,recordId:plan.id,requestId});
      const eventType=action==="review"?"review_requested":action==="approve"&&plan.amendment_status==="ready_for_review"?"approved":action==="return"&&plan.amendment_status==="ready_for_review"?"returned":null;
      if(eventType)await enqueueReviewNotification(client,{organisationId:this.organisationId,recordType:"travel_plan",recordId:plan.id,eventType,recipientId:plan.updated_by});
      return {reference,stage:plan.stage,status:plan.status,amendment_status:next.state,version:plan.version,body:travelPlanBodySchema.parse(action==="discard"?approved.body:draft.body),draft_revision_id:revisionId,approved_revision_id:plan.approved_revision_id};
    });
  }

  async save(reference, body, expectedVersion, actor, requestId) {
    this.assertActor(actor);
    const validated = travelPlanBodySchema.parse(body);
    return transaction(this.pool, async (client) => {
      const result = await client.query("SELECT id,stage,status,version,amendment_status FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL AND anonymised_at IS NULL FOR UPDATE", [this.organisationId, reference]);
      const plan = result.rows[0];
      if (!plan) throw new TravelPlanError(404, "not_found", "Travel plan not found.");
      if (plan.version !== expectedVersion) throw new TravelPlanError(409, "conflict", "This travel plan changed. Reload before saving.");
      await assertTripOpen(client,this.organisationId,plan.id);
      if ((plan.amendment_status || plan.status) !== "draft") throw new TravelPlanError(409, "conflict", "This travel plan cannot be edited in its current state.");
      await this.requirePlanningDeposit(client, plan);
      await this.validateReferences(client, validated,plan.id,plan.stage);
      const revisionId = randomUUID();
      const version = plan.version + 1;
      await client.query("INSERT INTO twe.travel_plan_revisions(id,organisation_id,plan_id,version,stage,body,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)", [revisionId, this.organisationId, plan.id, version, plan.stage, validated, actor.id]);
      if (plan.amendment_status==="draft") {
        // Keep published metadata, state and capability-bound revision unchanged.
        await client.query("UPDATE twe.travel_plans SET draft_revision_id=$3,version=$4,updated_by=$5,updated_at=now() WHERE organisation_id=$1 AND id=$2",[this.organisationId,plan.id,revisionId,version,actor.id]);
        await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.amendment_saved",recordId:plan.id,requestId});
        return {id:plan.id,reference,stage:plan.stage,status:plan.status,amendment_status:"draft",version,body:validated,draft_revision_id:revisionId};
      }
      await client.query(`UPDATE twe.travel_plans SET draft_revision_id=$1,version=$2,status='draft',title=$3,destination=$4,start_date=$5,end_date=$6,currency=$7,updated_by=$8,updated_at=now()
        WHERE organisation_id=$9 AND id=$10`, [revisionId, version, validated.trip.title, validated.trip.destination, validated.trip.startDate, validated.trip.endDate, validated.trip.currency, actor.id, this.organisationId, plan.id]);
      if (plan.status !== "draft") await this.recordTransition(client, plan, { stage: plan.stage, status: "draft", revisionId }, actor, requestId);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "travel_plan.saved", recordId: plan.id, requestId });
      return { id: plan.id, reference, stage: plan.stage, status: "draft", version, body: validated };
    });
  }

  async submitForReview(reference, expectedVersion, actor, requestId) {
    if (!hasPermission(actor, "plans.review.submit", this.organisationId)) throw new TravelPlanError(403, "permission_error", "Only an Editor can submit for review.");
    return this.changeStatus(reference, expectedVersion, "draft", "ready_for_review", actor, requestId, "travel_plan.review_requested");
  }

  async approve(reference, expectedVersion, actor, requestId) {
    if (!hasPermission(actor, "plans.approve", this.organisationId)) throw new TravelPlanError(403, "permission_error", "Approval requires Owner or Superadmin.");
    return transaction(this.pool, async (client) => {
      this.assertActor(actor);
      const result = await client.query("SELECT id,stage,status,version,draft_revision_id,updated_by,amendment_status FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL AND anonymised_at IS NULL FOR UPDATE", [this.organisationId, reference]);
      const plan = result.rows[0];
      this.assertTransition(plan, expectedVersion, ["draft", "ready_for_review"]);
      await assertTripOpen(client,this.organisationId,plan.id);
      if(plan.amendment_status)throw new TravelPlanError(409,"conflict","Use the update approval workflow.");
      await this.requirePlanningDeposit(client, plan);
      await client.query("UPDATE twe.travel_plans SET status='approved',approved_revision_id=draft_revision_id,client_updated_at=now(),updated_by=$1,updated_at=now() WHERE organisation_id=$2 AND id=$3", [actor.id, this.organisationId, plan.id]);
      await this.recordTransition(client, plan, { stage: plan.stage, status: "approved", revisionId: plan.draft_revision_id }, actor, requestId);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "travel_plan.approved", recordId: plan.id, requestId });
      if (plan.status === "ready_for_review") await enqueueReviewNotification(client, { organisationId: this.organisationId, recordType: "travel_plan", recordId: plan.id, eventType: "approved", recipientId: plan.updated_by });
      return { reference, stage: plan.stage, status: "approved", version: plan.version };
    });
  }

  async returnToDraft(reference, expectedVersion, actor, requestId) {
    if (!hasPermission(actor, "plans.approve", this.organisationId)) throw new TravelPlanError(403, "permission_error", "Returning a plan requires Owner or Superadmin.");
    return this.changeStatus(reference, expectedVersion, ["ready_for_review", "approved"], "draft", actor, requestId, "travel_plan.returned_to_draft");
  }

  // Decisions on the approved version: who accepted and which option they chose.
  async decisions(client, plan) {
    const { rows } = await client.query(`SELECT p.name,d.decision,d.selected_option_id::text AS selected_option_id FROM twe.proposal_participants p
      JOIN twe.proposal_participant_decisions d ON d.organisation_id=p.organisation_id AND d.plan_id=p.plan_id AND d.revision_id=p.revision_id AND d.participant_id=p.id
      WHERE p.organisation_id=$1 AND p.plan_id=$2 AND p.revision_id=$3 ORDER BY p.created_at,lower(p.name),p.id`, [this.organisationId, plan.id, plan.approved_revision_id]);
    return rows;
  }

  async approvedBody(client, plan) {
    const { rows } = await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3", [this.organisationId, plan.id, plan.approved_revision_id]);
    if (!rows[0]) throw new TravelPlanError(409, "conflict", "The accepted proposal revision is unavailable.");
    return travelPlanBodySchema.parse(rows[0].body);
  }

  // What converting would carry over, leave out and still need. Read only.
  async conversion(reference) {
    return transaction(this.pool, async (client) => {
      const plan = (await client.query("SELECT id,stage,approved_revision_id FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL", [this.organisationId, reference])).rows[0];
      if (!plan) throw new TravelPlanError(404, "not_found", "Travel plan not found.");
      if (plan.stage !== "proposal" || !plan.approved_revision_id) throw new TravelPlanError(409, "conflict", "Only an approved proposal can become a travel pack.");
      return conversionSummary(await this.approvedBody(client, plan), await this.decisions(client, plan));
    });
  }

  async convertAcceptedProposal(reference, expectedVersion, actor, requestId) {
    if (!hasPermission(actor, "plans.approve", this.organisationId)) throw new TravelPlanError(403, "permission_error", "Conversion requires Owner or Superadmin.");
    return transaction(this.pool, async (client) => {
      this.assertActor(actor);
      const result = await client.query("SELECT id,reference,stage,status,version,draft_revision_id,approved_revision_id,amendment_status,related_pack_id FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL AND anonymised_at IS NULL FOR UPDATE", [this.organisationId, reference]);
      const plan = result.rows[0];
      this.assertTransition(plan, expectedVersion, "accepted");
      await assertTripOpen(client,this.organisationId,plan.id);
      if(plan.amendment_status)throw new TravelPlanError(409,"conflict","Complete or discard the proposal update before creating a travel pack.");
      if (plan.stage !== "proposal" || !plan.approved_revision_id) throw new TravelPlanError(409, "conflict", "Only an accepted approved proposal can become a travel pack.");
      assertGroupAccepted(await new ProposalParticipants(this.pool, this.organisationId).state(client, plan));
      if(plan.related_pack_id) {
        const pack=(await client.query("SELECT id,reference,stage,status,version,approved_revision_id,amendment_status FROM twe.travel_plans WHERE organisation_id=$1 AND id=$2 AND archived_at IS NULL AND anonymised_at IS NULL FOR UPDATE",[this.organisationId,plan.related_pack_id])).rows[0];
        if(!pack||pack.stage!=="pack"||!pack.approved_revision_id||!['approved','delivered'].includes(pack.status)||pack.amendment_status)throw new TravelPlanError(409,"conflict","Complete the linked Travel Pack update before applying this proposal.");
        await assertTripOpen(client,this.organisationId,pack.id);
        const revisions=await client.query("SELECT id,body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND ((plan_id=$2 AND id=$3) OR (plan_id=$4 AND id=$5))",[this.organisationId,pack.id,pack.approved_revision_id,plan.id,plan.approved_revision_id]);
        const byId=new Map(revisions.rows.map(item=>[item.id,travelPlanBodySchema.parse(item.body)]));
        if(!byId.has(plan.approved_revision_id)||!byId.has(pack.approved_revision_id))throw new TravelPlanError(409,"conflict","The accepted proposal or published Travel Pack revision is unavailable.");
        const chosen=chosenOptionIds(await this.decisions(client,plan));
        const body=mergeProposalIntoPack(packBodyFromProposal(byId.get(plan.approved_revision_id),chosen),byId.get(pack.approved_revision_id));
        await this.validateReferences(client,body,pack.id,"pack");
        const revisionId=randomUUID(),version=pack.version+1;
        await client.query("INSERT INTO twe.travel_plan_revisions(id,organisation_id,plan_id,version,stage,body,created_by) VALUES($1,$2,$3,$4,'pack',$5,$6)",[revisionId,this.organisationId,pack.id,version,body,actor.id]);
        await client.query("UPDATE twe.travel_plans SET draft_revision_id=$3,version=$4,amendment_status='draft',amendment_base_revision_id=approved_revision_id,applied_proposal_id=$5,applied_proposal_revision_id=$6,updated_by=$7,updated_at=now() WHERE organisation_id=$1 AND id=$2",[this.organisationId,pack.id,revisionId,version,plan.id,plan.approved_revision_id,actor.id]);
        await this.recordTransition(client,{...pack,status:"proposal_update_accepted"},{stage:"pack",status:"amendment_draft",revisionId},actor,requestId);
        await appendAudit(client,{organisationId:this.organisationId,actorId:actor.id,action:"travel_plan.proposal_applied_to_pack",recordId:pack.id,requestId});
        return {reference:pack.reference,stage:"pack",status:pack.status,amendment_status:"draft",version,body,relatedProposalReference:plan.reference};
      }
      // Only the pricing options participants chose move into the pack. The
      // accepted proposal stays unchanged as the pack's proposal snapshot.
      const proposalBody = await this.approvedBody(client, plan);
      const packBody = packBodyFromProposal(proposalBody, chosenOptionIds(await this.decisions(client, plan)));
      const changed = !isDeepStrictEqual(packBody, proposalBody);
      const revisionId = changed ? randomUUID() : plan.draft_revision_id, version = changed ? plan.version + 1 : plan.version;
      if (changed) {
        await this.validateReferences(client, packBody, plan.id, "pack");
        await client.query("INSERT INTO twe.travel_plan_revisions(id,organisation_id,plan_id,version,stage,body,created_by) VALUES($1,$2,$3,$4,'pack',$5,$6)", [revisionId, this.organisationId, plan.id, version, packBody, actor.id]);
      }
      await client.query("UPDATE twe.travel_plans SET stage='pack',status='draft',proposal_snapshot_revision_id=approved_revision_id,approved_revision_id=NULL,draft_revision_id=$4,version=$5,updated_by=$1,updated_at=now() WHERE organisation_id=$2 AND id=$3", [actor.id, this.organisationId, plan.id, revisionId, version]);
      await this.recordTransition(client, plan, { stage: "pack", status: "draft", revisionId }, actor, requestId);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "travel_plan.converted_to_pack", recordId: plan.id, requestId });
      return { reference, stage: "pack", status: "draft", version, ...(changed ? { body: packBody } : {}) };
    });
  }

  // A proposal made from a non-group enquiry, before any client link went
  // out, becomes a draft travel plan (Travel Pack stage) with the same
  // content. It needs its own review and approval before delivery.
  // Marks a scratch or template pack as a group trip, or clears the mark. An
  // editing aid only: it changes which seat fields staff see, not the pack
  // content or its version, so it never conflicts with an open draft.
  async setGroupTrip(reference, groupTrip, actor, requestId) {
    this.assertActor(actor);
    if (!hasPermission(actor, "plans.write", this.organisationId)) throw new TravelPlanError(403, "permission_error", "Editing requires travel plan write access.");
    return transaction(this.pool, async (client) => {
      const plan = (await client.query(`SELECT p.id,p.group_trip_marked,${groupTripSwitchableSql("p")} AS switchable,r.body FROM twe.travel_plans p
        JOIN twe.travel_plan_revisions r ON r.organisation_id=p.organisation_id AND r.plan_id=p.id AND r.id=p.draft_revision_id
        WHERE p.organisation_id=$1 AND p.reference=$2 AND p.archived_at IS NULL AND p.anonymised_at IS NULL FOR UPDATE OF p`, [this.organisationId, reference])).rows[0];
      if (!plan) throw new TravelPlanError(404, "not_found", "Travel plan not found.");
      await assertTripOpen(client,this.organisationId,plan.id);
      if (!plan.switchable) throw new TravelPlanError(409, "conflict", "Only a travel pack made from scratch or a template can be marked as a group trip.");
      if (plan.group_trip_marked === groupTrip) return { reference, group_trip_marked: groupTrip, group_trip: groupTrip };
      // Turning it off would hide seats already entered, which the client would still see.
      if (!groupTrip && (plan.body.sections || []).some(section => section.type === "flights" && (section.content?.items || []).some(item => (item.seats || []).filter(seat => seat?.trim()).length > 1))) {
        throw new TravelPlanError(409, "conflict", "Clear the extra seat boxes on each flight before turning off Group trip.");
      }
      await client.query("UPDATE twe.travel_plans SET group_trip_marked=$3,updated_by=$4,updated_at=now() WHERE organisation_id=$1 AND id=$2", [this.organisationId, plan.id, groupTrip, actor.id]);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: groupTrip ? "travel_plan.group_trip_marked" : "travel_plan.group_trip_cleared", recordId: plan.id, requestId });
      return { reference, group_trip_marked: groupTrip, group_trip: groupTrip };
    });
  }

  async turnIntoTravelPlan(reference, expectedVersion, actor, requestId) {
    this.assertActor(actor);
    if (!hasPermission(actor, "plans.write", this.organisationId)) throw new TravelPlanError(403, "permission_error", "Editing requires travel plan write access.");
    return transaction(this.pool, async (client) => {
      const plan = (await client.query("SELECT id,stage,status,version,draft_revision_id,amendment_status,related_pack_id FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL AND anonymised_at IS NULL FOR UPDATE", [this.organisationId, reference])).rows[0];
      this.assertTransition(plan, expectedVersion, ["draft", "ready_for_review", "approved"]);
      await assertTripOpen(client,this.organisationId,plan.id);
      if (plan.stage !== "proposal" || plan.amendment_status || plan.related_pack_id) throw new TravelPlanError(409, "conflict", "Only a proposal that has not been sent can become a travel plan.");
      const shared = await client.query("SELECT 1 FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 LIMIT 1", [this.organisationId, plan.id]);
      if (shared.rowCount) throw new TravelPlanError(409, "conflict", "This proposal has already been sent, so it stays a proposal.");
      if (await proposalAllowed(client, this.organisationId, plan.id)) throw new TravelPlanError(409, "conflict", "Group proposals become travel packs once everyone accepts.");
      const current = (await client.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND plan_id=$2 AND id=$3", [this.organisationId, plan.id, plan.draft_revision_id])).rows[0];
      if (!current) throw new TravelPlanError(409, "conflict", "The current draft is unavailable.");
      const body = travelPlanBodySchema.parse(current.body);
      await this.validateReferences(client, body, plan.id, "pack");
      const revisionId = randomUUID(), version = plan.version + 1;
      await client.query("INSERT INTO twe.travel_plan_revisions(id,organisation_id,plan_id,version,stage,body,created_by) VALUES($1,$2,$3,$4,'pack',$5,$6)", [revisionId, this.organisationId, plan.id, version, body, actor.id]);
      await client.query("UPDATE twe.travel_plans SET stage='pack',status='draft',approved_revision_id=NULL,draft_revision_id=$3,version=$4,updated_by=$5,updated_at=now() WHERE organisation_id=$1 AND id=$2", [this.organisationId, plan.id, revisionId, version, actor.id]);
      await this.recordTransition(client, plan, { stage: "pack", status: "draft", revisionId }, actor, requestId);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "travel_plan.turned_into_travel_plan", recordId: plan.id, requestId });
      return { reference, stage: "pack", status: "draft", version, body, approved_revision_id: null, draft_revision_id: revisionId };
    });
  }

  async changeStatus(reference, expectedVersion, fromStatus, toStatus, actor, requestId, action) {
    return transaction(this.pool, async (client) => {
      this.assertActor(actor);
      const result = await client.query("SELECT id,stage,status,version,draft_revision_id,updated_by,amendment_status FROM twe.travel_plans WHERE organisation_id=$1 AND reference=$2 AND archived_at IS NULL AND anonymised_at IS NULL FOR UPDATE", [this.organisationId, reference]);
      const plan = result.rows[0];
      this.assertTransition(plan, expectedVersion, fromStatus);
      await assertTripOpen(client,this.organisationId,plan.id);
      if(plan.amendment_status)throw new TravelPlanError(409,"conflict","Use the existing update workflow.");
      if (toStatus === "ready_for_review") await this.requirePlanningDeposit(client, plan);
      if (toStatus === "draft" && plan.stage === "proposal" && plan.status === "approved") {
        const pending=await client.query("SELECT 1 FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 AND revoked_at IS NULL AND expires_at>now() LIMIT 1",[this.organisationId,plan.id]);
        if (pending.rowCount) throw new TravelPlanError(409,"conflict","Revoke active proposal links before returning to draft.");
      }
      if (toStatus==="draft" && plan.stage==="pack" && plan.status==="approved") {
        const active=await client.query("SELECT 1 FROM twe.travel_pack_shares WHERE organisation_id=$1 AND plan_id=$2 AND revoked_at IS NULL AND expires_at>now() LIMIT 1",[this.organisationId,plan.id]);
        if (active.rowCount) throw new TravelPlanError(409,"conflict","Revoke active travel pack links before returning to draft.");
      }
      await client.query("UPDATE twe.travel_plans SET status=$1,approved_revision_id=CASE WHEN $1='draft' THEN NULL ELSE approved_revision_id END,updated_by=$2,updated_at=now() WHERE organisation_id=$3 AND id=$4", [toStatus, actor.id, this.organisationId, plan.id]);
      await this.recordTransition(client, plan, { stage: plan.stage, status: toStatus, revisionId: plan.draft_revision_id }, actor, requestId);
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action, recordId: plan.id, requestId });
      if (toStatus === "ready_for_review" || (toStatus === "draft" && plan.status === "ready_for_review")) await enqueueReviewNotification(client, { organisationId: this.organisationId, recordType: "travel_plan", recordId: plan.id, eventType: toStatus === "ready_for_review" ? "review_requested" : "returned", recipientId: plan.updated_by });
      return { reference, stage: plan.stage, status: toStatus, version: plan.version };
    });
  }

  assertTransition(plan, expectedVersion, expectedStatus) {
    if (!plan) throw new TravelPlanError(404, "not_found", "Travel plan not found.");
    if (plan.version !== expectedVersion) throw new TravelPlanError(409, "conflict", "This travel plan changed. Reload before continuing.");
    const allowed = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
    if (!allowed.includes(plan.status)) throw new TravelPlanError(409, "conflict", `Travel plan must be ${allowed.map(status => status.replaceAll("_", " ")).join(" or ")} before continuing.`);
  }

  async recordTransition(client, from, to, actor, requestId) {
    await client.query(`INSERT INTO twe.travel_plan_transitions(id,organisation_id,plan_id,from_stage,to_stage,from_status,to_status,revision_id,actor_id,request_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [randomUUID(), this.organisationId, from.id, from.stage, to.stage, from.status, to.status, to.revisionId, actor.id, requestId]);
  }
}
