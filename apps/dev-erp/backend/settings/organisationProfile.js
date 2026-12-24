import { describeChanges } from "../audit/adminAudit.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (max) => (value) => {
  if (typeof value !== "string") throw new Error("must be text.");
  const trimmed = value.trim();
  if (trimmed.length > max) throw new Error(`must be ${max} characters or fewer.`);
  return trimmed;
};
const wholeNumber = (min, max) => (value) => {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw new Error(`must be a whole number from ${min} to ${max}.`);
  return number;
};

// An empty value returns the field to its built-in default.
const FIELDS = {
  businessName: { label: "Business name", parse: text(180) },
  email: { label: "Email", parse: (value) => {
    const email = text(254)(value);
    if (!EMAIL.test(email)) throw new Error("must be a valid email address.");
    return email;
  } },
  phone: { label: "Phone", parse: text(80) },
  address: { label: "Address", parse: text(500) },
  registrationNumber: { label: "Registration number", parse: text(80) },
  taxNumber: { label: "Tax number", parse: text(80) },
  paymentInstructions: { label: "Payment instructions", parse: text(1500) },
  defaultCurrency: { label: "Currency", parse: (value) => {
    if (!["CAD", "GHS"].includes(value)) throw new Error("must be CAD or GHS.");
    return value;
  } },
  defaultTaxRate: { label: "Tax rate", parse: (value) => {
    const rate = Number(value);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new Error("must be from 0 to 100.");
    return Math.round(rate * 100) / 100;
  } },
  paymentTermsDays: { label: "Payment terms", parse: wholeNumber(0, 365) },
  invoicePrefix: { label: "Invoice number prefix", parse: (value) => {
    const prefix = text(8)(value).toUpperCase();
    if (!/^[A-Z][A-Z0-9]*$/.test(prefix)) throw new Error("must start with a letter and contain only letters and numbers.");
    return prefix;
  } },
  invoiceNotes: { label: "Invoice notes", parse: text(4000) },
};
const SENDER_FIELDS = ["businessName", "email", "phone", "address", "registrationNumber", "taxNumber", "paymentInstructions"];

export const parseProfile = (body) => {
  const data = {};
  for (const [field, { label, parse }] of Object.entries(FIELDS)) {
    const value = body?.[field];
    if (value === undefined) continue;
    if (value === null || (typeof value === "string" && !value.trim())) {
      data[field] = null;
      continue;
    }
    try {
      data[field] = parse(value);
    } catch (error) {
      throw Object.assign(new Error(`${label} ${error.message}`), { status: 400 });
    }
  }
  return data;
};

export const serializeProfile = (profile) => Object.fromEntries(Object.keys(FIELDS).map((field) => {
  const value = profile?.[field] ?? null;
  return [field, field === "defaultTaxRate" && value !== null ? Number(value) : value];
}));

const toSender = (profile) => Object.fromEntries(SENDER_FIELDS.filter((field) => profile?.[field]).map((field) => [field, profile[field]]));

export const createOrganisationProfile = ({ prisma, auditAdminChange }) => {
  const read = (organizationId, tx = prisma) => tx.organisationProfile.findUnique({ where: { organizationId } });

  return {
    get: async (organizationId) => serializeProfile(await read(organizationId)),

    /** The business details an invoice was issued with, or today's for one whose details never changed. */
    senderFor: async (invoice) => invoice.senderSnapshot ?? toSender(await read(invoice.organizationId)),

    /**
     * Before the business details change, every issued invoice that has no copy
     * yet gets the current ones, so it always shows what the client was sent.
     */
    save: async (req, body) => {
      const { organizationId, userId } = req.user;
      const data = parseProfile(body);
      const { before, after, stamped } = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE`;
        const previous = await read(organizationId, tx);
        const senderChanges = SENDER_FIELDS.some((field) => data[field] !== undefined && data[field] !== (previous?.[field] ?? null));
        // JSON null is not SQL NULL, so match rows whose column was never written.
        const count = senderChanges
          ? await tx.$executeRaw`UPDATE "Invoice" SET "senderSnapshot" = ${JSON.stringify(toSender(previous))}::jsonb WHERE "organizationId" = ${organizationId} AND "senderSnapshot" IS NULL AND "status" <> 'DRAFT'`
          : 0;
        const saved = await tx.organisationProfile.upsert({
          where: { organizationId },
          update: { ...data, updatedById: userId ?? null },
          create: { ...data, organizationId, updatedById: userId ?? null },
        });
        return { before: previous, after: saved, stamped: count };
      });
      const changes = describeChanges(serializeProfile(before), serializeProfile(after), Object.keys(FIELDS));
      if (Object.keys(changes).length) {
        await auditAdminChange(req, { action: "ORGANISATION_PROFILE_UPDATED", targetType: "organisation_profile", targetId: String(organizationId), summary: "Updated business details or finance defaults.", metadata: { changes, invoicesKeptAsIssued: stamped } });
      }
      return serializeProfile(after);
    },
  };
};

export const registerOrganisationProfileRoutes = (app, { authMiddleware, requireAdmin, organisationProfile, getIntegrations, resolveOrganizationWriteScope }) => {
  app.get("/api/settings/organisation", authMiddleware, async (req, res) => {
    res.json({ profile: await organisationProfile.get(req.user.organizationId) });
  });
  app.patch("/api/settings/organisation", authMiddleware, requireAdmin, async (req, res) => {
    try {
      res.json({ profile: await organisationProfile.save(req, req.body) });
    } catch (error) {
      if (error?.status !== 400) throw error;
      res.status(400).json({ error: error.message });
    }
  });
  // What a new invoice starts with. Read by people who can invoice but not change settings.
  app.get("/api/invoice-defaults", authMiddleware, async (req, res) => {
    const scope = await resolveOrganizationWriteScope({ user: req.user, organizationId: req.query?.organizationId, ownAccessError: "You can only create invoices for your own organization." });
    if (scope.error) return res.status(scope.status).json({ error: scope.error });
    return res.json({ profile: await organisationProfile.get(scope.organizationId) });
  });
  // Connection status only. Keys never leave the server.
  app.get("/api/settings/integrations", authMiddleware, requireAdmin, async (req, res) => {
    res.json({ integrations: await getIntegrations(req.user.organizationId) });
  });
};
