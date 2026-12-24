import { hasModuleAccess } from "@faako/security";
import { buildInvoicePaymentSummary } from "../invoices/paymentSummary.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { OPEN_INVOICE_STATUSES } from "../../shared/invoiceOverdue.js";
import { sameClientName, suggestClientMatches } from "./clientMatching.js";

const MAX_ID = 2_147_483_647;
const MAX_LINKS = 500;
const FIELDS = { name: 180, contactName: 180, email: 254, phone: 80, address: 500, notes: 4000 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const positiveId = (value) => (Number.isInteger(Number(value)) && Number(value) > 0 && Number(value) <= MAX_ID ? Number(value) : null);
const money = (value) => Number(value ?? 0);
const fail = (status, message) => Object.assign(new Error(message), { status });

/**
 * The records that can belong to a client. Each stays under its own module's
 * permission, and `record` is what the matching screen needs to describe it.
 */
const LINKS = {
  project: {
    model: "project", module: "projects", notArchived: { archivedAt: null },
    select: { id: true, title: true, clientName: true, stage: true, dueDate: true, createdAt: true },
    record: (row) => ({ name: row.clientName, email: null, label: row.title }),
    view: (row) => ({ title: row.title, status: row.stage, date: row.dueDate }),
  },
  proposal: {
    model: "proposal", module: "proposals", notArchived: { archivedAt: null },
    select: { id: true, title: true, clientName: true, status: true, createdAt: true, versions: { select: { customerEmail: true }, orderBy: { versionNumber: "desc" }, take: 1 } },
    record: (row) => ({ name: row.clientName, email: row.versions?.[0]?.customerEmail ?? null, label: row.title }),
    view: (row) => ({ title: row.title, status: row.status, date: row.createdAt }),
  },
  invoice: {
    model: "invoice", module: "invoicing", notArchived: { archivedAt: null },
    select: { id: true, invoiceNumber: true, clientName: true, clientEmail: true, status: true, currency: true, total: true, paidAmount: true, creditedAmount: true, issueDate: true, createdAt: true },
    record: (row) => ({ name: row.clientName, email: row.clientEmail, label: row.invoiceNumber }),
    view: (row) => {
      const { netTotal, paidAmount, balanceDue } = invoiceSummary(row);
      return { title: row.invoiceNumber, status: row.status, date: row.issueDate, currency: row.currency, total: netTotal, paidAmount, balanceDue: OPEN_INVOICE_STATUSES.includes(row.status) ? balanceDue : 0 };
    },
  },
  payment: {
    model: "devErpStandalonePaymentRequest", module: "accounting", notArchived: { status: { not: "CANCELLED" } },
    select: { id: true, description: true, customerName: true, customerEmail: true, status: true, currency: true, requestedPesewas: true, receivedPesewas: true, createdAt: true },
    record: (row) => ({ name: row.customerName, email: row.customerEmail, label: row.description }),
    view: (row) => ({ title: row.description, status: row.status, date: row.createdAt, currency: row.currency, total: Number(row.requestedPesewas) / 100, paidAmount: Number(row.receivedPesewas) / 100 }),
  },
  appointment: {
    model: "booking", module: "bookings", notArchived: { status: { not: "CANCELED" } },
    select: { id: true, title: true, attendeeName: true, attendeeEmail: true, status: true, startAt: true, createdAt: true },
    record: (row) => ({ name: row.attendeeName, email: row.attendeeEmail, label: row.title }),
    view: (row) => ({ title: row.title, status: row.status, date: row.startAt }),
  },
};

const invoiceSummary = (row) => buildInvoicePaymentSummary({ total: money(row.total), paidAmount: money(row.paidAmount), creditedAmount: money(row.creditedAmount) });

/** What a client was invoiced, paid and still owes, per currency. Drafts, quotations and void invoices are not owed. */
export const buildClientBalances = (invoices) => {
  const balances = {};
  for (const invoice of invoices) {
    if (!OPEN_INVOICE_STATUSES.includes(invoice.status)) continue;
    const { netTotal, paidAmount, balanceDue } = invoiceSummary(invoice);
    const cents = (balances[invoice.currency] ??= { invoiced: 0, paid: 0, outstanding: 0 });
    cents.invoiced += Math.round(netTotal * 100);
    cents.paid += Math.round(paidAmount * 100);
    cents.outstanding += Math.round(balanceDue * 100);
  }
  return Object.entries(balances).map(([currency, cents]) => ({
    currency, invoiced: cents.invoiced / 100, paid: cents.paid / 100, outstanding: cents.outstanding / 100,
  }));
};

/** Checks a client picked on another form. Returns undefined when the form did not send one. */
export const resolveClientId = async (prisma, { organizationId, value }) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const id = positiveId(value);
  const client = id && await prisma.client.findFirst({ where: { id, organizationId }, select: { id: true } });
  if (!client) throw fail(400, "Choose a client from this organisation.");
  return client.id;
};

