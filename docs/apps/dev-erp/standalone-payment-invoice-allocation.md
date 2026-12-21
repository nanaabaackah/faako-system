# Standalone payment invoice allocation

Staff can generate a paid invoice from a confirmed standalone Paystack receipt or allocate that receipt against an existing active invoice for the same organization, customer email, currency, and sufficient balance. Pending, refunded, disputed, ambiguous, or already allocated payments cannot be assigned again. An existing invoice with unreconciled legacy paid amounts must be reconciled first.

- Original payment intent and accounting receipt remain unchanged except for the receipt's invoice number association; no new cash receipt or provider charge is created.
- Under the same serializable transaction/request lock used for settlement and refunds, the server creates the invoice if needed, links the existing accounting entry, and posts one verified invoice ledger allocation using the unique Paystack reference.
- Repeated allocation returns the same invoice; another invoice cannot claim the reference. For generated invoices the original service description and customer details are preserved, with the verified amount as the total and no invented tax split.
- The accounting projection subtracts already recognized standalone receipts. Dated invoice reporting replaces allocated receipt rows with their corresponding ledger movements to count each payment or refund once.
- A confirmed full provider refund records the original standalone refund and reverses the invoice allocation atomically. Do not manually reverse managed Paystack allocations.
- Invoice organization and number cannot change once the payment ledger is active. No migration or live payment request is needed.

## Preview checks

1. Confirm a standalone test payment, generate its invoice, verify the original receipt remains one row, invoice is paid, and payment history shows its reference.
2. Retry the same action; verify one invoice and one ledger allocation. Open the invoice directly from Payments.
3. Attach a second test receipt to a matching outstanding invoice. Check the correct net balance and reject a different customer, organization, currency or insufficient balance.
4. Confirm one original refund and one corresponding reversal in invoice history, with no duplicate net revenue.
5. Verify mobile action layout, invoice PDF, and existing payment acceptance flows.
