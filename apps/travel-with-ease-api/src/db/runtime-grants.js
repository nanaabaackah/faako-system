// Static, reviewed grants only. No role creation, passwords, memberships or DDL
// authority are granted to the API. Future tables need an explicit review here.
export async function verifyRuntimeRole(client, role, { schemaExists = true } = {}) {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(role || "")) throw new Error("Runtime role must be a simple PostgreSQL role name.");
  const result = await client.query("SELECT oid, rolsuper, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication FROM pg_roles WHERE rolname = $1", [role]);
  const record = result.rows[0];
  if (!record || record.rolsuper || record.rolbypassrls || record.rolcreatedb || record.rolcreaterole || record.rolreplication) throw new Error("Runtime role is missing or privileged.");
  const memberships = await client.query("SELECT 1 FROM pg_auth_members WHERE member = $1", [record.oid]);
  if (memberships.rowCount) throw new Error("Runtime role must not inherit other roles.");
  const owns = await client.query("SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'twe' AND c.relowner = $1 UNION ALL SELECT 1 FROM pg_namespace WHERE nspname = 'twe' AND nspowner = $1 UNION ALL SELECT 1 FROM pg_database WHERE datname = current_database() AND datdba = $1", [record.oid]);
  if (owns.rowCount) throw new Error("Runtime role must not own TWE schema or tables.");
  if (schemaExists) {
    const canCreate = await client.query("SELECT has_schema_privilege($1, 'twe', 'CREATE') AS allowed", [role]);
    if (canCreate.rows[0].allowed) throw new Error("Runtime role must not have schema CREATE.");
  }
}

export async function grantRuntimeAccess(client, role) {
  await verifyRuntimeRole(client, role);
  const identifier = `"${role}"`; // Strict allowlist above; never interpolate arbitrary input.
  await client.query(`GRANT USAGE ON SCHEMA twe TO ${identifier}`);
  await client.query(`GRANT SELECT ON twe.environment_identity, twe.schema_migrations, twe.organisations TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.staff_users, twe.staff_sessions, twe.content_items, twe.media, twe.enquiries, twe.notification_outbox, twe.travel_activity, twe.publication_jobs, twe.support_grants TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.staff_profiles TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT ON twe.content_revisions, twe.content_media, twe.audit_records TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, DELETE ON twe.auth_flows TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.tutorial_progress TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.staff_invitations, twe.activation_attempts, twe.staff_invitation_deliveries TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.email_templates, twe.enquiry_form_drafts TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT ON twe.staff_role_changes, twe.email_template_revisions, twe.enquiry_form_versions TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.staff_handover_requests TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.travel_plans, twe.travel_plan_templates, twe.travel_resources, twe.travel_documents TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT ON twe.travel_plan_revisions, twe.travel_plan_template_revisions, twe.travel_plan_transitions TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.questionnaire_assignments, twe.questionnaire_links, twe.communication_messages TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.enquiry_correction_requests, twe.review_notification_outbox TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.proposal_shares, twe.proposal_verifications, twe.travel_pack_shares, twe.travel_pack_verifications TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT ON twe.proposal_terms_snapshots TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.travel_pack_document_grants TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT ON twe.proposal_participants, twe.proposal_participant_decisions TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT ON twe.travel_plan_fee_terms, twe.travel_plan_payments TO ${identifier}`);
  await client.query(`GRANT EXECUTE ON FUNCTION twe.prune_review_notifications(UUID,TEXT,BOOLEAN) TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT ON twe.enquiry_revisions, twe.questionnaire_submissions, twe.communication_delivery_events TO ${identifier}`);
  // Post-trip feedback: responses are append-only apart from the private-note
  // retention purge; delivered outbox rows are pruned by the worker.
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.feedback_settings, twe.feedback_requests, twe.review_publications TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT ON twe.feedback_responses, twe.feedback_followups TO ${identifier}`);
  await client.query(`GRANT UPDATE (private_note, private_note_purged_at) ON twe.feedback_responses TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON twe.feedback_outbox TO ${identifier}`);
  // Questionnaire invitations: the send record doubles as its delivery queue.
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.questionnaire_invitations TO ${identifier}`);
  // Credit emails staff send from the payments panel: the same send-and-queue record.
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.overpayment_notices TO ${identifier}`);
  // Trip closeout: events are append-only; settings are Owner-edited per environment.
  await client.query(`GRANT SELECT, INSERT ON twe.travel_plan_closeout_events TO ${identifier}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.trip_closeout_settings TO ${identifier}`);
  // Automatic completion: the daily run record and the Owner summary queue.
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.trip_autocomplete_runs, twe.trip_closeout_digests TO ${identifier}`);
  // Delivery events acknowledged without a matching email: counted for alerts.
  await client.query(`GRANT SELECT, INSERT, UPDATE ON twe.webhook_unrecorded_events TO ${identifier}`);
  // Data retention: only the entry points, which decide eligibility and holds
  // themselves. The redaction helpers are never granted.
  await client.query(`GRANT EXECUTE ON FUNCTION twe.retention_anonymise_enquiry(UUID,TEXT,UUID,TEXT), twe.retention_anonymise_plan(UUID,TEXT,UUID,TEXT),
    twe.retention_anonymise_feedback(UUID,TEXT,UUID,TEXT), twe.retention_security_audit(UUID,TEXT,BOOLEAN,INTEGER),
    twe.retention_staff_sessions(UUID,TEXT,BOOLEAN,INTEGER) TO ${identifier}`);
}
