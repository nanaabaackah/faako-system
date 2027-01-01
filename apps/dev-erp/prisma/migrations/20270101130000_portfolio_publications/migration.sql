-- Additive: unchangeable snapshots published to the portfolio site or its preview.
-- Rollback: DROP TABLE "PortfolioPublication";
CREATE TABLE "PortfolioPublication" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "target" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "content" JSONB NOT NULL,
  "checksum" TEXT NOT NULL,
  "resumePdf" BYTEA,
  "resumePdfChecksum" TEXT,
  "restoredFromId" INTEGER,
  "hookStatus" TEXT NOT NULL,
  "hookError" TEXT,
  "publishedById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioPublication_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PortfolioPublication_organizationId_target_createdAt_idx" ON "PortfolioPublication"("organizationId", "target", "createdAt");
