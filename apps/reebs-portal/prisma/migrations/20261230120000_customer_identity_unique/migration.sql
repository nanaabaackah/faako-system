-- REEBS v1.1.0 step 2 (CS-05): at most one active customer per normalised email
-- and per normalised phone in each organisation.
--
-- Duplicates were only checked in code, so two simultaneous submissions (a
-- double-tapped enquiry) could create two customers. These partial unique
-- indexes make the database refuse the second one; the API turns that into the
-- existing customer or a 409.
--
-- Archived customers are left out, so archiving keeps its meaning, and so are
-- rows without a normalised value (older public booking rows).
-- Production was checked read-only on 30 Dec 2026: 36 active customers, 0
-- duplicate emails, 0 duplicate phones. If any environment has duplicates, this
-- migration stops with a message instead of failing part-way. Nothing is merged
-- or changed: a person resolves the duplicates first.
--
-- No row changes. Rollback (reviewed migration or manual):
--   DROP INDEX IF EXISTS "customer_org_normalizedEmail_active_key";
--   DROP INDEX IF EXISTS "customer_org_normalizedPhone_active_key";

DO $$
DECLARE
  duplicate_emails INTEGER;
  duplicate_phones INTEGER;
BEGIN
  SELECT COUNT(*) INTO duplicate_emails FROM (
    SELECT 1 FROM "customer"
    WHERE "deletedAt" IS NULL AND "normalizedEmail" IS NOT NULL
    GROUP BY "organizationId", "normalizedEmail"
    HAVING COUNT(*) > 1
  ) d;
  SELECT COUNT(*) INTO duplicate_phones FROM (
    SELECT 1 FROM "customer"
    WHERE "deletedAt" IS NULL AND "normalizedPhone" IS NOT NULL
    GROUP BY "organizationId", "normalizedPhone"
    HAVING COUNT(*) > 1
  ) d;
  IF duplicate_emails > 0 OR duplicate_phones > 0 THEN
    RAISE EXCEPTION 'customer_identity_unique: % duplicate email group(s) and % duplicate phone group(s) among active customers. Resolve them before this migration runs.',
      duplicate_emails, duplicate_phones;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "customer_org_normalizedEmail_active_key"
  ON "customer" ("organizationId", "normalizedEmail")
  WHERE "deletedAt" IS NULL AND "normalizedEmail" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "customer_org_normalizedPhone_active_key"
  ON "customer" ("organizationId", "normalizedPhone")
  WHERE "deletedAt" IS NULL AND "normalizedPhone" IS NOT NULL;
