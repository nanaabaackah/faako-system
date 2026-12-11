ALTER TABLE "DevErpPaystackPaymentIntent"
  ADD COLUMN "lastProviderStatus" TEXT,
  ADD COLUMN "lastProviderCheckedAt" TIMESTAMP(3);
