import { parseAlertRulePayload, parseChannelPayload, parseEscalationPolicyPayload } from "./alert.validation.js";

const parseId = (value, label) => { const parsed = Number(value); if (!Number.isInteger(parsed) || parsed <= 0) throw Object.assign(new Error(`${label} not found.`), { status: 404 }); return parsed; };

const notificationScope = (user, isGlobalAdmin) => {
  const userId = Number(user.userId) || -1;
  const organizationId = Number(user.organizationId) || -1;
  return isGlobalAdmin(user)
    ? { OR: [{ userId }, { userId: null, organizationId: null }] }
    : { OR: [{ userId }, { userId: null, organizationId }] };
};

export const createAlertController = ({ alertService, options, prisma, isGlobalAdmin }) => ({
  async responders(req, res) {
    const organizationWhere = isGlobalAdmin(req.user) ? {} : { organizationId: Number(req.user.organizationId) };
    const [users, roles] = await Promise.all([
      prisma.user.findMany({ where: { ...organizationWhere, status: "ACTIVE" }, select: { id: true, fullName: true, organizationId: true }, orderBy: { fullName: "asc" }, take: 200 }),
      prisma.role.findMany({ where: organizationWhere, select: { id: true, name: true, organizationId: true }, orderBy: { name: "asc" }, take: 100 }),
    ]);
    res.json({ users, roles });
  },
  async rules(req, res) { res.json({ alertRules: await alertService.listRules(req.user) }); },
  async createRule(req, res) { res.status(201).json({ alertRule: await alertService.createRule(parseAlertRulePayload(req.body), req.user) }); },
  async updateRule(req, res) { res.json({ alertRule: await alertService.updateRule(parseId(req.params.id, "Alert rule"), parseAlertRulePayload(req.body, { partial: true }), req.user) }); },
  async enableRule(req, res) { res.json({ alertRule: await alertService.setRuleEnabled(parseId(req.params.id, "Alert rule"), true, req.user) }); },
  async disableRule(req, res) { res.json({ alertRule: await alertService.setRuleEnabled(parseId(req.params.id, "Alert rule"), false, req.user) }); },
  async channels(req, res) { res.json({ channels: await alertService.listChannels(req.user), providerStatus: { whatsapp: options.whatsappEnabled ? "configured" : "disabled", webhook: options.webhookEnabled ? "configured" : "disabled" } }); },
  async createChannel(req, res) { res.status(201).json({ channel: await alertService.createChannel(parseChannelPayload(req.body, options), req.user) }); },
  async updateChannel(req, res) { res.json({ channel: await alertService.updateChannel(parseId(req.params.id, "Notification channel"), parseChannelPayload(req.body, { ...options, partial: true }), req.user) }); },
  async testChannel(req, res) { res.json(await alertService.testChannel(parseId(req.params.id, "Notification channel"), req.user)); },
  async policies(req, res) { res.json({ escalationPolicies: await alertService.listPolicies(req.user) }); },
  async createPolicy(req, res) { res.status(201).json({ escalationPolicy: await alertService.createPolicy(parseEscalationPolicyPayload(req.body), req.user) }); },
  async updatePolicy(req, res) { res.json({ escalationPolicy: await alertService.updatePolicy(parseId(req.params.id, "Escalation policy"), parseEscalationPolicyPayload(req.body), req.user) }); },
  async notifications(req, res) {
    const where = notificationScope(req.user, isGlobalAdmin);
    const paginated = req.query?.take !== undefined || req.query?.beforeId !== undefined || req.query?.unread === "true";
    const requested = Number(req.query?.take ?? 20);
    const take = paginated && Number.isInteger(requested) ? Math.max(1, Math.min(100, requested)) : 100;
    const beforeId = req.query?.beforeId === undefined ? null : parseId(req.query.beforeId, "Notification");
    const listWhere = { ...where, ...(req.query?.unread === "true" ? { readAt: null } : {}), ...(beforeId ? { id: { lt: beforeId } } : {}) };
    const [rows, unreadCount] = await Promise.all([
      prisma.monitoringNotification.findMany({
        where: listWhere,
        orderBy: paginated ? { id: "desc" } : [{ createdAt: "desc" }, { id: "desc" }],
        take: take + (paginated ? 1 : 0),
        select: { id: true, incidentId: true, type: true, title: true, message: true, link: true, readAt: true, createdAt: true, incident: { select: { severity: true } } },
      }),
      prisma.monitoringNotification.count({ where: { ...where, readAt: null } }),
    ]);
    const notifications = rows.slice(0, take);
    res.set("Cache-Control", "private, no-store");
    res.json({ notifications, unreadCount, nextBeforeId: rows.length > take ? notifications.at(-1).id : null });
  },
  async readNotification(req, res) {
    const notificationId = parseId(req.params.id, "Notification");
    const where = { ...notificationScope(req.user, isGlobalAdmin), id: notificationId };
    const item = await prisma.monitoringNotification.findFirst({ where, select: { id: true, readAt: true } });
    if (!item) throw Object.assign(new Error("Notification not found."), { status: 404 });
    if (!item.readAt) await prisma.monitoringNotification.updateMany({ where: { ...where, readAt: null }, data: { readAt: new Date() } });
    const [notification, unreadCount] = await Promise.all([
      prisma.monitoringNotification.findFirst({ where }),
      prisma.monitoringNotification.count({ where: { ...notificationScope(req.user, isGlobalAdmin), readAt: null } }),
    ]);
    res.json({ notification, unreadCount });
  },
  async readAllNotifications(req, res) {
    const where = notificationScope(req.user, isGlobalAdmin);
    const throughId = parseId(req.body?.throughId, "Notification");
    const result = await prisma.monitoringNotification.updateMany({ where: { ...where, readAt: null, id: { lte: throughId } }, data: { readAt: new Date() } });
    const unreadCount = await prisma.monitoringNotification.count({ where: { ...where, readAt: null } });
    res.json({ markedCount: result.count, unreadCount });
  },

});
