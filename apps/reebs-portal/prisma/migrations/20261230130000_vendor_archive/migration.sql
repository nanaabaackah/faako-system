-- REEBS v1.1.0 step 2 (SU-04): suppliers can be archived instead of deleted.
--
-- An archived supplier is hidden from pickers but stays on the products that
-- already link to it, and can be reactivated. Both columns start empty, so every
-- supplier stays active. Production on 30 Dec 2026: 11 suppliers.
--
-- Additive only; no row changes. Rollback: redeploy the previous code (it ignores
-- these columns); drop them in a reviewed migration if they are not wanted:
--   DROP INDEX IF EXISTS "vendor_organizationId_archivedAt_idx";
--   ALTER TABLE "vendor" DROP COLUMN IF EXISTS "archivedByUserId";
--   ALTER TABLE "vendor" DROP COLUMN IF EXISTS "archivedAt";

ALTER TABLE "vendor" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMPTZ;
ALTER TABLE "vendor" ADD COLUMN IF NOT EXISTS "archivedByUserId" INTEGER;

CREATE INDEX IF NOT EXISTS "vendor_organizationId_archivedAt_idx"
  ON "vendor" ("organizationId", "archivedAt");
