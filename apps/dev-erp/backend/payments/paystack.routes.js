import { createPaystackGateway, verifyPaystackWebhook } from "./paystackGateway.js";
import { createPaystackPaymentLink, serializePaystackIntent } from "./paystackRequests.js";
import { settlePaystackInvoice, settlePaystackStandalone, reconcilePaystackRefund } from "../invoices/paymentLedger.js";

const validReference = (value) => typeof value === "string" && /^DEV-[a-f0-9]{64}$/.test(value);
const positiveId = (value) => Number.isSafeInteger(value) && value > 0;

// Require explicit live activation in production; never allow test keys there.
export const resolvePaystackTestConfig = (env, isProduction) => {
  if (env.DEV_ERP_PAYSTACK_ENABLED !== "true") return null;
  if (isProduction) {
    if (env.DEV_ERP_PAYSTACK_LIVE_ENABLED !== "true" || !/^sk_live_[A-Za-z0-9]+$/.test(env.DEV_ERP_PAYSTACK_SECRET_KEY || "")) return null;
  } else if (!/^sk_test_[A-Za-z0-9]+$/.test(env.DEV_ERP_PAYSTACK_SECRET_KEY || "")) return null;
  try {
    const callback = new URL(env.DEV_ERP_PAYSTACK_CALLBACK_URL);
    if (callback.protocol !== "https:" || callback.username || callback.password || callback.search || callback.hash || callback.pathname !== "/api/public/paystack/callback") return null;
    const webhookSecret = String(env.DEV_ERP_PAYSTACK_WEBHOOK_SECRET || "").trim();
    if (webhookSecret && !/^whsec_[A-Za-z0-9]+$/.test(webhookSecret)) return null;
    return { secretKey: env.DEV_ERP_PAYSTACK_SECRET_KEY, callbackUrl: callback.toString(), webhookSecret: webhookSecret || null };
  } catch { return null; }
};

