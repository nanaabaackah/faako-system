-- Automatic trip completion (approved 31 Dec 2026). Once a day the
-- notification worker completes finished trips that nothing blocks, after the
-- configured number of days, and emails each active Owner a short summary.
-- Until TWE_TRIP_AUTOCOMPLETE_ENABLED=true in an environment it only counts,
-- and writes nothing here.
--
-- Additive: two new tables; the previous release never reads them.
-- Rollback: code first; the tables can stay.

-- One real run per organisation, environment and UTC day, so worker restarts
-- and a second worker never run it twice. Counting runs are not recorded.
CREATE TABLE twe.trip_autocomplete_runs (
  organisation_id UUID NOT NULL REFERENCES twe.organisations(id),
  environment TEXT NOT NULL CHECK (environment IN ('development', 'test', 'staging', 'production')),
  run_date DATE NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  completed INTEGER CHECK (completed IS NULL OR completed >= 0),
  blocked INTEGER CHECK (blocked IS NULL OR blocked >= 0),
  PRIMARY KEY (organisation_id, environment, run_date),
  CHECK ((finished_at IS NULL) = (completed IS NULL) AND (completed IS NULL) = (blocked IS NULL))
);

-- The summary email for one Owner, queued by a run and sent by the worker.
-- It names trips by reference only; no traveller details or amounts.
CREATE TABLE twe.trip_closeout_digests (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('development', 'test', 'staging', 'production')),
  run_date DATE NOT NULL,
  recipient_id UUID NOT NULL,
  completed_references TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(completed_references) <= 50),
  blocked_references TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(blocked_references) <= 50),
  completed_total INTEGER NOT NULL CHECK (completed_total >= cardinality(completed_references)),
  blocked_total INTEGER NOT NULL CHECK (blocked_total >= cardinality(blocked_references)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_attempt_at TIMESTAMPTZ,
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  provider_id TEXT,
  last_error TEXT CHECK (last_error IS NULL OR length(last_error) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  UNIQUE (organisation_id, environment, run_date, recipient_id),
  FOREIGN KEY (organisation_id, environment, run_date) REFERENCES twe.trip_autocomplete_runs(organisation_id, environment, run_date),
  FOREIGN KEY (organisation_id, recipient_id) REFERENCES twe.staff_users(organisation_id, id),
  CHECK (completed_total + blocked_total > 0),
  CHECK ((status = 'processing') = (lease_token IS NOT NULL AND lease_until IS NOT NULL))
);
CREATE INDEX trip_closeout_digests_pending_idx ON twe.trip_closeout_digests (organisation_id, environment, available_at)
  WHERE status IN ('pending', 'processing');
