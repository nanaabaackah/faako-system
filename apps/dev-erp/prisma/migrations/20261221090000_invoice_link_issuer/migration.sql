-- Additive: remember who issued an invoice's client link, so a payment the
-- client starts from that link is recorded under that staff member.
-- Rollback: ALTER TABLE "Invoice" DROP COLUMN "viewTokenIssuedByUserId";
ALTER TABLE "Invoice" ADD COLUMN "viewTokenIssuedByUserId" INTEGER;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_viewTokenIssuedByUserId_fkey"
  FOREIGN KEY ("viewTokenIssuedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
