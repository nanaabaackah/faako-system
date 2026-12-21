import { getHolidayLabels } from "./holidays.js";
import { MAX_PUBLIC_BOOKING_MINUTES, MIN_PUBLIC_BOOKING_MINUTES, toLocalParts } from "./bookingTime.js";

export const holidayError = (startAt, timezone) => {
  const labels = getHolidayLabels(toLocalParts(startAt, timezone).dateKey);
  return labels.length ? `Bookings are unavailable on holidays: ${labels.join(" • ")}.` : null;
};

// Decide a public request's times. endAt is optional but gets the same limits
// as a duration, so one request cannot hold the calendar for days. Once an
// organisation has providers, their hours decide whether weekends are open.
export const resolvePublicBookingTimes = ({ startAt, endAt, durationMinutes, timezone, allowWeekends = false, minimumNoticeMinutes = 5, now = new Date() }) => {
  if (!startAt) return { error: "Valid start time is required." };
  const { weekday } = toLocalParts(startAt, timezone);
  if (!allowWeekends && (weekday === 0 || weekday === 6)) return { error: "Weekend bookings are not available." };
  const holiday = holidayError(startAt, timezone);
  if (holiday) return { error: holiday };
  const end = endAt || new Date(startAt.getTime() + Number(durationMinutes ?? 60) * 60_000);
  const minutes = (end.getTime() - startAt.getTime()) / 60_000;
  if (!(minutes > 0)) return { error: "End time must be after start time." };
  if (minutes < MIN_PUBLIC_BOOKING_MINUTES || minutes > MAX_PUBLIC_BOOKING_MINUTES) {
    return { error: `Appointments must be between ${MIN_PUBLIC_BOOKING_MINUTES} minutes and ${MAX_PUBLIC_BOOKING_MINUTES / 60} hours long.` };
  }
  if (startAt.getTime() < now.getTime() + 5 * 60_000) return { error: "Start time must be in the future." };
  if (startAt.getTime() < now.getTime() + minimumNoticeMinutes * 60_000) return { error: `Please book at least ${minimumNoticeMinutes / 60} hours ahead.`.replace(" 1 hours", " 1 hour") };
  return { startAt, endAt: end };
};
