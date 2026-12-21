// Appointment rules follow the organisation's timezone, never the server clock.
export const DEFAULT_BOOKING_TIMEZONE = "Africa/Accra";
export const MIN_PUBLIC_BOOKING_MINUTES = 15;
export const MAX_PUBLIC_BOOKING_MINUTES = 240;
const MINUTE_MS = 60_000;

// Choices an admin can make for public bookings.
export const BOOKING_RULES = {
  defaultDurationMinutes: { fallback: 60, options: [30, 60, 90] },
  slotStepMinutes: { fallback: 30, options: [15, 30, 60] },
  minimumNoticeMinutes: { fallback: 5, options: [5, 60, 120, 240, 720, 1440, 2880] },
  bufferMinutes: { fallback: 0, options: [0, 10, 15, 30, 60] },
};
export const resolveBookingRules = (settings) => Object.fromEntries(
  Object.entries(BOOKING_RULES).map(([key, { fallback, options }]) => [key, options.includes(settings?.[key]) ? settings[key] : fallback]));

const formatters = new Map();
const partsFormatter = (timezone) => {
  if (!formatters.has(timezone)) {
    formatters.set(timezone, new Intl.DateTimeFormat("en-US", {
      timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }));
  }
  return formatters.get(timezone);
};

export const isValidTimezone = (value) => {
  if (typeof value !== "string" || !value.trim() || value.length > 64) return false;
  // Offsets such as "+01:00" have no daylight-saving rules, so require a named zone.
  if (!/^[A-Za-z]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};
export const resolveBookingTimezone = (value) => (isValidTimezone(value) ? value : DEFAULT_BOOKING_TIMEZONE);

const readParts = (date, timezone) =>
  Object.fromEntries(partsFormatter(timezone).formatToParts(date).map(({ type, value }) => [type, Number(value)]));

// { dateKey: "2026-12-21", weekday: 0-6 (Sunday first), minutes: since local midnight }
export const toLocalParts = (date, timezone) => {
  const { year, month, day, hour, minute } = readParts(date, timezone);
  const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { dateKey, weekday: weekdayOf(dateKey), minutes: hour * 60 + minute };
};
export const weekdayOf = (dateKey) => new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
export const addDays = (dateKey, days) => {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const offsetMs = (time, timezone) => {
  const { year, month, day, hour, minute, second } = readParts(new Date(time), timezone);
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(time / 1000) * 1000;
};

// Returns null when the wall-clock time is skipped by a daylight-saving change.
export const localTimeToDate = (dateKey, minutes, timezone) => {
  const wall = new Date(`${dateKey}T00:00:00.000Z`).getTime() + minutes * MINUTE_MS;
  const guess = wall - offsetMs(wall, timezone);
  const date = new Date(wall - offsetMs(guess, timezone));
  const local = toLocalParts(date, timezone);
  const expected = new Date(wall).toISOString();
  return local.dateKey === expected.slice(0, 10) && local.minutes === minutes % 1440 ? date : null;
};

export const formatBookingTime = (date, timezone) => {
  const zone = resolveBookingTimezone(timezone);
  const label = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(date);
  return `${label} (${zone.replace(/_/g, " ")})`;
};
