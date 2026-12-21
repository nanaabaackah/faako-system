// The rows behind Accounting. Every financial total is computed from these, so
// the Dashboard, Accounting, weekly report and public stats cannot disagree.
import { buildDatedInvoicePayments, invoiceAccountingKey } from "./invoicePaymentReporting.js";
import { roundCommercialAmount as roundCurrencyAmount } from "../commercial/pricing.js";
import { buildInvoicePaymentSummary } from "../invoices/paymentSummary.js";
import { OPEN_INVOICE_STATUSES, isInvoiceOverdue } from "../../shared/invoiceOverdue.js";

const resolveAccountingAmount = (value) =>
  typeof value?.toNumber === "function" ? value.toNumber() : Number(value ?? 0);

const toIsoOrNull = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const isWithinAccountingOpenWindow = (date, { start }) => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  return date >= start;
};

const buildInvoiceAccountingEntries = (invoices = [], { start, end, now }) => {
  return invoices.flatMap((invoice) => {
    const total = roundCurrencyAmount(resolveAccountingAmount(invoice.total));
    const paidAmount = roundCurrencyAmount(resolveAccountingAmount(invoice.paidAmount));
    const creditedAmount = roundCurrencyAmount(resolveAccountingAmount(invoice.creditedAmount ?? 0));
    const paymentSummary = buildInvoicePaymentSummary({ total, paidAmount, creditedAmount });
    const dueDate = invoice.dueDate || invoice.issueDate || invoice.createdAt;
    const detailParts = [
      invoice.clientName ? `Client: ${invoice.clientName}` : null,
      `Invoice status: ${invoice.status}`,
      `Payment status: ${paymentSummary.paymentStatus}`,
    ].filter(Boolean);
    const baseEntry = {
      organization: invoice.organization
        ? {
            id: invoice.organization.id,
            name: invoice.organization.name,
            slug: invoice.organization.slug,
          }
        : null,
      type: "REVENUE",
      currency: invoice.currency,
      recurringInterval: null,
      invoiceNumber: invoice.invoiceNumber,
      archivedAt: null,
      createdAt: toIsoOrNull(invoice.createdAt),
      updatedAt: toIsoOrNull(invoice.updatedAt),
    };

    const rows = [];
    for (const payment of buildDatedInvoicePayments(invoice, { start, end })) {
      rows.push({
        ...baseEntry,
        id: payment.id,
        source: "INVOICE_PAYMENT",
        sourceRef: payment.sourceRef,
        status: "PAID",
        amount: payment.amount,
        serviceName: payment.label,
        detail: payment.detail || detailParts.join(" • "),
        paidAt: toIsoOrNull(payment.date),
        dueAt: null,
        isOpeningBalance: payment.isOpeningBalance || false,
      });
    }

    if (
      !invoice.archivedAt && OPEN_INVOICE_STATUSES.includes(invoice.status) &&
      paymentSummary.balanceDue > 0 &&
      isWithinAccountingOpenWindow(dueDate, { start })
    ) {
      const isOverdue = isInvoiceOverdue({ status: invoice.status, dueDate: invoice.dueDate, balanceDue: paymentSummary.balanceDue }, now);
      rows.push({
        ...baseEntry,
        id: `invoice-receivable-${invoice.id}`,
        source: "INVOICE_RECEIVABLE",
        sourceRef: `invoice:${invoice.id}:receivable`,
        status: isOverdue ? "OVERDUE" : "PENDING",
        amount: paymentSummary.balanceDue,
        serviceName: `Invoice ${invoice.invoiceNumber} receivable`,
        detail: detailParts.join(" • "),
        paidAt: null,
        dueAt: toIsoOrNull(dueDate),
      });
    }

    return rows;
  });
};

const resolveAccountingEntryDate = (entry) => {
  const isPaid = entry.status === "PAID";
  const candidate = isPaid ? entry.paidAt || entry.createdAt : entry.dueAt || entry.createdAt;
  return candidate instanceof Date ? candidate : new Date(candidate);
};

