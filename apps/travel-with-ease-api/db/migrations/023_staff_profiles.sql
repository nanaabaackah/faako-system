CREATE TABLE twe.staff_profiles (
  organisation_id UUID NOT NULL,
  user_id UUID NOT NULL,
  staff_reference TEXT NOT NULL,
  first_name TEXT,
  last_name TEXT,
  preferred_name TEXT,
  telephone TEXT,
  appearance TEXT NOT NULL DEFAULT 'system' CHECK (appearance IN ('light','dark','system')),
  photo_webp BYTEA,
  photo_updated_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, user_id),
  UNIQUE (organisation_id, staff_reference),
  FOREIGN KEY (organisation_id, user_id) REFERENCES twe.staff_users(organisation_id, id) ON DELETE CASCADE,
  CHECK (staff_reference ~ '^STAFF-[A-F0-9]{12}$'),
  CHECK (first_name IS NULL OR (length(first_name) BETWEEN 1 AND 80 AND first_name = btrim(first_name))),
  CHECK (last_name IS NULL OR (length(last_name) BETWEEN 1 AND 80 AND last_name = btrim(last_name))),
  CHECK (preferred_name IS NULL OR (length(preferred_name) BETWEEN 1 AND 120 AND preferred_name = btrim(preferred_name))),
  CHECK (telephone IS NULL OR (length(telephone) BETWEEN 5 AND 32 AND telephone = btrim(telephone))),
  CHECK (photo_webp IS NULL OR octet_length(photo_webp) <= 524288)
);

INSERT INTO twe.staff_profiles (organisation_id, user_id, staff_reference)
SELECT organisation_id, id,
  'STAFF-' || upper(substr(replace(id::text, '-', ''), 1, 12))
FROM twe.staff_users
ON CONFLICT (organisation_id, user_id) DO NOTHING;

CREATE INDEX staff_profiles_name_search
  ON twe.staff_profiles (organisation_id, lower(coalesce(preferred_name, '') || ' ' || coalesce(first_name, '') || ' ' || coalesce(last_name, '')));
