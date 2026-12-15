-- Pending corrections are separate from the immutable accepted revision history.
CREATE TABLE twe.enquiry_correction_requests (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  enquiry_id UUID NOT NULL,
  base_version INTEGER NOT NULL CHECK (base_version >= 0),
  base_fingerprint TEXT NOT NULL CHECK (base_fingerprint ~ '^[a-f0-9]{64}$'),
  changes JSONB NOT NULL CHECK (jsonb_typeof(changes) = 'object'),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  requested_by UUID NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','returned')),
  decided_by UUID,
  decided_at TIMESTAMPTZ,
  CHECK ((status = 'pending' AND decided_by IS NULL AND decided_at IS NULL)
    OR (status <> 'pending' AND decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  FOREIGN KEY (organisation_id,enquiry_id) REFERENCES twe.enquiries(organisation_id,id),
  FOREIGN KEY (organisation_id,requested_by) REFERENCES twe.staff_users(organisation_id,id),
  FOREIGN KEY (organisation_id,decided_by) REFERENCES twe.staff_users(organisation_id,id)
);
CREATE UNIQUE INDEX enquiry_one_pending_correction_idx
  ON twe.enquiry_correction_requests (organisation_id,enquiry_id) WHERE status='pending';
CREATE INDEX enquiry_correction_history_idx
  ON twe.enquiry_correction_requests (organisation_id,enquiry_id,requested_at DESC);
