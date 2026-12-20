export const CALENDAR_TIMEZONE = "Africa/Accra";
export function dateKey(date) {
  const parts = new Intl.DateTimeFormat("en", { timeZone: CALENDAR_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key).value).join("-");
}
export function monthRange(year, month) {
  return { from: dateKey(new Date(Date.UTC(year, month, 1))), to: dateKey(new Date(Date.UTC(year, month + 1, 1))) };
}
export function eventsOnDay(events, date) {
  // Accra has no daylight-saving offset. All-day dates retain their calendar meaning.
  const from = Date.parse(date + "T00:00:00Z"), to = from + 86400000;
  return events.filter(event => Date.parse(event.start) < to && (Date.parse(event.end) > from || Date.parse(event.start) >= from));
}
export function eventTime(event) {
  const date = new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", year: "numeric", timeZone: CALENDAR_TIMEZONE });
  const time = new Intl.DateTimeFormat("en-GH", { hour: "numeric", minute: "2-digit", timeZone: CALENDAR_TIMEZONE });
  const start = new Date(event.start), end = new Date(event.end);
  if (event.allDay) {
    const last = new Date(Math.max(+start, +end - 86400000));
    return "All day · " + date.format(start) + (dateKey(start) !== dateKey(last) ? " – " + date.format(last) : "");
  }
  return date.format(start) + ", " + time.format(start) + " – " + (dateKey(start) !== dateKey(end) ? date.format(end) + ", " : "") + time.format(end) + " (Ghana time)";
}

/**
 * Month-calendar entries come from published Sanity events only, captured at
 * build time. Only fields already public on the event pages are included.
 */
export function calendarEvents(editorialEvents = []) {
  return editorialEvents
    .map(event => ({
      id: event.slug, title: event.title, start: new Date(event.start).toISOString(), end: new Date(event.end).toISOString(),
      allDay: false, location: event.format === "online" ? "Online" : event.venue, path: `/events/${event.slug}`,
    }))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
}
