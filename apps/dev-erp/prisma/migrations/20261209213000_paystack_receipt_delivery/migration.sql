ALTER TABLE "DevErpPaystackPaymentIntent"
  ADD COLUMN "receiptEmailStatus" TEXT NOT NULL DEFAULT 'NOT_SENT',
  ADD COLUMN "receiptEmailClaimedAt" TIMESTAMP(3),
  ADD COLUMN "receiptEmailSentAt" TIMESTAMP(3);
