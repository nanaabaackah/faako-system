-- New attachments belong to one pack. Unbound historical rows remain inaccessible
-- until an authorised migration or cleanup; never infer ownership from a filename.
ALTER TABLE twe.travel_documents ADD COLUMN plan_id UUID;
ALTER TABLE twe.travel_documents ADD COLUMN booking_kind TEXT CHECK (booking_kind IN ('flight','hotel','transfer','activity','booking'));
ALTER TABLE twe.travel_documents ADD CONSTRAINT travel_document_plan_fk FOREIGN KEY (organisation_id,plan_id) REFERENCES twe.travel_plans(organisation_id,id);
ALTER TABLE twe.travel_documents ADD CONSTRAINT travel_document_plan_kind_pair CHECK ((plan_id IS NULL)=(booking_kind IS NULL));
CREATE INDEX travel_documents_plan_idx ON twe.travel_documents(organisation_id,plan_id,created_at DESC) WHERE plan_id IS NOT NULL AND status<>'deleted';
