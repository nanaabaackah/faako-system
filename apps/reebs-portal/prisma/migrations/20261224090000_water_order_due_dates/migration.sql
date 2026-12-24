-- REEBS Water due dates (RW-08, decision D5).
-- Adds a nullable due date to Water orders. New pay-later orders get one from
-- their credit terms when they are recorded; this migration sets none, so every
-- existing order keeps no due date and is never counted as overdue until it is
-- reviewed. No existing row is changed.
--
-- Rollback (only before any code relies on the column):
--   DROP INDEX IF EXISTS "waterOrder_org_due_idx";
--   ALTER TABLE "waterOrder" DROP COLUMN IF EXISTS "dueDate";

ALTER TABLE "waterOrder" ADD COLUMN "dueDate" DATE;

CREATE INDEX "waterOrder_org_due_idx" ON "waterOrder" ("organizationId", "dueDate")
  WHERE "dueDate" IS NOT NULL AND "archivedAt" IS NULL;
