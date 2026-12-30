ALTER TABLE twe.notification_outbox
  ADD COLUMN event_type TEXT NOT NULL DEFAULT 'enquiry_received'
  CHECK (event_type IN ('enquiry_received', 'questionnaire_submitted'));

ALTER TABLE twe.notification_outbox
  DROP CONSTRAINT notification_outbox_organisation_id_enquiry_id_key;

ALTER TABLE twe.notification_outbox
  ADD CONSTRAINT notification_outbox_enquiry_event_unique
  UNIQUE (organisation_id, enquiry_id, event_type);

