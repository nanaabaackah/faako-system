-- Additive: business details and defaults an admin can edit, a copy of the
-- sender's details on issued invoices, and appointment defaults.
-- An invoice with no copy was issued before the details first changed.
-- Rollback: DROP TABLE "OrganisationProfile"; ALTER TABLE "Invoice" DROP COLUMN "senderSnapshot";
--           ALTER TABLE "BookingSettings" DROP COLUMN "defaultDurationMinutes", DROP COLUMN "slotStepMinutes",
--           DROP COLUMN "minimumNoticeMinutes", DROP COLUMN "bufferMinutes";
CREATE TABLE "OrganisationProfile" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "businessName" TEXT,
  "email" TEXT,
  "phone" TEXT,
  "address" TEXT,
  "registrationNumber" TEXT,
  "taxNumber" TEXT,
  "paymentInstructions" TEXT,
  "defaultCurrency" "CurrencyCode",
  "defaultTaxRate" DECIMAL(5,2),
  "paymentTermsDays" INTEGER,
  "invoicePrefix" TEXT,
  "invoiceNotes" TEXT,
  "updatedById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrganisationProfile_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OrganisationProfile_organizationId_key" ON "OrganisationProfile"("organizationId");

ALTER TABLE "Invoice" ADD COLUMN "senderSnapshot" JSONB;

ALTER TABLE "BookingSettings" ADD COLUMN "defaultDurationMinutes" INTEGER NOT NULL DEFAULT 60;
ALTER TABLE "BookingSettings" ADD COLUMN "slotStepMinutes" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "BookingSettings" ADD COLUMN "minimumNoticeMinutes" INTEGER NOT NULL DEFAULT 5;
ALTER TABLE "BookingSettings" ADD COLUMN "bufferMinutes" INTEGER NOT NULL DEFAULT 0;
