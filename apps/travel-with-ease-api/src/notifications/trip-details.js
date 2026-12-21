// Short, safe trip wording for client emails. Values come from public forms or
// staff, so control characters are removed, and text that an email app could
// turn into a link never reaches a subject or sentence.
const clean = (value, max = 160) => typeof value === "string"
  ? [...value].map(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? " " : character).join("").replace(/[*{}]/g, "").replace(/\s+/g, " ").trim().slice(0, max)
  : "";
const linkLike = /https?:|www\.|@|[^\s.]\.[a-z]{2,}/i;
const undecided = /^(?:n\/?a|none|tbc|tbd|other|any(?:where)?|open|flexible|undecided|not (?:yet )?(?:sure|decided).*|(?:i(?:’|')?m |i am )?(?:not sure|undecided|flexible|open).*|(?:i )?don(?:’|')?t know.*|help me (?:choose|decide).*|surprise me.*)$/i;
const titles = /^(?:mr|mrs|ms|miss|mx|dr|prof|professor|rev|reverend|hon|sir|madam)\.?$/i;

export function firstName(value) {
  const name = clean(value);
  if (!name || linkLike.test(name)) return "";
  const parts = name.split(" ");
  const rest = titles.test(parts[0]) ? parts.slice(1) : parts;
  // "Mrs Mensah" or "J. Mensah" has no first name to use on its own.
  if (!rest.length) return "";
  if ((rest.length === 1 && parts.length > 1) || rest[0].replace(".", "").length < 2) return parts.join(" ").slice(0, 60);
  return rest[0].slice(0, 60);
}
export const greetingFor = name => firstName(name) ? `Hello ${firstName(name)},` : "Hello,";

export function destinationName(value) {
  const destination = clean(value);
  return destination && !linkLike.test(destination) && !undecided.test(destination) ? destination : "";
}
// "Lisbon trip", "trip to Istanbul, Türkiye" or simply "trip".
export function tripName(value, noun = "trip") {
  const destination = destinationName(value);
  if (!destination || destination.length > 60) return noun;
  if (destination.length <= 30 && !/[,&/;0-9]|\b(?:and|or)\b/i.test(destination)) return `${destination} ${noun}`;
  return `${noun} ${noun === "trip" ? "to" : "for"} ${destination}`;
}
export function subjectFor(value, noun, name, { updated = false, staging = false } = {}) {
  const trip = tripName(value, noun), first = firstName(name);
  return `${staging ? "[STAGING] " : ""}Your ${updated ? "updated " : ""}${trip}${first && !trip.includes(",") ? `, ${first}` : ""}`;
}

export function tripDates(start, end) {
  const dates = [start, end].map(item => new Date(`${item}T00:00:00Z`));
  if (![start, end].every(item => /^\d{4}-\d{2}-\d{2}$/.test(item || "")) || dates.some(date => !Number.isFinite(date.valueOf()))) return "";
  const format = (date, options) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(date);
  const full = { day: "numeric", month: "short", year: "numeric" };
  if (start === end) return format(dates[0], full);
  if (start.slice(0, 7) === end.slice(0, 7)) return `${dates[0].getUTCDate()}–${format(dates[1], full)}`;
  return `${format(dates[0], start.slice(0, 4) === end.slice(0, 4) ? { day: "numeric", month: "short" } : full)} – ${format(dates[1], full)}`;
}
function timeframe(value) {
  const text = clean(value);
  const range = /^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/.exec(text);
  return (range && tripDates(range[1], range[2])) || (linkLike.test(text) || undecided.test(text) ? "" : text);
}
function travellerCount(value) {
  const text = clean(String(value ?? ""), 40);
  if (/^\d+(?:\s*[-–]\s*\d+|\+)?$/.test(text)) return Number(text) === 0 ? "" : `${text} traveller${text === "1" ? "" : "s"}`;
  return linkLike.test(text) || undecided.test(text) ? "" : text;
}
export function tripLine({ packageTitle, destination, dates, startDate, endDate, travellers } = {}) {
  return [clean(packageTitle), destinationName(destination), startDate ? tripDates(startDate, endDate) : timeframe(dates), travellerCount(travellers)].filter(Boolean).join(" · ");
}
