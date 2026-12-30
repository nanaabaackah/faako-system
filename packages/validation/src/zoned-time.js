// Local wall-clock times with an IANA time zone. An itinerary time is entered
// as the traveller will read it on the airport clock; the zone supplies the
// offset, including daylight saving on that date. Uses Intl only.
const WALL = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/;
const OFFSET = /(Z|[+-]\d{2}:\d{2})$/;
const formatters = new Map();

function formatter(timeZone) {
  if (!formatters.has(timeZone)) formatters.set(timeZone, new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }));
  return formatters.get(timeZone);
}

export function isTimeZone(value) {
  if (typeof value !== "string" || !/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(value)) return false;
  try { formatter(value); return true; } catch { return false; }
}

// Minutes ahead of UTC in the zone at an instant.
export function timeZoneOffset(instant, timeZone) {
  const part = Object.fromEntries(formatter(timeZone).formatToParts(new Date(instant)).map(({ type, value }) => [type, Number(value)]));
  return Math.round((Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second) - Math.floor(instant / 1000) * 1000) / 60000);
}

export function formatOffset(minutes) {
  if (!minutes) return "Z";
  const size = Math.abs(minutes), pad = value => String(value).padStart(2, "0");
  return (minutes < 0 ? "-" : "+") + pad(Math.floor(size / 60)) + ":" + pad(size % 60);
}

// The clock time exactly as entered, without converting it.
export function wallTime(dateTime) {
  const match = WALL.exec(dateTime || "");
  return match ? match[1] + "T" + match[2] : "";
}

// Clock time in a zone as an offset ISO string. Null when the clock skips that
// time; the earlier of the two instants when the clock repeats it.
export function zonedDateTime(wall, timeZone) {
  const local = wallTime(wall);
  const base = Date.parse(local + ":00Z");
  if (!Number.isFinite(base) || !isTimeZone(timeZone)) return null;
  const offsets = [...new Set([-86400000, 0, 86400000].map(shift => timeZoneOffset(base + shift, timeZone)))].sort((a, b) => b - a);
  const offset = offsets.find(minutes => timeZoneOffset(base - minutes * 60000, timeZone) === minutes);
  return offset === undefined ? null : local + ":00" + formatOffset(offset);
}

export function matchesTimeZone(dateTime, timeZone) {
  const instant = Date.parse(dateTime), offset = OFFSET.exec(dateTime || "")?.[1];
  if (!Number.isFinite(instant) || !offset || !isTimeZone(timeZone)) return false;
  return formatOffset(timeZoneOffset(instant, timeZone)) === (offset === "+00:00" || offset === "-00:00" ? "Z" : offset);
}

// Update an itinerary place while keeping its clock time as the source of truth.
export function setPlaceTime(place, wall) {
  if (!wall) return { ...place, dateTime: "" };
  const zoned = place.timeZone && zonedDateTime(wall, place.timeZone);
  // Without a usable zone, keep the entered time and any offset already stored.
  return { ...place, dateTime: zoned || wallTime(wall) + ":00" + (OFFSET.exec(place.dateTime || "")?.[1] || "Z") };
}

export function setPlaceTimeZone(place, timeZone) {
  const next = { ...place };
  if (timeZone) next.timeZone = timeZone; else delete next.timeZone;
  const wall = wallTime(place.dateTime);
  if (!wall) return next;
  return { ...next, dateTime: (timeZone && zonedDateTime(wall, timeZone)) || wall + ":00Z" };
}
