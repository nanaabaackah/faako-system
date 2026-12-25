-- Paystack fees recorded as protected expenses; existing entries are unchanged.
ALTER TYPE "AccountingSource" ADD VALUE IF NOT EXISTS 'PAYSTACK_FEE';
