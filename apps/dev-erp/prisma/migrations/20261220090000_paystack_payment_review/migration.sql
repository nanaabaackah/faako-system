-- Additive: record why a Paystack-verified payment could not be posted.
-- Rollback: ALTER TABLE "DevErpPaystackPaymentIntent" DROP COLUMN "reviewReason", DROP COLUMN "reviewRequiredAt";
ALTER TABLE "DevErpPaystackPaymentIntent"
  ADD COLUMN "reviewReason" TEXT,
  ADD COLUMN "reviewRequiredAt" TIMESTAMP(3);
