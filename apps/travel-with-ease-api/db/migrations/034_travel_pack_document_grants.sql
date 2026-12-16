-- Explicit per-recipient document authorisation, scoped to the approved revision.
-- No public object URLs, access tokens or file bytes are stored here.
CREATE TABLE twe.travel_pack_document_grants (
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  revision_id UUID NOT NULL,
  document_id UUID NOT NULL,
  recipient_email TEXT NOT NULL CHECK (length(recipient_email) BETWEEN 3 AND 254 AND recipient_email=lower(recipient_email)),
  granted_by UUID NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  PRIMARY KEY (organisation_id,plan_id,revision_id,document_id,recipient_email),
  FOREIGN KEY (organisation_id,plan_id,revision_id) REFERENCES twe.travel_plan_revisions(organisation_id,plan_id,id),
  FOREIGN KEY (organisation_id,document_id) REFERENCES twe.travel_documents(organisation_id,id),
  FOREIGN KEY (organisation_id,granted_by) REFERENCES twe.staff_users(organisation_id,id),
  CHECK (revoked_at IS NULL OR revoked_at>=granted_at)
);
CREATE INDEX travel_pack_document_recipient_idx ON twe.travel_pack_document_grants(organisation_id,plan_id,revision_id,recipient_email) WHERE revoked_at IS NULL;
