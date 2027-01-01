-- Additive: the portfolio draft being edited, and every saved version of it.
-- Rollback: DROP TABLE "PortfolioRevision"; DROP TABLE "PortfolioContent";
CREATE TABLE "PortfolioContent" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "draft" JSONB NOT NULL,
  "revision" INTEGER NOT NULL,
  "checksum" TEXT NOT NULL,
  "updatedById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PortfolioContent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PortfolioContent_organizationId_key" ON "PortfolioContent"("organizationId");

CREATE TABLE "PortfolioRevision" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "revision" INTEGER NOT NULL,
  "content" JSONB NOT NULL,
  "checksum" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "createdById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioRevision_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PortfolioRevision_organizationId_revision_key" ON "PortfolioRevision"("organizationId", "revision");
