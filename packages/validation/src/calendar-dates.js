// Calendar dates (YYYY-MM-DD) have no time zone, so they are read and written in
// UTC and never shift by a day.
const calendarDate = value => {
  const text = value instanceof Date ? (Number.isFinite(value.valueOf()) ? value.toISOString() : "") : typeof value === "string" ? value.trim() : "";
  const match = /^(\d{4}-\d{2}-\d{2})(?:T.*)?$/.exec(text);
  const date = match ? new Date(`${match[1]}T00:00:00Z`) : null;
  return date && Number.isFinite(date.valueOf()) && date.toISOString().startsWith(match[1]) ? date : null;
};
const format = (date, year = true) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" }).format(date);

export function formatDate(value) {
  const date = calendarDate(value);
  return date ? format(date) : "";
}

// "12–19 Feb 2027", "28 Feb – 3 Mar 2027" or "30 Dec 2026 – 2 Jan 2027".
export function formatDateRange(startValue, endValue) {
  const start = calendarDate(startValue), end = calendarDate(endValue);
  if (!start || !end || end < start) return "";
  if (start.valueOf() === end.valueOf()) return format(end);
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  if (sameYear && start.getUTCMonth() === end.getUTCMonth()) return `${start.getUTCDate()}–${format(end)}`;
  return `${format(start, !sameYear)} – ${format(end)}`;
}
