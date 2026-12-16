-- Remember successful initial dispatch independently of resend attempts.
ALTER TABLE twe.travel_pack_shares ADD COLUMN first_sent_at TIMESTAMPTZ;
UPDATE twe.travel_pack_shares s SET first_sent_at=m.status_updated_at
FROM twe.communication_messages m WHERE m.organisation_id=s.organisation_id AND m.id=s.client_message_id AND m.provider_id IS NOT NULL;
