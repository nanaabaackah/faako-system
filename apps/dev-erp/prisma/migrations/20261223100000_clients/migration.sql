-- Additive: a client record, and an optional link to it from existing records.
-- Existing rows keep a NULL client until an admin confirms the match.
-- Names on issued documents are not changed by this link.
-- Rollback: ALTER TABLE "Project" DROP COLUMN "clientId"; (and "Proposal", "Invoice", "Booking",
--           "DevErpStandalonePaymentRequest"), then DROP TABLE "Client";
CREATE TABLE "Client" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "contactName" TEXT,
  "email" TEXT,
  "phone" TEXT,
  "address" TEXT,
  "notes" TEXT,
  "archivedAt" TIMESTAMP(3),
  "createdById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Client_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "Client_organizationId_archivedAt_name_idx" ON "Client"("organizationId", "archivedAt", "name");

ALTER TABLE "Project" ADD COLUMN "clientId" INTEGER;
ALTER TABLE "Proposal" ADD COLUMN "clientId" INTEGER;
ALTER TABLE "Invoice" ADD COLUMN "clientId" INTEGER;
ALTER TABLE "Booking" ADD COLUMN "clientId" INTEGER;
ALTER TABLE "DevErpStandalonePaymentRequest" ADD COLUMN "clientId" INTEGER;

CREATE INDEX "Project_clientId_idx" ON "Project"("clientId");
CREATE INDEX "Proposal_clientId_idx" ON "Proposal"("clientId");
CREATE INDEX "Invoice_clientId_idx" ON "Invoice"("clientId");
CREATE INDEX "Booking_clientId_idx" ON "Booking"("clientId");
CREATE INDEX "DevErpStandalonePaymentRequest_clientId_idx" ON "DevErpStandalonePaymentRequest"("clientId");

ALTER TABLE "Project" ADD CONSTRAINT "Project_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Proposal" ADD CONSTRAINT "Proposal_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DevErpStandalonePaymentRequest" ADD CONSTRAINT "DevErpStandalonePaymentRequest_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
