# Dev ERP invoice credit notes

Owner decision N-4 (2026-12-19): reductions to issued invoices are made in the system through credit notes.

## What a credit note is

A credit note is an immutable document that lowers what the client still owes on one invoice. It does not edit the invoice total, its line items, or the payment ledger.

- `Invoice.creditedAmount` holds the sum of the invoice's credit notes.
- The client owes `total - creditedAmount - paidAmount`.
- Payments, Paystack links and standalone receipt allocations can never exceed `total - creditedAmount`.
- Numbers are `CN-YYYYMM-OOO-NNNN`. The sequence is the highest in the month plus one, under the same organization lock as invoice numbers.

## Rules (enforced by the API)

- Only `SENT`, `ACCEPTED` and `OVERDUE` invoices can be credited.
- A credit note covers the unpaid balance only, net of manual payments still awaiting verification. To return money already received, refund the payment instead.
- No credit while a Paystack link can still be paid, or while a Paystack payment is awaiting review.
- Credit notes cannot be edited or deleted. A mistaken credit note is not reversed in v1.0. Raise a new invoice for the difference.
- When the balance reaches zero, the invoice becomes `PAID` if anything was paid, otherwise `VOID`.
- Once an invoice has credit notes, its total, currency, organization and number cannot change, and it cannot be deleted.
- An idempotency key (8–160 characters) is required. A retry with the same key and request returns the original credit note. The same key with a different request is refused.

## API

- `GET /api/invoices/:id/credit-notes`: Admin only, tenant-scoped.
- `POST /api/invoices/:id/credit-notes` with `{ amount, reason }` and an `Idempotency-Key` header: Admin only, tenant-scoped. It returns `201 { creditNote, invoice }`.
- Error codes:
  - `INVOICE_NOT_CREDITABLE`;
  - `CREDIT_EXCEEDS_BALANCE`;
  - `PAYMENT_LINK_PENDING`;
  - `PAYMENT_REVIEW_PENDING`;
  - `IDEMPOTENCY_CONFLICT`;
  - `INVALID_AMOUNT`;
  - `INVALID_REASON`;
  - `IDEMPOTENCY_KEY_REQUIRED`.
- Invoice responses add `creditedAmount` and `netTotal`. `balanceDue` and `paymentStatus` are net of credit notes.

Each credit note writes an `INVOICE_CREDIT_NOTE_ISSUED` audit event, with severity warning. It records the number, amount, currency, balance before and after, and status before and after. The free-text reason stays on the credit note and is not copied into the audit log.

## Amendments

Proposal amendment carry-forward counts each earlier invoice at `total - creditedAmount`. For a downward amendment below what earlier invoices billed (for example, 1,000 paid of 1,500 and a revision to 1,200), staff issue a credit note of 300 on the earlier invoice. The amendment can then be accepted: the earlier invoice is left with a 200 balance, and no additional invoice is generated. The staff proposal workspace shows the credit needed.

## Accounting

Accounting revenue entries remain cash-based projections of verified payments, so a credit note does not create an accounting entry. Receivable views and the finance badge use the net balance.

## Migration

`20261220120000_invoice_credit_notes` is additive. It adds the `InvoiceCreditNote` table with a positive-amount check, and `Invoice.creditedAmount` (default 0, non-negative check). Deploy it before the code. Rollback is in the migration header. It is safe only before any credit note is issued, because balances depend on it afterwards.
