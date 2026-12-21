import { addDays, localTimeToDate, resolveBookingRules, resolveBookingTimezone, toLocalParts } from "./bookingTime.js";
import { DEFAULT_HOURS, bookableProviderWhere, buildPublicSlots, providerInclude } from "./availability.js";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const isDateKey = (value) => DATE_KEY.test(value || "") && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && addDays(value, 0) === value;
const positiveId = (value) => (Number.isInteger(Number(value)) && Number(value) > 0 && Number(value) <= 2_147_483_647 ? Number(value) : null);

export const parseProviderHours = (value) => {
  if (!Array.isArray(value) || value.length > 28) return null;
  const hours = value.map((item) => ({ weekday: item?.weekday, startMinute: item?.startMinute, endMinute: item?.endMinute }));
  const valid = hours.every(({ weekday, startMinute, endMinute }) =>
    [weekday, startMinute, endMinute].every(Number.isInteger) && weekday >= 0 && weekday <= 6 && startMinute >= 0 && endMinute <= 1440 && startMinute < endMinute);
  if (!valid) return null;
  const sorted = [...hours].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
  const overlapping = sorted.some((item, index) => index > 0 && sorted[index - 1].weekday === item.weekday && sorted[index - 1].endMinute > item.startMinute);
  return overlapping ? null : sorted;
};

// Clients see a name only: never an email address, role or user id.
const publicProvider = (provider) => ({ id: provider.id, name: provider.user.fullName });

