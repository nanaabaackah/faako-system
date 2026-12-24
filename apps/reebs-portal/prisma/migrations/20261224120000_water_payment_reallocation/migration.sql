-- RW-02 (D3): move a Water receipt's money between order lines.
--
-- A reallocation keeps the receipt and reverses the applications it changes.
-- The shared unique key on paymentApplication ignored status, so a receipt
-- whose application to a line was reversed could never pay that line again.
-- Only applied rows need to be unique.
--
-- CORE REVIEW REQUIRED: "paymentApplication" is shared with REEBS Core. Core
-- only inserts an application together with a brand-new receipt, never reuses
-- a receipt, and has no ON CONFLICT or Prisma compound-key use of this index,
-- so Core behaviour is unchanged.
DROP INDEX "paymentApplication_payment_payable_key";
CREATE UNIQUE INDEX "paymentApplication_payment_payable_key"
  ON "paymentApplication"("organizationId", "paymentId", "payableType", "payableId")
  WHERE status = 'APPLIED';

-- Reallocations are audited corrections. A receipt can be reallocated more
-- than once, so only replace/reverse stay limited to one per receipt.
ALTER TABLE "waterPaymentCorrection" DROP CONSTRAINT "waterPaymentCorrection_correctionType_check";
ALTER TABLE "waterPaymentCorrection" ADD CONSTRAINT "waterPaymentCorrection_correctionType_check"
  CHECK ("correctionType" IN ('REPLACED', 'REVERSED', 'LEGACY_CONFIRMED', 'LEGACY_UNPAID', 'REALLOCATED'));
-- Before and after allocations: { "before": [{ saleId, amountCents }], "after": [...], "remainderCents" }.
ALTER TABLE "waterPaymentCorrection" ADD COLUMN "allocationChange" JSONB;
DROP INDEX "waterPaymentCorrection_original_key";
CREATE UNIQUE INDEX "waterPaymentCorrection_original_key" ON "waterPaymentCorrection"("organizationId", "originalPaymentId")
  WHERE "originalPaymentId" IS NOT NULL AND "correctionType" <> 'REALLOCATED';
CREATE INDEX "waterPaymentCorrection_reallocation_idx" ON "waterPaymentCorrection"("organizationId", "originalPaymentId", "createdAt")
  WHERE "correctionType" = 'REALLOCATED';

-- Rollback (only while no receipt has been reallocated; check first with
--   SELECT COUNT(*) FROM "waterPaymentCorrection" WHERE "correctionType" = 'REALLOCATED';
-- and for duplicate (organizationId, paymentId, payableType, payableId) rows):
--   DROP INDEX "waterPaymentCorrection_reallocation_idx";
--   DROP INDEX "waterPaymentCorrection_original_key";
--   CREATE UNIQUE INDEX "waterPaymentCorrection_original_key" ON "waterPaymentCorrection"("organizationId", "originalPaymentId") WHERE "originalPaymentId" IS NOT NULL;
--   ALTER TABLE "waterPaymentCorrection" DROP COLUMN "allocationChange";
--   ALTER TABLE "waterPaymentCorrection" DROP CONSTRAINT "waterPaymentCorrection_correctionType_check";
--   ALTER TABLE "waterPaymentCorrection" ADD CONSTRAINT "waterPaymentCorrection_correctionType_check"
--     CHECK ("correctionType" IN ('REPLACED', 'REVERSED', 'LEGACY_CONFIRMED', 'LEGACY_UNPAID'));
--   DROP INDEX "paymentApplication_payment_payable_key";
--   CREATE UNIQUE INDEX "paymentApplication_payment_payable_key" ON "paymentApplication"("organizationId", "paymentId", "payableType", "payableId");
