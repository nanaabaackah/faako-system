-- Additive: files the portfolio links to, such as the résumé PDF. One per kind.
-- Rollback: DROP TABLE "PortfolioDocument";
CREATE TABLE "PortfolioDocument" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "bytes" BYTEA NOT NULL,
  "checksum" TEXT NOT NULL,
  "resumeChecksum" TEXT NOT NULL,
  "uploadedById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PortfolioDocument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PortfolioDocument_organizationId_kind_key" ON "PortfolioDocument"("organizationId", "kind");
