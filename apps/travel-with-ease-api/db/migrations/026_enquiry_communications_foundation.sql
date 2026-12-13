-- Shared v1.1.0 foundations for enquiry workspaces, independently managed
-- questionnaires and cross-product email delivery evidence. Existing queues
-- remain transport mechanisms and are not rewritten by this migration.
ALTER TABLE twe.enquiries
  ADD COLUMN version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
  ADD COLUMN archived_at TIMESTAMPTZ;

CREATE INDEX enquiries_active_workspace_idx
  ON twe.enquiries (organisation_id, status, updated_at DESC)
  WHERE archived_at IS NULL;
CREATE INDEX enquiries_archived_workspace_idx
  ON twe.enquiries (organisation_id, archived_at DESC)
  WHERE archived_at IS NOT NULL;

CREATE TABLE twe.enquiry_revisions (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  enquiry_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  contact JSONB NOT NULL CHECK (jsonb_typeof(contact) = 'object'),
  details JSONB NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  change_kind TEXT NOT NULL CHECK (change_kind IN ('original', 'staff_correction')),
  reason TEXT,
  actor_id UUID,
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, enquiry_id, version),
  UNIQUE (organisation_id, enquiry_id, id),
  FOREIGN KEY (organisation_id, enquiry_id) REFERENCES twe.enquiries(organisation_id, id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES twe.staff_users(organisation_id, id),
  CHECK (
    (change_kind = 'original' AND actor_id IS NULL AND reason IS NULL)
    OR
    (change_kind = 'staff_correction' AND actor_id IS NOT NULL AND reason IS NOT NULL AND length(reason) BETWEEN 1 AND 1000)
  )
);
CREATE INDEX enquiry_revisions_history_idx
  ON twe.enquiry_revisions (organisation_id, enquiry_id, version DESC);

CREATE TABLE twe.questionnaire_assignments (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  enquiry_id UUID NOT NULL,
  form_id TEXT NOT NULL,
  form_version INTEGER NOT NULL CHECK (form_version >= 1),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready', 'queued', 'sent', 'opened', 'submitted', 'revoked', 'expired')),
  selection_context JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(selection_context) = 'object'),
  created_by UUID,
  updated_by UUID,
  submitted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, id),
  FOREIGN KEY (organisation_id, enquiry_id) REFERENCES twe.enquiries(organisation_id, id),
  FOREIGN KEY (organisation_id, form_id, form_version) REFERENCES twe.enquiry_form_versions(organisation_id, form_id, version),
  FOREIGN KEY (organisation_id, created_by) REFERENCES twe.staff_users(organisation_id, id),
  FOREIGN KEY (organisation_id, updated_by) REFERENCES twe.staff_users(organisation_id, id),
  CHECK ((status = 'submitted') = (submitted_at IS NOT NULL)),
  CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))
);
CREATE INDEX questionnaire_assignments_enquiry_idx
  ON twe.questionnaire_assignments (organisation_id, enquiry_id, created_at DESC);
CREATE INDEX questionnaire_assignments_workspace_idx
  ON twe.questionnaire_assignments (organisation_id, status, updated_at DESC);