export const createBookingProviderHandlers = ({ prisma, now = () => new Date() }) => {
  const timezoneFor = async (organizationId) => {
    const settings = await prisma.bookingSettings.findUnique({ where: { organizationId }, select: { timezone: true } });
    return resolveBookingTimezone(settings?.timezone);
  };
  const serialize = (provider, timezone) => ({
    ...publicProvider(provider),
    userId: provider.userId,
    isActive: provider.isActive,
    // An active provider whose account is suspended is not offered to clients.
    isBookable: provider.isActive && provider.user.status === "ACTIVE" && provider.user.organizationId === provider.organizationId,
    hours: provider.hours.map(({ weekday, startMinute, endMinute }) => ({ weekday, startMinute, endMinute })),
    timeOff: provider.timeOff.filter(({ endAt }) => endAt > now()).map(({ id, startAt, endAt }) => ({
      id,
      startDate: toLocalParts(startAt, timezone).dateKey,
      endDate: toLocalParts(new Date(endAt.getTime() - 1), timezone).dateKey,
    })),
  });
  const adminInclude = { ...providerInclude, user: { select: { fullName: true, status: true, organizationId: true } } };
  const audit = (tx, req, action, providerId, summary, metadata = {}) => tx.auditLog.create({ data: {
    organizationId: req.user.organizationId, userId: Number(req.user.userId) || null, action,
    targetType: "BookingProvider", targetId: String(providerId), appKey: "dev-erp", source: "dev-erp", category: "bookings",
    severity: "info", status: "ok", summary, actorType: "user", actorLabel: req.user.fullName || null,
    requestId: req.requestId || null, metadata, ipAddress: req.ip || null,
  } });
  const findOwn = (req) => {
    const id = positiveId(req.params.id);
    return id ? prisma.bookingProvider.findFirst({ where: { id, organizationId: req.user.organizationId }, include: adminInclude }) : null;
  };
  const reply = async (res, organizationId, id, status = 200) => {
    const provider = await prisma.bookingProvider.findFirst({ where: { id, organizationId }, include: adminInclude });
    return res.status(status).json(serialize(provider, await timezoneFor(organizationId)));
  };

  const listOptions = async (req, res) => {
    const providers = await prisma.bookingProvider.findMany({ where: bookableProviderWhere(req.user.organizationId), include: providerInclude, orderBy: { id: "asc" } });
    res.json({ providers: providers.map(publicProvider) });
  };
  const listForAdmin = async (req, res) => {
    const { organizationId } = req.user;
    const [providers, users, timezone] = await Promise.all([
      prisma.bookingProvider.findMany({ where: { organizationId }, include: adminInclude, orderBy: { id: "asc" } }),
      prisma.user.findMany({ where: { organizationId, status: "ACTIVE" }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } }),
      timezoneFor(organizationId),
    ]);
    const used = new Set(providers.map(({ userId }) => userId));
    res.json({
      timezone,
      providers: providers.map((provider) => serialize(provider, timezone)),
      availableUsers: users.filter(({ id }) => !used.has(id)).map(({ id, fullName }) => ({ id, name: fullName })),
    });
  };
  const create = async (req, res) => {
    const { organizationId } = req.user;
    const userId = positiveId(req.body?.userId);
    const user = userId ? await prisma.user.findFirst({ where: { id: userId, organizationId, status: "ACTIVE" }, select: { id: true } }) : null;
    if (!user) return res.status(400).json({ error: "Choose an active user from your organization." });
    let provider;
    try {
      provider = await prisma.$transaction(async (tx) => {
        const row = await tx.bookingProvider.create({ data: { organizationId, userId, hours: { create: DEFAULT_HOURS } } });
        await audit(tx, req, "BOOKING_PROVIDER_ADDED", row.id, "Appointment provider added.", { userId });
        return row;
      });
    } catch (error) {
      if (error?.code === "P2002") return res.status(409).json({ error: "This user is already a provider." });
      throw error;
    }
    return reply(res, organizationId, provider.id, 201);
  };
  const update = async (req, res) => {
    const provider = await findOwn(req);
    if (!provider) return res.status(404).json({ error: "Provider not found." });
    const { isActive, hours } = req.body ?? {};
    if (isActive !== undefined && typeof isActive !== "boolean") return res.status(400).json({ error: "isActive must be true or false." });
    const parsedHours = hours === undefined ? undefined : parseProviderHours(hours);
    if (parsedHours === null) return res.status(400).json({ error: "Working hours must not overlap, and each end must be after its start." });
    await prisma.$transaction(async (tx) => {
      if (parsedHours) await tx.bookingProviderHours.deleteMany({ where: { providerId: provider.id } });
      await tx.bookingProvider.update({
        where: { id: provider.id },
        data: { ...(isActive === undefined ? {} : { isActive }), ...(parsedHours ? { hours: { create: parsedHours } } : {}) },
      });
      await audit(tx, req, "BOOKING_PROVIDER_UPDATED", provider.id, "Appointment provider updated.", {
        ...(isActive === undefined ? {} : { isActive }), ...(parsedHours ? { hours: parsedHours } : {}),
      });
    });
    return reply(res, req.user.organizationId, provider.id);
  };
  // Dates are whole days in the organisation's timezone, both inclusive.
  const addTimeOff = async (req, res) => {
    const provider = await findOwn(req);
    if (!provider) return res.status(404).json({ error: "Provider not found." });
    const { startDate, endDate } = req.body ?? {};
    if (!isDateKey(startDate) || !isDateKey(endDate) || endDate < startDate || endDate > addDays(startDate, 366)) {
      return res.status(400).json({ error: "Choose a valid start and end date." });
    }
    const timezone = await timezoneFor(req.user.organizationId);
    const startAt = localTimeToDate(startDate, 0, timezone) || localTimeToDate(startDate, 60, timezone);
    const endAt = localTimeToDate(addDays(endDate, 1), 0, timezone) || localTimeToDate(addDays(endDate, 1), 60, timezone);
    await prisma.$transaction(async (tx) => {
      await tx.bookingProviderTimeOff.create({ data: { providerId: provider.id, startAt, endAt } });
      await audit(tx, req, "BOOKING_PROVIDER_TIME_OFF_ADDED", provider.id, "Provider time off added.", { startDate, endDate });
    });
    return reply(res, req.user.organizationId, provider.id, 201);
  };
  const removeTimeOff = async (req, res) => {
    const provider = await findOwn(req);
    const timeOffId = positiveId(req.params.timeOffId);
    if (!provider || !timeOffId || !provider.timeOff.some(({ id }) => id === timeOffId)) return res.status(404).json({ error: "Time off not found." });
    await prisma.$transaction(async (tx) => {
      await tx.bookingProviderTimeOff.deleteMany({ where: { id: timeOffId, providerId: provider.id } });
      await audit(tx, req, "BOOKING_PROVIDER_TIME_OFF_REMOVED", provider.id, "Provider time off removed.", { timeOffId });
    });
    return reply(res, req.user.organizationId, provider.id);
  };
  const publicSlots = async (req, res) => {
    const organization = await prisma.organization.findUnique({ where: { slug: String(req.params.orgSlug || "").trim() }, select: { id: true } });
    if (!organization) return res.status(404).json({ error: "Organization not found." });
    const settings = await prisma.bookingSettings.findUnique({ where: { organizationId: organization.id } });
    const timezone = resolveBookingTimezone(settings?.timezone);
    const { defaultDurationMinutes, ...rules } = resolveBookingRules(settings);
    const current = now();
    const today = toLocalParts(current, timezone).dateKey;
    const from = req.query.from === undefined ? today : req.query.from;
    const durationMinutes = Number(req.query.duration ?? defaultDurationMinutes);
    if (!isDateKey(from) || from < today || from > addDays(today, 180)) return res.status(400).json({ error: "Choose a date in the next six months." });
    if (![30, 60, 90].includes(durationMinutes)) return res.status(400).json({ error: "Choose a valid duration." });
    const everyone = await prisma.bookingProvider.findMany({ where: bookableProviderWhere(organization.id), include: providerInclude, orderBy: { id: "asc" } });
    const providerId = req.query.providerId === undefined ? null : positiveId(req.query.providerId);
    const providers = req.query.providerId === undefined ? everyone : everyone.filter(({ id }) => id === providerId);
    if (req.query.providerId !== undefined && !providers.length) return res.status(400).json({ error: "Choose an available provider." });
    const days = 7;
    const windowStart = new Date(`${addDays(from, -1)}T00:00:00Z`);
    const windowEnd = new Date(`${addDays(from, days + 1)}T00:00:00Z`);
    const bookings = await prisma.booking.findMany({
      where: { organizationId: organization.id, status: { not: "CANCELED" }, startAt: { lt: windowEnd }, endAt: { gt: windowStart } },
      select: { providerId: true, status: true, startAt: true, endAt: true },
    });
    res.set?.("Cache-Control", "no-store");
    return res.json({
      timezone, from, today, durationMinutes,
      providers: everyone.map(publicProvider),
      days: buildPublicSlots({ providers, bookings, from, days, durationMinutes, timezone, now: current, ...rules }),
    });
  };
  return { listOptions, listForAdmin, create, update, addTimeOff, removeTimeOff, publicSlots };
};

export const registerBookingProviderRoutes = (app, { prisma, authMiddleware, requireAdmin }) => {
  const handlers = createBookingProviderHandlers({ prisma });
  app.get("/api/bookings/provider-options", authMiddleware, handlers.listOptions);
  app.get("/api/bookings/providers", authMiddleware, requireAdmin, handlers.listForAdmin);
  app.post("/api/bookings/providers", authMiddleware, requireAdmin, handlers.create);
  app.patch("/api/bookings/providers/:id", authMiddleware, requireAdmin, handlers.update);
  app.post("/api/bookings/providers/:id/time-off", authMiddleware, requireAdmin, handlers.addTimeOff);
  app.delete("/api/bookings/providers/:id/time-off/:timeOffId", authMiddleware, requireAdmin, handlers.removeTimeOff);
  // Outside /api/public/bookings so that browsing times does not use up the
  // stricter limit on creating bookings. The general API limit still applies.
  app.get("/api/public/booking-slots/:orgSlug", handlers.publicSlots);
};
