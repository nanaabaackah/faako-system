import test from "node:test";
import assert from "node:assert/strict";
import { databaseOptions, transaction, verifyDatabaseIdentity } from "../src/db/database.js";
import { readMigrations } from "../src/db/migrations.js";

test("database configuration requires verified TLS except explicit local test/development", () => {
  const env = { APP_ENV: "test", DATABASE_URL: "postgresql://localhost/twe_test_unit", TWE_DATABASE_TLS: "disable" };
  assert.equal(databaseOptions(env).ssl, false);
  assert.equal(databaseOptions({ ...env, TWE_DATABASE_TLS: "require" }).ssl.rejectUnauthorized, true);
  const railway = databaseOptions({ APP_ENV: "production", DATABASE_URL: "postgresql://runtime@private.railway.internal/twe?sslmode=require" });
  assert.equal(railway.ssl.rejectUnauthorized, true);
  assert.equal(railway.connectionString.includes("sslmode"), false);
  assert.throws(() => databaseOptions({ APP_ENV: "production", DATABASE_URL: "postgresql://runtime@private.railway.internal/twe", TWE_DATABASE_CA: "-----BEGIN CERTIFICATE-----\\ninvalid\\n-----END CERTIFICATE-----" }), /real line breaks/);
  assert.throws(() => databaseOptions({ APP_ENV: "production", DATABASE_URL: "postgresql://runtime@private.railway.internal/twe", TWE_DATABASE_TLS: "optional" }), /verified TLS/);
  for (const override of [
    { APP_ENV: "staging" }, { APP_ENV: "production" },
    { DATABASE_URL: "postgresql://remote.example/twe" },
    { DATABASE_URL: "postgresql://localhost/twe?sslmode=no-verify" },
    { DATABASE_URL: "https://localhost/twe" }, { DATABASE_URL: "invalid-secret-value" },
  ]) assert.throws(() => databaseOptions({ ...env, ...override }));
});

test("transactions pin a client, rollback on failure and always release", async () => {
  for (const fail of [false, true]) {
    const queries = [];
    let released = false;
    const client = { async query(sql) { queries.push(sql); }, release() { released = true; } };
    const pool = { async connect() { return client; } };
    const operation = transaction(pool, async (connection) => {
      assert.equal(connection, client);
      await connection.query("WORK");
      if (fail) throw new Error("synthetic failure");
      return "saved";
    });
    if (fail) await assert.rejects(operation, /synthetic failure/);
    else assert.equal(await operation, "saved");
    assert.deepEqual(queries, ["BEGIN", "WORK", fail ? "ROLLBACK" : "COMMIT"]);
    assert.equal(released, true);
  }
});

test("rollback connection failure destroys client and preserves original error", async () => {
  let releaseError;
  const client = { async query(sql) { if (sql === "ROLLBACK") throw new Error("connection gone"); }, release(error) { releaseError = error; } };
  await assert.rejects(transaction({ async connect() { return client; } }, () => { throw new Error("original failure"); }), /original failure/);
  assert.match(releaseError.message, /connection gone/);
});

test("database identity refuses environment and organisation mismatch", async () => {
  const client = { async query() { return { rows: [{ environment: "production", organisation_id: "org-a" }] }; } };
  await assert.rejects(verifyDatabaseIdentity(client, { environment: "staging", organisationId: "org-a" }));
  await assert.rejects(verifyDatabaseIdentity(client, { environment: "production", organisationId: "org-b" }));
  await verifyDatabaseIdentity(client, { environment: "production", organisationId: "org-a" });
});

