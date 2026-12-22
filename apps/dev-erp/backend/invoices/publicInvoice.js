import { buildInvoicePaymentSummary } from "./paymentSummary.js";

// What a client sees through an invoice link. Never add staff, tenant or
// provider identifiers here: this response needs no login.
export const serializePublicInvoice = (invoice) => ({
  id: invoice.id,
  invoiceNumber: invoice.invoiceNumber,
  status: invoice.status,
  currency: invoice.currency,
  issueDate: invoice.issueDate,
  dueDate: invoice.dueDate,
  clientName: invoice.clientName,
  clientAddress: invoice.clientAddress ?? null,
  notes: invoice.notes ?? null,
  subtotal: Number(invoice.subtotal),
  taxRate: Number(invoice.taxRate),
  taxAmount: Number(invoice.taxAmount),
  discount: Number(invoice.discount),
  total: Number(invoice.total),
  ...buildInvoicePaymentSummary({
    total: Number(invoice.total),
    creditedAmount: Number(invoice.creditedAmount ?? 0),
    paidAmount: Number(invoice.paidAmount ?? 0),
  }),
  organizationName: invoice.organization?.name ?? null,
  sender: invoice.sender ?? null,
  respondedAt: invoice.respondedAt ?? null,
  viewTokenExpiresAt: invoice.viewTokenExpiresAt ?? null,
  lineItems: (invoice.lineItems ?? []).map((li) => ({
    id: li.id,
    description: li.description,
    quantity: Number(li.quantity),
    unitPrice: Number(li.unitPrice),
    amount: Number(li.amount),
    sortOrder: li.sortOrder,
  })),
});