export const serializeAccountingEntry = (entry) => ({
  id: entry.id,
  source: entry.source,
  sourceRef: entry.sourceRef,
  type: entry.type,
  status: entry.status,
  currency: entry.currency,
  amount: typeof entry.amount?.toNumber === "function" ? entry.amount.toNumber() : Number(entry.amount),
  serviceName: entry.serviceName,
  detail: entry.detail,
  recurringInterval: entry.recurringInterval ?? null,
  autopayEnabled: entry.autopayEnabled ?? false,
  recurrenceParentId: entry.recurrenceParentId ?? null,
  recurrenceAnchorAt: entry.recurrenceAnchorAt?.toISOString() ?? null,
  recurrencePeriodAt: entry.recurrencePeriodAt?.toISOString() ?? null,
  invoiceNumber: entry.invoiceNumber ?? null,
  archivedAt: entry.archivedAt ? entry.archivedAt.toISOString() : null,
  organization: entry.organization
    ? { id: entry.organization.id, name: entry.organization.name, slug: entry.organization.slug }
    : null,
  paidAt: entry.paidAt ? entry.paidAt.toISOString() : null,
  dueAt: entry.dueAt ? entry.dueAt.toISOString() : null,
  createdAt: entry.createdAt ? entry.createdAt.toISOString() : null,
  updatedAt: entry.updatedAt ? entry.updatedAt.toISOString() : null,
});

const organizationSelect = { select: { id: true, name: true, slug: true } };

export const createAccountingRowLoader = ({ prisma, fetchSubscriptionEntries, subscriptionOrgSlug }) =>
  async ({ organizationFilter, includeAllOrganizations, organizationId, start, end, includeArchived = false, now = new Date() }) => {
    const [rawEntries, invoices, subscriptions] = await Promise.all([
      prisma.accountingEntry.findMany({
        where: { ...organizationFilter, ...(includeArchived ? {} : { archivedAt: null }) },
        include: { organization: organizationSelect },
        orderBy: { createdAt: "desc" },
      }),
      prisma.invoice.findMany({
        where: { ...organizationFilter, OR: [{ archivedAt: null }, { paymentLedgerActivatedAt: { not: null } }] },
        include: {
          organization: organizationSelect,
          paymentLedgerEntries: {
            where: { status: "POSTED", effectiveAt: { gte: start, lte: end } },
            select: { id: true, signedAmount: true, effectiveAt: true, entryType: true, status: true },
          },
        },
        orderBy: [{ paidAt: "desc" }, { dueDate: "asc" }, { issueDate: "desc" }],
      }),
      fetchSubscriptionEntries({ start, end }),
    ]);

    // Revenue typed in for an invoice is replaced by that invoice's own payments.
    const invoiceKeys = new Set(invoices.map(invoiceAccountingKey));
    const manualEntries = rawEntries
      .filter((entry) => {
        if (entry.type === "REVENUE" && entry.invoiceNumber && invoiceKeys.has(invoiceAccountingKey(entry))) return false;
        const date = resolveAccountingEntryDate(entry);
        if (!date || Number.isNaN(date.getTime())) return false;
        return entry.status === "PAID" ? date >= start && date <= end : date >= start;
      })
      .map(serializeAccountingEntry);
    const invoiceEntries = buildInvoiceAccountingEntries(invoices, { start, end, now });

    let subscriptionEntries = [];
    if (subscriptions.entries.length) {
      const organization = await prisma.organization.findUnique({ where: { slug: subscriptionOrgSlug }, ...organizationSelect });
      if (includeAllOrganizations || (organization && organization.id === organizationId)) {
        subscriptionEntries = subscriptions.entries.map((entry) => ({ ...entry, organization: organization ?? null }));
      }
    }

    const sortDate = (entry) => new Date((entry.status === "PAID" ? entry.paidAt : entry.dueAt) || entry.createdAt);
    return {
      entries: [...manualEntries, ...invoiceEntries, ...subscriptionEntries].sort((a, b) => sortDate(b) - sortDate(a)),
      faakoStatus: subscriptions.status,
      sourceCounts: { manual: manualEntries.length, invoice: invoiceEntries.length, faako: subscriptionEntries.length },
    };
  };