test("migration inventory is deterministic and excludes historical CRM SQL", async () => {
  const files = await readMigrations();
  assert.deepEqual(files.map((file) => file.name), ["001_foundation.sql", "002_auth_flows.sql", "003_notification_delivery.sql", "004_publication_lifecycle.sql", "005_login_preference.sql", "006_access_roles.sql", "007_tutorial_progress.sql", "008_staff_invitations.sql", "009_drive_media_source.sql", "010_email_templates.sql", "011_email_template_options.sql", "012_cms_publication_runtime.sql", "013_staff_role_management.sql", "014_session_handover_approval.sql", "015_staff_invitation_email_delivery.sql", "016_notification_payload_retention.sql", "017_staff_email_invitation_binding.sql", "018_email_template_revisions.sql", "019_enquiry_form_versions.sql", "020_detailed_enquiry_form.sql", "021_contextual_email_templates.sql", "022_drive_sync_creator.sql", "023_staff_profiles.sql", "024_media_asset_kind.sql", "025_travel_plan_foundation.sql", "026_enquiry_communications_foundation.sql", "027_enquiry_correction_approvals.sql", "028_review_notification_outbox.sql", "029_proposal_sharing.sql", "030_travel_plan_payments.sql", "031_proposal_verification.sql", "032_travel_pack_sharing.sql", "033_travel_pack_verification.sql", "034_travel_pack_document_grants.sql", "035_standard_travel_documents_only.sql", "036_verification_retention_indexes.sql", "037_pack_first_sent.sql", "038_booking_attachment_scope.sql", "039_travel_plan_amendments.sql", "040_travel_plan_amendment_publication.sql", "041_questionnaire_acknowledgements.sql", "042_stable_proposal_links.sql", "043_client_response_notifications.sql", "044_optional_fee_terms_reason.sql", "045_transactional_email_templates.sql", "046_post_trip_feedback.sql", "047_data_retention.sql", "048_questionnaire_invitations.sql", "049_payment_refunds_and_reference_guard.sql", "050_overpayment_notices.sql", "051_refund_reversals.sql", "052_group_trip_marker.sql", "053_trip_lifecycle.sql", "054_trip_autocomplete.sql", "055_webhook_unrecorded_events.sql"]);
  assert.match(files[0].checksum, /^[a-f0-9]{64}$/);
  assert.deepEqual(await readMigrations(), files);
});

test("questionnaire acknowledgement migration preserves enquiries and separates outbox events", async () => {
  const migration = (await readMigrations()).find(file => file.name === "041_questionnaire_acknowledgements.sql");
  assert.doesNotMatch(migration.sql, /^\s*(?:DROP\s+TABLE|TRUNCATE|DELETE\s+FROM)\b/im);
  assert.match(migration.sql, /event_type IN \('enquiry_received', 'questionnaire_submitted'\)/);
  assert.match(migration.sql, /UNIQUE \(organisation_id, enquiry_id, event_type\)/);
  assert.doesNotMatch(migration.sql, /DROP\s+COLUMN/i);
});

test("enquiry and communication migration is additive and preserves immutable history", async () => {
  const migration = (await readMigrations()).find(file => file.name === "026_enquiry_communications_foundation.sql");
  assert.equal(migration.name, "026_enquiry_communications_foundation.sql");
  assert.doesNotMatch(migration.sql, /^\s*(?:DROP|TRUNCATE|DELETE\s+FROM)\b/im);
  for (const table of [
    "enquiry_revisions",
    "questionnaire_assignments",
    "questionnaire_links",
    "questionnaire_submissions",
    "communication_messages",
    "communication_delivery_events",
  ]) assert.match(migration.sql, new RegExp(`CREATE TABLE twe\\.${table}\\b`));
  for (const history of ["enquiry_revisions", "questionnaire_submissions", "communication_delivery_events"])
    assert.match(migration.sql, new RegExp(`immutable_${history}[^;]+reject_history_mutation`, "s"));
  assert.match(migration.sql, /status IN \('queued', 'sent', 'delivered', 'delayed', 'bounced', 'failed', 'suppressed', 'complained'\)/);
  assert.match(migration.sql, /UNIQUE \(provider_event_id\)/);
});

test("travel plan amendment migrations are additive and retain revision-bound history", async () => {
  const files=await readMigrations();
  const draft=files.find(file=>file.name==="039_travel_plan_amendments.sql");
  const publication=files.find(file=>file.name==="040_travel_plan_amendment_publication.sql");
  for(const migration of [draft,publication])assert.doesNotMatch(migration.sql,/^\s*(?:DROP|TRUNCATE|DELETE\s+FROM)\b/im);
  assert.match(draft.sql,/amendment_status/);
  assert.match(publication.sql,/amendment_base_revision_id/);
  assert.match(publication.sql,/related_pack_id/);
  assert.match(publication.sql,/applied_proposal_id/);
  assert.match(publication.sql,/applied_proposal_revision_id/);
  assert.match(publication.sql,/carried_from_decision_id/);
  assert.match(publication.sql,/FOREIGN KEY \(organisation_id,plan_id,carried_from_decision_id\)/);
});

test("pending corrections preserve the existing immutable revision history", async () => {
  const migration = (await readMigrations()).find(file => file.name === "027_enquiry_correction_approvals.sql");
  assert.match(migration.sql, /CREATE TABLE twe\.enquiry_correction_requests/);
  assert.match(migration.sql, /CREATE UNIQUE INDEX enquiry_one_pending_correction_idx[^;]+WHERE status='pending'/s);
  assert.match(migration.sql, /FOREIGN KEY \(organisation_id,enquiry_id\) REFERENCES twe\.enquiries/);
  assert.doesNotMatch(migration.sql, /^\s*(?:DROP|TRUNCATE|DELETE\s+FROM)\b/im);
});
