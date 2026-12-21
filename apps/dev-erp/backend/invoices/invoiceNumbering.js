// One invoice-number allocator for every create path: INV-YYYYMM-OOO-NNNN,
// where NNNN is the highest existing sequence for that organization and month
// plus one. It runs under the organization row lock, so concurrent creates in
// one organization are serialized and a deleted invoice never causes reuse
// of an existing number (unlike count + 1).

const SEQUENCE = /^\d+$/;
const MAX_ATTEMPTS = 5;

export const invoiceNumberPrefix = (organizationId, date = new Date(), prefix = "INV") => {
  const stamp = `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  return `${prefix || "INV"}-${stamp}-${String(organizationId).padStart(3, "0")}`;
};

export const lockOrganizationForNumbering = (tx, organizationId) =>
  tx.$queryRawUnsafe('SELECT "id" FROM "Organization" WHERE "id" = $1 FOR UPDATE', organizationId);

/** Call inside a transaction. Locks the organization row, then allocates. */
export const allocateInvoiceNumber = async (tx, organizationId, date = new Date()) => {
  await lockOrganizationForNumbering(tx, organizationId);
  // A new prefix starts its own sequence. Existing numbers never change.
  const settings = await tx.organisationProfile.findUnique({ where: { organizationId }, select: { invoicePrefix: true } });
  const prefix = invoiceNumberPrefix(organizationId, date, settings?.invoicePrefix);
  const rows = await tx.invoice.findMany({
    where: { organizationId, invoiceNumber: { startsWith: `${prefix}-` } },
    select: { invoiceNumber: true },
  });
  const highest = rows.reduce((max, { invoiceNumber }) => {
    const suffix = invoiceNumber.slice(prefix.length + 1);
    return SEQUENCE.test(suffix) ? Math.max(max, Number(suffix)) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
};

export const isInvoiceNumberConflict = (error) => {
  if (error?.code !== "P2002") return false;
  const target = error.meta?.target ?? error.meta?.driverAdapterError?.cause?.constraint?.fields;
  const text = Array.isArray(target) ? target.join(",") : String(target ?? error.message ?? "");
  return /invoiceNumber/i.test(text);
};

export class InvoiceNumberConflictError extends Error {
  constructor(message = "Invoice number already exists for this organization.") {
    super(message);
    this.status = 409;
    this.code = "INVOICE_NUMBER_EXISTS";
  }
}

/**
 * Run `work(tx, invoiceNumber)` in a transaction with an allocated number, or
 * with `requested` when staff chose one. A requested number that already
 * exists is a 409; an allocated number that collides with a manually chosen
 * one is retried with the next sequence.
 */
export const withInvoiceNumber = async (prisma, { organizationId, date = new Date(), requested = null }, work) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const invoiceNumber = requested || await allocateInvoiceNumber(tx, organizationId, date);
        return work(tx, invoiceNumber);
      });
    } catch (error) {
      if (!isInvoiceNumberConflict(error)) throw error;
      if (requested) throw new InvoiceNumberConflictError();
      if (attempt >= MAX_ATTEMPTS) throw new InvoiceNumberConflictError("Unable to allocate an invoice number. Try again.");
    }
  }
};
