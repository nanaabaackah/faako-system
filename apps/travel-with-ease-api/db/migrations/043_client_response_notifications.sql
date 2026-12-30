-- Client responses to a proposal reuse the staff review queue, with its
-- existing leases, retries and retention. Additive: the previous release only
-- writes the original three events, so it stays compatible with this schema.
ALTER TABLE twe.review_notification_outbox
  DROP CONSTRAINT review_notification_outbox_event_type_check;
ALTER TABLE twe.review_notification_outbox
  ADD CONSTRAINT review_notification_outbox_event_type_check
  CHECK (event_type IN ('review_requested','approved','returned','client_accepted','client_declined','client_changes_requested'));
