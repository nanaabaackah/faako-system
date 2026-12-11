-- v1.1.0 Travel Plans foundation. Operational plan records are deliberately
-- separate from public CMS content and publication jobs.
CREATE TABLE twe.travel_plan_templates (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
  draft_revision_id UUID,
  approved_revision_id UUID,
  archived_at TIMESTAMPTZ,
  created_by UUID NOT NULL,
  updated_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES twe.staff_users(organisation_id, id),
  FOREIGN KEY (organisation_id, updated_by) REFERENCES twe.staff_users(organisation_id, id)
);

CREATE TABLE twe.travel_plan_template_revisions (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  template_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  body JSONB NOT NULL CHECK (jsonb_typeof(body) = 'object'),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, template_id, version),
  UNIQUE (organisation_id, template_id, id),
  FOREIGN KEY (organisation_id, template_id) REFERENCES twe.travel_plan_templates(organisation_id, id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES twe.staff_users(organisation_id, id)
);

ALTER TABLE twe.travel_plan_templates ADD CONSTRAINT travel_plan_template_draft_revision_fk
  FOREIGN KEY (organisation_id, id, draft_revision_id) REFERENCES twe.travel_plan_template_revisions(organisation_id, template_id, id);
ALTER TABLE twe.travel_plan_templates ADD CONSTRAINT travel_plan_template_approved_revision_fk
  FOREIGN KEY (organisation_id, id, approved_revision_id) REFERENCES twe.travel_plan_template_revisions(organisation_id, template_id, id);

CREATE TABLE twe.travel_plans (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  reference TEXT NOT NULL CHECK (reference ~ '^TP-[A-F0-9]{12}$'),
  stage TEXT NOT NULL DEFAULT 'proposal' CHECK (stage IN ('proposal', 'pack')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'ready_for_review', 'approved', 'sent', 'viewed', 'accepted', 'declined', 'expired', 'delivered', 'archived')),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('scratch', 'enquiry', 'template')),
  source_enquiry_id UUID,
  source_template_id UUID,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  destination TEXT NOT NULL CHECK (length(destination) BETWEEN 1 AND 160),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL CHECK (end_date >= start_date),
  currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
  draft_revision_id UUID,
  approved_revision_id UUID,
  proposal_snapshot_revision_id UUID,
  created_by UUID NOT NULL,
  updated_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived_at TIMESTAMPTZ,
  UNIQUE (organisation_id, id),
  UNIQUE (organisation_id, reference),
  CHECK ((source_kind = 'scratch' AND source_enquiry_id IS NULL AND source_template_id IS NULL)
    OR (source_kind = 'enquiry' AND source_enquiry_id IS NOT NULL AND source_template_id IS NULL)
    OR (source_kind = 'template' AND source_enquiry_id IS NULL AND source_template_id IS NOT NULL)),
  CHECK ((stage = 'proposal' AND status IN ('draft', 'ready_for_review', 'approved', 'sent', 'viewed', 'accepted', 'declined', 'expired', 'archived'))
    OR (stage = 'pack' AND status IN ('draft', 'ready_for_review', 'approved', 'delivered', 'archived'))),
  FOREIGN KEY (organisation_id, source_enquiry_id) REFERENCES twe.enquiries(organisation_id, id),
  FOREIGN KEY (organisation_id, source_template_id) REFERENCES twe.travel_plan_templates(organisation_id, id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES twe.staff_users(organisation_id, id),
  FOREIGN KEY (organisation_id, updated_by) REFERENCES twe.staff_users(organisation_id, id)
);

CREATE TABLE twe.travel_plan_revisions (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  stage TEXT NOT NULL CHECK (stage IN ('proposal', 'pack')),
  body JSONB NOT NULL CHECK (jsonb_typeof(body) = 'object'),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, plan_id, version),
  UNIQUE (organisation_id, plan_id, id),
  FOREIGN KEY (organisation_id, plan_id) REFERENCES twe.travel_plans(organisation_id, id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES twe.staff_users(organisation_id, id)
);

