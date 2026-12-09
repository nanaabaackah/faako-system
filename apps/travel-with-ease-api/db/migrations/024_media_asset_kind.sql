-- Classify referenced brand assets without rewriting content or copying R2 objects.
ALTER TABLE twe.media ADD COLUMN asset_kind TEXT NOT NULL DEFAULT 'photo'
  CHECK (asset_kind IN ('photo', 'brand'));

UPDATE twe.media AS m SET asset_kind = 'brand'
WHERE EXISTS (
  SELECT 1 FROM twe.content_revisions AS r
  CROSS JOIN LATERAL jsonb_each_text(COALESCE(r.body->'branding', '{}'::jsonb)) AS b(key, value)
  WHERE r.organisation_id = m.organisation_id
    AND b.key IN ('headerLogoId', 'scrolledLogoId', 'footerLogoId', 'faviconId', 'socialImageId')
    AND b.value = m.id::text
);
CREATE INDEX media_kind_active_idx ON twe.media (organisation_id, asset_kind, created_at DESC) WHERE archived_at IS NULL;
