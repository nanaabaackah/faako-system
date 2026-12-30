-- Post-trip feedback and reviews (v1.1.0). Additive: earlier releases never
-- read or write these tables, and the travel plan columns are nullable.
-- Feedback responses are the single source of truth for what a traveller
-- said; publication, follow-up and email delivery are recorded separately.

-- A trip can be marked cancelled. It only excludes the trip from feedback;
-- other workflows keep using archive.
ALTER TABLE twe.travel_plans
  ADD COLUMN cancelled_at TIMESTAMPTZ,
  ADD COLUMN cancelled_by UUID,
  ADD CONSTRAINT travel_plans_cancelled_by_fk FOREIGN KEY (organisation_id, cancelled_by) REFERENCES twe.staff_users(organisation_id, id),
  ADD CONSTRAINT travel_plans_cancelled_pair CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL));

-- Feedback emails join the central email history.
ALTER TABLE twe.communication_messages
  DROP CONSTRAINT communication_messages_business_record_type_check;
ALTER TABLE twe.communication_messages
  ADD CONSTRAINT communication_messages_business_record_type_check
  CHECK (business_record_type IN ('enquiry', 'questionnaire', 'travel_plan', 'staff_access', 'communication', 'feedback'));

CREATE TABLE twe.feedback_settings (
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  environment TEXT NOT NULL CHECK (environment IN ('development','test','staging','production')),
  enabled BOOLEAN NOT NULL DEFAULT false,
  -- Automatic requests only cover trips that end after activation.
  activated_at TIMESTAMPTZ,
  request_delay_hours INTEGER NOT NULL DEFAULT 48 CHECK (request_delay_hours BETWEEN 1 AND 720),
  reminder_interval_days INTEGER NOT NULL DEFAULT 7 CHECK (reminder_interval_days BETWEEN 1 AND 60),
  max_reminders INTEGER NOT NULL DEFAULT 1 CHECK (max_reminders BETWEEN 0 AND 3),
  link_validity_days INTEGER NOT NULL DEFAULT 30 CHECK (link_validity_days BETWEEN 7 AND 180),
  follow_up_threshold INTEGER NOT NULL DEFAULT 3 CHECK (follow_up_threshold BETWEEN 1 AND 5),
  recipient_staff_ids UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(recipient_staff_ids) <= 20),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, environment),
  CHECK (NOT enabled OR activated_at IS NOT NULL),
  FOREIGN KEY (organisation_id, updated_by) REFERENCES twe.staff_users(organisation_id, id)
);

CREATE TABLE twe.feedback_requests (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  environment TEXT NOT NULL CHECK (environment IN ('development','test','staging','production')),
  plan_id UUID,
  enquiry_id UUID,
  source TEXT NOT NULL CHECK (source IN ('automatic','manual','standalone')),
  recipient_email TEXT NOT NULL CHECK (length(recipient_email) BETWEEN 3 AND 254 AND recipient_email=lower(recipient_email)),
  recipient_name TEXT NOT NULL CHECK (length(recipient_name) BETWEEN 1 AND 160),
  trip_label TEXT NOT NULL CHECK (length(trip_label) BETWEEN 1 AND 160),
  destination TEXT CHECK (destination IS NULL OR length(destination) <= 160),
  trip_end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','sent','submitted','expired','cancelled')),
  due_at TIMESTAMPTZ NOT NULL,
  generation INTEGER NOT NULL DEFAULT 1 CHECK (generation > 0),
  sent_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  reminders_sent INTEGER NOT NULL DEFAULT 0 CHECK (reminders_sent BETWEEN 0 AND 3),
  next_reminder_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, id),
  FOREIGN KEY (organisation_id, plan_id) REFERENCES twe.travel_plans(organisation_id, id),
  FOREIGN KEY (organisation_id, enquiry_id) REFERENCES twe.enquiries(organisation_id, id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES twe.staff_users(organisation_id, id),
  FOREIGN KEY (organisation_id, cancelled_by) REFERENCES twe.staff_users(organisation_id, id),
  CHECK ((source = 'standalone') = (plan_id IS NULL)),
  CHECK ((source = 'automatic') = (created_by IS NULL)),
  -- A traveller may answer inside the pack before the email goes out.
  CHECK (status <> 'scheduled' OR sent_at IS NULL),
  CHECK (status NOT IN ('sent','expired') OR sent_at IS NOT NULL),
  CHECK (sent_at IS NULL OR (expires_at IS NOT NULL AND expires_at > sent_at)),
  CHECK ((status = 'submitted') = (submitted_at IS NOT NULL)),
  CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);
-- One live request per traveller and trip, so reruns and retries can't add another.
CREATE UNIQUE INDEX feedback_requests_plan_recipient_idx
  ON twe.feedback_requests (organisation_id, environment, plan_id, recipient_email)
  WHERE plan_id IS NOT NULL AND status <> 'cancelled';