ALTER TABLE twe.travel_plans ADD CONSTRAINT travel_plan_draft_revision_fk
  FOREIGN KEY (organisation_id, id, draft_revision_id) REFERENCES twe.travel_plan_revisions(organisation_id, plan_id, id);
ALTER TABLE twe.travel_plans ADD CONSTRAINT travel_plan_approved_revision_fk
  FOREIGN KEY (organisation_id, id, approved_revision_id) REFERENCES twe.travel_plan_revisions(organisation_id, plan_id, id);
ALTER TABLE twe.travel_plans ADD CONSTRAINT travel_plan_proposal_snapshot_revision_fk
  FOREIGN KEY (organisation_id, id, proposal_snapshot_revision_id) REFERENCES twe.travel_plan_revisions(organisation_id, plan_id, id);

CREATE TABLE twe.travel_plan_transitions (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  from_stage TEXT NOT NULL CHECK (from_stage IN ('proposal', 'pack')),
  to_stage TEXT NOT NULL CHECK (to_stage IN ('proposal', 'pack')),
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  revision_id UUID NOT NULL,
  actor_id UUID NOT NULL,
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (organisation_id, plan_id, revision_id) REFERENCES twe.travel_plan_revisions(organisation_id, plan_id, id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES twe.staff_users(organisation_id, id)
);

-- Document objects use a private R2 namespace configured separately from
-- website media. Upload and malware-verification workflows arrive in a later
-- slice; this table establishes the ownership and classification boundary.
CREATE TABLE twe.travel_documents (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  object_key TEXT NOT NULL UNIQUE CHECK (object_key ~ '^travel-documents/[a-f0-9-]+/[a-f0-9-]+$'),
  file_name TEXT NOT NULL CHECK (length(file_name) BETWEEN 1 AND 240),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 26214400),
  classification TEXT NOT NULL CHECK (classification IN ('standard', 'sensitive')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'available', 'quarantined', 'deleted')),
  checksum_sha256 TEXT NOT NULL CHECK (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (organisation_id, id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES twe.staff_users(organisation_id, id),
  CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);

CREATE TABLE twe.travel_resources (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  kind TEXT NOT NULL CHECK (kind IN ('destination_guide', 'supplier', 'checklist')),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  body JSONB NOT NULL CHECK (jsonb_typeof(body) = 'object'),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  archived_at TIMESTAMPTZ,
  created_by UUID NOT NULL,
  updated_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, id),
  FOREIGN KEY (organisation_id, created_by) REFERENCES twe.staff_users(organisation_id, id),
  FOREIGN KEY (organisation_id, updated_by) REFERENCES twe.staff_users(organisation_id, id)
);

CREATE INDEX travel_plans_workspace_idx ON twe.travel_plans (organisation_id, stage, status, updated_at DESC) WHERE archived_at IS NULL;
CREATE INDEX travel_plans_source_enquiry_idx ON twe.travel_plans (organisation_id, source_enquiry_id) WHERE source_enquiry_id IS NOT NULL;
CREATE INDEX travel_plan_revisions_history_idx ON twe.travel_plan_revisions (organisation_id, plan_id, version DESC);
CREATE INDEX travel_plan_transitions_history_idx ON twe.travel_plan_transitions (organisation_id, plan_id, created_at DESC);
CREATE INDEX travel_documents_workspace_idx ON twe.travel_documents (organisation_id, status, created_at DESC);
CREATE INDEX travel_plan_templates_workspace_idx ON twe.travel_plan_templates (organisation_id, updated_at DESC) WHERE archived_at IS NULL;
CREATE INDEX travel_resources_workspace_idx ON twe.travel_resources (organisation_id, kind, updated_at DESC) WHERE archived_at IS NULL;

CREATE TRIGGER immutable_travel_plan_revisions BEFORE UPDATE OR DELETE ON twe.travel_plan_revisions
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();
CREATE TRIGGER immutable_travel_plan_template_revisions BEFORE UPDATE OR DELETE ON twe.travel_plan_template_revisions
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();
CREATE TRIGGER immutable_travel_plan_transitions BEFORE UPDATE OR DELETE ON twe.travel_plan_transitions
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();
