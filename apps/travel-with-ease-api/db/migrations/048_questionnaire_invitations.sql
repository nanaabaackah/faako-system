-- Staff send and resend the private questionnaire from the CMS (28 December 2026).
-- Additive: one new table, and more allowed email template names. Each row is
-- both the send record and its delivery queue; the email itself is recorded in
-- communication_messages, whose status the Resend webhook already updates.
-- No link token is stored: the worker re-signs it from the enquiry and expiry.
-- Rollback: once unused, drop the table and restore the 045 slug list.
CREATE TABLE twe.questionnaire_invitations (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('development', 'test', 'staging', 'production')),
  enquiry_id UUID NOT NULL,
  message_id UUID NOT NULL,
  questionnaire_version TEXT NOT NULL CHECK (questionnaire_version ~ '^(cms\.[1-9][0-9]{0,9}|[0-9]{4}-[0-9]{2}-[0-9]{2}\.[0-9]{1,4})$'),
  link_expires_at TIMESTAMPTZ NOT NULL,
  sent_by UUID NOT NULL,
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 1 AND 120),
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending', 'processing', 'sent', 'failed', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  first_attempt_at TIMESTAMPTZ,
  last_error_code TEXT CHECK (last_error_code IS NULL OR length(last_error_code) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, id),
  UNIQUE (organisation_id, message_id),
  FOREIGN KEY (organisation_id, enquiry_id) REFERENCES twe.enquiries(organisation_id, id),
  FOREIGN KEY (organisation_id, message_id) REFERENCES twe.communication_messages(organisation_id, id),
  FOREIGN KEY (organisation_id, sent_by) REFERENCES twe.staff_users(organisation_id, id)
);
CREATE INDEX questionnaire_invitations_enquiry_idx
  ON twe.questionnaire_invitations (organisation_id, enquiry_id, created_at DESC);
CREATE INDEX questionnaire_invitations_daily_idx
  ON twe.questionnaire_invitations (organisation_id, environment, created_at DESC);
CREATE INDEX questionnaire_invitations_pending_idx
  ON twe.questionnaire_invitations (delivery_status, available_at)
  WHERE delivery_status IN ('pending', 'processing');

-- Widening the allowed names, as 021 and 045 did (owner-approved, 28 December
-- 2026). Existing rows all satisfy the wider list. The feedback emails were
-- editable but missing, so their saved wording would have been refused.
ALTER TABLE twe.email_templates
  DROP CONSTRAINT email_templates_slug_check;
ALTER TABLE twe.email_templates
  ADD CONSTRAINT email_templates_slug_check
  CHECK (slug IN (
    'enquiry-acknowledgement', 'staff-invitation',
    'enquiry-service-readiness', 'enquiry-service-full-planning',
    'enquiry-service-premium', 'enquiry-service-group',
    'enquiry-package', 'enquiry-gift', 'enquiry-group', 'enquiry-celebration',
    'questionnaire-acknowledgement', 'proposal-client', 'travel-pack-client',
    'proposal-verification', 'travel-pack-verification',
    'questionnaire-invitation', 'feedback-request', 'feedback-reminder', 'feedback-thanks'
  ) OR slug ~ '^enquiry-package-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$');