CREATE TABLE twe.questionnaire_links (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  assignment_id UUID NOT NULL,
  generation INTEGER NOT NULL CHECK (generation > 0),
  token_hash TEXT NOT NULL CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  last_opened_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (token_hash),
  UNIQUE (organisation_id, assignment_id, generation),
  FOREIGN KEY (organisation_id, assignment_id) REFERENCES twe.questionnaire_assignments(organisation_id, id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES twe.staff_users(organisation_id, id),
  CHECK (expires_at > created_at)
);
CREATE INDEX questionnaire_links_assignment_idx
  ON twe.questionnaire_links (organisation_id, assignment_id, generation DESC);
CREATE INDEX questionnaire_links_expiry_idx
  ON twe.questionnaire_links (expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE twe.questionnaire_submissions (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  assignment_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  kind TEXT NOT NULL CHECK (kind IN ('original', 'staff_correction')),
  body JSONB NOT NULL CHECK (jsonb_typeof(body) = 'object'),
  supersedes_id UUID,
  reason TEXT,
  actor_id UUID,
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, assignment_id, revision),
  UNIQUE (organisation_id, assignment_id, id),
  FOREIGN KEY (organisation_id, assignment_id) REFERENCES twe.questionnaire_assignments(organisation_id, id),
  FOREIGN KEY (organisation_id, assignment_id, supersedes_id) REFERENCES twe.questionnaire_submissions(organisation_id, assignment_id, id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES twe.staff_users(organisation_id, id),
  CHECK (
    (kind = 'original' AND revision = 1 AND supersedes_id IS NULL AND actor_id IS NULL AND reason IS NULL)
    OR
    (kind = 'staff_correction' AND revision > 1 AND supersedes_id IS NOT NULL AND actor_id IS NOT NULL AND reason IS NOT NULL AND length(reason) BETWEEN 1 AND 1000)
  )
);
CREATE INDEX questionnaire_submissions_history_idx
  ON twe.questionnaire_submissions (organisation_id, assignment_id, revision DESC);

CREATE TABLE twe.communication_messages (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  environment TEXT NOT NULL CHECK (environment IN ('development', 'test', 'staging', 'production')),
  business_record_type TEXT NOT NULL CHECK (business_record_type IN ('enquiry', 'questionnaire', 'travel_plan', 'staff_access', 'communication')),
  business_record_id UUID NOT NULL,
  recipient_email TEXT NOT NULL CHECK (length(recipient_email) BETWEEN 3 AND 254),
  recipient_name TEXT CHECK (recipient_name IS NULL OR length(recipient_name) <= 160),
  template_key TEXT NOT NULL CHECK (length(template_key) BETWEEN 1 AND 160),
  template_revision INTEGER CHECK (template_revision IS NULL OR template_revision > 0),
  subject TEXT NOT NULL CHECK (length(subject) BETWEEN 1 AND 300),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'delivered', 'delayed', 'bounced', 'failed', 'suppressed', 'complained')),
  provider_id TEXT,
  resend_of_message_id UUID,
  last_error_code TEXT CHECK (last_error_code IS NULL OR length(last_error_code) <= 120),
  last_error_detail TEXT CHECK (last_error_detail IS NULL OR length(last_error_detail) <= 1000),
  metadata JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata) = 'object'),
  status_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, id),
  FOREIGN KEY (organisation_id, resend_of_message_id) REFERENCES twe.communication_messages(organisation_id, id)
);
CREATE UNIQUE INDEX communication_messages_provider_idx
  ON twe.communication_messages (environment, provider_id)
  WHERE provider_id IS NOT NULL;
CREATE INDEX communication_messages_record_idx
  ON twe.communication_messages (organisation_id, business_record_type, business_record_id, created_at DESC);
CREATE INDEX communication_messages_history_idx
  ON twe.communication_messages (organisation_id, status, created_at DESC);
CREATE INDEX communication_messages_recipient_idx
  ON twe.communication_messages (organisation_id, lower(recipient_email), created_at DESC);

CREATE TABLE twe.communication_delivery_events (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  message_id UUID NOT NULL,
  provider_event_id TEXT NOT NULL CHECK (length(provider_event_id) BETWEEN 1 AND 200),
  event_type TEXT NOT NULL CHECK (event_type IN ('sent', 'delivered', 'delayed', 'bounced', 'failed', 'suppressed', 'complained')),
  occurred_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  details JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object'),
  UNIQUE (provider_event_id),
  FOREIGN KEY (organisation_id, message_id) REFERENCES twe.communication_messages(organisation_id, id)
);
CREATE INDEX communication_delivery_events_timeline_idx
  ON twe.communication_delivery_events (organisation_id, message_id, occurred_at, received_at);

CREATE TRIGGER immutable_enquiry_revisions BEFORE UPDATE OR DELETE ON twe.enquiry_revisions
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();
CREATE TRIGGER immutable_questionnaire_submissions BEFORE UPDATE OR DELETE ON twe.questionnaire_submissions
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();
CREATE TRIGGER immutable_communication_delivery_events BEFORE UPDATE OR DELETE ON twe.communication_delivery_events
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();
