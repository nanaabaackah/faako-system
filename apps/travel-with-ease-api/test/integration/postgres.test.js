import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { createDatabase, transaction, verifyDatabaseIdentity } from "../../src/db/database.js";
import { migrate, readMigrations } from "../../src/db/migrations.js";
import { PostgresLeadRepository } from "../../src/db/repository.js";
import { PostgresAuthStore } from "../../src/auth/store.js";
import { ContentRepository } from "../../src/content/repository.js";
import { MediaService } from "../../src/media/service.js";
import sharp from "sharp";
import { NotificationOutbox } from "../../src/notifications/outbox.js";
import { PublicationRepository, manifestDigest } from "../../src/content/publication.js";
import { preparePublication } from "../../src/content/artifact.js";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Administration } from "../../src/auth/administration.js";
import { readActivity } from "../../src/auth/activity.js";
import { TutorialService } from "../../src/onboarding/service.js";
import { Invitations } from "../../src/onboarding/invitations.js";
import { invitationEmailCode, readInvitationDeliveryConfig } from "../../src/onboarding/invitation-email.js";
import { InvitationDeliveryOutbox } from "../../src/notifications/invitations.js";
import { DETAILED_FORM_ID, defaultDetailedDefinition } from "../../src/enquiries/questionnaires/configuration.js";
import { IntakeConfiguration } from "../../src/enquiries/intake-configuration.js";
import { defaultIntakeDefinition, validateIntakeAdditionalAnswers } from "../../src/enquiries/intake-definition.js";
import { EmailTemplates } from "../../src/notifications/templates.js";
import { activeTransactionalCopy, transactionalDefaults } from "../../src/notifications/transactional-templates.js";
import { defaultEnquiryCopy, defaultInvitationCopy } from "../../src/notifications/enquiry-template.js";
import { configuredSmartEnquirySchema, configuredQuestionnaireSnapshot, smartEnquirySchema } from "../../src/enquiries/questionnaire-validation.js";
import { QUESTIONNAIRE_ID, QUESTIONNAIRE_VERSION, applicableQuestionIds, questions } from "../../src/enquiries/questionnaires/index.js";
import { ContentPromotionImporter, createPromotionBundle } from "../../src/content/promotion.js";
import { approvedEditorCopy } from "@faako/validation";
import { pageNames } from "../../src/content/schema.js";
import { TravelPlanRepository } from "../../src/travel-plans/repository.js";
import { ProposalDecisions } from "../../src/travel-plans/proposal-decisions.js";
import { ProposalParticipants } from "../../src/travel-plans/participants.js";
import { ProposalDelivery } from "../../src/travel-plans/proposal-delivery.js";
import { TravelPackDelivery } from "../../src/travel-plans/pack-delivery.js";
import { TravelPlanAmendmentPublication } from "../../src/travel-plans/amendment-publication.js";
import { createProposalCapabilities } from "../../src/travel-plans/proposal-capabilities.js";
import { createPackCapabilities } from "../../src/travel-plans/pack-capabilities.js";
import { ProposalClient } from "../../src/travel-plans/proposal-client.js";
import { TravelPackClient } from "../../src/travel-plans/pack-client.js";
import { TravelPlanPayments, assertPackDelivery } from "../../src/travel-plans/payments.js";
import approved from "../../../travel-with-ease-web/content/approved-public-release.json" with { type: "json" };
import express from "express";
import { once } from "node:events";
import { enquiriesRoutes } from "../../src/enquiries/routes.js";
import { WebsiteReviews } from "../../src/feedback/reviews.js";
import { feedbackChecks } from "./feedback-checks.js";
import { retentionChecks } from "./retention-checks.js";
import { tripTypeChecks } from "./trip-type-checks.js";
import { publishTerms } from "./terms-fixture.js";
import { deliveryJourneyChecks } from "./delivery-journey-checks.js";
import { answerCorrectionChecks } from "./answer-correction-checks.js";
import { questionnaireInvitationChecks } from "./questionnaire-invitation-checks.js";
import { overpaymentNoticeChecks } from "./overpayment-notice-checks.js";
import { closeoutActionChecks, closeoutAutoCompleteChecks, closeoutChecks, closeoutEdgeChecks } from "./closeout-checks.js";

function progressiveAnswers(contact) {
  const answers = { "1428564940": "I want full trip planning (itinerary, accommodation, activities, bookings)" };
  for (const id of applicableQuestionIds({}, answers)) {
    const question = questions[id];
    if (answers[id] !== undefined || (!question.required && !["476632894", "1078451195", "214964047"].includes(id))) continue;
    if (id === "476632894") answers[id] = contact.name;
    else if (id === "1078451195") answers[id] = contact.phone;
    else if (id === "214964047") answers[id] = contact.email;
    else if (id === "836507955") answers[id] = "2";
    else if (id === "502234433") answers[id] = "No";
    else if (question.type === "DATE_RANGE") answers[id] = "2027-06-01 to 2027-06-08";
    else if (question.type === "CHECKBOX") answers[id] = question.options.slice(0, 1);
    else if (question.type === "MULTIPLE_CHOICE") answers[id] = question.options[0];
    else answers[id] = "Synthetic answer";
  }
  return answers;
}

