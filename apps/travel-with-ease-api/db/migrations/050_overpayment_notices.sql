-- Staff email a client about an overpayment from the CMS payments panel
-- (owner-approved, 29 December 2026). Nothing sends it automatically.
-- Additive: one new table, and one more allowed email template name. Each row
-- is both the send record and its delivery queue; the email itself is recorded
-- in communication_messages, whose status the Resend webhook already updates.
-- The amounts are kept as sent, so a retry says exactly what staff confirmed.
-- No client details are stored here; they stay on the enquiry and the message.
-- Rollback: once unused, drop the table and restore the 048 slug list.
CREATE TABLE twe.overpayment_notices (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('development', 'test', 'staging', 'production')),
  plan_id UUID NOT NULL,
  message_id UUID NOT NULL,
  currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  fee_minor BIGINT NOT NULL CHECK (fee_minor BETWEEN 0 AND 1000000000000),
  paid_minor BIGINT NOT NULL CHECK (paid_minor BETWEEN 1 AND 1000000000000),
  credit_minor BIGINT NOT NULL CHECK (credit_minor BETWEEN 1 AND 1000000000000 AND credit_minor = paid_minor - fee_minor),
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
  FOREIGN KEY (organisation_id, plan_id) REFERENCES twe.travel_plans(organisation_id, id),
  FOREIGN KEY (organisation_id, message_id) REFERENCES twe.communication_messages(organisation_id, id),
  FOREIGN KEY (organisation_id, sent_by) REFERENCES twe.staff_users(organisation_id, id)
);
CREATE INDEX overpayment_notices_plan_idx
  ON twe.overpayment_notices (organisation_id, plan_id, created_at DESC);
CREATE INDEX overpayment_notices_daily_idx
  ON twe.overpayment_notices (organisation_id, environment, created_at DESC);
CREATE INDEX overpayment_notices_pending_idx
  ON twe.overpayment_notices (delivery_status, available_at)
  WHERE delivery_status IN ('pending', 'processing');

-- Widening the allowed names, as 021, 045 and 048 did. Existing rows all
-- satisfy the wider list.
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
    'questionnaire-invitation', 'feedback-request', 'feedback-reminder', 'feedback-thanks',
    'overpayment-client'
  ) OR slug ~ '^enquiry-package-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$');
