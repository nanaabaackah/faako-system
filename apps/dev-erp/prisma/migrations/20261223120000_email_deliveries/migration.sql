-- Additive: a record of each email handed to the email provider.
-- It never stores the subject or the message.
-- Rollback: DROP TABLE "EmailDelivery";
CREATE TABLE "EmailDelivery" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER,
  "kind" TEXT NOT NULL,
  "recipients" TEXT[] NOT NULL,
  "status" TEXT NOT NULL,
  "errorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailDelivery_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "EmailDelivery_organizationId_id_idx" ON "EmailDelivery"("organizationId", "id");
