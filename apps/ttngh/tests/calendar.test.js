import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dateKey, monthRange, eventsOnDay, eventTime, calendarEvents } from "../src/lib/calendar.js";
const event = { id: "fixture", uid: "fixture", title: "Community event", start: "2026-10-20", end: "2026-10-22", allDay: true, location: "", timezone: "Africa/Accra", status: "confirmed" };
test("calendar links only to safe local event routes without HTML rendering", () => {
  const source = readFileSync(new URL("../src/scripts/month-calendar.ts", import.meta.url), "utf8");
  assert.match(source, /link\.href = event\.path/);
  assert.match(source, /\^\\\/events\\\//);
  assert.match(source, /link\.textContent = "View full event"/);
  assert.doesNotMatch(source, /innerHTML/);
});
test("calendar has no external calendar connection", () => {
  const script = readFileSync(new URL("../src/scripts/month-calendar.ts", import.meta.url), "utf8");
  const component = readFileSync(new URL("../src/components/MonthCalendar.astro", import.meta.url), "utf8");
  assert.doesNotMatch(script + component, /api\/calendar|createBrowserApiClient|PUBLIC_TTNGH_API_ORIGIN|fetch\(/);
  assert.match(component, /calendarEvents\(editorialEvents\)/);
});
test("Ghana dates, month boundaries and exclusive all-day ends", () => {
  assert.equal(dateKey(new Date("2026-10-20T23:30:00-04:00")), "2026-10-21");
  assert.deepEqual(monthRange(2026, 11), { from: "2026-12-01", to: "2027-01-01" });
  assert.equal(eventsOnDay([event], "2026-10-20").length, 1);
  assert.equal(eventsOnDay([event], "2026-10-21").length, 1);
  assert.equal(eventsOnDay([event], "2026-10-22").length, 0);
  assert.match(eventTime(event), /All day/);
  assert.doesNotMatch(eventTime(event), /22 Oct/);
});
test("calendar entries come from published Sanity events with public fields only", () => {
  const editorial = [
    { slug: "later", title: "Later", start: "2026-12-10T10:00:00+00:00", end: "2026-12-10T12:00:00+00:00", format: "online", venue: "", address: "Private", owner: "Editor", calendarUid: "x" },
    { slug: "sooner", title: "Sooner", start: "2026-12-03T09:00:00Z", end: "2026-12-03T11:00:00Z", format: "in-person", venue: "Tema Hall", address: "1 Street" },
  ];
  const entries = calendarEvents(editorial);
  assert.deepEqual(entries.map(entry => entry.id), ["sooner", "later"]);
  assert.deepEqual(entries[0], { id: "sooner", title: "Sooner", start: "2026-12-03T09:00:00.000Z", end: "2026-12-03T11:00:00.000Z", allDay: false, location: "Tema Hall", path: "/events/sooner" });
  assert.equal(entries[1].location, "Online");
  assert.doesNotMatch(JSON.stringify(entries), /Private|Editor|calendarUid/);
  assert.equal(eventsOnDay(entries, "2026-12-03").length, 1);
  assert.match(eventTime(entries[0]), /Ghana time/);
});

test("calendar event days use a visual marker without displaying numeric badges", () => {
  const script = readFileSync(new URL("../src/scripts/month-calendar.ts", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles/components/month-calendar.css", import.meta.url), "utf8");
  assert.match(script, /button\.dataset\.hasEvents = "true"/);
  assert.doesNotMatch(script, /"month-count"/);
  assert.match(styles, /\.month-day\[data-has-events="true"\]/);
});

test("event links can open the calendar on a requested date", () => {
  const calendar = readFileSync(new URL("../src/scripts/month-calendar.ts", import.meta.url), "utf8");
  assert.match(calendar, /new URLSearchParams\(location\.search\)\.get\("date"\)/);
});
