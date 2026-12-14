-- One accounting receipt per provider reference. Existing sources are unaffected.
CREATE UNIQUE INDEX "AccountingEntry_paystack_standalone_sourceRef_key"
ON "AccountingEntry" ("sourceRef")
WHERE "source" = 'PAYSTACK_STANDALONE' AND "sourceRef" IS NOT NULL;
