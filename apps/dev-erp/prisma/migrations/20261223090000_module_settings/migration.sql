-- Additive: which optional modules an organisation has turned off.
-- A module with no row is on, so nothing changes until an admin uses the switch.
-- Rollback: DROP TABLE "ModuleSetting";
CREATE TABLE "ModuleSetting" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "moduleKey" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "updatedById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ModuleSetting_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ModuleSetting_organizationId_moduleKey_key" ON "ModuleSetting"("organizationId", "moduleKey");
