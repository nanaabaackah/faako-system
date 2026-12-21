import { bookableProviderWhere, conflictWhere, conflicts, isProviderWorking, providerInclude, withBuffer } from "./availability.js";

export class BookingError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const taken = () => new BookingError(409, "That appointment time is no longer available.", "BOOKING_CONFLICT");
export const bookingInclude = { provider: { select: { id: true, user: { select: { fullName: true } } } } };

// All booking writes for an organisation take this lock, so the availability
// check and the write cannot interleave with another request.
const withBookingLock = (prisma, organizationId, work) =>
  prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(90143, ${organizationId}::integer)::text AS acquired`;
    return work(tx);
  });

const assertFree = async (tx, options) => {
  if (await tx.booking.findFirst({ where: conflictWhere(options), select: { id: true } })) throw taken();
};
const requireProvider = async (tx, organizationId, providerId) => {
  const provider = await tx.bookingProvider.findFirst({ where: { ...bookableProviderWhere(organizationId), id: providerId }, select: { id: true } });
  if (!provider) throw new BookingError(400, "Choose an available provider.", "BOOKING_PROVIDER_INVALID");
};

/** Staff booking. Working hours are advisory for admins; double-booking is not. */
export const createStaffBooking = ({ prisma, organizationId, data }) =>
  withBookingLock(prisma, organizationId, async (tx) => {
    const providerId = data.providerId ?? null;
    if (providerId !== null) await requireProvider(tx, organizationId, providerId);
    if (data.status !== "CANCELED") await assertFree(tx, { organizationId, providerId, startAt: data.startAt, endAt: data.endAt });
    return tx.booking.create({ data: { ...data, organizationId, providerId }, include: bookingInclude });
  });

/** Client booking. Must fit a provider's hours; "any" goes to the least busy one. */
export const createPublicBooking = ({ prisma, organizationId, data, timezone, providerId = null, bufferMinutes = 0 }) =>
  withBookingLock(prisma, organizationId, async (tx) => {
    const { startAt, endAt } = data;
    const [heldFrom, heldTo] = withBuffer(startAt, endAt, bufferMinutes);
    const providers = await tx.bookingProvider.findMany({ where: bookableProviderWhere(organizationId), include: providerInclude, orderBy: { id: "asc" } });
    let assigned = null;
    if (!providers.length) {
      if (providerId !== null) throw new BookingError(400, "Choose an available provider.", "BOOKING_PROVIDER_INVALID");
      await assertFree(tx, { organizationId, providerId: null, startAt: heldFrom, endAt: heldTo });
    } else {
      const candidates = providerId === null ? providers : providers.filter(({ id }) => id === providerId);
      if (!candidates.length) throw new BookingError(400, "Choose an available provider.", "BOOKING_PROVIDER_INVALID");
      const day = 86_400_000;
      const nearby = await tx.booking.findMany({
        where: { organizationId, status: { not: "CANCELED" }, startAt: { lt: new Date(endAt.getTime() + day) }, endAt: { gt: new Date(startAt.getTime() - day) } },
        select: { providerId: true, status: true, startAt: true, endAt: true },
      });
      const load = (id) => nearby.filter((booking) => booking.providerId === id).length;
      const free = candidates
        .filter((provider) => isProviderWorking(provider, startAt, endAt, timezone) && !nearby.some((booking) => conflicts(booking, provider.id, heldFrom, heldTo)))
        .sort((a, b) => load(a.id) - load(b.id) || a.id - b.id);
      if (!free.length) throw taken();
      assigned = free[0].id;
    }
    return tx.booking.create({ data: { ...data, organizationId, providerId: assigned }, include: bookingInclude });
  });

/** Staff edit. Rechecks the current row and any overlap inside the lock. */
export const updateStaffBooking = ({ prisma, organizationId, id, updates }) =>
  withBookingLock(prisma, organizationId, async (tx) => {
    const current = await tx.booking.findFirst({ where: { id, organizationId } });
    if (!current || current.source !== "MANUAL") throw new BookingError(409, "Appointment is no longer editable.", "BOOKING_CHANGED");
    const next = { ...current, ...updates };
    if (next.endAt <= next.startAt) throw new BookingError(400, "Valid start and end times are required", "BOOKING_TIMES_INVALID");
    // An appointment keeps its provider after that provider is deactivated.
    if (next.providerId !== null && next.providerId !== current.providerId) await requireProvider(tx, organizationId, next.providerId);
    if (next.status !== "CANCELED") {
      await assertFree(tx, { organizationId, providerId: next.providerId ?? null, startAt: next.startAt, endAt: next.endAt, excludeId: id });
    }
    return tx.booking.update({ where: { id }, data: updates, include: bookingInclude });
  });
