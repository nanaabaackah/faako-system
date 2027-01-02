-- Additive: images uploaded for the portfolio, already re-saved without their photo details,
-- and the list of uploaded images each publication uses.
-- Rollback: DROP TABLE "PortfolioImage"; ALTER TABLE "PortfolioPublication" DROP COLUMN "images";
CREATE TABLE "PortfolioImage" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL,
  "path" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "size" INTEGER NOT NULL,
  "bytes" BYTEA NOT NULL,
  "thumbnail" BYTEA NOT NULL,
  "checksum" TEXT NOT NULL,
  "uploadedById" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PortfolioImage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PortfolioImage_organizationId_path_key" ON "PortfolioImage"("organizationId", "path");
ALTER TABLE "PortfolioPublication" ADD COLUMN "images" JSONB;
