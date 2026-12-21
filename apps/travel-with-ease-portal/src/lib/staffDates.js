// Staff see every timestamp in Ghana time, wherever their computer is.
const timeZone = "Africa/Accra";
const valid = value => { const date = value ? new Date(value) : null; return date && Number.isFinite(date.valueOf()) ? date : null; };

export function staffDateTime(value, fallback = "—") {
  const date = valid(value);
  return date ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(date) + " GMT" : fallback;
}
export function staffDate(value, fallback = "—") {
  const date = valid(value);
  return date ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(date) : fallback;
}
// Today's calendar date in Ghana, as YYYY-MM-DD.
export const ghanaToday = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(now);