export const createPaystackHandlers = ({
  prisma, isGlobalAdmin, resolveOrganizationWriteScope, getConfig,
  gatewayFactory = createPaystackGateway, settleInvoice = settlePaystackInvoice,
  settleStandalone = settlePaystackStandalone, createLink = createPaystackPaymentLink,
  deliverReceipt = async () => null, reconcileRefund = reconcilePaystackRefund,
}) => {
  const unavailable = (res) => res.status(503).json({ error: "Paystack payments are not available." });
  const noCache = (res) => res.set("Cache-Control", "no-store");
  const scope = (user) => isGlobalAdmin(user) ? {} : { organizationId: user.organizationId };
  const allowed = (user) => positiveId(user?.userId) && positiveId(user?.organizationId);
  const lookup = (reference, filter = {}) => prisma.devErpPaystackPaymentIntent.findFirst({
    where: { reference, provider: "PAYSTACK", ...filter },
  });
  const settle = (intent, config) => {
    const gateway = gatewayFactory({ secretKey: config.secretKey });
    const args = { prisma, gateway, reference: intent.reference };
    return intent.type === "INVOICE" ? settleInvoice(args) : settleStandalone(args);
  };
  const safe = (fn) => async (req, res, next) => {
    noCache(res);
    try { return await fn(req, res); }
    catch (error) {
      if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 500) {
        return res.status(error.status).json({ error: error.message });
      }
      // Avoid exposing provider responses, authorization headers or customer details.
      return next(Object.assign(new Error("Payment operation failed."), { status: 503 }));
    }
  };
  const create = (type) => safe(async (req, res) => {
    if (!allowed(req.user)) return res.status(403).json({ error: "Organization access is required." });
    const config = getConfig();
    if (!config) return unavailable(res);
    let organizationId, invoiceId = null;
    if (type === "INVOICE") {
      invoiceId = Number(req.params.id);
      if (!positiveId(invoiceId)) return res.status(400).json({ error: "Invalid invoice ID." });
      const invoice = await prisma.invoice.findFirst({ where: { id: invoiceId, archivedAt: null, ...scope(req.user) }, select: { organizationId: true } });
      if (!invoice) return res.status(404).json({ error: "Invoice not found." });
      organizationId = invoice.organizationId;
    } else {
      const result = await resolveOrganizationWriteScope({ user: req.user, organizationId: req.body?.organizationId });
      if (result.error) return res.status(result.status).json({ error: result.error });
      organizationId = result.organizationId;
    }
    const result = await createLink({
      prisma, gateway: gatewayFactory({ secretKey: config.secretKey }), callbackUrl: config.callbackUrl,
      organizationId, userId: req.user.userId, idempotencyKey: req.get("Idempotency-Key"),
      invoiceId, standalone: type === "STANDALONE" ? {
        customerName: req.body?.customerName, customerEmail: req.body?.customerEmail, description: req.body?.description,
      } : null, amount: req.body?.amount,
    });
    return res.status(200).json(result);
  });
  const list = (type) => safe(async (req, res) => {
    if (!allowed(req.user)) return res.status(403).json({ error: "Organization access is required." });
    if (!getConfig()) return res.json({ enabled: false, links: [], hasMore: false });
    let filter;
    if (type === "INVOICE") {
      const invoiceId = Number(req.params.id);
      if (!positiveId(invoiceId)) return res.status(400).json({ error: "Invalid invoice ID." });
      const invoice = await prisma.invoice.findFirst({ where: { id: invoiceId, archivedAt: null, ...scope(req.user) }, select: { organizationId: true } });
      if (!invoice) return res.status(404).json({ error: "Invoice not found." });
      filter = { invoiceId, organizationId: invoice.organizationId };
    } else {
      const result = await resolveOrganizationWriteScope({ user: req.user, organizationId: req.query?.organizationId });
      if (result.error) return res.status(result.status).json({ error: result.error });
      filter = { organizationId: result.organizationId };
    }
    const before = req.query?.before === undefined ? null : Number(req.query.before);
    if (before !== null && !positiveId(before)) return res.status(400).json({ error: "Invalid payment page." });
    const rows = await prisma.devErpPaystackPaymentIntent.findMany({
      where: { ...filter, type, provider: "PAYSTACK", ...(before === null ? {} : { id: { lt: before } }) },
      orderBy: { id: "desc" }, take: 26,
      include: { standalonePayment: { select: { customerName: true, description: true } } },
    });
    const page = rows.slice(0, 25);
    return res.json({
      enabled: true, hasMore: rows.length > 25, nextBefore: rows.length > 25 ? page.at(-1).id : null,
      links: page.map(row => ({
        ...serializePaystackIntent(row), createdAt: row.createdAt,
        customerName: row.standalonePayment?.customerName ?? null,
        description: row.standalonePayment?.description ?? null,
      })),
    });
  });
  const read = safe(async (req, res) => {
    if (!allowed(req.user)) return res.status(403).json({ error: "Organization access is required." });
    if (!validReference(req.params.reference)) return res.status(404).json({ error: "Payment request not found." });
    const intent = await lookup(req.params.reference, scope(req.user));
    if (!intent) return res.status(404).json({ error: "Payment request not found." });
    return res.json(serializePaystackIntent(intent));
  });
  const reconcile = safe(async (req, res) => {
    if (!allowed(req.user)) return res.status(403).json({ error: "Organization access is required." });
    if (!validReference(req.params.reference)) return res.status(404).json({ error: "Payment request not found." });
    const intent = await lookup(req.params.reference, scope(req.user));
    if (!intent) return res.status(404).json({ error: "Payment request not found." });
    const config = getConfig();
    if (!config) return unavailable(res);
    const result = await settle(intent, config);
    if (result.settled) await deliverReceipt(intent.reference).catch(() => null);
    return res.json(result);
  });
  const refund = safe(async (req, res) => {
    if (!allowed(req.user)) return res.status(403).json({ error: "Organization access is required." });
    if (!validReference(req.params.reference)) return res.status(404).json({ error: "Payment request not found." });
    const intent = await lookup(req.params.reference, scope(req.user));
    if (!intent) return res.status(404).json({ error: "Payment request not found." });
    const refundId = Number(req.body?.refundId);
    if (!positiveId(refundId)) return res.status(400).json({ error: "Enter a valid Paystack refund ID." });
    const config = getConfig();
    if (!config) return unavailable(res);
    return res.json(await reconcileRefund({ prisma, gateway: gatewayFactory({ secretKey: config.secretKey }), reference: intent.reference, refundId, userId: req.user.userId }));
  });
  const sendReceipt = safe(async (req, res) => {
    if (!allowed(req.user)) return res.status(403).json({ error: "Organization access is required." });
    if (!validReference(req.params.reference)) return res.status(404).json({ error: "Payment request not found." });
    const intent = await lookup(req.params.reference, scope(req.user));
    if (!intent) return res.status(404).json({ error: "Payment request not found." });
    if (intent.status !== "SETTLED") return res.status(409).json({ error: "Payment must be confirmed first." });
    if (!getConfig()) return unavailable(res);
    const result = await deliverReceipt(intent.reference);
    if (!result) return res.status(503).json({ error: "Receipt email is not available." });
    return res.json(result);
  });
  const webhook = async (req, res, next) => {
    noCache(res);
    const config = getConfig();
    if (!config) return unavailable(res);
    if (!verifyPaystackWebhook({
      rawBody: req.rawBody,
      signingHeader: req.get("paystack-signature"),
      legacyHeader: req.get("x-paystack-signature"),
      webhookSecret: config.webhookSecret,
      secretKey: config.secretKey,
    })) {
      return res.status(401).json({ error: "Invalid webhook signature." });
    }
    try {
      if (req.body?.event !== "charge.success" || !validReference(req.body?.data?.reference)) return res.sendStatus(200);
      const intent = await lookup(req.body.data.reference);
      if (!intent || intent.status === "REFUNDED") return res.sendStatus(200);
      const result = await settle(intent, config);
      if (result.settled) await deliverReceipt(intent.reference).catch(() => null);
      return res.sendStatus(result.settled ? 200 : 503);
    } catch {
      return next(Object.assign(new Error("Payment webhook reconciliation failed."), { status: 503 }));
    }
  };
  const callback = (_req, res) => {
    noCache(res);
    return res.type("text/plain").send("Payment submitted. Confirmation is pending independent verification. You may close this page.");
  };
  return { createInvoice: create("INVOICE"), createStandalone: create("STANDALONE"), listInvoice: list("INVOICE"), listStandalone: list("STANDALONE"), read, reconcile, refund, sendReceipt, webhook, callback };
};

