-- Additive: credit notes reduce an invoice's collectible balance without
-- editing its total or its payment ledger.
-- Rollback (only before any credit note is issued; afterwards balances depend on it):
--   DROP TABLE "InvoiceCreditNote";
--   ALTER TABLE "Invoice" DROP COLUMN "creditedAmount";
ALTER TABLE "Invoice" ADD COLUMN "creditedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

CREATE TABLE "InvoiceCreditNote" (
    "id" SERIAL NOT NULL,
    "organizationId" INTEGER NOT NULL,
    "invoiceId" INTEGER NOT NULL,
    "creditNoteNumber" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "CurrencyCode" NOT NULL,
    "reason" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuedByUserId" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestFingerprint" TEXT NOT NULL,

    CONSTRAINT "InvoiceCreditNote_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InvoiceCreditNote_amount_positive" CHECK ("amount" > 0)
);

CREATE UNIQUE INDEX "InvoiceCreditNote_organizationId_creditNoteNumber_key" ON "InvoiceCreditNote"("organizationId", "creditNoteNumber");
CREATE UNIQUE INDEX "InvoiceCreditNote_organizationId_idempotencyKey_key" ON "InvoiceCreditNote"("organizationId", "idempotencyKey");
CREATE INDEX "InvoiceCreditNote_invoiceId_issuedAt_idx" ON "InvoiceCreditNote"("invoiceId", "issuedAt");

ALTER TABLE "InvoiceCreditNote" ADD CONSTRAINT "InvoiceCreditNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InvoiceCreditNote" ADD CONSTRAINT "InvoiceCreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InvoiceCreditNote" ADD CONSTRAINT "InvoiceCreditNote_issuedByUserId_fkey" FOREIGN KEY ("issuedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_creditedAmount_nonnegative" CHECK ("creditedAmount" >= 0);