CREATE UNIQUE INDEX feedback_requests_standalone_idx
  ON twe.feedback_requests (organisation_id, environment, recipient_email, lower(trip_label), trip_end_date)
  WHERE plan_id IS NULL AND status <> 'cancelled';
CREATE INDEX feedback_requests_due_idx
  ON twe.feedback_requests (organisation_id, environment, due_at) WHERE status = 'scheduled';
CREATE INDEX feedback_requests_reminder_idx
  ON twe.feedback_requests (organisation_id, environment, next_reminder_at) WHERE status = 'sent';
CREATE INDEX feedback_requests_list_idx
  ON twe.feedback_requests (organisation_id, environment, created_at DESC);

-- Every submission and correction is kept; the highest version is current.
CREATE TABLE twe.feedback_responses (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  request_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review TEXT CHECK (review IS NULL OR length(review) BETWEEN 1 AND 3000),
  private_note TEXT CHECK (private_note IS NULL OR length(private_note) BETWEEN 1 AND 3000),
  publish_consent BOOLEAN NOT NULL DEFAULT false,
  display_name_choice TEXT NOT NULL DEFAULT 'initial' CHECK (display_name_choice IN ('initial','first_name','anonymous')),
  idempotency_key UUID NOT NULL,
  submitted_via TEXT NOT NULL CHECK (submitted_via IN ('link','pack')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  private_note_purged_at TIMESTAMPTZ,
  UNIQUE (organisation_id, id),
  UNIQUE (request_id, version),
  UNIQUE (request_id, idempotency_key),
  FOREIGN KEY (organisation_id, request_id) REFERENCES twe.feedback_requests(organisation_id, id),
  -- Consent can only cover written words.
  CHECK (NOT publish_consent OR review IS NOT NULL)
);

CREATE TABLE twe.feedback_followups (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  request_id UUID NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('follow_up','reviewed','resolved','note')),
  note TEXT CHECK (note IS NULL OR length(note) BETWEEN 1 AND 2000),
  actor_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (organisation_id, request_id) REFERENCES twe.feedback_requests(organisation_id, id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES twe.staff_users(organisation_id, id),
  CHECK (status <> 'note' OR note IS NOT NULL)
);
CREATE INDEX feedback_followups_request_idx ON twe.feedback_followups (organisation_id, request_id, created_at);

-- Moderation is separate from consent and from the response itself.
CREATE TABLE twe.review_publications (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('development','test','staging','production')),
  request_id UUID NOT NULL,
  response_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_approval' CHECK (status IN ('awaiting_approval','published','unpublished','withdrawn','declined')),
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 80),
  destination TEXT CHECK (destination IS NULL OR length(destination) <= 160),
  decided_by UUID,
  decided_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  withdrawn_at TIMESTAMPTZ,
  -- On the website as of the last queued review publication, and which
  -- answer it shows, so a later correction or withdrawal is flagged.
  live BOOLEAN NOT NULL DEFAULT false,
  published_response_id UUID,
  publication_job_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, environment, request_id),
  FOREIGN KEY (organisation_id, published_response_id) REFERENCES twe.feedback_responses(organisation_id, id),
  CHECK (NOT live OR (published_response_id IS NOT NULL AND published_at IS NOT NULL)),
  FOREIGN KEY (organisation_id, request_id) REFERENCES twe.feedback_requests(organisation_id, id),
  FOREIGN KEY (organisation_id, response_id) REFERENCES twe.feedback_responses(organisation_id, id),
  FOREIGN KEY (organisation_id, decided_by) REFERENCES twe.staff_users(organisation_id, id),
  CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL))
);

-- Request, reminder, thank-you and staff notice emails. One row per email,
-- keyed so a rerun or retry can never send the same email twice.
CREATE TABLE twe.feedback_outbox (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('development','test','staging','production')),
  request_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('request','reminder','thanks','staff')),
  sequence INTEGER NOT NULL CHECK (sequence > 0),
  message_id UUID NOT NULL UNIQUE,
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','processing','sent','failed','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_attempt_at TIMESTAMPTZ,
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  last_error_code TEXT CHECK (last_error_code IS NULL OR length(last_error_code) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, environment, request_id, kind, sequence),
  FOREIGN KEY (organisation_id, request_id) REFERENCES twe.feedback_requests(organisation_id, id),
  FOREIGN KEY (organisation_id, message_id) REFERENCES twe.communication_messages(organisation_id, id),
  CHECK ((delivery_status = 'processing') = (lease_token IS NOT NULL AND lease_until IS NOT NULL))
);
CREATE INDEX feedback_outbox_queue_idx
  ON twe.feedback_outbox (organisation_id, environment, available_at, created_at)
  WHERE delivery_status IN ('pending','processing');
