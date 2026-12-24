-- RB-05: give migrations ownership of the schema that REEBS request handlers
-- used to create at runtime (CREATE/ALTER on Stock reads, sign-in, password
-- reset, enquiries and vendor links). The definitions are copied from those
-- handlers unchanged.
--
-- Three runtime indexes are deliberately not recreated, because earlier
-- migrations already own an identical index: "product_barcode_org_unique"
-- (= "product_organizationId_barcode_key"), "userSession_user_idx" and
-- "userSession_active_idx" (= the Prisma userSession indexes). Where requests
-- created them they stay; dropping them needs its own reviewed migration.
--
-- Every statement is idempotent. On staging and production, where requests
-- already created these objects, nothing changes. On a new database it creates
-- them. No data is changed and nothing is dropped, except the old variant
-- dimension index, which is replaced by the wider one the handlers already use.
--
-- Rollback: none needed. The previous handler code recreates the same objects
-- with IF NOT EXISTS, so redeploying it on top of this schema is a no-op.

-- Request rate limits and the per-account login lockout.
CREATE TABLE IF NOT EXISTS "apiRateLimitWindow" (
  "scope" TEXT NOT NULL,
  "identifier" TEXT NOT NULL,
  "windowStart" TIMESTAMPTZ NOT NULL,
  "hitCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY ("scope", "identifier", "windowStart")
);
CREATE INDEX IF NOT EXISTS "apiRateLimitWindow_updatedAt_idx"
  ON "apiRateLimitWindow" ("updatedAt");

-- Password reset tokens.
CREATE TABLE IF NOT EXISTS "userPasswordResetToken" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "userId" INTEGER NOT NULL,
  "tokenHash" TEXT NOT NULL UNIQUE,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "usedAt" TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS "userPasswordResetToken_user_idx"
  ON "userPasswordResetToken" ("userId", "organizationId");
CREATE INDEX IF NOT EXISTS "userPasswordResetToken_active_idx"
  ON "userPasswordResetToken" ("organizationId", "expiresAt", "usedAt");

-- Website enquiries and customer follow-up activity.
CREATE TABLE IF NOT EXISTS "contactRequest" (
  id SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "customerId" INTEGER,
  source TEXT NOT NULL DEFAULT 'contact_form',
  status TEXT NOT NULL DEFAULT 'new',
  priority TEXT NOT NULL DEFAULT 'normal',
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  topic TEXT,
  "eventDate" TEXT,
  location TEXT,
  message TEXT NOT NULL,
  "followUpDueAt" TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "contactRequest_org_status_created_idx"
  ON "contactRequest" ("organizationId", status, "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "contactRequest_customer_created_idx"
  ON "contactRequest" ("customerId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "contactRequest_followUpDueAt_idx"
  ON "contactRequest" ("followUpDueAt");

CREATE TABLE IF NOT EXISTS "customerActivity" (
  id SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "customerId" INTEGER NOT NULL,
  "contactRequestId" INTEGER,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  "dueAt" TIMESTAMPTZ,
  "completedAt" TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "customerActivity_customer_created_idx"
  ON "customerActivity" ("customerId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "customerActivity_org_status_due_idx"
  ON "customerActivity" ("organizationId", status, "dueAt");

-- Staff stock edit requests awaiting approval. The ADD COLUMN lines match the
-- handler, so an older runtime-created table converges on the same shape.
CREATE TABLE IF NOT EXISTS "inventoryEditRequest" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "productId" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedFields" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "submittedByUserId" INTEGER,
  "submittedByName" TEXT,
  "submittedByEmail" TEXT,
  "submittedByRole" TEXT,
  "reviewedByUserId" INTEGER,
  "reviewedByName" TEXT,
  "reviewedByEmail" TEXT,
  "reviewedAt" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "organizationId" INTEGER;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "productId" INTEGER;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "status" TEXT DEFAULT 'pending';
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "requestedFields" JSONB DEFAULT '{}'::jsonb;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "submittedByUserId" INTEGER;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "submittedByName" TEXT;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "submittedByEmail" TEXT;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "submittedByRole" TEXT;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "reviewedByUserId" INTEGER;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "reviewedByName" TEXT;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "reviewedByEmail" TEXT;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMPTZ;
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE "inventoryEditRequest" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX IF NOT EXISTS "inventoryEditRequest_org_status_idx"
  ON "inventoryEditRequest" ("organizationId", "status", "createdAt");

-- Product to supplier links (outsourced items).
CREATE TABLE IF NOT EXISTS "productVendorLink" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL DEFAULT 1,
  "productId" INTEGER NOT NULL,
  "vendorId" INTEGER NOT NULL,
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS "productVendorLink_org_product_vendor_unique"
  ON "productVendorLink" ("organizationId", "productId", "vendorId");
CREATE INDEX IF NOT EXISTS "productVendorLink_org_product_idx"
  ON "productVendorLink" ("organizationId", "productId");
CREATE INDEX IF NOT EXISTS "productVendorLink_org_vendor_idx"
  ON "productVendorLink" ("organizationId", "vendorId");

-- Open maintenance lookups by product.
CREATE INDEX IF NOT EXISTS "maintenanceLog_productId_idx" ON "maintenanceLog" ("productId");

-- Named variants. The dimension key gains variantName, as the handlers
-- already require; the old key without it is replaced.
ALTER TABLE "inventoryVariant" ADD COLUMN IF NOT EXISTS "variantName" TEXT;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = current_schema()
      AND indexname = 'inventoryVariant_org_item_dimensions_key'
      AND indexdef NOT LIKE '%variantName%'
  ) THEN
    DROP INDEX IF EXISTS "inventoryVariant_org_item_dimensions_key";
  END IF;
END $$;
-- The unique index is built over existing rows. If duplicates exist, the
-- handlers' own attempts have been failing silently; keep that state and warn,
-- rather than fail the boot-time migrate deploy.
DO $$
BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS "inventoryVariant_org_item_dimensions_key"
    ON "inventoryVariant" (
      "organizationId",
      "inventoryItemId",
      COALESCE("variantName", ''),
      COALESCE("variantNumber", ''),
      COALESCE("color", ''),
      COALESCE("size", '')
    );
EXCEPTION WHEN unique_violation THEN
  RAISE WARNING 'RB-05: inventoryVariant_org_item_dimensions_key not created; duplicate variant dimensions exist.';
END $$;