test("isolated PostgreSQL migrations, constraints, scope and atomic enquiry/outbox writes", async (context) => {
  // Fail rather than silently skip: test:db is a required, explicit CI job.
  const url = new URL(process.env.TWE_TEST_DATABASE_URL || "invalid:");
  assert.equal(process.env.APP_ENV, "test", "Integration tests require APP_ENV=test");
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname), "Only disposable loopback databases are allowed");
  assert.match(url.pathname, /^\/twe_test_[a-z0-9_]+$/, "Test database must have an explicit twe_test_ name");
  const pool = createDatabase({ APP_ENV: "test", DATABASE_URL: url.href, TWE_DATABASE_TLS: "disable" });
  context.after(() => pool.end());
  const organisationId = "10000000-0000-4000-8000-000000000001";
  const otherOrg = "10000000-0000-4000-8000-000000000002";
  const options = { environment: "test", organisationId };
  const files = await readMigrations();
  await assert.rejects(migrate(pool, options), /explicit --initialise/);
  await migrate(pool, { ...options, initialise: true, organisationName: "Synthetic TWE", migrations: files.filter(file=>file.name < "006") });
  const legacyTerminalEnquiryId = "10000000-0000-4000-8000-000000000091";
  const legacyTerminalOutboxId = "10000000-0000-4000-8000-000000000092";
  await pool.query(`INSERT INTO twe.enquiries
    (id, organisation_id, kind, contact, details, notice_at)
    VALUES ($1, $2, 'personalised', $3, '{}', now())`, [
    legacyTerminalEnquiryId,
    organisationId,
    { name: "Migration Traveller", email: "migration@example.invalid" },
  ]);
  await pool.query(`INSERT INTO twe.notification_outbox
    (id, organisation_id, enquiry_id, status, delivery_payload)
    VALUES ($1, $2, $3, 'sent', $4)`, [
    legacyTerminalOutboxId,
    organisationId,
    legacyTerminalEnquiryId,
    { to: ["migration@example.invalid"], text: "Private continuation URL" },
  ]);
  const preservedUser=randomUUID();
  await pool.query("INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,role) VALUES($1,$2,'https://legacy.invalid','preserved','editor')",[preservedUser,organisationId]);
  await migrate(pool, options);
  assert.equal((await pool.query(
    "SELECT delivery_payload FROM twe.notification_outbox WHERE id = $1",
    [legacyTerminalOutboxId],
  )).rows[0].delivery_payload, null, "Migration erases payloads from existing terminal jobs");
  await pool.query(
    "UPDATE twe.notification_outbox SET delivery_payload = $2 WHERE id = $1",
    [legacyTerminalOutboxId, { to: ["migration@example.invalid"] }],
  );
  assert.equal((await pool.query(
    "SELECT delivery_payload FROM twe.notification_outbox WHERE id = $1",
    [legacyTerminalOutboxId],
  )).rows[0].delivery_payload, null, "Database clears payloads written by an older worker version");
  await pool.query("DELETE FROM twe.notification_outbox WHERE id = $1", [legacyTerminalOutboxId]);
  await pool.query("DELETE FROM twe.enquiries WHERE id = $1", [legacyTerminalEnquiryId]);
  await pool.query("CREATE ROLE twe_test_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION");
  await migrate(pool, { ...options, initialise: true, organisationName: "Do not rename existing", runtimeRole: "twe_test_runtime" });
  assert.equal((await pool.query("SELECT name FROM twe.organisations WHERE id=$1", [organisationId])).rows[0].name, "Synthetic TWE");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE action='organisation.provisioned'")).rows[0].n, 1);
  const permissions = await pool.query("SELECT has_table_privilege('twe_test_runtime','twe.enquiries','INSERT') AS can_enquire, has_table_privilege('twe_test_runtime','twe.travel_plans','INSERT') AS can_create_plan, has_table_privilege('twe_test_runtime','twe.questionnaire_assignments','UPDATE') AS can_manage_questionnaires, has_table_privilege('twe_test_runtime','twe.communication_delivery_events','INSERT') AS can_record_delivery, has_table_privilege('twe_test_runtime','twe.communication_delivery_events','UPDATE') AS can_rewrite_delivery, has_table_privilege('twe_test_runtime','twe.travel_plan_revisions','UPDATE') AS can_rewrite_plan_history, has_table_privilege('twe_test_runtime','twe.audit_records','UPDATE') AS can_rewrite_audit, has_schema_privilege('twe_test_runtime','twe','CREATE') AS can_create, has_table_privilege('twe_test_runtime','twe.enquiries','TRUNCATE') AS can_truncate");
  assert.deepEqual(permissions.rows[0], { can_enquire: true, can_create_plan: true, can_manage_questionnaires: true, can_record_delivery: true, can_rewrite_delivery: false, can_rewrite_plan_history: false, can_rewrite_audit: false, can_create: false, can_truncate: false });
  await assert.rejects(migrate(pool, { ...options, runtimeRole: "missing_role" }), /missing or privileged/);
  await assert.rejects(migrate(pool, { ...options, runtimeRole: "bad;role" }), /simple PostgreSQL/);
  assert.equal((await pool.query("SELECT role FROM twe.staff_users WHERE id=$1",[preservedUser])).rows[0].role,"editor");
  assert.deepEqual(await migrate(pool, options), []);
  await assert.rejects(migrate(pool, { ...options, environment: "staging" }), /environment or organisation/);
  await assert.rejects(migrate(pool, { ...options, migrations: [{ ...files[0], checksum: "changed" }] }), /history differs/);
  await pool.query("INSERT INTO twe.organisations (id, name) VALUES ($1, 'Synthetic TWE'), ($2, 'Synthetic other tenant') ON CONFLICT DO NOTHING", [organisationId, otherOrg]);
  await assert.rejects(migrate(pool, { ...options, migrations: [...files, { name: "999_failure.sql", checksum: "synthetic", sql: "CREATE TABLE twe.must_rollback (id INTEGER); SELECT definitely_missing_column;" }] }));
  assert.equal((await pool.query("SELECT to_regclass('twe.must_rollback') AS table_name")).rows[0].table_name, null);
  assert.deepEqual(await migrate(pool, options), []);
  await verifyDatabaseIdentity(pool, options);

  await context.test("review retention prunes only reconciled old jobs through restricted runtime access", async () => {
    const recordId = randomUUID();
    const eligible = randomUUID(), recent = randomUUID(), unresolved = randomUUID(), missingHistory = randomUUID();
    const provider = "review-" + randomUUID();
    for (const [id,status,age,providerId] of [
      [eligible,"sent",61,provider],
      [recent,"sent",5,provider+"-recent"],
      [unresolved,"failed",90,null],
      [missingHistory,"sent",90,provider+"-missing"],
    ]) {
      await pool.query(`INSERT INTO twe.review_notification_outbox
        (id,organisation_id,environment,record_type,record_id,event_type,recipient_id,status,provider_id,created_at,resolved_at)
        VALUES ($1,$2,'test','travel_plan',$3,'approved',$4,$5,$6,now()-$7::int*interval '1 day',
          CASE WHEN $5='sent' THEN now()-$7::int*interval '1 day' ELSE NULL END)`,
        [id,organisationId,recordId,preservedUser,status,providerId,age]);
    }
    for (const providerId of [provider,provider+"-recent"]) {
      await pool.query(`INSERT INTO twe.communication_messages
        (id,organisation_id,environment,business_record_type,business_record_id,recipient_email,template_key,subject,status,provider_id)
        VALUES ($1,$2,'test','travel_plan',$3,'editor@example.invalid','staff-review-approved','Approved','sent',$4)`,
        [randomUUID(),organisationId,recordId,providerId]);
    }
    const client=await pool.connect();
    try {
      await client.query("SET ROLE twe_test_runtime");
      const privilege=await client.query("SELECT has_table_privilege(current_user,'twe.review_notification_outbox','DELETE') AS allowed");
      assert.equal(privilege.rows[0].allowed,false);
      await assert.rejects(client.query("SELECT twe.prune_review_notifications($1,'production',false)",[organisationId]),/Retention identity mismatch/);
      await assert.rejects(client.query("SELECT twe.prune_review_notifications($1,'test',false)",[otherOrg]),/Retention identity mismatch/);
      assert.equal((await client.query("SELECT twe.prune_review_notifications($1,'test',true) AS removed",[organisationId])).rows[0].removed,1);
      assert.equal((await client.query("SELECT count(*)::int AS n FROM twe.review_notification_outbox WHERE id=$1",[eligible])).rows[0].n,1);
      assert.equal((await client.query("SELECT twe.prune_review_notifications($1,'test',false) AS removed",[organisationId])).rows[0].removed,1);
      assert.equal((await client.query("SELECT twe.prune_review_notifications($1,'test',false) AS removed",[organisationId])).rows[0].removed,0);
      const retained=await client.query("SELECT id FROM twe.review_notification_outbox WHERE record_id=$1",[recordId]);
      assert.deepEqual(retained.rows.map(row=>row.id).sort(),[recent,unresolved,missingHistory].sort());
      assert.equal((await client.query("SELECT count(*)::int AS n FROM twe.communication_messages WHERE business_record_id=$1",[recordId])).rows[0].n,2);
    } finally {
      await client.query("RESET ROLE");
      client.release();
    }
  });

  await context.test("enquiry, questionnaire and communication history is tenant-scoped and append-only", async () => {
    const enquiryId = randomUUID();
    const originalEnquiryRevisionId = randomUUID();
    const assignmentId = randomUUID();
    const linkId = randomUUID();
    const originalSubmissionId = randomUUID();
    const correctedSubmissionId = randomUUID();
    const messageId = randomUUID();
    const deliveryEventId = randomUUID();
    await pool.query(
      "INSERT INTO twe.enquiry_form_drafts (organisation_id,form_id,updated_by) VALUES ($1,'twe-detailed-questionnaire',$2) ON CONFLICT DO NOTHING",
      [organisationId, preservedUser],
    );
    await pool.query(
      "INSERT INTO twe.enquiry_form_versions (organisation_id,form_id,version,definition,activated_by) VALUES ($1,'twe-detailed-questionnaire',1,$3,$2) ON CONFLICT DO NOTHING",
      [organisationId, preservedUser, defaultDetailedDefinition()],
    );
    await pool.query(
      "INSERT INTO twe.enquiries (id,organisation_id,kind,contact,details,notice_at) VALUES ($1,$2,'personalised',$3,$4,now())",
      [enquiryId, organisationId, { name: "History Traveller", email: "history@example.invalid" }, { service: "group_trip" }],
    );
    await pool.query(
      "INSERT INTO twe.enquiry_revisions (id,organisation_id,enquiry_id,version,contact,details,change_kind,request_id) VALUES ($1,$2,$3,0,$4,$5,'original','history-original')",
      [originalEnquiryRevisionId, organisationId, enquiryId, { name: "History Traveller", email: "history@example.invalid" }, { service: "group_trip" }],
    );
    await assert.rejects(
      pool.query("UPDATE twe.enquiry_revisions SET details='{}'::jsonb WHERE id=$1", [originalEnquiryRevisionId]),
      /append-only/,
    );
    await pool.query(
      "INSERT INTO twe.questionnaire_assignments (id,organisation_id,enquiry_id,form_id,form_version,status,selection_context,created_by,updated_by) VALUES ($1,$2,$3,'twe-detailed-questionnaire',1,'ready',$4,$5,$5)",
      [assignmentId, organisationId, enquiryId, { service: "group_trip", tripType: "friends" }, preservedUser],
    );
    await assert.rejects(
      pool.query(
        "INSERT INTO twe.questionnaire_assignments (id,organisation_id,enquiry_id,form_id,form_version,status) VALUES ($1,$2,$3,'twe-detailed-questionnaire',1,'draft')",
        [randomUUID(), otherOrg, enquiryId],
      ),
      /foreign key/,
    );
    await pool.query(
      "INSERT INTO twe.questionnaire_links (id,organisation_id,assignment_id,generation,token_hash,expires_at,created_by) VALUES ($1,$2,$3,1,$4,now()+interval '1 day',$5)",
      [linkId, organisationId, assignmentId, "a".repeat(64), preservedUser],
    );
    await pool.query(
      "INSERT INTO twe.questionnaire_submissions (id,organisation_id,assignment_id,revision,kind,body,request_id) VALUES ($1,$2,$3,1,'original',$4,'submission-original')",
      [originalSubmissionId, organisationId, assignmentId, { passportName: "History Traveller" }],
    );
    await pool.query(
      "INSERT INTO twe.questionnaire_submissions (id,organisation_id,assignment_id,revision,kind,body,supersedes_id,reason,actor_id,request_id) VALUES ($1,$2,$3,2,'staff_correction',$4,$5,'Corrected with traveller confirmation',$6,'submission-correction')",
      [correctedSubmissionId, organisationId, assignmentId, { passportName: "History Traveller Updated" }, originalSubmissionId, preservedUser],
    );
    await assert.rejects(
      pool.query("DELETE FROM twe.questionnaire_submissions WHERE id=$1", [originalSubmissionId]),
      /append-only/,
    );
    await pool.query(
      "INSERT INTO twe.communication_messages (id,organisation_id,environment,business_record_type,business_record_id,recipient_email,template_key,subject,status,provider_id) VALUES ($1,$2,'test','questionnaire',$3,'history@example.invalid','questionnaire-link','Your questionnaire','sent','resend-history-1')",
      [messageId, organisationId, assignmentId],
    );
    await pool.query(
      "INSERT INTO twe.communication_delivery_events (id,organisation_id,message_id,provider_event_id,event_type,occurred_at,details) VALUES ($1,$2,$3,'svix-history-1','delivered',now(),$4)",
      [deliveryEventId, organisationId, messageId, { providerId: "resend-history-1" }],
    );
    await assert.rejects(
      pool.query(
        "INSERT INTO twe.communication_delivery_events (id,organisation_id,message_id,provider_event_id,event_type,occurred_at) VALUES ($1,$2,$3,'svix-history-1','delivered',now())",
        [randomUUID(), organisationId, messageId],
      ),
      /unique/,
    );
    await assert.rejects(
      pool.query("UPDATE twe.communication_delivery_events SET event_type='failed' WHERE id=$1", [deliveryEventId]),
      /append-only/,
    );
    const history = await pool.query(
      "SELECT revision,kind FROM twe.questionnaire_submissions WHERE organisation_id=$1 AND assignment_id=$2 ORDER BY revision",
      [organisationId, assignmentId],
    );
    assert.deepEqual(history.rows, [{ revision: 1, kind: "original" }, { revision: 2, kind: "staff_correction" }]);
  });

  await context.test("initial production promotion is tenant-scoped, audited and safely replayable", async () => {
    const promotionOrg = "10000000-0000-4000-8000-000000000003";
    const actorId = randomUUID();
    await pool.query("INSERT INTO twe.organisations (id, name) VALUES ($1, 'Synthetic promoted TWE')", [promotionOrg]);
    await pool.query("INSERT INTO twe.staff_users (id, organisation_id, issuer, subject, role) VALUES ($1,$2,'https://promotion.example.invalid','promotion-owner','owner')", [actorId, promotionOrg]);
    const appearance = { heading: "Shared website imagery", body: "", ctaLabel: "", ctaPath: "/#plan",
      seoTitle: "Website appearance", seoDescription: "Internal shared imagery settings." };
    const pages = Object.fromEntries(pageNames.map((slug) => [slug,
      approved.pages[slug] ? approvedEditorCopy(approved.pages[slug]) : (slug === "site-appearance" ? appearance : null)]));
    const bundle = createPromotionBundle({
      source: { environment: "staging", organisationId: promotionOrg,
        publicationId: randomUUID(), sourceSha: "a".repeat(40), deploymentId: "synthetic-staging-deployment", approvedBaselineFingerprint: manifestDigest(approved.pages) },
      pages, media: [],
    });
    const store = { put: async () => assert.fail("No media is referenced"), remove: async () => assert.fail("No cleanup is expected") };
    const productionSource = "b".repeat(40);
    const importer = new ContentPromotionImporter(pool, store, { organisationId: promotionOrg, actorId, publicationSourceSha: productionSource });
    const imported = await importer.apply(bundle, "integration-promotion");
    assert.equal(imported.status, "imported");
    const job = (await pool.query("SELECT id,status,source_sha,manifest FROM twe.publication_jobs WHERE organisation_id=$1 AND environment='production'", [promotionOrg])).rows[0];
    assert.equal(job.id, imported.publicationId);
    assert.equal(job.status, "pending");
    assert.equal(job.source_sha, productionSource);
    assert.equal(job.manifest.triggerType, "initial_promotion");
    assert.deepEqual(Object.fromEntries(job.manifest.pages.map(page => [page.slug, page.body])), bundle.pages);
    const wrongWorker = new PublicationRepository(pool, { organisationId: promotionOrg, environment: "production", sourceSha: "c".repeat(40) });
    assert.equal(await wrongWorker.claim(), undefined);
    assert.equal((await pool.query("SELECT status FROM twe.publication_jobs WHERE id=$1", [job.id])).rows[0].status, "pending");
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.content_items WHERE organisation_id=$1", [promotionOrg])).rows[0].n, pageNames.length);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND action='content.production_seed_imported'", [promotionOrg])).rows[0].n, 1);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.enquiries WHERE organisation_id=$1", [promotionOrg])).rows[0].n, 0);
    const beforeReplay = (await pool.query("SELECT id, slug, version, draft_revision_id, published_revision_id FROM twe.content_items WHERE organisation_id=$1 ORDER BY slug", [promotionOrg])).rows;
    const revisionCount = (await pool.query("SELECT count(*)::int AS n FROM twe.content_revisions WHERE organisation_id=$1", [promotionOrg])).rows[0].n;
    assert.equal((await importer.apply(bundle, "integration-promotion-replay")).status, "already_imported");
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.publication_jobs WHERE organisation_id=$1", [promotionOrg])).rows[0].n, 1);
    assert.deepEqual((await pool.query("SELECT id, slug, version, draft_revision_id, published_revision_id FROM twe.content_items WHERE organisation_id=$1 ORDER BY slug", [promotionOrg])).rows, beforeReplay);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.content_revisions WHERE organisation_id=$1", [promotionOrg])).rows[0].n, revisionCount);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND action='content.production_seed_imported'", [promotionOrg])).rows[0].n, 1);
    const changedBundle = createPromotionBundle({ source: bundle.source, pages: { ...pages, home: { ...pages.home, heading: "Different staging content" } }, media: [] });
    await assert.rejects(importer.apply(changedBundle, "integration-promotion-conflict"), /will not overwrite/);
    const home = beforeReplay.find(row => row.slug === "home");
    const draftId = randomUUID();
    const edited = { ...bundle.pages.home, heading: "Production draft edit" };
    await pool.query("INSERT INTO twe.content_revisions (id, organisation_id, content_id, version, body, editor_id) VALUES ($1,$2,$3,$4,$5,$6)", [draftId, promotionOrg, home.id, home.version + 1, edited, actorId]);
    await pool.query("UPDATE twe.content_items SET version=$1, draft_revision_id=$2 WHERE organisation_id=$3 AND id=$4", [home.version + 1, draftId, promotionOrg, home.id]);
    await assert.rejects(importer.apply(bundle, "integration-promotion-edited"), /will not overwrite/);
    assert.equal((await pool.query("SELECT draft_revision_id FROM twe.content_items WHERE id=$1 AND organisation_id=$2", [home.id, promotionOrg])).rows[0].draft_revision_id, draftId);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND action='content.production_seed_imported'", [promotionOrg])).rows[0].n, 1);
  });

  await context.test("native intake and outbox are atomic, idempotent and tenant-scoped", async () => {
    const repository = new PostgresLeadRepository(pool, options);
    const data = {
      submissionId: randomUUID(), enquiryType: "gift", service: "full_planning",
      destination: "Synthetic destination", travelTimeframe: "Flexible",
      travellers: 2, budget: "", name: "Synthetic Traveller",
      email: "synthetic@example.invalid", phone: "+233200000000",
      notes: "", consent: true, website: "",
    };
    const [first, replay] = await Promise.all([
      repository.createNativeEnquiry(data), repository.createNativeEnquiry(data),
    ]);
    assert.equal(first.inquiryId, replay.inquiryId);
    const rows = await pool.query(
      "SELECT details, kind FROM twe.enquiries WHERE organisation_id = $1 AND id = $2",
      [organisationId, first.inquiryId]);
    assert.equal(rows.rows[0].details.enquiryType, "gift");
    assert.equal("notes" in rows.rows[0].details, false);
    assert.equal(rows.rows[0].kind, "personalised");
    assert.equal((await pool.query(
      "SELECT count(*)::int AS n FROM twe.notification_outbox WHERE organisation_id = $1 AND enquiry_id = $2",
      [organisationId, first.inquiryId])).rows[0].n, 1);
    assert.equal((await repository.createNativeEnquiry({ ...data, notes: "Discarded legacy notes" })).replayed, true);
    const other = new PostgresLeadRepository(pool, { ...options, organisationId: otherOrg });
    const otherReceipt = await other.createNativeEnquiry(data);
    assert.notEqual(otherReceipt.inquiryId, first.inquiryId);
    // Remove only this synthetic subtest's rows; later outbox lease tests
    // intentionally start with exactly one independently created job.
    for (const id of [first.inquiryId, otherReceipt.inquiryId]) {
      await pool.query("DELETE FROM twe.notification_outbox WHERE enquiry_id = $1", [id]);
      await pool.query("DELETE FROM twe.enquiries WHERE id = $1", [id]);
    }
  });

  await context.test("progressive questionnaire updates the same tenant enquiry and queues one completion acknowledgement", async () => {
    const repository = new PostgresLeadRepository(pool, options);
    const intake = {
      submissionId: randomUUID(), enquiryType: "trip", service: "not_sure",
      destination: "Nairobi", travelTimeframe: "Next year", travellers: 2,
      budget: "", name: "Synthetic Traveller", email: "synthetic@example.invalid",
      phone: "+233200000000", notes: "Window seat", consent: true, website: "",
      entryType: "general", sourcePath: "/", context: {},
    };
    const created = await repository.createNativeEnquiry(intake);
    assert.equal((await pool.query(
      "SELECT details ? 'notes' AS has_notes FROM twe.enquiries WHERE organisation_id=$1 AND id=$2",
      [organisationId, created.inquiryId],
    )).rows[0].has_notes, false);
    const before = (await pool.query(
      "SELECT created_at, status FROM twe.enquiries WHERE organisation_id=$1 AND id=$2",
      [organisationId, created.inquiryId],
    )).rows[0];
    assert.equal(await new PostgresLeadRepository(pool, { ...options, organisationId: otherOrg }).continuationContext(created.inquiryId), null);
    const contact = { name: "Updated Traveller", email: "updated@example.invalid", phone: "+233211111111" };
    const completion = smartEnquirySchema.parse({
      submissionId: randomUUID(), turnstileToken: "", questionnaireId: QUESTIONNAIRE_ID,
      questionnaireVersion: QUESTIONNAIRE_VERSION, entryType: "general",
      sourcePath: "/plan-your-trip", context: {}, answers: progressiveAnswers(contact),
      contact, consent: true, website: "",
    });
    const results = await Promise.all([
      repository.completeEnquiryContinuation(created.inquiryId, completion),
      repository.completeEnquiryContinuation(created.inquiryId, completion),
    ]);
    assert.equal(results.filter((result) => result.replayed).length, 1);
    const after = (await pool.query(
      "SELECT contact, details, created_at, status FROM twe.enquiries WHERE organisation_id=$1 AND id=$2",
      [organisationId, created.inquiryId],
    )).rows[0];
    assert.equal(after.created_at.toISOString(), before.created_at.toISOString());
    assert.equal(after.status, before.status);
    assert.equal(after.contact.email, contact.email);
    assert.equal(after.details.submissionId, intake.submissionId);
    assert.equal(after.details.questionnaireVersion, QUESTIONNAIRE_VERSION);
    assert.deepEqual((await pool.query(
      "SELECT event_type,count(*)::int AS n FROM twe.notification_outbox WHERE organisation_id=$1 AND enquiry_id=$2 GROUP BY event_type ORDER BY event_type",
      [organisationId, created.inquiryId],
    )).rows,[
      {event_type:"enquiry_received",n:1},
      {event_type:"questionnaire_submitted",n:1},
    ]);
    assert.equal(await repository.continuationContext(created.inquiryId), null);
    await assert.rejects(repository.completeEnquiryContinuation(created.inquiryId, {
      ...completion, submissionId: randomUUID(),
    }), (error) => error.code === "enquiry_continuation_conflict");
    await pool.query("DELETE FROM twe.notification_outbox WHERE enquiry_id=$1", [created.inquiryId]);
    await pool.query("DELETE FROM twe.enquiries WHERE id=$1", [created.inquiryId]);
  });

  await context.test("a private form can change the service once, keeps the first choice and never changes a package", async () => {
    const repository = new PostgresLeadRepository(pool, options);
    const contact = { name: "Synthetic Traveller", email: "synthetic@example.invalid", phone: "+233200000000" };
    const intake = (extra) => ({
      submissionId: randomUUID(), enquiryType: "trip", service: "not_sure", destination: "Nairobi",
      travelTimeframe: "Next year", travellers: 2, budget: "", ...contact, consent: true, website: "",
      entryType: "general", sourcePath: "/", context: {}, ...extra,
    });
    const premium = { serviceId: "premium", serviceTitle: "Premium Concierge" };
    const answers = progressiveAnswers(contact);
    delete answers["1428564940"];
    const completion = smartEnquirySchema.parse({
      submissionId: randomUUID(), turnstileToken: "", questionnaireId: QUESTIONNAIRE_ID,
      questionnaireVersion: QUESTIONNAIRE_VERSION, entryType: "service",
      sourcePath: "/plan-your-trip", context: premium, answers, contact, consent: true, website: "",
    });
    const service = await repository.createNativeEnquiry(intake({
      service: "full_planning", entryType: "service",
      context: { serviceId: "full_planning", serviceTitle: "Full Trip Planning" },
    }));
    const packaged = await repository.createNativeEnquiry(intake({
      entryType: "package", context: { packageId: "zanzibar-escape", packageTitle: "Zanzibar Escape" },
    }));
    assert.equal((await repository.completeEnquiryContinuation(service.inquiryId, completion)).status, "completed");
    assert.equal((await repository.completeEnquiryContinuation(service.inquiryId, completion)).replayed, true);
    const { rows } = await pool.query(
      "SELECT id, details->>'initialServiceId' AS initial FROM twe.enquiries WHERE organisation_id=$1 AND details->>'selectedServiceId'=$2",
      [organisationId, "premium"]);
    assert.deepEqual(rows, [{ id: service.inquiryId, initial: "full_planning" }]);
    await assert.rejects(repository.completeEnquiryContinuation(packaged.inquiryId, { ...completion, submissionId: randomUUID() }),
      { code: "enquiry_continuation_unavailable" });
    // Staff find an enquiry by its questionnaire destination, first destination or email.
    const pass = (_req, _res, next) => next();
    const app = express();
    app.use(enquiriesRoutes({ pool, organisationId, auth: { requirePermission: () => pass, requireMutation: pass } }));
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const search = async (text) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/?search=${encodeURIComponent(text)}`);
        assert.equal(response.status, 200);
        return (await response.json()).data.items.map((item) => item.id);
      };
      assert.ok((await search(answers["541981576"])).includes(service.inquiryId));
      assert.ok((await search("nairobi")).includes(packaged.inquiryId));
      assert.ok((await search("SYNTHETIC@example")).includes(packaged.inquiryId));
      assert.deepEqual(await search("no such traveller"), []);
    } finally { server.close(); }
    const ids = [service.inquiryId, packaged.inquiryId];
    await pool.query("DELETE FROM twe.notification_outbox WHERE enquiry_id=ANY($1)", [ids]);
    await pool.query("DELETE FROM twe.enquiries WHERE id=ANY($1)", [ids]);
  });

  await context.test("Travel Plans preserve tenant scope, immutable revisions, optimistic writes and proposal conversion", async () => {
    const actor = { id: preservedUser, role: "editor", organisationId };
    const repository = new TravelPlanRepository(pool, organisationId);
    const sectionId = randomUUID(), budgetId = randomUUID(), standard = randomUUID(), upgraded = randomUUID();
    const pricing = (optionId, name, amountMinor) => ({ id: optionId, name, recommended: optionId === standard, lines: [{ id: randomUUID(), label: "Package", amountMinor, quantity: 1 }] });
    const planBody = (title = "Synthetic Istanbul") => ({
      schemaVersion: 1,
      trip: { title, destination: "Istanbul", startDate: "2027-09-20", endDate: "2027-09-25", currency: "USD" },
      cover: { layout: "editorial", headline: title, heroMediaId: null },
      sections: [{ id: sectionId, type: "overview", title: "Overview", visible: true, layout: "editorial", content: { summary: "Synthetic test trip", highlights: [] } },
        { id: budgetId, type: "budget", title: "Pricing", visible: true, layout: "comparison", content: { currency: "USD", basis: "per_person", options: [pricing(standard, "Standard", 100000), pricing(upgraded, "Upgraded", 150000)] } }],
      closing: { visible: true, heading: "Ready", message: "Synthetic closing", action: "confirm", mediaId: null },
    });
    const created = await repository.create({ sourceKind: "scratch", sourceId: null, body: planBody() }, actor, "plan-create");
    assert.match(created.reference, /^TP-[A-F0-9]{12}$/);
    assert.equal((await repository.list({ stage: "proposal" })).some((plan) => plan.reference === created.reference), true);
    await assert.rejects(repository.save(created.reference, planBody("Stale edit"), 0, actor, "plan-stale"), (error) => error.status === 409);
    const saved = await repository.save(created.reference, planBody("Revised Istanbul"), 1, actor, "plan-save");
    assert.equal(saved.version, 2);
    assert.equal((await repository.submitForReview(created.reference, 2, actor, "plan-review")).status, "ready_for_review");
    const approver = { ...actor, role: "owner" };
    await assert.rejects(repository.approve(created.reference, 2, actor, "editor-approve"), error => error.status === 403);
    const approved = await repository.approve(created.reference, 2, approver, "plan-approve");
    assert.equal(approved.status, "approved");
    const approvedRecord = await repository.get(created.reference);
    assert.equal(approvedRecord.approved_revision_id, approvedRecord.draft_revision_id);
    // A scratch proposal is not a group pack yet: no seat boxes per traveller.
    assert.equal(approvedRecord.group_trip, false);
    assert.deepEqual(approvedRecord.group_travellers, []);
    // Lock the actual approved revision's group roster before testing conversion.
    const participants = new ProposalParticipants(pool, organisationId);
    const roster = await participants.lockRoster(created.reference, { expectedVersion: 2, participants: [
      { name: "Synthetic participant A", email: "group-a@example.invalid" },
      { name: "Synthetic participant B", email: "group-b@example.invalid" },
    ] }, approver, "plan-roster");
    assert.equal(roster.total, 2);
    assert.equal(roster.allAccepted, false);
    // Deliberately simulate an inconsistent plan status to prove conversion
    // still requires every participant's immutable decision for this revision.
    await pool.query("UPDATE twe.travel_plans SET status='accepted' WHERE organisation_id=$1 AND id=$2", [organisationId, created.id]);
    const accept = (participant, optionId = null) => pool.query("INSERT INTO twe.proposal_participant_decisions(id,organisation_id,plan_id,revision_id,participant_id,decision,selected_option_id,terms_version) VALUES($1,$2,$3,$4,$5,'accepted',$6,'synthetic-test-v1')", [randomUUID(),organisationId,created.id,approvedRecord.approved_revision_id,participant.id,optionId]);
    await assert.rejects(repository.convertAcceptedProposal(created.reference, 2, approver, "plan-convert-empty"), { status: 409 });
    await accept(roster.items[0]);
    await assert.rejects(repository.convertAcceptedProposal(created.reference, 2, approver, "plan-convert-partial"), { status: 409 });
    await accept(roster.items[1], upgraded);
    assert.equal((await participants.get(created.reference)).allAccepted, true);
    const summary = await repository.conversion(created.reference);
    assert.deepEqual(summary.carried.options, ["Upgraded"]);
    assert.deepEqual(summary.excluded.options, ["Standard"]);
    assert.deepEqual(summary.carried.travellers, ["Synthetic participant A", "Synthetic participant B"]);
    await assert.rejects(new TravelPlanRepository(pool, otherOrg).conversion(created.reference), { status: 404 });
    const converted = await repository.convertAcceptedProposal(created.reference, 2, approver, "plan-convert");
    assert.equal(converted.stage, "pack");
    assert.equal(converted.version, 3);
    const pack = await repository.get(created.reference);
    // A pack from a group proposal is a group trip; accepted travellers label its seats.
    assert.equal(pack.group_trip, true);
    assert.deepEqual(pack.group_travellers, ["Synthetic participant A", "Synthetic participant B"]);
    assert.equal((await new TravelPlanRepository(pool, otherOrg).get(created.reference)), null);
    // The pack keeps the chosen option; the accepted proposal is unchanged.
    assert.deepEqual(pack.body.sections[1].content.options.map(option => option.name), ["Upgraded"]);
    const snapshot = (await pool.query("SELECT body FROM twe.travel_plan_revisions WHERE organisation_id=$1 AND id=$2", [organisationId, pack.proposal_snapshot_revision_id])).rows[0].body;
    assert.deepEqual(snapshot.sections[1].content.options.map(option => option.name), ["Standard", "Upgraded"]);
    assert.equal(pack.stage, "pack");
    assert.equal(pack.status, "draft");
    assert.equal(pack.approved_revision_id, null);
    assert.equal(pack.proposal_snapshot_revision_id, approvedRecord.approved_revision_id);
    assert.equal((await new TravelPlanRepository(pool, otherOrg).get(created.reference)), null);
    assert.equal((await repository.history(created.reference)).length, 3);
    await assert.rejects(pool.query("UPDATE twe.travel_plan_revisions SET body='{}'::jsonb WHERE organisation_id=$1 AND plan_id=$2", [organisationId, created.id]), /append-only/);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND record_id=$2 AND action LIKE 'travel_plan.%'", [organisationId, created.id])).rows[0].n, 6);
  });

  await context.test("a proposal update stays private until publication and can be discarded",async()=>{
    const actor={id:preservedUser,role:"editor",organisationId};
    const owner={...actor,role:"owner"};
    const repository=new TravelPlanRepository(pool,organisationId);
    const body={schemaVersion:1,trip:{title:"Synthetic published proposal",destination:"Accra",startDate:"2027-09-20",endDate:"2027-09-25",currency:"USD"},
      cover:{layout:"editorial",headline:"Synthetic proposal",heroMediaId:null},
      sections:[{id:randomUUID(),type:"overview",title:"Overview",visible:true,layout:"editorial",content:{summary:"Original",highlights:[]}}],
      closing:{visible:true,heading:"Ready",message:"Synthetic closing",action:"confirm",mediaId:null}};
    const created=await repository.create({sourceKind:"scratch",sourceId:null,body},actor,"update-create");
    await repository.approve(created.reference,1,owner,"update-initial-approve");
    await pool.query("UPDATE twe.travel_plans SET status='accepted' WHERE organisation_id=$1 AND id=$2",[organisationId,created.id]);
    const published=await repository.get(created.reference);
    const started=await repository.startAmendment(created.reference,published.version,actor,"update-start");
    assert.equal(started.status,"accepted");
    assert.equal(started.amendment_status,"draft");
    assert.notEqual(started.draft_revision_id,published.approved_revision_id);
    assert.equal(started.approved_revision_id,published.approved_revision_id);
    await assert.rejects(repository.startAmendment(created.reference,started.version,actor,"update-duplicate"),{status:409});
    const changed={...started.body,trip:{...started.body.trip,title:"Synthetic private update"}};
    const saved=await repository.save(created.reference,changed,started.version,actor,"update-save");
    const current=await repository.get(created.reference);
    assert.equal(current.status,"accepted");
    assert.equal(current.title,published.title);
    assert.equal(current.body.trip.title,"Synthetic private update");
    assert.equal(current.approved_revision_id,published.approved_revision_id);
    await assert.rejects(repository.changeAmendment(created.reference,saved.version,"approve",actor,"update-forbidden"),{status:403});
    await repository.changeAmendment(created.reference,saved.version,"review",actor,"update-review");
    await assert.rejects(repository.save(created.reference,changed,saved.version,actor,"update-locked"),{status:409});
    const reviewed=await repository.changeAmendment(created.reference,saved.version,"approve",owner,"update-approve");
    assert.equal(reviewed.amendment_status,"approved");
    assert.equal(reviewed.approved_revision_id,published.approved_revision_id);
    await assert.rejects(repository.convertAcceptedProposal(created.reference,saved.version,owner,"update-convert-blocked"),{status:409});
    const discarded=await repository.changeAmendment(created.reference,saved.version,"discard",owner,"update-discard");
    assert.equal(discarded.amendment_status,null);
    assert.equal(discarded.body.trip.title,published.body.trip.title);
    assert.equal(discarded.draft_revision_id,published.approved_revision_id);
    assert.equal(discarded.version,saved.version);
    assert.equal(discarded.status,"accepted");
    assert.equal((await new TravelPlanRepository(pool,otherOrg).get(created.reference)),null);
    assert.equal((await repository.history(created.reference)).length,3);
  });

  await context.test("material proposal publication preserves decisions and keeps each client link stable",async()=>{
    const editor={id:preservedUser,role:"editor",organisationId};
    const owner={...editor,role:"owner"};
    const repository=new TravelPlanRepository(pool,organisationId);
    const proposalConfig={environment:"test",portalOrigin:"https://portal.example.invalid"};
    // Terms come from the published Terms page; each send keeps its own copy.
    const snapshotFor=async revisionId=>(await pool.query("SELECT terms_version AS version,terms_text AS text FROM twe.proposal_terms_snapshots WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3",[organisationId,created.id,revisionId])).rows[0];
    const firstTerms=await publishTerms(pool,organisationId,preservedUser,"The planning fee is paid before planning starts.");
    const delivery=new ProposalDelivery(pool,organisationId,proposalConfig);
    const body={schemaVersion:1,trip:{title:"Material proposal",destination:"Accra",startDate:"2028-01-10",endDate:"2028-01-15",currency:"USD"},cover:{layout:"editorial",headline:"Material proposal",heroMediaId:null},sections:[],closing:{visible:true,heading:"Ready",message:"Synthetic closing",action:"confirm",mediaId:null}};
    const created=await repository.create({sourceKind:"scratch",sourceId:null,body},editor,"material-create");
    await repository.approve(created.reference,1,owner,"material-approve");
    const approved=await repository.get(created.reference);
    const participants=new ProposalParticipants(pool,organisationId);
    const roster=await participants.lockRoster(created.reference,{expectedVersion:1,participants:[{name:"Material A",email:"material-a@example.invalid"},{name:"Material B",email:"material-b@example.invalid"}]},owner,"material-roster");
    await delivery.queue(created.reference,1,owner,"material-send");
    assert.deepEqual(await snapshotFor(approved.approved_revision_id),firstTerms,"The proposal carries the published Terms page");
    assert.match(firstTerms.text,/^Read these terms alongside your proposal\.\n\nSection A\n\nPlanning fee\nThe planning fee is paid before planning starts\.$/);
    // One plain acceptance, then a change request made through the client's link.
    await pool.query("INSERT INTO twe.proposal_participant_decisions(id,organisation_id,plan_id,revision_id,participant_id,decision,terms_version) VALUES($1,$2,$3,$4,$5,'accepted',$6)",[randomUUID(),organisationId,created.id,approved.approved_revision_id,roster.items[0].id,firstTerms.version]);
    await pool.query("UPDATE twe.travel_plans SET status='sent' WHERE organisation_id=$1 AND id=$2",[organisationId,created.id]);
    const ownerId=randomUUID();
    await pool.query("INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,role,active) VALUES($1,$2,'https://synthetic.invalid',$3,'owner',true)",[ownerId,organisationId,"response-owner-"+ownerId]);
    const requestKeys=createProposalCapabilities({environment:"test",key:Buffer.alloc(32,9)});
    const requestShare=(await pool.query("SELECT * FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 AND participant_id=$3",[organisationId,created.id,roster.items[1].id])).rows[0];
    const answer={decision:"changes_requested",comment:"Could we fly on the Friday?\nAnd a hotel with a pool.",termsVersion:firstTerms.version};
    const answering=await pool.connect();
    try{
      await answering.query("SET ROLE twe_test_runtime");
      const query=(...args)=>answering.query(...args);
      const decisions=new ProposalDecisions({query,connect:async()=>({query,release(){}})},organisationId,"test",requestKeys,firstTerms.version);
      // Repeating the same answer must not notify staff twice.
      for(let attempt=0;attempt<2;attempt++)assert.equal((await decisions.decide(requestKeys.issueLink(requestShare),requestKeys.issueVerifiedRecipient(requestShare),answer,"material-request")).decision,"changes_requested");
    }finally{await answering.query("RESET ROLE");answering.release();}
    const notices=(await pool.query("SELECT o.event_type,o.recipient_id,u.role FROM twe.review_notification_outbox o JOIN twe.staff_users u ON u.id=o.recipient_id WHERE o.organisation_id=$1 AND o.record_id=$2 AND o.event_type LIKE 'client_%'",[organisationId,created.id])).rows;
    assert.equal(notices.filter(item=>item.recipient_id===ownerId).length,1);
    assert.ok(notices.every(item=>item.event_type==="client_changes_requested"&&["owner","platform_admin"].includes(item.role)));
    const answered=await repository.get(created.reference);
    assert.deepEqual([answered.status,answered.changes_requested],["declined",true]);
    const listed=async status=>(await repository.list({stage:"proposal",status,limit:100})).some(item=>item.reference===created.reference);
    assert.deepEqual([await listed("changes_requested"),await listed("declined")],[true,false]);
    // Deactivated, not deleted: later cases count active owners.
    await pool.query("UPDATE twe.staff_users SET active=false WHERE id=$1",[ownerId]);
    const asRequested=async()=>{
      const runtime=await pool.connect();
      try{
        await runtime.query("SET ROLE twe_test_runtime");
        const query=(...args)=>runtime.query(...args);
        const {feedback}=await new ProposalParticipants({query,connect:async()=>({query,release(){}})},organisationId).get(created.reference);
        return feedback.map(({name,decision,comment,current,version})=>({name,decision,comment,current,version}));
      }finally{await runtime.query("RESET ROLE");runtime.release();}
    };
    const request={name:roster.items[1].name,decision:"changes_requested",comment:"Could we fly on the Friday?\nAnd a hotel with a pool.",version:1};
    assert.deepEqual(await asRequested(),[{...request,current:true}]);
    await assert.rejects(new ProposalParticipants(pool,otherOrg).get(created.reference),{status:404});
    await pool.query("UPDATE twe.travel_plans SET status='accepted' WHERE organisation_id=$1 AND id=$2",[organisationId,created.id]);
    const started=await repository.startAmendment(created.reference,1,editor,"material-start");
    const saved=await repository.save(created.reference,{...started.body,trip:{...started.body.trip,startDate:"2028-02-10",endDate:"2028-02-15"}},started.version,editor,"material-save");
    await repository.changeAmendment(created.reference,saved.version,"approve",owner,"material-review");
    const linkKeys=createProposalCapabilities({environment:"test",key:Buffer.alloc(32,9)});
    const sharesBefore=(await pool.query("SELECT * FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3 ORDER BY recipient_email",[organisationId,created.id,approved.approved_revision_id])).rows;
    const linksBefore=sharesBefore.map(share=>linkKeys.issueLink(share));
    // A link emailed before stable links existed, signed for this revision only.
    const legacyLink=share=>{const expires=Math.floor(Date.parse(share.expires_at)/1000);return ["v1",share.id,expires,createHmac("sha256",Buffer.alloc(32,9)).update(JSON.stringify(["twe-proposal-v1","link",share.environment,share.organisation_id,share.plan_id,share.revision_id,share.participant_id,share.id,share.generation,share.recipient_email,expires])).digest("base64url")].join(".");};
    const oldLinks=sharesBefore.map(legacyLink);
    const openAsRuntime=async(link,proof)=>{
      const runtime=await pool.connect();
      try{
        await runtime.query("SET ROLE twe_test_runtime");
        const query=(...args)=>runtime.query(...args);
        return await new ProposalClient({query,connect:async()=>({query,release(){}})},organisationId,"test",linkKeys,Buffer.alloc(32,9),null).view(link,proof);
      }finally{await runtime.query("RESET ROLE");runtime.release();}
    };
    // Publication runs as the hosted API role. Revision history is immutable,
    // so reading it must not rely on UPDATE privilege through a row-lock clause.
    const runtimeClient=await pool.connect();
    // The Terms page changes before the update is published: the sent proposal keeps
    // its copy and the material update, which needs a fresh acceptance, takes the new one.
    const updatedTerms=await publishTerms(pool,organisationId,preservedUser,"The planning fee is paid in two parts.");
    assert.notEqual(updatedTerms.version,firstTerms.version);
    let published;
    try {
      await runtimeClient.query("SET ROLE twe_test_runtime");
      const query=(...args)=>runtimeClient.query(...args);
      const runtimePool={query,connect:async()=>({query,release(){}})};
      const runtimeRepository=new TravelPlanRepository(runtimePool,organisationId);
      const runtimeDelivery=new ProposalDelivery(runtimePool,organisationId,proposalConfig);
      published=await new TravelPlanAmendmentPublication(runtimeRepository,{proposalDelivery:runtimeDelivery}).publish(created.reference,saved.version,owner,"material-publish");
    } finally {
      await runtimeClient.query("RESET ROLE");
      runtimeClient.release();
    }
    assert.equal(published.status,"approved");
    assert.equal(published.acceptanceRequired,true);
    assert.equal(published.notificationsQueued,2);
    assert.deepEqual(await snapshotFor(approved.approved_revision_id),firstTerms,"An earlier copy never changes");
    assert.deepEqual(await snapshotFor(published.approved_revision_id),updatedTerms);
    const current=await repository.get(created.reference);
    assert.equal(current.approved_revision_id,published.approved_revision_id);
    assert.equal(current.start_date instanceof Date?current.start_date.toISOString().slice(0,10):String(current.start_date).slice(0,10),"2028-02-10");
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.proposal_participant_decisions WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3",[organisationId,created.id,approved.approved_revision_id])).rows[0].n,2);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.proposal_participants WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3",[organisationId,created.id,current.approved_revision_id])).rows[0].n,2);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.proposal_participant_decisions WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3",[organisationId,created.id,current.approved_revision_id])).rows[0].n,0);
    // The same share rows move to the new revision: nothing is revoked, the
    // generation is unchanged and links issued before the amendment verify.
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 AND revoked_at IS NOT NULL",[organisationId,created.id])).rows[0].n,0);
    const sharesAfter=(await pool.query("SELECT * FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3 ORDER BY recipient_email",[organisationId,created.id,current.approved_revision_id])).rows;
    assert.deepEqual(sharesAfter.map(share=>[share.id,share.generation]),sharesBefore.map(share=>[share.id,share.generation]));
    sharesAfter.forEach((share,index)=>{
      assert.ok(share.refreshed_at);
      assert.notEqual(share.participant_id,sharesBefore[index].participant_id);
      assert.notEqual(share.client_message_id,sharesBefore[index].client_message_id);
      assert.equal(share.delivery_status,"pending");
      assert.equal(linkKeys.verifyLink(share,linksBefore[index]),true);
    });
    // The plan is still "approved" (its email is queued), yet both the stable
    // and the pre-stable link already open the updated proposal.
    for(const link of [linksBefore[0],oldLinks[0]]){
      const opened=await openAsRuntime(link,linkKeys.issueVerifiedRecipient(sharesAfter[0]));
      assert.equal(opened.proposal.trip.startDate,"2028-02-10");
    }
    await assert.rejects(openAsRuntime(oldLinks[0],linkKeys.issueVerifiedRecipient(sharesAfter[1])),{status:401});
    await assert.rejects(openAsRuntime(legacyLink({...sharesBefore[0],generation:2}),linkKeys.issueVerifiedRecipient(sharesAfter[0])),{status:404,reason:"signature"});
    const replaced=sharesBefore.flatMap(share=>[share.client_message_id,share.staff_message_id]);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.communication_messages WHERE organisation_id=$1 AND id=ANY($2::uuid[]) AND status='suppressed'",[organisationId,replaced])).rows[0].n,4);
    assert.equal((await new TravelPlanRepository(pool,otherOrg).get(created.reference)),null);
    // The request stays readable after the update that answers it is published.
    assert.deepEqual(await asRequested(),[{...request,current:false}]);
    assert.equal(current.changes_requested,false);
    const currentRoster=await participants.get(created.reference);
    for(const item of currentRoster.items)await pool.query("INSERT INTO twe.proposal_participant_decisions(id,organisation_id,plan_id,revision_id,participant_id,decision,terms_version) VALUES($1,$2,$3,$4,$5,'accepted',$6)",[randomUUID(),organisationId,created.id,current.approved_revision_id,item.id,updatedTerms.version]);
    await pool.query("UPDATE twe.travel_plans SET status='accepted' WHERE organisation_id=$1 AND id=$2",[organisationId,created.id]);
    const nextStarted=await repository.startAmendment(created.reference,current.version,editor,"nonmaterial-start");
    const nextSaved=await repository.save(created.reference,{...nextStarted.body,trip:{...nextStarted.body.trip,title:"Editorial title correction"}},nextStarted.version,editor,"nonmaterial-save");
    await repository.changeAmendment(created.reference,nextSaved.version,"approve",owner,"nonmaterial-approve");
    // Published again before a small correction: the carried acceptances keep the terms they accepted.
    await publishTerms(pool,organisationId,preservedUser,"The planning fee is paid in three parts.");
    const carried=await new TravelPlanAmendmentPublication(repository,{proposalDelivery:delivery}).publish(created.reference,nextSaved.version,owner,"nonmaterial-publish");
    assert.deepEqual(await snapshotFor(carried.approved_revision_id),updatedTerms,"Carried acceptances keep the accepted terms");
    assert.equal(carried.status,"accepted");
    assert.equal(carried.acceptanceRequired,false);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.proposal_participant_decisions WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3 AND carried_from_decision_id IS NOT NULL",[organisationId,created.id,carried.approved_revision_id])).rows[0].n,2);
    const sharesLater=(await pool.query("SELECT * FROM twe.proposal_shares WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3 ORDER BY recipient_email",[organisationId,created.id,carried.approved_revision_id])).rows;
    assert.deepEqual(sharesLater.map(share=>share.id),sharesBefore.map(share=>share.id));
    sharesLater.forEach((share,index)=>assert.equal(linkKeys.verifyLink(share,linksBefore[index]),true));
    assert.equal((await openAsRuntime(oldLinks[1],linkKeys.issueVerifiedRecipient(sharesLater[1]))).proposal.trip.title,"Editorial title correction");
  });

  await context.test("Travel Pack publication preserves payments, keeps the client link and recalculates its expiry",async()=>{
    const editor={id:preservedUser,role:"editor",organisationId};
    const owner={...editor,role:"owner"};
    const repository=new TravelPlanRepository(pool,organisationId);
    const body={schemaVersion:1,trip:{title:"Revision pack",destination:"Kumasi",startDate:"2028-03-10",endDate:"2028-03-15",currency:"USD"},cover:{layout:"editorial",headline:"Revision pack",heroMediaId:null},packDetails:{welcome:"Welcome"},sections:[],closing:{visible:true,heading:"Ready",message:"Synthetic closing",action:"none",mediaId:null}};
    const created=await repository.create({sourceKind:"scratch",sourceId:null,stage:"pack",body},editor,"pack-update-create");
    const payments=new TravelPlanPayments(pool,organisationId);
    // No reason is needed, and repeating the request does not add a version.
    const packTerms={operationId:randomUUID(),expectedVersion:0,currency:"USD",feeMinor:10000,depositMinor:5000};
    for(let attempt=0;attempt<2;attempt++)assert.equal((await payments.setTerms(created.reference,packTerms,owner,"pack-update-terms")).version,1);
    await payments.record(created.reference,{operationId:randomUUID(),expectedVersion:1,amountMinor:10000,receivedDate:"2026-12-17",paymentReference:"SYNTHETIC-REVISION",note:null},owner,"pack-update-payment");
    await repository.approve(created.reference,1,owner,"pack-update-approve");
    const delivery=new TravelPackDelivery(pool,organisationId,"test",{enabled:true});
    await delivery.queue(created.reference,{expectedVersion:1,recipient:{name:"Pack Traveller",email:"pack-update@example.invalid"},documentAssignments:[]},owner,"pack-update-send");
    const before=await repository.get(created.reference);
    const oldShare=(await pool.query("SELECT *,trip_end_date::text AS trip_end_date FROM twe.travel_pack_shares WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3",[organisationId,created.id,before.approved_revision_id])).rows[0];
    const packKeys=createPackCapabilities({environment:"test",key:Buffer.alloc(32,9)});
    const savedLink=packKeys.issueLink(oldShare);
    const oldExpiry=Math.floor(Date.parse(oldShare.expires_at)/1000);
    const legacyPackLink=["p1",oldShare.id,oldExpiry,createHmac("sha256",Buffer.alloc(32,9)).update(JSON.stringify(["twe-pack-v1","link","test",organisationId,created.id,oldShare.revision_id,oldShare.id,oldShare.generation,oldShare.recipient_email,oldShare.trip_end_date,oldExpiry])).digest("base64url")].join(".");
    await pool.query("UPDATE twe.travel_pack_shares SET first_sent_at=now() WHERE organisation_id=$1 AND id=$2",[organisationId,oldShare.id]);
    const started=await repository.startAmendment(created.reference,1,editor,"pack-update-start");
    const saved=await repository.save(created.reference,{...started.body,trip:{...started.body.trip,endDate:"2028-04-15"}},started.version,editor,"pack-update-save");
    await repository.changeAmendment(created.reference,saved.version,"approve",owner,"pack-update-review");
    const published=await new TravelPlanAmendmentPublication(repository,{packDelivery:delivery}).publish(created.reference,saved.version,owner,"pack-update-publish");
    assert.equal(published.notificationsQueued,1);
    assert.equal((await payments.get(created.reference)).paidMinor,10000);
    const refreshed=(await pool.query("SELECT *,trip_end_date::text AS trip_end_date FROM twe.travel_pack_shares WHERE organisation_id=$1 AND plan_id=$2 AND revision_id=$3 AND revoked_at IS NULL",[organisationId,created.id,published.approved_revision_id])).rows[0];
    assert.equal(refreshed.id,oldShare.id);
    assert.equal(refreshed.generation,oldShare.generation);
    assert.equal(refreshed.trip_end_date,"2028-04-15");
    assert.ok(Date.parse(refreshed.expires_at)>Date.parse(oldShare.expires_at));
    assert.notEqual(refreshed.client_message_id,oldShare.client_message_id);
    assert.equal(packKeys.verifyLink(refreshed,savedLink),true);
    const runtime=await pool.connect();
    try{
      await runtime.query("SET ROLE twe_test_runtime");
      const query=(...args)=>runtime.query(...args);
      const packClient=new TravelPackClient({query,connect:async()=>({query,release(){}})},organisationId,"test",packKeys,Buffer.alloc(32,9),null);
      for(const link of [savedLink,legacyPackLink])assert.equal((await packClient.view(link,packKeys.issueVerifiedRecipient(refreshed))).pack.trip.endDate,"2028-04-15");
    }finally{await runtime.query("RESET ROLE");runtime.release();}
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.travel_pack_shares WHERE organisation_id=$1 AND plan_id=$2",[organisationId,created.id])).rows[0].n,1);
  });

  await context.test("an accepted post-pack proposal creates a private pack amendment without moving its payment ledger",async()=>{
    const editor={id:preservedUser,role:"editor",organisationId};
    const owner={...editor,role:"owner"};
    const repository=new TravelPlanRepository(pool,organisationId);
    const body={schemaVersion:1,trip:{title:"Linked group",destination:"Cape Coast",startDate:"2028-06-10",endDate:"2028-06-15",currency:"USD"},cover:{layout:"editorial",headline:"Linked group",heroMediaId:null},sections:[],closing:{visible:true,heading:"Ready",message:"Synthetic closing",action:"confirm",mediaId:null}};
    const proposal=await repository.create({sourceKind:"scratch",sourceId:null,body},editor,"linked-create");
    await repository.approve(proposal.reference,1,owner,"linked-approve");
    const approved=await repository.get(proposal.reference);
    const participants=new ProposalParticipants(pool,organisationId);
    const roster=await participants.lockRoster(proposal.reference,{expectedVersion:1,participants:[{name:"Linked A",email:"linked-a@example.invalid"},{name:"Linked B",email:"linked-b@example.invalid"}]},owner,"linked-roster");
    for(const item of roster.items)await pool.query("INSERT INTO twe.proposal_participant_decisions(id,organisation_id,plan_id,revision_id,participant_id,decision,terms_version) VALUES($1,$2,$3,$4,$5,'accepted','linked-v1')",[randomUUID(),organisationId,proposal.id,approved.approved_revision_id,item.id]);
    await pool.query("UPDATE twe.travel_plans SET status='accepted' WHERE organisation_id=$1 AND id=$2",[organisationId,proposal.id]);
    await repository.convertAcceptedProposal(proposal.reference,1,owner,"linked-convert-pack");
    const payments=new TravelPlanPayments(pool,organisationId);
    await payments.setTerms(proposal.reference,{operationId:randomUUID(),expectedVersion:0,currency:"USD",feeMinor:5000,depositMinor:2500,reason:"Synthetic linked proposal"},owner,"linked-terms");
    await payments.record(proposal.reference,{operationId:randomUUID(),expectedVersion:1,amountMinor:5000,receivedDate:"2026-12-17",paymentReference:"SYNTHETIC-LINKED",note:null},owner,"linked-payment");
    await repository.approve(proposal.reference,1,owner,"linked-pack-approve");
    const packBefore=await repository.get(proposal.reference);
    const linked=await repository.startProposalAfterPack(proposal.reference,packBefore.version,editor,"linked-proposal-start");
    assert.equal(linked.related_pack_id,proposal.id);
    await repository.approve(linked.reference,1,owner,"linked-proposal-approve");
    const linkedApproved=await repository.get(linked.reference);
    const linkedRoster=await participants.lockRoster(linked.reference,{expectedVersion:1,participants:[{name:"Linked A",email:"linked-a@example.invalid"},{name:"Linked B",email:"linked-b@example.invalid"}]},owner,"linked-proposal-roster");
    for(const item of linkedRoster.items)await pool.query("INSERT INTO twe.proposal_participant_decisions(id,organisation_id,plan_id,revision_id,participant_id,decision,terms_version) VALUES($1,$2,$3,$4,$5,'accepted','linked-v2')",[randomUUID(),organisationId,linked.id,linkedApproved.approved_revision_id,item.id]);
    await pool.query("UPDATE twe.travel_plans SET status='accepted' WHERE organisation_id=$1 AND id=$2",[organisationId,linked.id]);
    const applied=await repository.convertAcceptedProposal(linked.reference,1,owner,"linked-apply-to-pack");
    assert.equal(applied.reference,proposal.reference);
    assert.equal(applied.amendment_status,"draft");
    const packAfter=await repository.get(proposal.reference);
    assert.equal(packAfter.status,"approved");
    assert.equal(packAfter.approved_revision_id,packBefore.approved_revision_id);
    assert.equal(packAfter.applied_proposal_id,linked.id);
    assert.equal(packAfter.applied_proposal_revision_id,linkedApproved.approved_revision_id);
    await repository.startAmendment(linked.reference,linkedApproved.version,editor,"linked-proposal-next-update");
    // Delivery runs as the hosted API role: resolving the applied proposal
    // roster must not depend on UPDATE privilege over immutable revisions.
    const runtimeClient=await pool.connect();
    try {
      await runtimeClient.query("SET ROLE twe_test_runtime");
      const query=(...args)=>runtimeClient.query(...args);
      const runtimePool={query,connect:async()=>({query,release(){}})};
      const delivery=new TravelPackDelivery(runtimePool,organisationId,"test",{enabled:true});
      assert.deepEqual((await delivery.get(proposal.reference)).recipients.map(item=>item.email).sort(),["linked-a@example.invalid","linked-b@example.invalid"]);
    } finally {
      await runtimeClient.query("RESET ROLE");
      runtimeClient.release();
    }
    assert.equal((await payments.get(proposal.reference)).paidMinor,5000);
  });

  await context.test("the dashboard lists reviews, money owed and trips starting soon, for one organisation only",async()=>{
    const editor={id:preservedUser,role:"editor",organisationId};
    const owner={...editor,role:"owner"};
    const repository=new TravelPlanRepository(pool,organisationId);
    const day=offset=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
    const body=(title,start,end)=>({schemaVersion:1,trip:{title,destination:"Accra",startDate:start,endDate:end,currency:"GHS"},cover:{layout:"editorial",headline:title,heroMediaId:null},sections:[],closing:{visible:false,heading:"Closing",message:"Thanks",action:"none"}});
    const review=await repository.create({sourceKind:"scratch",sourceId:null,body:body("Attention review",day(90),day(95))},editor,"attention-review");
    await repository.submitForReview(review.reference,1,editor,"attention-review-submit");
    const soon=await repository.create({sourceKind:"scratch",sourceId:null,stage:"pack",body:body("Attention soon",day(10),day(14))},editor,"attention-soon");
    const later=await repository.create({sourceKind:"scratch",sourceId:null,stage:"pack",body:body("Attention later",day(60),day(64))},editor,"attention-later");
    const payments=new TravelPlanPayments(pool,organisationId);
    await payments.setTerms(soon.reference,{operationId:randomUUID(),expectedVersion:0,currency:"GHS",feeMinor:200000,depositMinor:100000},owner,"attention-terms");
    await payments.record(soon.reference,{operationId:randomUUID(),expectedVersion:1,amountMinor:50000,receivedDate:day(0),paymentReference:"SYNTHETIC-ATTENTION",note:null},owner,"attention-payment");
    await payments.setTerms(later.reference,{operationId:randomUUID(),expectedVersion:0,currency:"GHS",feeMinor:100000,depositMinor:50000},owner,"attention-paid-terms");
    await payments.record(later.reference,{operationId:randomUUID(),expectedVersion:1,amountMinor:100000,receivedDate:day(0),paymentReference:"SYNTHETIC-PAID",note:null},owner,"attention-paid");
    const overpaid=await repository.create({sourceKind:"scratch",sourceId:null,stage:"pack",body:body("Attention credit",day(70),day(74))},editor,"attention-credit");
    await payments.setTerms(overpaid.reference,{operationId:randomUUID(),expectedVersion:0,currency:"GHS",feeMinor:100000,depositMinor:50000},owner,"attention-credit-terms");
    await payments.record(overpaid.reference,{operationId:randomUUID(),expectedVersion:1,amountMinor:130000,receivedDate:day(0),paymentReference:"SYNTHETIC-CREDIT",note:"Synthetic overpayment",confirmOverpayment:true},owner,"attention-credit-payment");
    const attention=await repository.attention({limit:50});
    const refs=list=>list.items.map(item=>item.reference);
    const held=attention.credit.items.find(item=>item.reference===overpaid.reference);
    assert.deepEqual([held.creditMinor,held.currency],[30000,"GHS"],"credit above the fee is listed with its amount");
    assert.ok(!refs(attention.credit).includes(later.reference)&&!refs(attention.credit).includes(soon.reference),"exactly paid and part-paid plans hold no credit");
    assert.ok(!refs(attention.payments).includes(overpaid.reference),"an overpaid plan owes nothing");
    assert.ok(refs(attention.reviews).includes(review.reference));
    assert.ok(refs(attention.upcoming).includes(soon.reference));
    assert.ok(!refs(attention.upcoming).includes(later.reference),"trips more than 30 days away wait");
    const owed=attention.payments.items.find(item=>item.reference===soon.reference);
    assert.deepEqual([owed.balanceMinor,owed.awaitingDeposit,owed.currency],[150000,true,"GHS"]);
    assert.ok(!refs(attention.payments).includes(later.reference),"fully paid plans are not listed");
    assert.ok(attention.reviews.total>=attention.reviews.items.length);
    // Nothing from this organisation is visible to another one.
    const other=await new TravelPlanRepository(pool,otherOrg).attention({limit:50});
    for(const list of [other.reviews,other.responses,other.payments,other.credit,other.upcoming])for(const reference of [review.reference,soon.reference,later.reference,overpaid.reference])assert.ok(!refs(list).includes(reference));
  });

  await context.test("staff mark a scratch pack as a group trip, audited and limited to scratch and template packs",async()=>{
    const editor={id:preservedUser,role:"editor",organisationId};
    const repository=new TravelPlanRepository(pool,organisationId);
    const flightId=randomUUID();
    const flight=seats=>({id:flightId,carrier:"Synthetic Air",departure:{location:"ACC",dateTime:"2028-06-01T09:00:00Z"},arrival:{location:"LOS",dateTime:"2028-06-01T10:00:00Z"},seats});
    const body=(title,sections=[])=>({schemaVersion:1,trip:{title,destination:"Accra",startDate:"2028-06-01",endDate:"2028-06-05",currency:"GHS",travellerCount:3},cover:{layout:"editorial",headline:title,heroMediaId:null},sections,closing:{visible:false,heading:"Closing",message:"Thanks",action:"none"}});
    const pack=await repository.create({sourceKind:"scratch",sourceId:null,stage:"pack",body:body("Group scratch pack")},editor,"group-create");
    // Planning needs the deposit before the draft can be saved.
    const owner={...editor,role:"owner"}, ledger=new TravelPlanPayments(pool,organisationId);
    await ledger.setTerms(pack.reference,{operationId:randomUUID(),expectedVersion:0,currency:"GHS",feeMinor:100000,depositMinor:50000},owner,"group-terms");
    await ledger.record(pack.reference,{operationId:randomUUID(),expectedVersion:1,amountMinor:50000,receivedDate:"2026-12-29",paymentReference:null,note:null},owner,"group-deposit");
    const before=await repository.get(pack.reference);
    assert.deepEqual([before.group_trip,before.group_trip_marked,before.group_trip_switchable],[false,false,true]);
    await assert.rejects(repository.setGroupTrip(pack.reference,true,{...editor,role:"viewer"},"group-viewer"),{status:403});
    assert.deepEqual(await repository.setGroupTrip(pack.reference,true,editor,"group-on"),{reference:pack.reference,group_trip_marked:true,group_trip:true});
    const after=await repository.get(pack.reference);
    assert.deepEqual([after.group_trip,after.version],[true,before.version],"marking does not touch the draft version");
    await repository.setGroupTrip(pack.reference,true,editor,"group-on-again");
    const audits=async action=>(await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND record_id=$2 AND action=$3",[organisationId,pack.id,action])).rows[0].n;
    assert.equal(await audits("travel_plan.group_trip_marked"),1,"setting the same value again adds nothing");
    // Seats already entered must be cleared before it is turned off, so none are hidden from staff.
    const flights={id:randomUUID(),type:"flights",title:"Flights",layout:"tickets",visible:true,content:{items:[flight(["12A","12B",""])]}};
    const saved=await repository.save(pack.reference,body("Group scratch pack",[flights]),after.version,editor,"group-seats");
    await assert.rejects(repository.setGroupTrip(pack.reference,false,editor,"group-off"),error=>error.status===409&&/Clear the extra seat boxes/.test(error.message));
    await repository.save(pack.reference,body("Group scratch pack",[{...flights,content:{items:[flight(["12A",""])]}}]),saved.version,editor,"group-one-seat");
    await repository.setGroupTrip(pack.reference,false,editor,"group-off");
    assert.equal((await repository.get(pack.reference)).group_trip,false);
    assert.equal(await audits("travel_plan.group_trip_cleared"),1);
    // Proposals and other organisations cannot be marked; the database refuses it too.
    const proposal=await repository.create({sourceKind:"scratch",sourceId:null,body:body("Scratch proposal")},editor,"group-proposal");
    assert.equal((await repository.get(proposal.reference)).group_trip_switchable,false);
    await assert.rejects(repository.setGroupTrip(proposal.reference,true,editor,"group-proposal-on"),{status:409});
    await assert.rejects(new TravelPlanRepository(pool,otherOrg).setGroupTrip(pack.reference,true,{...editor,organisationId:otherOrg},"group-other"),error=>[403,404].includes(error.status));
    await assert.rejects(pool.query("UPDATE twe.travel_plans SET group_trip_marked=true WHERE organisation_id=$1 AND id=$2",[organisationId,proposal.id]),{code:"23514"});
  });

  await context.test("overpayments are recorded in full, credit is refunded or used up, and payment references stay unique",async()=>{
    const editor={id:preservedUser,role:"editor",organisationId};
    const owner={...editor,role:"owner"};
    const repository=new TravelPlanRepository(pool,organisationId);
    const payments=new TravelPlanPayments(pool,organisationId);
    const body=title=>({schemaVersion:1,trip:{title,destination:"Accra",startDate:"2028-05-01",endDate:"2028-05-05",currency:"GHS"},cover:{layout:"editorial",headline:title,heroMediaId:null},sections:[],closing:{visible:false,heading:"Closing",message:"Thanks",action:"none"}});
    const pack=await repository.create({sourceKind:"scratch",sourceId:null,stage:"pack",body:body("Overpaid pack")},editor,"over-create");
    const second=await repository.create({sourceKind:"scratch",sourceId:null,stage:"pack",body:body("Second pack")},editor,"over-second");
    for(const plan of [pack,second])await payments.setTerms(plan.reference,{operationId:randomUUID(),expectedVersion:0,currency:"GHS",feeMinor:100000,depositMinor:50000},owner,"over-terms");
    const pay=(plan,amountMinor,extra={})=>payments.record(plan.reference,{operationId:randomUUID(),expectedVersion:1,amountMinor,receivedDate:"2026-12-29",paymentReference:null,note:null,...extra},owner,"over-pay");
    const ledger=async plan=>(await pool.query("SELECT count(*)::int AS rows FROM twe.travel_plan_payments p JOIN twe.travel_plans t ON t.organisation_id=p.organisation_id AND t.id=p.plan_id WHERE t.organisation_id=$1 AND t.reference=$2",[organisationId,plan.reference])).rows[0].rows;
    const audits=async(plan,action)=>(await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND record_id=$2 AND action=$3",[organisationId,plan.id,action])).rows[0].n;

    // Above the balance needs a confirmation and a note; then the full amount is kept.
    await assert.rejects(pay(pack,120000,{paymentReference:"MP 2612-29A"}),{status:409});
    await assert.rejects(pay(pack,120000,{paymentReference:"MP 2612-29A",confirmOverpayment:true}),{status:409});
    assert.equal(await ledger(pack),0);
    const overOperation=randomUUID();
    const overInput={operationId:overOperation,expectedVersion:1,amountMinor:120000,receivedDate:"2026-12-29",paymentReference:"MP 2612-29A",note:"Client sent the full trip budget",confirmOverpayment:true};
    const overpaid=await payments.record(pack.reference,overInput,owner,"over-pay");
    assert.deepEqual([overpaid.status,overpaid.paidMinor,overpaid.balanceMinor,overpaid.overpaidMinor,overpaid.fullyPaid,overpaid.depositConfirmed],["overpaid",120000,0,20000,true,true]);
    assert.equal(await audits(pack,"travel_plan.overpayment_recorded"),1);
    // Replays return the same result and add nothing; a changed replay is refused.
    assert.deepEqual(await payments.record(pack.reference,overInput,owner,"over-pay"),overpaid);
    await assert.rejects(payments.record(pack.reference,{...overInput,amountMinor:110000},owner,"over-pay"),{status:409});
    assert.equal(await ledger(pack),1);
    assert.equal(await audits(pack,"travel_plan.overpayment_recorded"),1);
    // Delivery is still allowed: the fee is fully paid.
    assert.doesNotThrow(()=>assertPackDelivery({stage:"pack",status:"approved",approved_revision_id:randomUUID()},overpaid));

    // Duplicate references are refused in any spelling and on any plan in the organisation.
    for(const spelling of ["MP 2612-29A","mp261229a"]){
      await assert.rejects(pay(pack,1000,{paymentReference:spelling,note:"dup",confirmOverpayment:true}),error=>error.status===409&&/already recorded/.test(error.message));
      await assert.rejects(pay(second,1000,{paymentReference:spelling}),error=>error.status===409&&/already recorded/.test(error.message));
    }
    assert.equal(await ledger(second),0);
    // Another organisation may use the same reference.
    // A separate synthetic tenant, so the shared other organisation stays without an owner.
    const paymentsOrg=randomUUID(), otherOwnerId=randomUUID();
    await pool.query("INSERT INTO twe.organisations(id,name) VALUES($1,'Synthetic payments tenant')",[paymentsOrg]);
    await pool.query("INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,role) VALUES($1,$2,'https://synthetic.invalid',$3,'owner')",[otherOwnerId,paymentsOrg,"other-payments-"+otherOwnerId]);
    const otherOwner={id:otherOwnerId,role:"owner",organisationId:paymentsOrg};
    const otherRepository=new TravelPlanRepository(pool,paymentsOrg), otherPayments=new TravelPlanPayments(pool,paymentsOrg);
    const otherPack=await otherRepository.create({sourceKind:"scratch",sourceId:null,stage:"pack",body:body("Other tenant pack")},{...otherOwner,role:"editor"},"other-create");
    await otherPayments.setTerms(otherPack.reference,{operationId:randomUUID(),expectedVersion:0,currency:"GHS",feeMinor:100000,depositMinor:50000},otherOwner,"other-terms");
    assert.equal((await otherPayments.record(otherPack.reference,{operationId:randomUUID(),expectedVersion:1,amountMinor:1000,receivedDate:"2026-12-29",paymentReference:"MP 2612-29A",note:null},otherOwner,"other-pay")).paidMinor,1000);
    // A reversed payment frees its reference for the corrected entry.
    const wrong=await pay(second,40000,{paymentReference:"BANK-777"});
    assert.equal(wrong.paidMinor,40000);
    const wrongId=(await pool.query("SELECT p.id FROM twe.travel_plan_payments p WHERE p.organisation_id=$1 AND p.plan_id=$2 AND p.kind='payment'",[organisationId,second.id])).rows[0].id;
    await payments.record(second.reference,{operationId:randomUUID(),expectedVersion:1,paymentId:wrongId,receivedDate:"2026-12-29",note:"Wrong amount entered"},owner,"over-reverse","reversal");
    assert.equal((await pay(second,45000,{paymentReference:"bank 777"})).paidMinor,45000);
    // Two plans recording the same new reference at once: exactly one succeeds.
    const raced=await Promise.allSettled([pay(pack,1000,{paymentReference:"RACE-1",note:"race",confirmOverpayment:true}),pay(second,1000,{paymentReference:"race 1"})]);
    assert.deepEqual(raced.map(result=>result.status).sort(),["fulfilled","rejected"]);
    assert.equal(raced.find(result=>result.status==="rejected").reason.status,409);
    const raceWinner=raced[0].status==="fulfilled"?pack:second;
    // Leave the pack with exactly 20000 credit for the refund checks.
    if(raceWinner===pack){const id=(await pool.query("SELECT id FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2 AND payment_reference='RACE-1'",[organisationId,pack.id])).rows[0].id;await payments.record(pack.reference,{operationId:randomUUID(),expectedVersion:1,paymentId:id,receivedDate:"2026-12-29",note:"Race test"},owner,"over-race-reverse","reversal");}
    assert.equal((await payments.get(pack.reference)).overpaidMinor,20000);

    // Refunds: Owner or Superadmin only, never above the credit, and they reduce net paid.
    const refund=amountMinor=>({operationId:randomUUID(),expectedVersion:1,amountMinor,receivedDate:"2026-12-29",paymentReference:"MOMO-REFUND-1",note:"Refunded the extra"});
    await assert.rejects(payments.record(pack.reference,refund(5000),editor,"over-refund","refund"),{status:403});
    await assert.rejects(payments.record(pack.reference,refund(5000),otherOwner,"over-refund","refund"),{status:403});
    await assert.rejects(payments.record(pack.reference,{...refund(5000),paymentReference:undefined},owner,"over-refund","refund"),{name:"ZodError"});
    await assert.rejects(payments.record(pack.reference,refund(20001),owner,"over-refund","refund"),error=>error.status===409&&/unresolved credit/.test(error.message));
    const refundInput=refund(5000);
    const partly=await payments.record(pack.reference,refundInput,owner,"over-refund","refund");
    assert.deepEqual([partly.status,partly.paidMinor,partly.overpaidMinor],["overpaid",115000,15000]);
    assert.deepEqual(await payments.record(pack.reference,refundInput,owner,"over-refund","refund"),partly,"refund replay");
    assert.equal(await audits(pack,"travel_plan.payment_refunded"),1);
    await assert.rejects(payments.record(pack.reference,refund(15001),owner,"over-refund","refund"),{status:409});

    // Raising the fee uses the credit first.
    const raised=await payments.setTerms(pack.reference,{operationId:randomUUID(),expectedVersion:1,currency:"GHS",feeMinor:125000,depositMinor:50000},owner,"over-raise");
    assert.deepEqual([raised.status,raised.overpaidMinor,raised.balanceMinor],["deposit_confirmed",0,10000]);
    await assert.rejects(payments.record(pack.reference,{...refund(1),expectedVersion:2},owner,"over-refund","refund"),{status:409},"no credit left to refund");
    // Lowering it below the amount paid needs a confirmation and a reason, and is audited.
    const lower={operationId:randomUUID(),expectedVersion:2,currency:"GHS",feeMinor:100000,depositMinor:50000};
    await assert.rejects(payments.setTerms(pack.reference,lower,owner,"over-lower"),{status:409});
    await assert.rejects(payments.setTerms(pack.reference,{...lower,confirmOverpayment:true},owner,"over-lower"),{status:409});
    const lowered=await payments.setTerms(pack.reference,{...lower,confirmOverpayment:true,reason:"Agreed discount"},owner,"over-lower");
    assert.deepEqual([lowered.status,lowered.overpaidMinor,lowered.version],["overpaid",15000,3]);
    assert.equal(await audits(pack,"travel_plan.fee_reduced_below_paid"),1);
    const closed=await payments.record(pack.reference,{...refund(15000),expectedVersion:3},owner,"over-refund","refund");
    assert.deepEqual([closed.status,closed.paidMinor,closed.overpaidMinor,closed.fullyPaid],["fully_paid",100000,0,true]);

    // The database itself keeps refunds complete, unknown kinds out and history immutable.
    const termsId=(await pool.query("SELECT id FROM twe.travel_plan_fee_terms WHERE organisation_id=$1 AND plan_id=$2 ORDER BY version DESC LIMIT 1",[organisationId,pack.id])).rows[0].id;
    const raw=(kind,reference,note)=>pool.query("INSERT INTO twe.travel_plan_payments(id,organisation_id,plan_id,terms_id,currency,kind,amount_minor,payment_reference,received_date,note,recorded_by) VALUES($1,$2,$3,$4,'GHS',$5,1,$6,'2026-12-29',$7,$8)",[randomUUID(),organisationId,pack.id,termsId,kind,reference,note,preservedUser]);
    await assert.rejects(raw("refund",null,"no reference"),{code:"23514"});
    await assert.rejects(raw("refund","REF",null),{code:"23514"});
    await assert.rejects(raw("credit","REF","unknown kind"),{code:"23514"});
    for(const statement of ["UPDATE twe.travel_plan_payments SET note='changed' WHERE organisation_id=$1 AND plan_id=$2 AND kind='refund'","DELETE FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2 AND kind='refund'"])
      await assert.rejects(pool.query(statement,[organisationId,pack.id]),/append-only/);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2 AND kind='refund'",[organisationId,pack.id])).rows[0].n,2);
    // A mistaken refund is reversed (Owner or Superadmin): the credit comes back and the refund stays.
    const refundId=(await pool.query("SELECT id FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2 AND kind='refund' AND amount_minor=15000",[organisationId,pack.id])).rows[0].id;
    const undo={operationId:randomUUID(),expectedVersion:3,paymentId:refundId,receivedDate:"2026-12-29",note:"Refund never left the account"};
    await assert.rejects(payments.record(pack.reference,undo,editor,"over-undo","reversal"),{status:403});
    await assert.rejects(payments.record(pack.reference,{...undo,note:undefined},owner,"over-undo","reversal"),{name:"ZodError"});
    const undone=await payments.record(pack.reference,undo,owner,"over-undo","reversal");
    assert.deepEqual([undone.status,undone.paidMinor,undone.overpaidMinor],["overpaid",115000,15000]);
    assert.deepEqual(await payments.record(pack.reference,undo,owner,"over-undo","reversal"),undone,"refund reversal replay");
    assert.equal(await audits(pack,"travel_plan.refund_reversed"),1);
    const stored=(await pool.query("SELECT kind,amount_minor::int AS amount FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2 AND reverses_id=$3",[organisationId,pack.id,refundId])).rows;
    assert.deepEqual(stored,[{kind:"refund_reversal",amount:15000}]);
    const history=(await payments.get(pack.reference)).history;
    assert.equal(history.find(entry=>entry.id===refundId).reversed,true,"the refund stays in the history, marked reversed");
    // Once only, and a reversal itself cannot be reversed.
    await assert.rejects(payments.record(pack.reference,{...undo,operationId:randomUUID()},owner,"over-undo","reversal"),{status:409});
    await assert.rejects(payments.record(pack.reference,{...undo,operationId:randomUUID(),paymentId:undo.operationId},owner,"over-undo","reversal"),{status:409});
    // The database keeps each reversal kind linked to the right original.
    const otherRefund=(await pool.query("SELECT id,amount_minor FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2 AND kind='refund' AND amount_minor=5000",[organisationId,pack.id])).rows[0];
    const aPayment=(await pool.query("SELECT id,amount_minor FROM twe.travel_plan_payments WHERE organisation_id=$1 AND plan_id=$2 AND kind='payment' LIMIT 1",[organisationId,pack.id])).rows[0];
    const link=(kind,target)=>pool.query("INSERT INTO twe.travel_plan_payments(id,organisation_id,plan_id,terms_id,currency,kind,amount_minor,reverses_id,received_date,note,recorded_by) VALUES($1,$2,$3,$4,'GHS',$5,$6,$7,'2026-12-29','raw link',$8)",[randomUUID(),organisationId,pack.id,termsId,kind,target.amount_minor,target.id,preservedUser]);
    await assert.rejects(link("reversal",otherRefund),/must match an original payment/);
    await assert.rejects(link("refund_reversal",aPayment),/must match an original refund/);
    await assert.rejects(pool.query("INSERT INTO twe.travel_plan_payments(id,organisation_id,plan_id,terms_id,currency,kind,amount_minor,received_date,note,recorded_by) VALUES($1,$2,$3,$4,'GHS','refund_reversal',1,'2026-12-29','no link',$5)",[randomUUID(),organisationId,pack.id,termsId,preservedUser]),/must match an original refund/);
    await assert.rejects(link("payment",otherRefund),{code:"23514"},"only reversals carry a link");
    // The dashboard sees the same net total.
    const attention=await repository.attention({limit:50});
    assert.ok(!attention.payments.items.some(item=>item.reference===pack.reference),"a fully paid pack is not listed as owing");
  });

  await context.test("activation is identity-bound, atomic, single-use and audited; tutorials survive service recreation", async () => {
    const issuer = "https://activation.example.invalid";
    const settings = { issuer, audience: "a".repeat(64) };
    const identity = subject => ({ ...settings, subject });
    const invitations = new Invitations(pool, otherOrg, settings, "test", "installer-subject");
    const input = { identity: identity("installer-subject"), subject: "new-owner", approvalReference: "TEST-1", requestId: "test-activation" };
    await assert.rejects(invitations.issue({ ...input, identity: identity("attacker") }));
    const invitation = await invitations.issue(input);
    const competing = await invitations.issue({ ...input, subject: "competing-owner" });
    await assert.rejects(invitations.claim(identity("wrong-subject"), invitation.code, "test-wrong"));
    await assert.rejects(invitations.claim({ ...identity("new-owner"), audience: "wrong" }, invitation.code, "test-wrong-aud"));
    const race = await Promise.allSettled([invitations.claim(identity("new-owner"), invitation.code, "test-claim-a"), invitations.claim(identity("new-owner"), invitation.code, "test-claim-b")]);
    assert.equal(race.filter(result => result.status === "fulfilled").length, 1);
    assert.equal((await invitations.identityStatus(identity("new-owner"))).status, "active");
    await assert.rejects(invitations.claim(identity("competing-owner"), competing.code, "test-competing"));
    await assert.rejects(invitations.issue({ ...input, subject: "second-owner" }));
    const { rows: [owner] } = await pool.query("SELECT id,role FROM twe.staff_users WHERE organisation_id=$1 AND subject='new-owner'", [otherOrg]);
    const actor = { ...owner, organisationId: otherOrg };
    const tutorials = new TutorialService(pool, otherOrg);
    const first = await tutorials.run(actor);
    assert.equal(first.progress.status, "new");
    const started = await tutorials.run(actor, { type: "start", revision: 0 });
    assert.equal(started.progress.status, "active");
    const paused = await tutorials.run(actor, { type: "skip", revision: 1 });
    assert.equal(paused.progress.status, "paused");
    await assert.rejects(tutorials.run(actor, { type: "complete", revision: 1 }), /another tab/);
    assert.deepEqual((await new TutorialService(pool, otherOrg).run(actor)).progress, paused.progress);
    await assert.rejects(new TutorialService(pool, organisationId).run(actor));
    // Exercise the restricted runtime grants, not just the migration owner.
    const runtimeClient = await pool.connect();
    let runtimeEditor;
    try {
      await runtimeClient.query("SET ROLE twe_test_runtime");
      const query = (...args) => runtimeClient.query(...args);
      const runtimePool = { query, connect: async () => ({ query, release() {} }) };
      assert.equal((await new TutorialService(runtimePool, otherOrg).run(actor)).progress.status, "paused");
      const runtimeInvitations = new Invitations(runtimePool, otherOrg, settings, "test");
      const invited = await runtimeInvitations.issue({ actor, subject: "runtime-editor", approvalReference: "TEST-RUNTIME", requestId: "test-runtime" });
      assert.equal((await runtimeInvitations.preview(identity("runtime-editor"), invited.code)).role, "editor");
      await runtimeInvitations.claim(identity("runtime-editor"), invited.code, "test-runtime-claim");

      // Invitation-email delivery is a separate durable queue; prove migration
      // grants and worker claim/lease/failure/retry using the actual runtime role.
      const deliveryConfig = readInvitationDeliveryConfig({
        TWE_INVITATION_DELIVERY_ENABLED: "true",
        TWE_INVITATION_DELIVERY_SECRET: randomBytes(32).toString("base64url"),
      });
      const emailService = new Invitations(runtimePool, otherOrg, settings, "test", "", deliveryConfig);
      const emailInput = (subject) => ({
        actor, subject, role: "editor", sendEmail: true,
        recipientEmail: "synthetic-staff@example.invalid",
        approvalReference: "TEST-EMAIL", requestId: "test-email-delivery",
      });
      const emailed = await emailService.issue(emailInput("runtime-emailed-editor"));
      assert.equal(emailed.code, undefined);
      assert.equal(emailed.delivery, "queued");
      const { rows: [pending] } = await query(
        "SELECT status,recipient_email,template_snapshot FROM twe.staff_invitation_deliveries WHERE invitation_id=$1",
        [emailed.id],
      );
      assert.equal(pending.status, "pending");
      assert.equal(pending.recipient_email, "synthetic-staff@example.invalid");
      assert.equal(pending.template_snapshot, null);
      const code = invitationEmailCode(deliveryConfig, {
        id: emailed.id, organisationId: otherOrg, environment: "test",
        subject: "runtime-emailed-editor",
      });
      const { rows: [stored] } = await query("SELECT token_hash FROM twe.staff_invitations WHERE id=$1", [emailed.id]);
      assert.equal(stored.token_hash, createHash("sha256").update(code).digest("hex"));
      const emailOutbox = new InvitationDeliveryOutbox(runtimePool, otherOrg, "test");
      const firstDelivery = await emailOutbox.claim(defaultInvitationCopy);
      assert.equal(firstDelivery.invitation_id, emailed.id);
      assert.equal(firstDelivery.subject, "runtime-emailed-editor");
      assert.deepEqual(firstDelivery.template_snapshot, defaultInvitationCopy);
      assert.equal(await emailOutbox.isStillValid(firstDelivery), true);
      await emailOutbox.fail(firstDelivery, "provider_rejected");
      await query("UPDATE twe.staff_invitation_deliveries SET available_at=now()-interval '1 second' WHERE invitation_id=$1", [emailed.id]);
      const retry = await emailOutbox.claim({ ...defaultInvitationCopy, heading: "Changed after first attempt" });
      assert.equal(retry.invitation_id, emailed.id);
      assert.deepEqual(retry.template_snapshot, defaultInvitationCopy, "retry retains original approved email copy");
      assert.equal(await emailOutbox.finish(retry, "synthetic-provider-id"), true);
      await emailService.revoke({ actor, id: emailed.id, requestId: "test-email-revoke" });
      await assert.rejects(emailService.claim(identity("runtime-emailed-editor"), code, "test-email-revoked"));
      const cancelled = await emailService.issue(emailInput("runtime-email-revoked-before-delivery"));
      await emailService.revoke({ actor, id: cancelled.id, requestId: "test-email-cancel" });
      assert.equal(await emailOutbox.claim(defaultInvitationCopy), undefined);
      const { rows: [cancelState] } = await query(
        "SELECT status FROM twe.staff_invitation_deliveries WHERE invitation_id=$1", [cancelled.id],
      );
      assert.equal(cancelState.status, "cancelled");

      // Email-only form: no Cloudflare subject or administrator approval reference.
      // Only the same signed Cloudflare email, issuer and app audience may claim.
      const emailOnly = await emailService.issue({
        actor, recipientEmail: "New.Staff@Example.invalid", role: "editor",
        sendEmail: true, requestId: "test-email-only",
      });
      assert.equal(emailOnly.code, undefined);
      const { rows: [bound] } = await query(
        "SELECT subject,invited_email,approval_reference,token_hash FROM twe.staff_invitations WHERE id=$1",
        [emailOnly.id],
      );
      assert.match(bound.subject, /^email:[a-f0-9]{64}$/);
      assert.equal(bound.invited_email, "new.staff@example.invalid");
      assert.equal(bound.approval_reference, `EMAIL-${emailOnly.id}`);
      const boundCode = invitationEmailCode(deliveryConfig, {
        id: emailOnly.id, organisationId: otherOrg, environment: "test", subject: bound.subject,
      });
      assert.equal(bound.token_hash, createHash("sha256").update(boundCode).digest("hex"));
      await assert.rejects(emailService.preview(identity("unverified-person"), boundCode), { status: 403 });
      await assert.rejects(emailService.preview({ ...identity("another-person"), email: "different@example.invalid" }, boundCode), { status: 403 });
      await assert.rejects(emailService.preview({ ...identity("another-person"), email: "new.staff@example.invalid", audience: "wrong" }, boundCode), { status: 403 });
      const recipientIdentity = { ...identity("new-cloudflare-subject"), email: "NEW.STAFF@example.invalid" };
      assert.equal((await emailService.preview(recipientIdentity, boundCode)).role, "editor");
      assert.deepEqual(await emailService.claim(recipientIdentity, boundCode, "test-email-only-claim"),
        { activated: true, role: "editor" });
      await assert.rejects(emailService.claim(recipientIdentity, boundCode, "test-email-only-replay"), { status: 403 });
      const { rows: [boundUser] } = await query(
        "SELECT subject,role,active FROM twe.staff_users WHERE organisation_id=$1 AND subject=$2",
        [otherOrg, "new-cloudflare-subject"],
      );
      assert.equal(boundUser.role, "editor");
      assert.equal(boundUser.active, true);

      const noEmail = await emailService.issue({
        actor, recipientEmail: "missing-claim@example.invalid", sendEmail: true,
        requestId: "test-email-only-missing-claim",
      });
      const { rows: [withoutClaim] } = await query("SELECT subject FROM twe.staff_invitations WHERE id=$1", [noEmail.id]);
      const noEmailCode = invitationEmailCode(deliveryConfig, {
        id: noEmail.id, organisationId: otherOrg, environment: "test", subject: withoutClaim.subject,
      });
      await assert.rejects(emailService.preview(identity("new-sign-in-without-email"), noEmailCode), { status: 403 });
      await emailService.revoke({ actor, id: noEmail.id, requestId: "test-email-only-no-claim-revoke" });
      const { rows: [editor] } = await query("SELECT id,role FROM twe.staff_users WHERE organisation_id=$1 AND subject='runtime-editor'", [otherOrg]);
      runtimeEditor = { ...editor, organisationId: otherOrg };
      const editorTours = await new TutorialService(runtimePool, otherOrg).run(runtimeEditor);
      assert.equal(editorTours.catalogue.some(tour => ["staff", "publishing"].includes(tour.id)), false);
      await assert.rejects(runtimeInvitations.issue({ actor: runtimeEditor, subject: "escalation", approvalReference: "TEST-DENIED" }));
    } finally { await runtimeClient.query("RESET ROLE"); runtimeClient.release(); }
    const admin = new Administration(pool, otherOrg, settings, "test");
    await admin.revokeSessions(actor, runtimeEditor.id, "test-revoke-editor");
    await assert.rejects(admin.revokeSessions(actor, actor.id, "test-deny-owner"));
    await assert.rejects(admin.staffEvents(runtimeEditor));
    const editorInvite = await invitations.issue({ actor, subject: "new-editor", approvalReference: "TEST-EDITOR", requestId: "test-editor" });
    await invitations.revoke({ actor, id: editorInvite.id, requestId: "test-revoke" });
    await assert.rejects(invitations.claim(identity("new-editor"), editorInvite.code, "test-revoked"));
    const expired = await invitations.issue({ actor, subject: "expired-editor", approvalReference: "TEST-EXPIRED", requestId: "test-expired" });
    await pool.query("UPDATE twe.staff_invitations SET created_at=now()-interval '2 days',expires_at=now()-interval '1 day' WHERE id=$1", [expired.id]);
    await assert.rejects(invitations.claim(identity("expired-editor"), expired.code, "test-expired"));
    await pool.query("UPDATE twe.staff_users SET active=false WHERE id=$1", [owner.id]);
    await assert.rejects(tutorials.run(actor));
    await assert.rejects(invitations.issue({ actor, subject: "disabled-owner-editor", approvalReference: "TEST-DISABLED" }));
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND action='staff.invitation_accepted'", [otherOrg])).rows[0].n, 3);
  });

  await context.test("Issue 02: installer authority closes after first Owner, including races and inactive-Owner recovery", async () => {
    const scope = randomUUID();
    const settings = {
      issuer: "https://issue02.example.invalid",
      audience: "c".repeat(64),
    };
    const identity = (subject) => ({ ...settings, subject });
    const installer = identity("synthetic-installer");
    await pool.query(
      "INSERT INTO twe.organisations(id,name) VALUES($1,'Synthetic installer lifecycle')",
      [scope],
    );
    // Each concurrent claim gets its own connection and restricted runtime role.
    const clients = await Promise.all([pool.connect(), pool.connect()]);
    try {
      for (const client of clients) {
        await client.query("SET ROLE twe_test_runtime");
        assert.equal((await client.query("SELECT current_user")).rows[0].current_user, "twe_test_runtime");
      }
      const runtimePools = clients.map((client) => {
        const query = (...args) => client.query(...args);
        return { query, connect: async () => ({ query, release() {} }) };
      });
      const makeService = (runtimePool, config = settings, environment = "test", installerSubject = installer.subject, tenant = scope) =>
        new Invitations(runtimePool, tenant, config, environment, installerSubject);
      const service = makeService(runtimePools[0]);
      const input = (subject) => ({
        identity: installer, subject, approvalReference: "ISSUE02-SYNTHETIC",
        requestId: "issue02-lifecycle",
      });
      assert.equal((await service.identityStatus(installer)).canIssueOwner, true);
      await assert.rejects(makeService(runtimePools[0], settings, "test", "").issue(input(randomUUID())), { status: 403 });
      for (const change of [
        { issuer: "https://other.example.invalid" },
        { audience: "d".repeat(64) },
        { subject: "not-the-installer", email: "approved@example.invalid" },
      ]) {
        await assert.rejects(service.issue({ ...input(randomUUID()), identity: { ...installer, ...change } }), { status: 403 });
      }

      const expiredSubject = randomUUID();
      const expired = await service.issue(input(expiredSubject));
      await pool.query(
        "UPDATE twe.staff_invitations SET created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' WHERE id=$1",
        [expired.id],
      );
      await assert.rejects(service.claim(identity(expiredSubject), expired.code, "issue02-expired"), { status: 403 });

      const revokedSubject = randomUUID();
      const revoked = await service.issue(input(revokedSubject));
      await service.revoke({ identity: installer, id: revoked.id, requestId: "issue02-revoke" });
      await assert.rejects(service.claim(identity(revokedSubject), revoked.code, "issue02-revoked"), { status: 403 });

      const replacementSubject = randomUUID();
      const superseded = await service.issue(input(replacementSubject));
      const replacement = await service.issue(input(replacementSubject));
      assert.notEqual(superseded.code, replacement.code);
      assert.match(replacement.code, /^[A-Za-z0-9_-]{43}$/);
      const stored = (await pool.query(
        "SELECT token_hash,purpose,role,created_by FROM twe.staff_invitations WHERE id=$1",
        [replacement.id],
      )).rows[0];
      assert.equal(stored.purpose, "initial_owner");
      assert.equal(stored.role, "owner");
      assert.equal(stored.created_by, null);
      assert.notEqual(stored.token_hash, replacement.code);
      assert.match(stored.token_hash, /^[a-f0-9]{64}$/);
      await assert.rejects(service.claim(identity(replacementSubject), superseded.code, "issue02-superseded"), { status: 403 });
      await assert.rejects(
        makeService(runtimePools[0], settings, "staging").claim(identity(replacementSubject), replacement.code, "issue02-wrong-environment"),
        { status: 403 },
      );
      await assert.rejects(
        makeService(runtimePools[0], settings, "test", installer.subject, organisationId).claim(identity(replacementSubject), replacement.code, "issue02-wrong-tenant"),
        { status: 403 },
      );

      // An identity provisioned separately after issuance must not be overwritten
      // or silently reactivated/upgraded by a still-unclaimed Owner invitation.
      const existingSubject = randomUUID();
      const existingInvite = await service.issue(input(existingSubject));
      const existingId = randomUUID();
      await pool.query(
        "INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,access_audience,role,active) VALUES($1,$2,$3,$4,$5,'editor',false)",
        [existingId, scope, settings.issuer, existingSubject, settings.audience],
      );
      await assert.rejects(service.claim(identity(existingSubject), existingInvite.code, "issue02-no-replacement"), { status: 403 });
      assert.deepEqual((await pool.query(
        "SELECT id,role,active FROM twe.staff_users WHERE id=$1", [existingId],
      )).rows[0], { id: existingId, role: "editor", active: false });

      const subjects = [randomUUID(), randomUUID()];
      const invites = [];
      for (const subject of subjects) invites.push(await service.issue(input(subject)));
      const race = await Promise.allSettled(invites.map((invite, index) =>
        makeService(runtimePools[index]).claim(identity(subjects[index]), invite.code, `issue02-concurrent-${index}`),
      ));
      assert.equal(race.filter((result) => result.status === "fulfilled").length, 1);
      assert.equal(race.filter((result) => result.status === "rejected").length, 1);
      const winnerIndex = race.findIndex((result) => result.status === "fulfilled");
      const owners = (await pool.query(
        "SELECT id,subject,role,active FROM twe.staff_users WHERE organisation_id=$1 AND role='owner'", [scope],
      )).rows;
      assert.equal(owners.length, 1);
      const owner = owners[0];
      assert.equal(owner.subject, subjects[winnerIndex]);
      assert.equal(owner.active, true);
      assert.equal((await pool.query(
        "SELECT 1 FROM twe.tutorial_progress WHERE organisation_id=$1 AND user_id=$2", [scope, owner.id],
      )).rowCount, 1);
      assert.equal((await pool.query(
        "SELECT 1 FROM twe.audit_records WHERE organisation_id=$1 AND action='staff.invitation_accepted'", [scope],
      )).rowCount, 1);

      assert.equal((await service.identityStatus(installer)).canIssueOwner, false);
      await assert.rejects(service.issue(input(randomUUID())), { status: 403 });
      await assert.rejects(service.revoke({ identity: installer, id: replacement.id, requestId: "issue02-installer-closed" }), { status: 403 });
      await assert.rejects(service.preview(identity(replacementSubject), replacement.code), { status: 403 });
      await assert.rejects(service.claim(identity(replacementSubject), replacement.code, "issue02-pending-closed"), { status: 403 });
      await assert.rejects(service.claim(identity(owner.subject), invites[winnerIndex].code, "issue02-replay"), { status: 403 });

      // Isolated fault injection, not a supported live deactivation procedure:
      // losing access to the Owner must never reopen public bootstrap/recovery.
      await pool.query("UPDATE twe.staff_users SET active=false WHERE id=$1", [owner.id]);
      assert.equal((await service.identityStatus(installer)).canIssueOwner, false);
      await assert.rejects(service.issue(input(randomUUID())), { status: 403 });
      await assert.rejects(service.claim(identity(replacementSubject), replacement.code, "issue02-disabled-owner"), { status: 403 });
      assert.deepEqual((await pool.query(
        "SELECT id,subject,role,active FROM twe.staff_users WHERE organisation_id=$1 AND role='owner'", [scope],
      )).rows, [{ ...owner, active: false }]);
    } finally {
      for (const client of clients) {
        try { await client.query("RESET ROLE"); } finally { client.release(); }
      }
    }
  });

  await context.test("Issue 03: persisted sessions retain fixed expiry, tenant isolation and authoritative revocation", async () => {
    const scope = randomUUID();
    const staffId = randomUUID();
    const identity = {
      issuer: "https://sessions.cloudflareaccess.com", audience: "e".repeat(64),
      subject: "synthetic-session-staff", assertionHash: randomBytes(32).toString("hex"),
      expiresAt: new Date(Date.now() + 120_000),
    };
    await pool.query("INSERT INTO twe.organisations(id,name) VALUES($1,'Synthetic session lifecycle')", [scope]);
    await pool.query(
      "INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,access_audience,role) VALUES($1,$2,$3,$4,$5,'editor')",
      [staffId, scope, identity.issuer, identity.subject, identity.audience],
    );
    const client = await pool.connect();
    try {
      await client.query("SET ROLE twe_test_runtime");
      assert.equal((await client.query("SELECT current_user")).rows[0].current_user, "twe_test_runtime");
      const query = (...args) => client.query(...args);
      const runtime = { query, connect: async () => ({ query, release() {} }) };
      const store = () => new PostgresAuthStore(runtime, scope);
      const tokenHash = randomBytes(32).toString("hex");
      const replayHash = randomBytes(32).toString("hex");
      const freshHash = randomBytes(32).toString("hex");
      await store().createSession(identity, tokenHash, "9".repeat(64), "issue03-login");
      const before = await store().getSession(tokenHash);
      assert.equal(before.id, staffId);
      assert.equal(before.expires_at.getTime(), identity.expiresAt.getTime());
      assert.equal(before.access_assertion_hash, identity.assertionHash);
      assert.deepEqual(await store().getSession(tokenHash), before, "A new store instance retains the database session");
      assert.equal(await new PostgresAuthStore(runtime, otherOrg).getSession(tokenHash), undefined);
      await assert.rejects(store().createSession(identity, replayHash, "9".repeat(64), "issue03-replay"), { code: "23505" });
      await query("UPDATE twe.staff_users SET role='owner' WHERE id=$1", [staffId]);
      assert.equal((await store().getSession(tokenHash)).role, "owner", "Permissions come from current staff data");
      await query("UPDATE twe.staff_users SET active=false WHERE id=$1", [staffId]);
      assert.equal(await store().getSession(tokenHash), undefined);
      await query("UPDATE twe.staff_users SET active=true WHERE id=$1", [staffId]);
      // Keep the real expires_at > created_at constraint during fault injection.
      await query("UPDATE twe.staff_sessions SET created_at=now()-interval '2 seconds',expires_at=now()-interval '1 second' WHERE token_hash=$1", [tokenHash]);
      assert.equal(await store().getSession(tokenHash), undefined);
      await query("UPDATE twe.staff_sessions SET expires_at=$1 WHERE token_hash=$2", [before.expires_at, tokenHash]);
      await store().revoke(tokenHash, "issue03-logout");
      assert.equal(await store().getSession(tokenHash), undefined);
      await assert.rejects(store().createSession(identity, replayHash, "9".repeat(64), "issue03-replay-revoked"), { code: "23505" });

      const later = { ...identity, assertionHash: randomBytes(32).toString("hex"), expiresAt: new Date(Date.now() + 86_400_000) };
      await store().createSession(later, freshHash, "9".repeat(64), "issue03-fresh-login");
      const bounded = await store().getSession(freshHash);
      assert.ok(bounded.expires_at.getTime() <= Date.now() + 43_200_000, "Access login remains capped at twelve hours");
      assert.ok(bounded.expires_at.getTime() > Date.now() + 43_100_000);
      await store().revokeAll(staffId, "issue03-logout-all");
      assert.equal(await store().getSession(freshHash), undefined);
      assert.equal((await query(
        "SELECT count(*)::int AS n FROM twe.audit_records WHERE organisation_id=$1 AND action='auth.login'", [scope],
      )).rows[0].n, 2, "Failed replay creates neither a new session nor a login audit");
    } finally {
      try { await client.query("RESET ROLE"); } finally { client.release(); }
    }
  });

  const repository = new PostgresLeadRepository(pool, options);
  await repository.ready();
  assert.equal(typeof repository.createDemoEnquiry, "undefined", "Retired staging writes are unavailable");
  const id = randomUUID();
  const now = new Date().toISOString();
  const record = { id: randomUUID(), createdAt: now, contact: { name: "Synthetic traveller", email: "test@example.invalid" }, inquiry: { id, consentAt: now, destination: "Test destination" } };
  await repository.createLeadWithInquiry(record);
  assert.equal((await repository.listLeads()).find((item) => item.id === record.id).inquiry.id, id);
  const otherRepository = new PostgresLeadRepository(pool, { ...options, organisationId: otherOrg });
  assert.equal((await otherRepository.listLeads()).some((item) => item.inquiry.id === id), false);
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM twe.notification_outbox WHERE enquiry_id = $1", [id])).rows[0].count, 1);
  await assert.rejects(repository.createLeadWithInquiry(record));
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM twe.notification_outbox WHERE enquiry_id = $1", [id])).rows[0].count, 1);
  await assert.rejects(pool.query("UPDATE twe.enquiries SET status = 'booked' WHERE id = $1", [id]));
  await assert.rejects(pool.query("INSERT INTO twe.notification_outbox (id, organisation_id, enquiry_id) VALUES ($1, $2, $3)", [randomUUID(), otherOrg, id]));

  const rolledBack = randomUUID();
  await assert.rejects(transaction(pool, async (client) => {
    await client.query("INSERT INTO twe.organisations VALUES ($1, $2)", [rolledBack, "rollback fixture"]);
    throw new Error("outbox failure simulation");
  }));
  assert.equal((await pool.query("SELECT id FROM twe.organisations WHERE id = $1", [rolledBack])).rowCount, 0);

  const userId = randomUUID();
  await pool.query("INSERT INTO twe.staff_users (id, organisation_id, issuer, subject, role) VALUES ($1, $2, 'https://id.example.invalid', $3, 'owner')", [userId, organisationId, randomUUID()]);
  const contentId = randomUUID();
  await pool.query("INSERT INTO twe.content_items (id, organisation_id, kind, slug) VALUES ($1, $2, 'page', $3)", [contentId, organisationId, `test-${randomUUID()}`]);
  const revisionId = randomUUID();
  await pool.query("INSERT INTO twe.content_revisions (id, organisation_id, content_id, version, body, editor_id) VALUES ($1, $2, $3, 1, $4, $5)", [revisionId, organisationId, contentId, { heading: "Literal '); DROP TABLE twe.enquiries; --" }, userId]);
  await assert.rejects(pool.query("UPDATE twe.content_revisions SET body = '{}' WHERE id = $1", [revisionId]), /append-only/);
  await assert.rejects(pool.query("DELETE FROM twe.content_revisions WHERE id = $1", [revisionId]), /append-only/);
  const auditId = randomUUID();
  await pool.query("INSERT INTO twe.audit_records (id, organisation_id, actor_id, action, record_id, request_id) VALUES ($1, $2, $3, 'content.saved', $4, 'integration-test')", [auditId, organisationId, userId, contentId]);
  await assert.rejects(pool.query("DELETE FROM twe.audit_records WHERE id = $1", [auditId]), /append-only/);
  await assert.rejects(pool.query("INSERT INTO twe.publication_jobs (id, organisation_id, environment, manifest, status) VALUES ($1, $2, 'test', '{}', 'live')", [randomUUID(), organisationId]));

  const auth = new PostgresAuthStore(pool, organisationId);
  await context.test("staff profile updates persist through the restricted runtime role and remain audited", async () => {
    const client = await pool.connect();
    try {
      await client.query("SET ROLE twe_test_runtime");
      const query = (...args) => client.query(...args);
      const runtime = { query, connect: async () => ({ query, release() {} }) };
      const store = new PostgresAuthStore(runtime, organisationId);
      const profile = await store.updateProfile(userId, {
        firstName: "Synthetic",
        lastName: "Owner",
        preferredName: "Profile Test",
        telephone: "+233 20 000 0000",
        appearance: "dark",
      }, "profile-update-integration", "profile@example.invalid");

      assert.equal(profile.displayName, "Profile Test");
      assert.equal(profile.appearance, "dark");
      assert.equal(profile.telephone, "+233 20 000 0000");
      assert.deepEqual(await store.profile(userId, "profile@example.invalid"), profile);
      assert.equal((await query(
        "SELECT count(*)::int AS count FROM twe.audit_records WHERE organisation_id=$1 AND actor_id=$2 AND action='staff.profile_updated' AND request_id=$3",
        [organisationId, userId, "profile-update-integration"],
      )).rows[0].count, 1);

      const withPhoto = await store.updateProfilePhoto(userId, Buffer.from("private-profile-photo"), "profile-photo-integration", "profile@example.invalid");
      assert.equal(withPhoto.hasPhoto, true);
      assert.deepEqual(await store.profilePhoto(userId), Buffer.from("private-profile-photo"));
    } finally {
      try { await client.query("RESET ROLE"); } finally { client.release(); }
    }
  });
  const accessSettings={issuer:"https://synthetic.cloudflareaccess.com",audience:"a".repeat(64)};
  const platformId=randomUUID();
  await context.test("portal-session handover is expiring, two-party, atomic, audited and single-use",async()=>{
    const developerId=randomUUID(),clientId=randomUUID();
    for(const [id,subject,role] of [[developerId,'handover-developer','owner'],[clientId,'handover-client','editor']])
      await pool.query("INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,access_audience,role) VALUES($1,$2,$3,$4,$5,$6)",[id,organisationId,accessSettings.issuer,subject,accessSettings.audience,role]);
    const service=new Administration(pool,organisationId,accessSettings,'test');
    await assert.rejects(new Administration(pool,organisationId,accessSettings,'production').handoverStatus({id:developerId,organisationId}),{status:404});
    const developer={id:developerId,role:'owner',organisationId},client={id:clientId,role:'editor',organisationId};
    const expiresAt=new Date(Date.now()+60_000);
    const developerIdentity={...accessSettings,subject:'handover-developer',email:'dev.nanaabaackah@gmail.com',expiresAt,assertionHash:'7'.repeat(64)};
    const clientIdentity={...accessSettings,subject:'handover-client',email:'client@example.invalid',expiresAt,assertionHash:'8'.repeat(64)};
    const developerSession='9'.repeat(64),clientSession='0'.repeat(64);
    await auth.createSession(developerIdentity,developerSession,'5'.repeat(64),'handover-developer-login');
    await auth.createSession(clientIdentity,clientSession,'6'.repeat(64),'handover-client-login');
    const input={clientId,approvalReference:'HANDOVER-TEST'};
    await assert.rejects(service.requestHandover(developer,{hash:developerSession},{...developerIdentity,subject:'email-only-attacker'},input,'handover-forged'));
    const expired=await service.requestHandover(developer,{hash:developerSession},developerIdentity,input,'handover-expiring');
    await pool.query("UPDATE twe.staff_handover_requests SET created_at=now()-interval '20 minutes',expires_at=now()-interval '10 minutes' WHERE id=$1",[expired.id]);
    await assert.rejects(service.approveHandover(client,{hash:clientSession},clientIdentity,expired.id,'handover-expired'),{status:409});
    const pending=await service.requestHandover(developer,{hash:developerSession},developerIdentity,input,'handover-request');
    assert.equal((await service.handoverStatus(client)).can_approve,true);
    assert.equal((await service.handoverStatus(developer)).can_approve,false);
    await assert.rejects(service.requestHandover(developer,{hash:developerSession},developerIdentity,input,'handover-duplicate'),{status:409});
    await assert.rejects(service.approveHandover(developer,{hash:developerSession},developerIdentity,pending.id,'handover-self-approval'),{status:403});
    await assert.rejects(service.approveHandover(client,{hash:clientSession},{...clientIdentity,assertionHash:'9'.repeat(64)},pending.id,'handover-wrong-session'),{status:409});
    const result=await service.approveHandover(client,{hash:clientSession},clientIdentity,pending.id,'handover-approved');
    assert.deepEqual(result,{completed:true,sessionsInvalidated:true});
    const roles=(await pool.query("SELECT id,role FROM twe.staff_users WHERE id=ANY($1::uuid[])",[[developerId,clientId]])).rows;
    assert.equal(roles.find(row=>row.id===developerId).role,'platform_admin');
    assert.equal(roles.find(row=>row.id===clientId).role,'owner');
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.staff_users WHERE organisation_id=$1 AND active=true AND role='owner'",[organisationId])).rows[0].n>=1,true);
    assert.equal(await auth.getSession(developerSession),undefined);
    assert.equal(await auth.getSession(clientSession),undefined);
    await assert.rejects(service.approveHandover(client,{hash:clientSession},clientIdentity,pending.id,'handover-replay'),{status:409});
    const approval=await pool.query("SELECT approved_by,approved_at FROM twe.staff_handover_requests WHERE id=$1",[pending.id]);
    assert.equal(approval.rows[0].approved_by,clientId);
    assert.ok(approval.rows[0].approved_at);
    const events=await pool.query("SELECT action,actor_id FROM twe.audit_records WHERE record_id=$1 ORDER BY created_at",[pending.id]);
    assert.deepEqual(events.rows.map(row=>row.action),['staff.bootstrap.handover_requested','staff.bootstrap.handover_approved']);
    assert.equal(events.rows[1].actor_id,clientId);
    await assert.rejects(pool.query("DELETE FROM twe.staff_role_changes WHERE user_id=$1",[developerId]),/append-only/);
  });
  await pool.query("INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,access_audience,role) VALUES($1,$2,$3,'platform',$4,'platform_admin')",[platformId,organisationId,accessSettings.issuer,accessSettings.audience]);
  const platform={id:platformId,role:"platform_admin",organisationId};
  const owner={id:userId,role:"owner",organisationId};
  const admin=new Administration(pool,organisationId,accessSettings,"test");
  await context.test("roles, ordinary Owner invitations, stale writes and last-Owner concurrency are enforced",async()=>{
    const scope=randomUUID();
    await pool.query("INSERT INTO twe.organisations(id,name) VALUES($1,'Role test')",[scope]);
    const scoped=new Administration(pool,scope,accessSettings,'test');
    const ids=[randomUUID(),randomUUID(),randomUUID(),randomUUID()];
    for(const [index,role] of ['platform_admin','owner','owner','editor'].entries())
      await pool.query("INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,access_audience,role) VALUES($1,$2,$3,$4,$5,$6)",[ids[index],scope,accessSettings.issuer,'role-'+index,accessSettings.audience,role]);
    const superadmin={id:ids[0],organisationId:scope,role:'platform_admin'},businessOwner={id:ids[1],organisationId:scope,role:'owner'};
    const input={role:'editor',expectedRole:'owner',approvalReference:'ROLE-TEST'};
    await assert.rejects(scoped.changeRole(businessOwner,ids[2],input,'forged'),{status:403});
    await assert.rejects(scoped.changeRole({...superadmin,organisationId:otherOrg},ids[2],input,'cross'),{status:403});
    await assert.rejects(scoped.changeRole(superadmin,ids[3],input,'stale'),{status:409});
    await assert.rejects(scoped.changeRole(superadmin,ids[3],{...input,role:'platform_admin'},'escalation'),{status:403});
    const invitations=new Invitations(pool,scope,accessSettings,'test');
    const scopedAuth=new PostgresAuthStore(pool,scope);
    for(const index of [1,2]){
      await scopedAuth.createSession({...accessSettings,subject:'role-'+index,expiresAt:new Date(Date.now()+60000),assertionHash:String(index).repeat(64)},String(index+3).repeat(64),'a'.repeat(64),'session-before-role');
      await invitations.issue({actor:{id:ids[index],role:'owner',organisationId:scope},subject:'pending-'+index,approvalReference:'ROLE-PENDING',requestId:'pending-role'});
      await scoped.grantSupport({id:ids[index],role:'owner',organisationId:scope},{userId:ids[0],minutes:5,reasonReference:'SUP-ROLE'},'support-before-role');
    }
    await assert.rejects(scoped.changeRole(superadmin,ids[1],{...input,approvalReference:null},'rollback-role'));
    assert.equal((await scopedAuth.getSession('4'.repeat(64))).role,'owner','Failed ledger write rolls back role and revocation');
    await assert.rejects(invitations.issue({actor:businessOwner,role:'owner',subject:'denied-owner',approvalReference:'ROLE-TEST',requestId:'denied-owner'}));
    const invitation=await invitations.issue({actor:superadmin,role:'owner',subject:'invited-owner',approvalReference:'ROLE-TEST',requestId:'owner-invite'});
    assert.equal((await invitations.preview({...accessSettings,subject:'invited-owner'},invitation.code)).role,'owner');
    await invitations.claim({...accessSettings,subject:'invited-owner'},invitation.code,'owner-claim');
    const invited=(await pool.query("SELECT id FROM twe.staff_users WHERE organisation_id=$1 AND subject='invited-owner'",[scope])).rows[0];
    await scoped.changeStaff(superadmin,invited.id,false,'revoke-invited-owner');
    const results=await Promise.allSettled([scoped.changeRole(superadmin,ids[1],input,'demote-owner'),scoped.changeStaff(superadmin,ids[2],false,'disable-owner')]);
    assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
    assert.equal(results.find(result=>result.status==='rejected').reason.status,409);
    const lostIndex=results[0].status==='fulfilled'?1:2;
    assert.equal(await scopedAuth.getSession(String(lostIndex+3).repeat(64)),undefined);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.staff_invitations WHERE created_by=$1 AND revoked_at IS NOT NULL",[ids[lostIndex]])).rows[0].n,1);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.support_grants WHERE approved_by=$1 AND revoked_at IS NOT NULL",[ids[lostIndex]])).rows[0].n,1);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM twe.staff_users WHERE organisation_id=$1 AND active AND role='owner'",[scope])).rows[0].n,1);
    await pool.query("UPDATE twe.staff_users SET active=false WHERE id=$1",[ids[0]]);
    await assert.rejects(scoped.changeRole(superadmin,ids[3],{...input,expectedRole:'editor',role:'owner'},'inactive'),{status:403});
  });
  await context.test("business activity is paginated, tenant scoped, filtered and separated from security",async()=>{
    for(let i=0;i<55;i++)await pool.query("INSERT INTO twe.audit_records(id,organisation_id,actor_id,action,request_id) VALUES($1,$2,$3,'content.saved',$4)",[randomUUID(),organisationId,userId,'activity-'+i]);
    await pool.query("INSERT INTO twe.audit_records(id,organisation_id,actor_id,action,request_id) VALUES($1,$2,$3,'auth.synthetic','private-event')",[randomUUID(),organisationId,userId]);
    const page=await readActivity(admin,owner,{});
    assert.equal(page.items.length,50);assert.ok(page.nextCursor);
    const next=await readActivity(admin,owner,{cursor:page.nextCursor});
    assert.ok(next.items.length);assert.equal(next.items.some(row=>page.items.some(first=>first.reference===row.reference)),false);
    assert.equal([...page.items,...next.items].some(row=>row.action.startsWith('auth.')||row.action.startsWith('staff.bootstrap.')),false);
    assert.equal((await admin.staffEvents(owner)).some(row=>row.action.startsWith('staff.bootstrap.')),false);
    await assert.rejects(readActivity(admin,owner,{},true),{status:403});
    await assert.rejects(readActivity(admin,{...owner,organisationId:otherOrg},{}),{status:403});
    await assert.rejects(readActivity(admin,owner,{category:'auth'}),{status:400});
    await assert.rejects(readActivity(admin,owner,{cursor:'forged'}),{status:400});
    assert.equal((await readActivity(admin,owner,{from:'2099-01-01'})).items.length,0);
    assert.ok((await readActivity(admin,platform,{category:'auth'},true)).items.some(row=>row.action==='auth.synthetic'));
  });
  const staged=await admin.provision(platform,{subject:"staged-editor"},"test-staff-stage");
  assert.equal(staged.active,true);
  assert.equal((await admin.changeStaff(platform,staged.id,true,"test-superadmin-activate")).active,true);
  await assert.rejects(admin.changeStaff(owner,platformId,false,"test-platform-change"),{status:403});
  await assert.rejects(admin.provision({...platform,organisationId:otherOrg},{subject:"other"},"test-cross-tenant"),{status:403});
  assert.equal((await admin.changeStaff(owner,staged.id,true,"test-owner-activate")).active,true);
  await assert.rejects(admin.grantSupport(platform,{userId:platformId,minutes:5,reasonReference:"SUP-1"},"test-self-grant"),{status:403});
  const grant=await admin.grantSupport(owner,{userId:platformId,minutes:5,reasonReference:"SUP-1"},"test-support");
  assert.equal((await admin.supportGrant(platformId)).id,grant.id);
  await admin.auditSupportUse(platform,await admin.supportGrant(platformId),"test-support-read");
  await assert.rejects(admin.auditSupportUse({...platform,organisationId:otherOrg},await admin.supportGrant(platformId),"test-cross-support"),{status:403});
  await admin.revokeSupport(owner,grant.id,"test-revoke-support");
  assert.equal(await admin.supportGrant(platformId),undefined);
  assert.ok((await admin.securityEvents(platform,"test-security-read")).some(event=>event.action==="support.enquiries_read"));
  await assert.rejects(admin.securityEvents(owner,"test-owner-system"),{status:403});
  const accessIdentity={issuer:accessSettings.issuer,subject:"platform",audience:accessSettings.audience,expiresAt:new Date(Date.now()+60000),assertionHash:"c".repeat(64)};
  await auth.createSession(accessIdentity,"d".repeat(64),"e".repeat(64),"test-access-session");
  assert.equal((await auth.getSession("d".repeat(64))).role,"platform_admin");
  await assert.rejects(auth.createSession(accessIdentity,"f".repeat(64),"e".repeat(64),"test-replay"));
  assert.equal(await auth.createSession({...accessIdentity,audience:"b".repeat(64)},"f".repeat(64),"e".repeat(64),"test-wrong-app"),null);
  await admin.revokeSessions(platform,platformId,"test-maintenance");
  assert.equal(await auth.getSession("d".repeat(64)),undefined);
  for (const remember of [false, true]) {
    const flowHash = randomUUID().replaceAll("-", "").repeat(2);
    const flow = { state: "synthetic-state", nonce: "synthetic-nonce", verifier: "synthetic-verifier", remember_me: remember };
    await auth.saveFlow(flowHash, flow);
    assert.deepEqual(await auth.consumeFlow(flowHash), flow);
    assert.equal(await auth.consumeFlow(flowHash), undefined, "OIDC preference is consumed only once");
  }
  const subject = randomUUID();
  await pool.query("UPDATE twe.staff_users SET subject = $1 WHERE id = $2", [subject, userId]);
  const tokenHash = randomUUID().replaceAll("-", "").repeat(2);
  await auth.createSession({ issuer: "https://id.example.invalid", subject }, tokenHash, "a".repeat(64), "integration-login");
  assert.equal((await auth.getSession(tokenHash)).id, userId);
  await pool.query("UPDATE twe.staff_users SET active = false WHERE id = $1", [userId]);
  assert.equal(await auth.getSession(tokenHash), undefined);
  await pool.query("UPDATE twe.staff_users SET active = true WHERE id = $1", [userId]);
  await auth.revoke(tokenHash, "integration-logout");
  assert.equal(await auth.getSession(tokenHash), undefined);

  const content = new ContentRepository(pool, organisationId);
  const actor = { id: userId, organisationId };
  const body = { heading: "Synthetic home", body: "Plain text", seoTitle: "Test title", seoDescription: "Test description" };
  const current = await content.get("home");
  const draft = await content.save("home", body, current?.version || 0, actor, "integration-draft");
  assert.equal((await content.get("home")).body.heading, body.heading);
  assert.equal(await content.get("home", true), null);
  await assert.rejects(content.save("home", body, draft.version - 1, actor, "stale-save"), /page changed/);
  await assert.rejects(content.save("home", body, draft.version, { ...actor, organisationId: otherOrg }, "wrong-org"), /Organisation access denied/);
  await assert.rejects(content.save("home", { ...body, imageId: randomUUID() }, draft.version, actor, "missing-media"), /available image/);
  assert.equal((await content.get("home")).version, draft.version);
  const edited = await content.save("home", { ...body, heading: "Edited" }, draft.version, actor, "edit");
  const restored = await content.revert("home", draft.revisionId, edited.version, actor, "revert");
  assert.equal(restored.body.heading, body.heading);
  assert.equal(restored.version, edited.version + 1);
  assert.equal((await new ContentRepository(pool, otherOrg).history("home")).length, 0);

  const concurrent = await Promise.allSettled([
    content.save("home", { ...body, heading: "Concurrent A" }, restored.version, actor, "concurrent-a"),
    content.save("home", { ...body, heading: "Concurrent B" }, restored.version, actor, "concurrent-b"),
  ]);
  assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(concurrent.find((result) => result.status === "rejected").reason.status, 409);

  const objects = new Map();
  const storage = { async put(key, bytes) { objects.set(key, bytes); }, async get(key) { return objects.get(key); }, async remove(key) { objects.delete(key); } };
  const media = new MediaService(pool, organisationId, storage);
  const image = await sharp({ create: { width: 16, height: 12, channels: 3, background: "#010c33" } }).png().toBuffer();
  const asset = await media.upload(image, "image/png", { alt: "Synthetic fixture", rights: "Generated test fixture" }, actor, "media-upload");
  assert.equal(objects.size, 3);
  assert.equal((await media.list()).items.some((item) => item.id === asset.id), true);
  assert.equal((await sharp(await media.preview(asset.id)).metadata()).format, "webp");
  const tipBody = { ...body, tips: [{ slug: "fixture-tip", title: "Fixture tip", excerpt: "Synthetic only", body: "Test advice", category: "Before You Go", imageId: asset.id }] };
  const tipDraft = await content.save("travel-tips", tipBody, 0, actor, "tip-save");
  assert.equal((await content.get("travel-tips")).body.tips[0].imageId, asset.id);
  assert.equal((await pool.query("SELECT media_id FROM twe.content_media WHERE organisation_id=$1 AND revision_id=$2", [organisationId, tipDraft.revisionId])).rows[0].media_id, asset.id);
  await assert.rejects(content.save("travel-tips", { ...tipBody, tips: [{ ...tipBody.tips[0], imageId: randomUUID() }] }, tipDraft.version, actor, "tip-missing-media"), /available image/);
  await assert.rejects(new MediaService(pool, otherOrg, storage).preview(asset.id), { status: 404 });
  const home = await content.get("home");
  await content.save("home", { ...body, imageId: asset.id }, home.version, actor, "image-selected");
  await assert.rejects(media.archive(asset.id, actor, "archive-in-use"), { status: 409 });
  const replacement = await media.upload(image, "image/png", { alt: "Replacement fixture", rights: "Generated test fixture" }, actor, "media-replace", asset.id);
  assert.notEqual(replacement.id, asset.id);
  assert.equal((await content.get("home")).body.imageId, asset.id);
  await media.archive(replacement.id, actor, "archive-unused");
  assert.equal((await media.list()).items.some((item) => item.id === replacement.id), false);
  await context.test("brand edits update the existing asset without a duplicate library entry", async () => {
    const logo = await media.upload(image, "image/png", { alt: "Editable logo", rights: "Test fixture" }, actor, "brand-upload", null, null, false, "brand");
    const before = await media.get(logo.id);
    const edited = await media.editBrand(logo.id, { left: 25, top: 0, right: 25, bottom: 0 }, actor, "brand-edit");
    assert.equal(edited.id, logo.id);
    assert.equal(edited.width, 8);
    assert.equal(edited.height, 12);
    assert.equal((await media.list("brand")).items.filter(item => item.id === logo.id).length, 1);
    assert.equal((await sharp(await media.preview(logo.id)).metadata()).width, 8);
    assert.notEqual((await media.get(logo.id)).object_key, before.object_key);
    assert.equal(objects.has(before.object_key), true);
  });
  await context.test("placement references survive revisions and public artifacts, reject archived and foreign media",async()=>{
    const entryId=randomUUID();
    const input={...body,entries:[{id:entryId,heading:'Service fixture',text:'Test',imagePlacement:{imageId:asset.id,mobileImageId:asset.id}}]};
    const saved=await content.save('services',input,0,actor,'placement-save');
    const changed=await content.save('services',{...input,entries:[{...input.entries[0],heading:'Changed title'}]},saved.version,actor,'placement-title');
    assert.equal(changed.body.entries[0].id,entryId);
    const reverted=await content.revert('services',saved.revisionId,changed.version,actor,'placement-revert');
    assert.equal(reverted.body.entries[0].imagePlacement.imageId,asset.id);
    await assert.rejects(content.save('services',{...input,entries:[{...input.entries[0],imagePlacement:{imageId:replacement.id}}]},reverted.version,actor,'archived-placement'),/available image/);
    const foreignActor={id:(await pool.query("SELECT id FROM twe.staff_users WHERE organisation_id=$1 LIMIT 1",[otherOrg])).rows[0].id,organisationId:otherOrg};
    await assert.rejects(new ContentRepository(pool,otherOrg).save('site-appearance',{...body,imagePlacements:{'footer-background':{imageId:asset.id}}},0,foreignActor,'foreign-placement'),/available image/);
    const sharedImages={...body,imagePlacements:{'footer-background':{imageId:asset.id,mobileImageId:asset.id,focalY:20},'cta-laptop':{imageId:asset.id}}};
    await assert.rejects(content.save('site-appearance',sharedImages,0,{...actor,role:'owner'},'owner-layout-denied'),{status:403});
    const globals=await content.save('site-appearance',sharedImages,0,platform,'shared-images');
    const directory=await mkdtemp(path.join(tmpdir(),'twe-image-placement-'));
    const artifact=await preparePublication({id:randomUUID(),source_sha:'1'.repeat(40),manifest:{version:1,pages:[{slug:'services',body:reverted.body},{slug:'site-appearance',body:globals.body},
      {slug:'about',body:{heading:'About',body:'',seoTitle:'About',seoDescription:'About us',accreditations:[{id:randomUUID(),name:'Example Travel Association',logoId:asset.id,url:'https://example.org/'}]}}]}},media,directory);
    const snapshot=JSON.parse(await readFile(artifact.snapshot,'utf8'));
    assert.equal(snapshot.pages.services.entries[0].imagePlacement.image.src,`/media/${asset.id}.webp`);
    assert.equal(snapshot.pages.about.accreditations[0].logo.src,`/media/${asset.id}.webp`,'Accreditation logos publish like other images');
    assert.equal(snapshot.pages.about.accreditations[0].url,'https://example.org/');
    assert.equal(snapshot.pages['site-appearance'].imagePlacements['footer-background'].focalY,20);
    assert.ok(snapshot.pages['site-appearance'].imagePlacements['cta-laptop'].image);
    await assert.rejects(media.archive(asset.id,actor,'protected-placement'),{status:409});
  });
  await context.test("About accreditation logos must be available library images and can't be archived while used", async () => {
    const logo = await media.upload(image, "image/png", { alt: "Accreditation logo", rights: "Test fixture" }, actor, "accreditation-upload", null, null, false, "brand");
    const unused = await media.upload(image, "image/png", { alt: "Unused logo", rights: "Test fixture" }, actor, "accreditation-unused", null, null, false, "brand");
    await media.archive(unused.id, actor, "accreditation-archive-unused");
    const about = { ...body, accreditations: [{ id: randomUUID(), name: "Example Travel Association", logoId: logo.id, url: "https://example.org/" }] };
    await assert.rejects(content.save("about", { ...about, accreditations: [{ ...about.accreditations[0], logoId: unused.id }] }, 0, actor, "accreditation-archived"), /available image/);
    const saved = await content.save("about", about, 0, actor, "accreditation-save");
    assert.equal(saved.body.accreditations[0].logoId, logo.id);
    await assert.rejects(media.archive(logo.id, actor, "accreditation-protected"), { status: 409 });
  });
  await context.test("email template drafts, activation and audit survive recreation under runtime grants", async () => {
    const client = await pool.connect();
    try {
      await client.query("SET ROLE twe_test_runtime");
      const query = (...args) => client.query(...args);
      const runtimePool = { query, connect: async () => ({ query, release() {} }) };
      const templates = new EmailTemplates(runtimePool, organisationId);
      const owner = { ...actor, role: "owner" };
      assert.equal((await templates.get(owner)).version, 0);
      const copy = { ...defaultEnquiryCopy, heading: "Reviewed acknowledgement" };
      await templates.change(owner, "template-draft", 0, copy);
      assert.deepEqual(await templates.activeCopy(), defaultEnquiryCopy);
      const invitationCopy = { ...defaultInvitationCopy, heading: "Reviewed staff invitation" };
      await templates.change(owner, "invitation-template-draft", 0, invitationCopy, false, "staff-invitation");
      assert.deepEqual(await templates.activeCopy("staff-invitation"), defaultInvitationCopy);
      await templates.change(owner, "invitation-template-approved", 1, null, true, "staff-invitation");
      assert.deepEqual(await new EmailTemplates(runtimePool, organisationId).activeCopy("staff-invitation"), invitationCopy);
      assert.deepEqual(await new EmailTemplates(runtimePool, otherOrg).activeCopy("staff-invitation"), defaultInvitationCopy);
      assert.deepEqual(await templates.activeCopy(), defaultEnquiryCopy, "Invitation approval must not change enquiry copy");
      await assert.rejects(templates.change({ ...owner, role: "editor" }, "invitation-denied", 2, invitationCopy, false, "staff-invitation"), { status: 403 });
      const invitationAudits = await query("SELECT action FROM twe.audit_records WHERE organisation_id=$1 AND action IN ('email_template.staff_invitation.saved','email_template.staff_invitation.approved')", [organisationId]);
      assert.equal(invitationAudits.rows.length, 2);
      await assert.rejects(templates.change(owner, "template-stale", 0, copy), { status: 409 });
      await templates.change(owner, "template-active", 1, null, true);
      assert.deepEqual(await new EmailTemplates(runtimePool, organisationId).activeCopy(), copy);
      assert.deepEqual(await new EmailTemplates(runtimePool, otherOrg).activeCopy(), defaultEnquiryCopy);
      await assert.rejects(new EmailTemplates(runtimePool, otherOrg).get(owner), { status: 403 });
      const audits = await query("SELECT action FROM twe.audit_records WHERE organisation_id=$1 AND action IN ('email_template.saved','email_template.activated')", [organisationId]);
      assert.equal(audits.rows.length, 2);
      await templates.change(owner, "template-rollback-draft", 2, defaultEnquiryCopy);
      await templates.change(owner, "template-rollback-active", 3, null, true);
      assert.deepEqual(await templates.activeCopy(), defaultEnquiryCopy);
      const contextualSlug = "enquiry-service-premium";
      const contextual = { ...(await templates.get(owner, contextualSlug)).draft, heading: "Reviewed Premium Concierge" };
      await templates.change(owner, "contextual-template-draft", 0, contextual, false, contextualSlug);
      assert.notEqual((await templates.activeForEnquiry({ details: { selectedServiceId: "premium" } })).heading, contextual.heading);
      await templates.change(owner, "contextual-template-active", 1, null, true, contextualSlug);
      assert.deepEqual(await templates.activeForEnquiry({ details: { selectedServiceId: "premium" } }), contextual);
      assert.deepEqual(await templates.activeCopy(), defaultEnquiryCopy);
      assert.notEqual((await new EmailTemplates(runtimePool, otherOrg).activeCopy(contextualSlug)).heading, contextual.heading);
      assert.equal((await templates.history(owner, contextualSlug)).length, 2);
      // One package template for every package; none is listed per package.
      assert.equal((await templates.catalogue(owner)).some(option => option.context === "package"), false);
      const packageCopy = { ...(await templates.get(owner, "enquiry-package")).draft, heading: "Reviewed package acknowledgement" };
      await templates.change(owner, "package-template-draft", 0, packageCopy, false, "enquiry-package");
      await templates.change(owner, "package-template-active", 1, null, true, "enquiry-package");
      assert.deepEqual(await templates.activeCopy("enquiry-package"), packageCopy);
    } finally { await client.query("RESET ROLE"); client.release(); }
  });
  await context.test("proposal, pack and code emails save, activate and send their wording under runtime grants", async () => {
    const client = await pool.connect();
    try {
      await client.query("SET ROLE twe_test_runtime");
      const query = (...args) => client.query(...args);
      const runtimePool = { query, connect: async () => ({ query, release() {} }) };
      const templates = new EmailTemplates(runtimePool, organisationId);
      const owner = { ...actor, role: "owner" };
      assert.deepEqual(await activeTransactionalCopy(runtimePool, organisationId, "proposal-verification"), transactionalDefaults["proposal-verification"]);
      const copy = { ...transactionalDefaults["proposal-verification"], message: "Here is your code for the {{proposal}}: {{code}}." };
      await templates.change(owner, "code-draft", 0, copy, false, "proposal-verification");
      await templates.change(owner, "code-activate", 1, null, true, "proposal-verification");
      assert.deepEqual(await activeTransactionalCopy(runtimePool, organisationId, "proposal-verification"), copy);
      assert.deepEqual(await activeTransactionalCopy(runtimePool, otherOrg, "proposal-verification"), transactionalDefaults["proposal-verification"]);
      await assert.rejects(templates.change(owner, "code-lost", 2, { ...copy, heading: "Hello", message: "No code here." }, false, "proposal-verification"), /Keep \{\{code\}\}/);
      await assert.rejects(templates.change(owner, "staff-alert", 0, {}, false, "staff-review"), { status: 409 });
      assert.equal((await templates.history(owner, "proposal-verification")).length, 2);
    } finally {
      await client.query("RESET ROLE");
      client.release();
    }
  });

  await context.test("Drive sync uses runtime grants, keeps immutable revisions and isolates tenants", async () => {
    const client = await pool.connect();
    let version = "1", downloads = 0, description;
    const drive = {
      config: { folderId: "synthetic_folder_123" },
      async metadata() { return { id: "synthetic_image_123", version, md5Checksum: "a".repeat(32), mimeType: "image/png", description }; },
      async download() { downloads++; return image; },
      async list() { return { items: [{ id: "synthetic_image_123", version, name: "Synthetic fixture", eligible: true, syncEligible: Boolean(description?.trim()) }, { id: "unsupported_image_123", name: "Unsupported fixture", eligible: false, syncEligible: false }], nextPageToken: "" }; },
    };
    try {
      await client.query("SET ROLE twe_test_runtime");
      const query = (...args) => client.query(...args);
      const runtimePool = { query, connect: async () => ({ query, release() {} }) };
      const sync = new MediaService(runtimePool, organisationId, storage, null, drive);
      const input = { fileId: "synthetic_image_123", version, alt: "Drive fixture", rights: "Generated test fixture" };
      const first = await sync.importDrive(input, actor, "drive-first");
      assert.equal(first.unchanged, false);
      const repeat = await sync.importDrive(input, actor, "drive-repeat");
      assert.equal(repeat.id, first.id);
      assert.equal(repeat.unchanged, true);
      assert.equal(downloads, 1);
      const listed = (await sync.listDrive()).items;
      assert.equal(listed[0].importedId, first.id);
      assert.equal(listed[0].eligible, true);
      assert.equal(listed[1].eligible, false);
      assert.equal(listed[1].importedId, undefined, "Unsupported files do not receive imported revision metadata");
      const current = await content.get("home");
      await content.save("home", { ...body, imageId: first.id }, current.version, actor, "drive-selected");
      version = "2";
      const second = await sync.importDrive({ ...input, version }, actor, "drive-refresh");
      assert.notEqual(second.id, first.id);
      assert.equal((await content.get("home")).body.imageId, first.id, "Sync never rewrites a selected revision");
      assert.equal((await new MediaService(runtimePool, otherOrg, storage, null, drive).listDrive()).items[0].importedId, null);
      await assert.rejects(sync.importDrive(input, { ...actor, organisationId: otherOrg }, "drive-foreign"), { status: 403 });
      const audit = await query("SELECT action FROM twe.audit_records WHERE organisation_id=$1 AND record_id=$2", [organisationId, first.id]);
      assert.equal(audit.rows.some(row => row.action === "media.drive_imported"), true);
      await sync.archive(second.id, actor, "drive-archive");
      await assert.rejects(sync.importDrive({ ...input, version }, actor, "drive-archived"), { status: 409 });
      version = "3";
      const beforeRace = objects.size;
      const replicas = [new MediaService(pool, organisationId, storage, null, drive),
        new MediaService(pool, organisationId, storage, null, drive)];
      const race = await Promise.all(replicas.map(replica =>
        replica.importDrive({ ...input, version }, actor, "drive-race")));
      assert.equal(race[0].id, race[1].id, "Replicas converge on one immutable source revision");
      assert.equal(objects.size, beforeRace + 3, "Losing replica leaves no orphan R2 derivatives");
      version = "4";
      const beforeAuto = downloads;
      assert.deepEqual(await sync.syncDrive({ fileId: input.fileId, version }, "sync-needs-description"), { needsDescription: true });
      assert.equal(downloads, beforeAuto);
      description = "Synthetic landscape description";
      const automatic = await sync.syncDrive({ fileId: input.fileId, version }, "sync-automatic");
      const persisted = (await query("SELECT created_by, source_version, alt_text FROM twe.media WHERE organisation_id=$1 AND id=$2", [organisationId, automatic.id])).rows[0];
      assert.deepEqual(persisted, { created_by: null, source_version: "4", alt_text: description });
      const systemAudit = (await query("SELECT action, actor_id FROM twe.audit_records WHERE organisation_id=$1 AND record_id=$2", [organisationId, automatic.id])).rows;
      assert.ok(systemAudit.some(row => row.action === "media.drive_synced" && row.actor_id === null));
      assert.equal((await sync.syncDrive({ fileId: input.fileId, version }, "sync-repeat")).id, automatic.id);
      assert.equal(downloads, beforeAuto + 1);
      assert.equal((await content.get("home")).body.imageId, first.id);
      await assert.rejects(query("UPDATE twe.media SET created_by=NULL WHERE organisation_id=$1 AND id=$2", [organisationId, asset.id]), { code: "23514" });
      // Return to the fixture used by the publication assertions below.
      const selected = await content.get("home");
      await content.save("home", { ...body, imageId: asset.id }, selected.version, actor, "drive-restore-selection");
    } finally {
      await client.query("RESET ROLE");
      client.release();
    }
  });
  const objectCount = objects.size;
  await assert.rejects(media.upload(image, "image/png", { alt: "Rejected fixture", rights: "Generated test fixture" }, { ...actor, id: randomUUID() }, "media-db-failure"));
  assert.equal(objects.size, objectCount, "Database failure removes all candidate storage objects");

  const sessionHashes = ["b".repeat(64), "c".repeat(64)];
  for (const token of sessionHashes) await auth.createSession({ issuer: "https://id.example.invalid", subject }, token, "a".repeat(64), "multi-session");
  await auth.revokeAll(userId, "revoke-all");
  for (const token of sessionHashes) assert.equal(await auth.getSession(token), undefined);
  await auth.recordDenied("denied-login");
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM twe.audit_records WHERE organisation_id = $1 AND action = 'auth.denied' AND request_id = 'denied-login'", [organisationId])).rows[0].count > 0, true);

  const outbox = new NotificationOutbox(pool, organisationId);
  const payload = { from: "test@example.invalid", to: ["sink@example.invalid"], subject: "Synthetic", text: "Test" };
  let built = 0;
  const buildPayload = enquiry => { assert.equal(typeof enquiry.contact.email, "string"); assert.ok(enquiry.id); built++; return payload; };
  const claims = await Promise.all([outbox.claim(buildPayload), outbox.claim(buildPayload)]);
  const claimedJobs=claims.filter(Boolean);
  assert.ok(claimedJobs.length>=1,"An eligible acknowledgement event is claimed");
  assert.equal(new Set(claimedJobs.map(job=>job.id)).size,claimedJobs.length,"Concurrent workers cannot own the same job");
  assert.equal(built,claimedJobs.length,"Each distinct claimed event creates one payload");
  const [claimed,...otherClaims]=claimedJobs;
  for(const otherClaimed of otherClaims)assert.equal(await outbox.finish(otherClaimed,`distinct-event-${otherClaimed.id}`),true);
  assert.equal(await new NotificationOutbox(pool, otherOrg).claim(payload), undefined);
  await pool.query("UPDATE twe.notification_outbox SET lease_until = now() - interval '1 second' WHERE id = $1", [claimed.id]);
  const reclaimed = await outbox.claim({ ...payload, text: "Changed configuration must not rewrite retry payload" });
  assert.notEqual(reclaimed.lease_token, claimed.lease_token);
  assert.deepEqual(reclaimed.delivery_payload, payload);
  assert.equal(await outbox.finish(claimed, "stale-worker"), false);
  await outbox.fail(reclaimed, "provider_rejected");
  const retry = (await pool.query(
    "SELECT status, last_error, delivery_payload FROM twe.notification_outbox WHERE id = $1",
    [reclaimed.id],
  )).rows[0];
  assert.equal(retry.status, "pending");
  assert.equal(retry.last_error, "provider_rejected");
  assert.deepEqual(retry.delivery_payload, payload, "Eligible retries retain the pinned provider request");
  assert.equal(await outbox.claim(payload), undefined, "Backoff prevents immediate retry");
  await pool.query("UPDATE twe.notification_outbox SET first_attempt_at = now() - interval '25 hours', available_at = now() WHERE id = $1", [claimed.id]);
  assert.equal(await outbox.claim(payload), undefined);
  const expired = (await pool.query(
    "SELECT status, last_error, delivery_payload FROM twe.notification_outbox WHERE id = $1",
    [claimed.id],
  )).rows[0];
  assert.equal(expired.status, "failed");
  assert.equal(expired.last_error, "retry_window_expired");
  assert.equal(expired.delivery_payload, null, "Expired jobs retain delivery evidence without the message payload");

  const sentEnquiryId = randomUUID();
  await repository.createLeadWithInquiry({
    id: randomUUID(), createdAt: new Date().toISOString(),
    contact: { name: "Sent Traveller", email: "sent@example.invalid" },
    inquiry: { id: sentEnquiryId, consentAt: new Date().toISOString(), destination: "Synthetic" },
  });
  const sentJob = await outbox.claim(payload);
  assert.equal(sentJob.enquiry_id, sentEnquiryId);
  assert.equal(await outbox.finish(sentJob, "synthetic-provider-id"), true);
  const sent = (await pool.query(
    "SELECT status, provider_id, delivery_payload FROM twe.notification_outbox WHERE id = $1",
    [sentJob.id],
  )).rows[0];
  assert.deepEqual(sent, {
    status: "sent", provider_id: "synthetic-provider-id", delivery_payload: null,
  });
  const trackedMessage = (await pool.query(
    "SELECT environment, business_record_type, business_record_id, recipient_email, template_key, subject, status, provider_id FROM twe.communication_messages WHERE organisation_id=$1 AND provider_id=$2",
    [organisationId, "synthetic-provider-id"],
  )).rows[0];
  assert.deepEqual(trackedMessage, {
    environment: "test", business_record_type: "enquiry", business_record_id: sentEnquiryId,
    recipient_email: "sink@example.invalid", template_key: "enquiry-acknowledgement",
    subject: "Synthetic", status: "sent", provider_id: "synthetic-provider-id",
  });

  // The raw SQL revision fixture above has no saved draft pointer and must not
  // enter a publication artifact. Valid saved drafts are included site-wide.
  // Exercise publishing with runtime grants, not the privileged migration owner.
  const publicationClient = await pool.connect();
  await publicationClient.query("SET ROLE twe_test_runtime");
  const publicationQuery = (...args) => publicationClient.query(...args);
  const publicationPool = { query: publicationQuery, connect: async () => ({query: publicationQuery, release() {}}) };
  try {
  assert.equal((await publicationQuery("SELECT has_table_privilege(current_user, 'twe.organisations', 'UPDATE') AS allowed")).rows[0].allowed, false);
  const publication = new PublicationRepository(publicationPool, { ...options, sourceSha: "a".repeat(40) });
  const latestHome = await content.get("home");
  const queued = await publication.enqueue("home", latestHome.version, false, actor, "publish-home");
  assert.equal(queued.status, "pending");
  assert.equal(await content.get("home", true), null);
  await assert.rejects(publication.enqueue("home", latestHome.version, false, actor, "duplicate-publish"), { status: 409 });
  const build = await publication.claim();
  assert.equal(build.manifest.pages.some(item => item.slug === "travel-tips"), true, "Whole-site publication must include valid saved sibling drafts");
  assert.equal(build.manifest.target.included.some(item => item.slug === "travel-tips"), true);
  assert.equal(await publication.claim(), undefined);
  await assert.rejects(pool.query("UPDATE twe.publication_jobs SET manifest = '{}' WHERE id = $1", [build.id]), /immutable/);
  await assert.rejects(publication.confirm(build.id, randomUUID(), "synthetic-deployment", manifestDigest(build.manifest)));
  await publication.fail(build.id, build.build_token);
  assert.equal(await content.get("home", true), null);
  await publication.retry(build.id, actor, "retry-build");
  const retried = await publication.claim();
  assert.deepEqual(retried.manifest, build.manifest);
  const newerDraft = await content.save("home", { ...body, heading: "PRIVATE newer draft" }, latestHome.version, actor, "newer-draft");
  const artifactDirectory = await mkdtemp(path.join(tmpdir(), "twe-publication-test-"));
  const artifact = await preparePublication(retried, media, artifactDirectory);
  const snapshot = JSON.parse(await readFile(artifact.snapshot, "utf8"));
  assert.equal(snapshot.pages.home.heading, body.heading);
  assert.doesNotMatch(JSON.stringify(snapshot), /PRIVATE newer draft|object_key|Generated test fixture/);
  assert.equal(snapshot.pages.home.image.src, `/media/${asset.id}.webp`);
  assert.equal(snapshot.pages.home.image.sources.length, 1, "Small fixtures do not emit duplicate srcset widths");
  assert.equal(snapshot.pages.home.socialImage.src, `/media/${asset.id}-social.jpg`);
  const social = await sharp(path.join(artifact.publicDirectory, `media/${asset.id}-social.jpg`)).metadata();
  assert.equal(social.width, 1200); assert.equal(social.height, 630);
  assert.equal(social.exif, undefined);
  console.log(`Synthetic publication artifact: ${artifactDirectory}`);
  await publication.confirm(retried.id, retried.build_token, "synthetic-deployment", artifact.marker.digest);
  assert.equal((await content.get("home", true)).body.heading, body.heading);
  assert.equal((await content.get("home")).body.heading, newerDraft.body.heading);
  const unpublished = await publication.enqueue("home", newerDraft.version, true, actor, "unpublish-home");
  const removal = await publication.claim();
  await publication.confirm(unpublished.id, removal.build_token, "synthetic-removal", manifestDigest(removal.manifest));
  assert.equal(await content.get("home", true), null);
  assert.equal((await new PublicationRepository(pool, { ...options, organisationId: otherOrg }).list()).length, 0);
  await assert.rejects(publication.retry(retried.id, actor, "stale-retry"), { status: 409 });

  // Journal and map reuse real revision/permission/publication boundaries.
  for (const [slug, extension] of [["journal", { articles: [{ slug: "synthetic-guide", title: "Synthetic guide", excerpt: "Test only", body: "Literal <script> text", date: "2026-10-30" }] }], ["travel-footprint", { footprint: [{ countryCode: "TZ", total: 4, status: "verified" }] }]]) {
    const draft = await content.save(slug, { ...body, imageId: null, ...extension }, 0, actor, `save-${slug}`);
    assert.equal(await content.get(slug, true), null);
    assert.equal(await new ContentRepository(pool, otherOrg).get(slug), null);
    await assert.rejects(content.save(slug, draft.body, draft.version, { ...actor, organisationId: otherOrg }, "cross-tenant-save"), { status: 403 });
    const queued = await publication.enqueue(slug, draft.version, false, actor, `publish-${slug}`);
    const job = await publication.claim();
    await publication.confirm(queued.id, job.build_token, "synthetic-content", manifestDigest(job.manifest));
    const published = await content.get(slug, true);
    assert.deepEqual(published.body[slug === "journal" ? "articles" : "footprint"], draft.body[slug === "journal" ? "articles" : "footprint"]);
    await publication.enqueue(slug, draft.version, true, actor, `withdraw-${slug}`);
    const withdrawn = await publication.claim();
    await publication.confirm(withdrawn.id, withdrawn.build_token, "synthetic-withdrawal", manifestDigest(withdrawn.manifest));
    assert.equal(await content.get(slug, true), null);
  }
  const runtimeContent = new ContentRepository(publicationPool, organisationId);
  const privacy = await runtimeContent.save("privacy", {...body, imageId: null, heading: "Synthetic privacy"}, 0, actor, "save-runtime-privacy");
  const queuedPrivacy = await publication.enqueue("privacy", privacy.version, false, actor, "publish-runtime-privacy");
  const privacyJob = await publication.claim();
  await publication.confirm(queuedPrivacy.id, privacyJob.build_token, "synthetic-privacy", manifestDigest(privacyJob.manifest));
  assert.equal((await runtimeContent.get("privacy", true)).body.heading, "Synthetic privacy");
  assert.equal((await publicationQuery("SELECT count(*)::int AS n FROM twe.audit_records WHERE record_id=$1 AND action='content.publish_requested'", [queuedPrivacy.id])).rows[0].n, 1);
  await assert.rejects(publication.enqueue("privacy", privacy.version, false, {...actor, organisationId: otherOrg}, "cross-tenant-runtime"), {status:403});
  await context.test("individual collection publication isolates siblings and persists exact live bodies across service recreation", async () => {
    const cases = [
      ["packages", "packages", slug => ({ id: randomUUID(), slug, title: slug, destination: "Synthetic", overview: "Test only" })],
      ["journal", "articles", slug => ({ slug, title: slug, excerpt: "Test only", body: "Synthetic", date: "2026-11-02" })],
      ["travel-tips", "tips", slug => ({ slug, title: slug, excerpt: "Test only", body: "Synthetic", category: "Before You Go" })],
    ];
    for (const [page, key, record] of cases) {
      const previous = await runtimeContent.get(page);
      const draft = await runtimeContent.save(page, { ...body, imageId: null, [key]: [record("record-one"), record("record-two")] }, previous?.version || 0, actor, "individual-draft");
      const item = (await runtimeContent.list()).find(value => value.slug === page);
      if (!item.publication_initialized) await assert.rejects(publication.enqueue(page, draft.version, false, actor, "missing-collection-baseline", "record-one"), { status: 409 });
      await publication.enqueue(page, draft.version, false, actor, "accept-approved-collection-baseline");
      const baseline = await publication.claim();
      await publication.confirm(baseline.id, baseline.build_token, "synthetic-baseline", manifestDigest(baseline.manifest));
      await publication.enqueue(page, draft.version, false, actor, "publish-record-one", "record-one");
      const first = await publication.claim();
      assert.deepEqual(first.manifest.pages.find(item => item.slug === page).body[key].map(item => item.slug).sort(), ["record-one", "record-two"]);
      await publication.transition(first.id, first.build_token, "building", "deploying");
      await assert.rejects(publication.enqueue(page, draft.version, false, actor, "blocked-while-deploying"), { status: 409 });
      await publication.transition(first.id, first.build_token, "deploying", "verifying");
      await publication.confirm(first.id, first.build_token, "synthetic-one", manifestDigest(first.manifest));
      const saved = await runtimeContent.save(page, { ...draft.body, [key]: draft.body[key].map(item => ({ ...item, title: "Unpublished " + item.slug })) }, draft.version, actor, "unrelated-edits");
      await publication.enqueue(page, saved.version, false, actor, "publish-record-two", "record-two");
      const second = await publication.claim();
      const exact = second.manifest.pages.find(item => item.slug === page).body[key];
      assert.equal(exact.find(item => item.slug === "record-one").title, "record-one");
      assert.equal(exact.find(item => item.slug === "record-two").title, "Unpublished record-two");
      await publication.confirm(second.id, second.build_token, "synthetic-two", manifestDigest(second.manifest));
      const recreated = new ContentRepository(publicationPool, organisationId);
      assert.deepEqual((await recreated.get(page, true)).body[key], exact);
      assert.equal((await recreated.get(page)).body[key][0].title, "Unpublished record-one");
      await publication.enqueue(page, saved.version, true, actor, "unpublish-record-two", "record-two");
      const removal = await publication.claim();
      await publication.confirm(removal.id, removal.build_token, "synthetic-record-removal", manifestDigest(removal.manifest));
      assert.deepEqual((await recreated.get(page, true)).body[key].map(item => item.slug), ["record-one"]);
    }
  });
  await context.test("traveller reviews publish on their own, never with unrelated Home or sibling drafts", async () => {
    const owner = { ...actor, role: "owner" };
    const runtimeHome = new ContentRepository(publicationPool, organisationId);
    const live = await runtimeHome.get("home", true);
    assert.ok(live, "Home was published earlier in this drill");
    const draft = await runtimeHome.get("home");
    await runtimeHome.save("home", { ...draft.body, heading: "UNPUBLISHED home edit" }, draft.version, owner, "reviews-unrelated-home");
    const tips = await runtimeHome.get("travel-tips");
    const tipsDraft = await runtimeHome.save("travel-tips", { ...tips.body, heading: "UNPUBLISHED tips edit" }, tips.version, owner, "reviews-unrelated-tips");
    const reviews = new WebsiteReviews({ pool: publicationPool, organisationId, environment: "test", content: runtimeHome, publication });
    const before = (await reviews.list()).reviews.length;
    await reviews.create({ fullReview: "Synthetic staff review", rating: 5, displayName: "Esi" }, owner, "reviews-create");
    await assert.rejects(reviews.create({ fullReview: "Second while pending" }, owner, "reviews-pending"), { status: 409 });
    const queued = await publication.claim();
    assert.equal(queued.manifest.target.scope, "reviews");
    const home = queued.manifest.pages.find(item => item.slug === "home").body;
    assert.equal(home.heading, live.body.heading, "Unpublished Home edits stay unpublished");
    assert.equal(home.reviews.length, before + 1);
    assert.equal(home.reviews.at(-1).displayName, "Esi");
    assert.ok(home.reviews.every(review => review.id), "Every review gets a stable id");
    assert.notEqual(queued.manifest.pages.find(item => item.slug === "travel-tips")?.body?.heading, "UNPUBLISHED tips edit");
    await publication.confirm(queued.id, queued.build_token, "synthetic-reviews", manifestDigest(queued.manifest));
    assert.equal((await runtimeHome.get("home", true)).body.heading, live.body.heading);
    assert.equal((await runtimeHome.get("home")).body.heading, "UNPUBLISHED home edit");
    assert.equal((await runtimeHome.get("home")).body.reviews.length, before + 1, "The Home draft carries the review too");
    assert.equal((await runtimeHome.get("travel-tips")).version, tipsDraft.version);
    const added = (await reviews.list()).reviews.at(-1);
    await reviews.feature(added.key, true, owner, "reviews-feature");
    const featured = await publication.claim();
    await publication.confirm(featured.id, featured.build_token, "synthetic-feature", manifestDigest(featured.manifest));
    assert.equal((await reviews.list()).reviews.at(-1).featured, true);
    await reviews.remove(added.key, owner, "reviews-remove");
    const removal = await publication.claim();
    await publication.confirm(removal.id, removal.build_token, "synthetic-review-removal", manifestDigest(removal.manifest));
    assert.equal((await reviews.list()).reviews.length, before);
  });

  await context.test("a build stopped mid-way is replaced on the next source without uploading anything", async () => {
    const owner = { ...actor, role: "owner" };
    const runtimeHome = new ContentRepository(publicationPool, organisationId);
    const reviews = new WebsiteReviews({ pool: publicationPool, organisationId, environment: "test", content: runtimeHome, publication });
    await reviews.create({ fullReview: "Synthetic review stopped mid-build", rating: 4 }, owner, "abandoned-build-create");
    const stopped = await publication.claim();
    const nextSource = new PublicationRepository(publicationPool, { ...options, sourceSha: "b".repeat(40) });
    assert.equal((await nextSource.coordinateSource()).status, "unchanged", "A recent build is left alone");
    await pool.query("UPDATE twe.publication_jobs SET updated_at = now() - interval '16 minutes' WHERE id = $1", [stopped.id]);
    const replaced = await nextSource.coordinateSource();
    assert.equal(replaced.status, "queued");
    const old = (await pool.query("SELECT status, last_error, deployment_id FROM twe.publication_jobs WHERE id = $1", [stopped.id])).rows[0];
    assert.deepEqual(old, { status: "failed", last_error: "abandoned_build", deployment_id: null });
    await assert.rejects(publication.transition(stopped.id, stopped.build_token, "building", "deploying"), /lease changed/, "The stopped worker can never upload");
    const replacement = await nextSource.claim();
    assert.equal(replacement.id, replaced.id);
    assert.equal(replacement.manifest.supersedes, stopped.id);
    assert.deepEqual(replacement.manifest.pages, stopped.manifest.pages, "The staff publish is kept");
    await nextSource.confirm(replacement.id, replacement.build_token, "synthetic-replacement", manifestDigest(replacement.manifest));
    assert.ok((await reviews.list()).reviews.some(review => review.text === "Synthetic review stopped mid-build"));
  });
  } finally { await publicationClient.query("RESET ROLE"); publicationClient.release(); }
  await context.test("intake activation is tenant-scoped, immutable and blocks stale new submissions but not accepted retries", async () => {
    const client = await pool.connect();
    try {
      await client.query("SET ROLE twe_test_runtime");
      const query = (...args) => client.query(...args);
      const runtimePool = { query, connect: async () => ({ query, release() {} }) };
      const service = new IntakeConfiguration(runtimePool, organisationId);
      const repository = new PostgresLeadRepository(runtimePool, options);
      const owner = { ...actor, role: "owner" };
      const editor = { ...actor, role: "editor" };
      const original = defaultIntakeDefinition();
      assert.deepEqual((await service.active()).definition, original);
      const legacy = { submissionId: randomUUID(), enquiryType: "trip", service: "not_sure", destination: "Synthetic", travelTimeframe: "Flexible", travellers: 2, budget: "", name: "Synthetic Traveller", email: "synthetic@example.invalid", phone: "+233200000000", consent: true, website: "", entryType: "general", sourcePath: "/", context: {} };
      const first = await repository.createNativeEnquiry(legacy);
      const draft = { ...original, title: "Updated intake", additional: [{ id: "custom_preference", label: "Preferred planning style", description: "", type: "select", required: true, entries: ["general"], options: [{ value: "guided", label: "Guided" }, { value: "flexible", label: "Flexible" }] }] };
      const saved = await service.change(editor, "intake-draft", 0, draft);
      assert.equal(saved.activeVersion, 1);
      assert.deepEqual((await service.active()).definition, original);
      await assert.rejects(service.change(editor, "intake-denied", 1, null, "activate"), { status: 403 });
      await assert.rejects(service.change(owner, "intake-stale", 0, draft), { status: 409 });
      const activated = await service.change(owner, "intake-active", 1, null, "activate");
      assert.equal(activated.activeVersion, 2);
      assert.deepEqual((await service.version(1)).definition, original);
      assert.deepEqual((await service.active()).definition, draft);
      assert.equal((await new IntakeConfiguration(runtimePool, otherOrg).active()).version, 1);
      await assert.rejects(new IntakeConfiguration(runtimePool, otherOrg).get(owner), { status: 403 });
      assert.equal((await repository.createNativeEnquiry(legacy)).inquiryId, first.inquiryId);
      await assert.rejects(repository.createNativeEnquiry({ ...legacy, submissionId: randomUUID() }), { code: "intake_version_changed" });
      await assert.rejects(repository.createNativeEnquiry({ ...legacy, submissionId: randomUUID(), intakeVersion: 1 }), { code: "intake_version_changed" });
      const snapshot = validateIntakeAdditionalAnswers(draft, "general", { custom_preference: "guided" });
      const fresh = await repository.createNativeEnquiry({ ...legacy, submissionId: randomUUID(), intakeVersion: 2, intakeSnapshot: { version: 2, additional: snapshot } });
      const stored = (await query("SELECT details FROM twe.enquiries WHERE organisation_id=$1 AND id=$2", [organisationId, fresh.inquiryId])).rows[0].details;
      assert.equal(stored.intakeSnapshot.additional[0].options[0].label, "Guided");
      await service.restore(editor, "intake-restore", 2, 1);
      assert.equal((await service.active()).version, 2);
      assert.deepEqual((await service.get(owner)).draft, original);
      await assert.rejects(query("UPDATE twe.enquiry_form_versions SET definition='{}' WHERE organisation_id=$1", [organisationId]), /permission denied/);
    } finally { await client.query("RESET ROLE"); client.release(); }
  });

  await context.test("detailed questionnaire versions are independent of intake versions and tenant scoped", async () => {
    const client = await pool.connect();
    try {
      await client.query("SET ROLE twe_test_runtime");
      const query = (...args) => client.query(...args);
      const runtimePool = { query, connect: async () => ({ query, release() {} }) };
      const service = new IntakeConfiguration(runtimePool, organisationId, DETAILED_FORM_ID);
      const intake = new IntakeConfiguration(runtimePool, organisationId);
      const owner = { ...actor, role: "owner" };
      const editor = { ...actor, role: "editor" };
      const before = await intake.active();
      const original = defaultDetailedDefinition();
      assert.equal((await service.active()).version, 1);
      const draft = { ...original, continueLabel: "Next step" };
      const saved = await service.change(editor, "detailed-draft", 0, draft);
      assert.equal(saved.activeVersion, 1);
      assert.deepEqual((await service.active()).definition, original);
      await assert.rejects(service.change(editor, "detailed-denied", 1, null, "activate"), { status: 403 });
      await assert.rejects(service.change(owner, "detailed-stale", 0, draft), { status: 409 });
      assert.equal((await service.change(owner, "detailed-activate", 1, null, "activate")).activeVersion, 2);
      assert.deepEqual((await service.active()).definition, draft);
      assert.deepEqual((await service.version(1)).definition, original);
      assert.deepEqual(await intake.active(), before);
      assert.deepEqual((await new IntakeConfiguration(runtimePool, otherOrg, DETAILED_FORM_ID).active()).definition, original);
      await assert.rejects(new IntakeConfiguration(runtimePool, otherOrg, DETAILED_FORM_ID).get(owner), { status: 403 });
      await service.restore(editor, "detailed-restore", 2, 1);
      assert.deepEqual((await service.get(owner)).draft, original);
      assert.deepEqual((await service.active()).definition, draft);
      assert.deepEqual((await service.history(owner)).map(item => item.version), [2, 1]);
      const repository = new PostgresLeadRepository(runtimePool, options);
      const contact = { name: "Synthetic Traveller", email: "synthetic@example.invalid", phone: "+233200000000" };
      const receipt = await repository.createNativeEnquiry({ submissionId: randomUUID(), enquiryType: "trip", service: "not_sure", destination: "Synthetic", travelTimeframe: "Flexible", travellers: 2, budget: "", ...contact, consent: true, website: "", entryType: "general", sourcePath: "/", context: {}, intakeVersion: before.version });
      assert.equal((await repository.continuationContext(receipt.inquiryId)).questionnaireVersion, "cms.2");
      await service.change(owner, "detailed-republish", 3, null, "activate");
      const input = { submissionId: randomUUID(), questionnaireId: QUESTIONNAIRE_ID, questionnaireVersion: "cms.2", entryType: "general", sourcePath: "/plan-your-trip", context: {}, answers: progressiveAnswers(contact), contact, consent: true, website: "" };
      const parsed = configuredSmartEnquirySchema(draft, 2).parse(input);
      const completion = { ...parsed, configuredSnapshot: configuredQuestionnaireSnapshot(parsed, draft) };
      await assert.rejects(repository.completeEnquiryContinuation(receipt.inquiryId, { ...completion, questionnaireVersion: "cms.3" }), { code: "enquiry_continuation_unavailable" });
      const result = await repository.completeEnquiryContinuation(receipt.inquiryId, completion);
      assert.equal(result.status, "completed");
      assert.equal((await repository.completeEnquiryContinuation(receipt.inquiryId, completion)).replayed, true);
      const stored = (await query("SELECT details FROM twe.enquiries WHERE organisation_id=$1 AND id=$2", [organisationId,receipt.inquiryId])).rows[0].details;
      assert.equal(stored.questionnaireVersion, "cms.2");
      assert.equal(stored.questionSnapshots["541981576"].label, "Destination(s) you are considering");
    } finally { await client.query("RESET ROLE"); client.release(); }
  });

  await context.test("post-trip feedback schedules once, accepts answers and keeps reviews unpublished until approved", async () => {
    await feedbackChecks({ pool, organisationId, otherOrg, staffId: preservedUser });
  });

  await context.test("data retention anonymises due records, honours holds and never touches payments", async () => {
    await retentionChecks({ pool, organisationId, staffId: preservedUser });
  });

  await context.test("proposals are for group trips; other trips become travel plans and older plans keep working", async () => {
    await tripTypeChecks({ pool, organisationId, staffId: preservedUser });
  });

  await context.test("staff correct submitted answers through approval, stale-version checks, audit and revision history", async () => {
    await answerCorrectionChecks({ pool, organisationId, staffId: preservedUser });
  });

  await context.test("staff send and resend the questionnaire: fresh 14-day links, only the newest opens, limits hold", async () => {
    const contact = { name: "Invite Drill", email: "invite-drill@example.invalid", phone: "+233200000004" };
    const completion = () => smartEnquirySchema.parse({
      submissionId: randomUUID(), turnstileToken: "", questionnaireId: QUESTIONNAIRE_ID, questionnaireVersion: QUESTIONNAIRE_VERSION,
      entryType: "general", sourcePath: "/plan-your-trip", context: {}, answers: progressiveAnswers(contact), contact, consent: true, website: "",
    });
    await questionnaireInvitationChecks({ pool, organisationId, staffId: preservedUser, leads: new PostgresLeadRepository(pool, options), completion });
  });

  await context.test("staff email the enquiry contact about unresolved credit, within limits, never with a changed amount", async () => {
    await overpaymentNoticeChecks({ pool, organisationId, otherOrg, staffId: preservedUser });
  });

  await context.test("trip lifecycle is derived from dates, filters and counts agree, and the closeout checklist reads live records", async () => {
    await closeoutChecks({ pool, organisationId, otherOrg, staffId: preservedUser });
  });

  await context.test("only an Owner or Superadmin completes, reopens or cancels a trip; blocks, overrides and replays hold", async () => {
    await closeoutActionChecks({ pool, organisationId, otherOrg, staffId: preservedUser });
  });

  await context.test("trips complete automatically once a day when nothing blocks them, counting only until enabled", async () => {
    await closeoutAutoCompleteChecks({ pool, organisationId, staffId: preservedUser });
  });

  await context.test("archived and anonymised trips stay untouched; cancel, restore and reopen work after finishing or automatic completion", async () => {
    await closeoutEdgeChecks({ pool, organisationId, staffId: preservedUser });
  });

  await context.test("clients receive, verify, open and answer proposals, packs and feedback; staff resend, regenerate and revoke; links expire", async () => {
    await deliveryJourneyChecks({ pool, organisationId, staffId: preservedUser });
  });
});