export const registerPaystackRoutes = (app, dependencies) => {
  const { authMiddleware, requireAdmin, isProduction } = dependencies;
  const handlers = createPaystackHandlers({ ...dependencies, getConfig: () => resolvePaystackTestConfig(process.env, isProduction) });
  app.get("/api/invoices/:id/paystack-links", authMiddleware, requireAdmin, handlers.listInvoice);
  app.post("/api/invoices/:id/paystack-links", authMiddleware, requireAdmin, handlers.createInvoice);
  app.get("/api/accounting/paystack-links", authMiddleware, requireAdmin, handlers.listStandalone);
  app.post("/api/accounting/paystack-links", authMiddleware, requireAdmin, handlers.createStandalone);
  app.get("/api/invoice-payments/paystack/:reference", authMiddleware, requireAdmin, handlers.read);
  app.post("/api/invoice-payments/paystack/:reference/reconcile", authMiddleware, requireAdmin, handlers.reconcile);
  app.post("/api/invoice-payments/paystack/:reference/receipt", authMiddleware, requireAdmin, handlers.sendReceipt);
  app.post("/api/invoice-payments/paystack/:reference/refund", authMiddleware, requireAdmin, handlers.refund);
  app.post("/api/webhooks/paystack", handlers.webhook);
  app.get("/api/public/paystack/callback", handlers.callback);
  return handlers;
};
