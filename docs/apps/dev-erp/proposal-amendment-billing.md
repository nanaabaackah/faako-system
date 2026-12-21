# Accepted proposal amendment billing

A new version of an accepted structured proposal replaces its one-time quotation, not its historical invoice and payment records. The original acceptance snapshot is retained; the amendment must be accepted independently.

For earlier accepted versions of the same proposal, organization, currency and customer, use the existing invoice paid-amount projection (which incorporates the immutable verified-payment ledger and legacy opening balance). Exclude recurring invoices from one-time calculations. Retain prior active invoices, including drafts, without creating replacement payment transactions.

- Outstanding balance = max(revised one-time total − previous paid, 0).
- Additional invoice amount = max(revised one-time total − previous active billed, 0).
- Existing unpaid invoice balance remains on the original invoices and is part of the outstanding balance.
- Reduce the new schedule in billing order (deposit, milestones, balance) by prior billed amounts. On acceptance, save the net schedule and prior amounts in the new acceptance snapshot and cancel unfinished older one-time schedule entries in the same serializable transaction.
- Fully paid amounts beyond the revised total are displayed as credit requiring reconciliation. No automatic refund, credit posting, cash transfer, or ledger alteration occurs.
- A downward amendment below active billed amounts is resolved by issuing a credit note on the earlier invoice's unpaid balance (see `invoice-credit-notes.md`); carry-forward counts invoices net of credit notes. Until then, do not accept amendments below active billed amounts when prior invoices still have unpaid amounts, with mismatched customer/currency, when paid inactive invoices or unallocated invoices require review, or with unfinished prior recurring schedules. Staff must reconcile first.
- If earlier billed amounts change after acceptance, stop additional one-time invoice generation pending reconciliation.
- Older accepted links and historical acceptance snapshots remain intact. This change does not retroactively rewrite historical invoices or previously accepted amendments.

## Preview acceptance checklist

Use an isolated preview organization and mock payments, never the live ledger:
1. Accept a GHS 5,000 one-time proposal; generate a GHS 2,500 deposit invoice and record a GHS 2,000 verified payment.
2. Create an amendment draft for GHS 6,500. Confirm prior paid GHS 2,000, existing invoice balance GHS 500, total outstanding GHS 4,500, additional invoice amount GHS 4,000. Verify the customer-facing revised quote.
3. Accept the new version. Confirm original acceptance and invoice/payment references are unchanged, old unfinished schedule entries are cancelled, and new draft invoices sum to GHS 4,000.
4. Retry acceptance and invoice generation; confirm no duplicate new invoices or ledger entries.
5. Test a downward revision with unpaid prior invoices, a fully paid over-credit case, currency and customer changes, and active recurring schedules.
6. Verify mobile summary and client configuration, email delivery, and the full app CI checks before deployment.
