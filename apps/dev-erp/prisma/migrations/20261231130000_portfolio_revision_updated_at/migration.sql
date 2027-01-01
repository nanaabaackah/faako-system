-- Additive: when a portfolio version was last updated, so autosaves within one editing
-- session update that session's version instead of adding one per save.
-- Rollback: ALTER TABLE "PortfolioRevision" DROP COLUMN "updatedAt";
ALTER TABLE "PortfolioRevision" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