const parseClient = (body, { partial = false } = {}) => {
  const data = {};
  for (const [field, max] of Object.entries(FIELDS)) {
    if (body?.[field] === undefined) continue;
    if (body[field] !== null && typeof body[field] !== "string") throw fail(400, `${field} must be text.`);
    const value = body[field]?.trim() || null;
    if (value && value.length > max) throw fail(400, `${field} must be ${max} characters or fewer.`);
    data[field] = value;
  }
  if (partial ? data.name === null : !data.name) throw fail(400, "Enter the client's name.");
  if (data.email && !EMAIL.test(data.email)) throw fail(400, "Enter a valid email address.");
  return data;
};

const serialize = (client) => ({
  id: client.id,
  ...Object.fromEntries(Object.keys(FIELDS).map((field) => [field, client[field] ?? null])),
  archivedAt: client.archivedAt ?? null,
  updatedAt: client.updatedAt,
});

export const createClientHandlers = ({ prisma, auditAdminChange }) => {
  const linksFor = (user) => {
    const unrestricted = String(user?.roleName || "").trim().toLowerCase() === "admin";
    return Object.entries(LINKS).filter(([, link]) => hasModuleAccess(user?.modules || [], link.module, { unrestricted }));
  };
  const findClient = async (req) => {
    const id = positiveId(req.params.id);
    const client = id && await prisma.client.findFirst({ where: { id, organizationId: req.user.organizationId } });
    if (!client) throw fail(404, "Client not found.");
    return client;
  };
  const parseLinks = (user, value) => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > MAX_LINKS) throw fail(400, `links must be a list of up to ${MAX_LINKS} records.`);
    const allowed = new Map(linksFor(user));
    return value.map((item) => {
      const link = allowed.get(item?.type);
      const id = positiveId(item?.id);
      if (!link || !id) throw fail(400, "One of the records cannot be linked.");
      return { type: item.type, link, id };
    });
  };
  // Only ever claims records in this organisation that have no client yet.
  const claim = async (tx, { organizationId, clientId, links }) => {
    let count = 0;
    for (const { link, id } of links) {
      count += (await tx[link.model].updateMany({ where: { id, organizationId, clientId: null }, data: { clientId } })).count;
    }
    return count;
  };
  const assertUniqueName = async (tx, { organizationId, name, exceptId }) => {
    const candidates = await tx.client.findMany({ where: { organizationId, name: { equals: name, mode: "insensitive" } }, select: { id: true, name: true } });
    if (candidates.some((client) => client.id !== exceptId && sameClientName(client.name, name))) {
      throw fail(409, "A client with this name already exists. Open it, or add something to tell them apart.");
    }
  };

  return {
    list: async (req, res) => {
      const { organizationId } = req.user;
      const archived = req.query.archived === "true";
      const search = String(req.query.search || "").trim().slice(0, 120);
      const contains = { contains: search, mode: "insensitive" };
      const [clients, invoices] = await Promise.all([
        prisma.client.findMany({
          where: {
            organizationId, archivedAt: archived ? { not: null } : null,
            ...(search ? { OR: [{ name: contains }, { contactName: contains }, { email: contains }, { phone: contains }] } : {}),
          },
          orderBy: { name: "asc" },
          take: 500,
        }),
        linksFor(req.user).some(([type]) => type === "invoice")
          ? prisma.invoice.findMany({ where: { organizationId, archivedAt: null, clientId: { not: null }, status: { in: OPEN_INVOICE_STATUSES } }, select: { ...LINKS.invoice.select, clientId: true } })
          : [],
      ]);
      const byClient = new Map();
      for (const invoice of invoices) byClient.set(invoice.clientId, [...(byClient.get(invoice.clientId) ?? []), invoice]);
      res.json({ clients: clients.map((client) => ({ ...serialize(client), balances: buildClientBalances(byClient.get(client.id) ?? []) })) });
    },

    get: async (req, res) => {
      const client = await findClient(req);
      const allowed = linksFor(req.user);
      const rows = await Promise.all(allowed.map(([, link]) => prisma[link.model].findMany({
        where: { organizationId: client.organizationId, clientId: client.id, ...link.notArchived },
        select: link.select, orderBy: { createdAt: "desc" }, take: 200,
      })));
      const records = Object.fromEntries(allowed.map(([type, link], index) => [type, rows[index].map((row) => ({ id: row.id, ...link.view(row) }))]));
      const invoiceIndex = allowed.findIndex(([type]) => type === "invoice");
      res.json({ client: serialize(client), records, balances: invoiceIndex < 0 ? null : buildClientBalances(rows[invoiceIndex]) });
    },

    suggestions: async (req, res) => {
      const { organizationId } = req.user;
      const [clients, ...rows] = await Promise.all([
        prisma.client.findMany({ where: { organizationId }, select: { id: true, name: true, email: true } }),
        ...linksFor(req.user).map(async ([type, link]) => (await prisma[link.model].findMany({
          where: { organizationId, clientId: null, ...link.notArchived }, select: link.select, orderBy: { createdAt: "desc" }, take: 1000,
        })).map((row) => ({ type, id: row.id, ...link.record(row), createdAt: row.createdAt }))),
      ]);
      res.json({ groups: suggestClientMatches({ records: rows.flat(), clients }) });
    },

    create: async (req, res) => {
      const { organizationId, userId } = req.user;
      const data = parseClient(req.body);
      const links = parseLinks(req.user, req.body?.links);
      const { client, linked } = await prisma.$transaction(async (tx) => {
        await assertUniqueName(tx, { organizationId, name: data.name });
        const created = await tx.client.create({ data: { ...data, organizationId, createdById: userId ?? null } });
        return { client: created, linked: await claim(tx, { organizationId, clientId: created.id, links }) };
      });
      await auditAdminChange(req, { action: "CLIENT_CREATED", targetType: "client", targetId: String(client.id), category: "clients", summary: `Added client ${client.name}.`, metadata: { linkedRecords: linked } });
      res.status(201).json({ client: serialize(client), linked });
    },

    update: async (req, res) => {
      const client = await findClient(req);
      const data = parseClient(req.body, { partial: true });
      if (req.body?.archived !== undefined) {
        if (typeof req.body.archived !== "boolean") throw fail(400, "archived must be true or false.");
        data.archivedAt = req.body.archived ? client.archivedAt ?? new Date() : null;
      }
      if (data.name) await assertUniqueName(prisma, { organizationId: client.organizationId, name: data.name, exceptId: client.id });
      const updated = await prisma.client.update({ where: { id: client.id }, data });
      // Contact details stay out of the audit log; it records which fields changed.
      const fields = Object.keys(data).filter((field) => String(client[field] ?? "") !== String(updated[field] ?? ""));
      if (fields.length) await auditAdminChange(req, { action: "CLIENT_UPDATED", targetType: "client", targetId: String(client.id), category: "clients", summary: `Updated client ${updated.name}.`, metadata: { fields } });
      res.json({ client: serialize(updated) });
    },

    link: async (req, res) => {
      const client = await findClient(req);
      const links = parseLinks(req.user, req.body?.links);
      const linked = await prisma.$transaction((tx) => claim(tx, { organizationId: client.organizationId, clientId: client.id, links }));
      if (linked) await auditAdminChange(req, { action: "CLIENT_RECORDS_LINKED", targetType: "client", targetId: String(client.id), category: "clients", summary: `Linked ${linked} ${linked === 1 ? "record" : "records"} to ${client.name}.`, metadata: { records: links.map(({ type, id }) => `${type}:${id}`) } });
      res.json({ linked });
    },

    unlink: async (req, res) => {
      const client = await findClient(req);
      const [target] = parseLinks(req.user, [{ type: req.params.type, id: req.params.recordId }]);
      const { count } = await prisma[target.link.model].updateMany({ where: { id: target.id, organizationId: client.organizationId, clientId: client.id }, data: { clientId: null } });
      if (!count) throw fail(404, "This record is not linked to the client.");
      await auditAdminChange(req, { action: "CLIENT_RECORD_UNLINKED", targetType: "client", targetId: String(client.id), category: "clients", summary: `Unlinked a record from ${client.name}.`, metadata: { records: [`${target.type}:${target.id}`] } });
      res.json({ ok: true });
    },
  };
};

export const registerClientRoutes = (app, { authMiddleware, requireAdmin, ...dependencies }) => {
  const handlers = createClientHandlers(dependencies);
  const run = (handler) => asyncHandler(async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (!error?.status) throw error;
      res.status(error.status).json({ error: error.message });
    }
  });
  app.get("/api/clients", authMiddleware, run(handlers.list));
  app.get("/api/clients/suggestions", authMiddleware, run(handlers.suggestions));
  app.get("/api/clients/:id", authMiddleware, run(handlers.get));
  app.post("/api/clients", authMiddleware, requireAdmin, run(handlers.create));
  app.patch("/api/clients/:id", authMiddleware, requireAdmin, run(handlers.update));
  app.post("/api/clients/:id/links", authMiddleware, requireAdmin, run(handlers.link));
  app.delete("/api/clients/:id/links/:type/:recordId", authMiddleware, requireAdmin, run(handlers.unlink));
};
