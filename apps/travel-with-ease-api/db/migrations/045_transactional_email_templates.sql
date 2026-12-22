-- Proposal, travel pack, questionnaire and verification emails become editable.
-- Only adds allowed names; existing templates and their history are unchanged.
-- Rollback: once none of these rows exist, restore the list from 021.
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
    'proposal-verification', 'travel-pack-verification'
  ) OR slug ~ '^enquiry-package-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$');
