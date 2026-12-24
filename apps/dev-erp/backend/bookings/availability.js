// Who can be booked, and when. Shared by the public slot list and by booking
// writes, which repeat these checks inside the organisation's booking lock.
import { addDays, localTimeToDate, toLocalParts, weekdayOf } from "./bookingTime.js";
import { getHolidayLabels } from "./holidays.js";

export const DEFAULT_HOURS = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 9 * 60, endMinute: 18 * 60 }));
export const providerInclude = {
  user: { select: { fullName: true } },
  hours: { orderBy: [{ weekday: "asc" }, { startMinute: "asc" }] },
  timeOff: { orderBy: { startAt: "asc" } },
};

// Only active users of the same organisation can be booked.
export const bookableProviderWhere = (organizationId) => ({
  organizationId, isActive: true, user: { status: "ACTIVE", organizationId },
});

const overlaps = (a, startAt, endAt) => a.startAt < endAt && a.endAt > startAt;

export const isWithinHours = (hours, startAt, endAt, timezone) => {
  const start = toLocalParts(startAt, timezone);
  const endMinute = start.minutes + (endAt.getTime() - startAt.getTime()) / 60_000;
  return hours.some((slot) => slot.weekday === start.weekday && slot.startMinute <= start.minutes && slot.endMinute >= endMinute);
};
export const isProviderWorking = (provider, startAt, endAt, timezone) =>
  isWithinHours(provider.hours, startAt, endAt, timezone) && !provider.timeOff.some((item) => overlaps(item, startAt, endAt));

// An appointment without a provider predates providers, so it holds everyone's time.
export const conflicts = (booking, providerId, startAt, endAt) =>
  booking.status !== "CANCELED" && overlaps(booking, startAt, endAt)
  && (providerId === null || booking.providerId === null || booking.providerId === providerId);
// The gap a client booking must leave on each side. Staff can still book back to back.
export const withBuffer = (startAt, endAt, bufferMinutes = 0) => [new Date(startAt.getTime() - bufferMinutes * 60_000), new Date(endAt.getTime() + bufferMinutes * 60_000)];
export const conflictWhere = ({ organizationId, providerId, startAt, endAt, excludeId }) => ({
  organizationId,
  status: { not: "CANCELED" },
  startAt: { lt: endAt },
  endAt: { gt: startAt },
  ...(excludeId ? { id: { not: excludeId } } : {}),
  ...(providerId === null ? {} : { OR: [{ providerId }, { providerId: null }] }),
});

export const buildPublicSlots = ({ providers, bookings, from, days, durationMinutes, timezone, now, slotStepMinutes = 30, minimumNoticeMinutes = 5, bufferMinutes = 0 }) => {
  // No providers yet: one shared calendar with standard weekday hours.
  const people = providers.length ? providers : [{ id: null, hours: DEFAULT_HOURS, timeOff: [] }];
  const earliest = now.getTime() + minimumNoticeMinutes * 60_000;
  return Array.from({ length: days }, (_, index) => {
    const date = addDays(from, index);
    const holidays = getHolidayLabels(date);
    const slots = [];
    if (!holidays.length) {
      const weekday = weekdayOf(date);
      const starts = new Set(people.flatMap(({ hours }) => hours.filter((item) => item.weekday === weekday).flatMap((item) => {
        const values = [];
        for (let minute = item.startMinute; minute + durationMinutes <= item.endMinute; minute += slotStepMinutes) values.push(minute);
        return values;
      })));
      for (const minute of [...starts].sort((a, b) => a - b)) {
        const startAt = localTimeToDate(date, minute, timezone);
        if (!startAt || startAt.getTime() < earliest) continue;
        const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);
        const held = withBuffer(startAt, endAt, bufferMinutes);
        const free = people.some((person) =>
          isProviderWorking(person, startAt, endAt, timezone) && !bookings.some((booking) => conflicts(booking, person.id, ...held)));
        if (free) slots.push({ startAt: startAt.toISOString(), endAt: endAt.toISOString(), minute });
      }
    }
    return { date, holidays, slots };
  });
};
