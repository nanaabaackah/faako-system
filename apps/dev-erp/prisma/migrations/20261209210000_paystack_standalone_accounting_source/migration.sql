-- Protected provider receipts; keep existing accounting entries unchanged.
ALTER TYPE "AccountingSource" ADD VALUE IF NOT EXISTS 'PAYSTACK_STANDALONE';
