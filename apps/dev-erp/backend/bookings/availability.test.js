import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_HOURS, buildPublicSlots, conflicts, isProviderWorking } from "./availability.js";
import { parseProviderHours } from "./providers.routes.js";

const at = (value) => new Date(value);
const provider = (id, overrides = {}) => ({ id, hours: DEFAULT_HOURS, timeOff: [], ...overrides });
const booking = (providerId, startAt, endAt, status = "CONFIRMED") => ({ providerId, startAt: at(startAt), endAt: at(endAt), status });
const slots = (options) => buildPublicSlots({
  providers: [], bookings: [], from: "2027-01-11", days: 1, durationMinutes: 60, timezone: "Africa/Accra", now: at("2026-12-21T09:00:00Z"), ...options,
})[0].slots.map(({ startAt }) => startAt.slice(11, 16));

test("appointments conflict for one provider, or when either has none", () => {
  const taken = booking(1, "2027-01-11T09:00:00Z", "2027-01-11T10:00:00Z");
  const range = [at("2027-01-11T09:30:00Z"), at("2027-01-11T10:30:00Z")];
  assert.equal(conflicts(taken, 1, ...range), true);
  assert.equal(conflicts(taken, 2, ...range), false);
  assert.equal(conflicts(taken, null, ...range), true);
  assert.equal(conflicts({ ...taken, providerId: null }, 2, ...range), true);
  assert.equal(conflicts({ ...taken, status: "CANCELED" }, 1, ...range), false);
  assert.equal(conflicts(taken, 1, at("2027-01-11T10:00:00Z"), at("2027-01-11T11:00:00Z")), false);
});

test("a provider works inside their local hours and outside time off", () => {
  const person = provider(1, { timeOff: [{ startAt: at("2027-01-12T00:00:00Z"), endAt: at("2027-01-13T00:00:00Z") }] });
  const works = (start, end, timezone = "Africa/Accra") => isProviderWorking(person, at(start), at(end), timezone);
  assert.equal(works("2027-01-11T17:00:00Z", "2027-01-11T18:00:00Z"), true);
  assert.equal(works("2027-01-11T17:30:00Z", "2027-01-11T18:30:00Z"), false);
  assert.equal(works("2027-01-12T09:00:00Z", "2027-01-12T10:00:00Z"), false);
  assert.equal(works("2027-01-11T09:00:00Z", "2027-01-11T10:00:00Z", "America/Toronto"), false);
});

test("public slots combine free providers, and skip holidays, weekends and past times", () => {
  assert.equal(slots({}).length, 17);
  assert.deepEqual([slots({})[0], slots({}).at(-1)], ["09:00", "17:00"]);
  const bookings = [booking(1, "2027-01-11T09:00:00Z", "2027-01-11T10:00:00Z")];
  assert.equal(slots({ providers: [provider(1)], bookings }).includes("09:00"), false);
  assert.equal(slots({ providers: [provider(1), provider(2)], bookings }).includes("09:00"), true);
  assert.deepEqual(slots({ from: "2027-01-01" }), []);
  assert.deepEqual(slots({ from: "2027-01-09" }), []);
  assert.deepEqual(slots({ providers: [provider(1, { hours: [{ weekday: 6, startMinute: 600, endMinute: 660 }] })], from: "2027-01-09" }), ["10:00"]);
  assert.deepEqual(slots({ now: at("2027-01-11T16:20:00Z") }), ["16:30", "17:00"]);
  assert.equal(slots({ timezone: "America/Toronto" })[0], "14:00");
});

test("working hours reject overlaps and out-of-range values", () => {
  assert.equal(parseProviderHours([{ weekday: 1, startMinute: 540, endMinute: 720 }, { weekday: 1, startMinute: 700, endMinute: 900 }]), null);
  assert.equal(parseProviderHours([{ weekday: 7, startMinute: 0, endMinute: 10 }]), null);
  assert.equal(parseProviderHours([{ weekday: 1, startMinute: 600, endMinute: 600 }]), null);
  assert.equal(parseProviderHours("x"), null);
  assert.deepEqual(parseProviderHours([]), []);
  assert.equal(parseProviderHours([{ weekday: 1, startMinute: 780, endMinute: 900 }, { weekday: 1, startMinute: 540, endMinute: 780 }])[0].startMinute, 540);
});

test("the notice, start times and gap an organisation chose shape the free times", () => {
  const base = { durationMinutes: 60, now: at("2027-01-11T09:00:00Z") };
  assert.equal(slots({ ...base, minimumNoticeMinutes: 240 })[0], "13:00");
  assert.deepEqual(slots({ ...base, slotStepMinutes: 60 }).slice(0, 2), ["10:00", "11:00"]);
  const taken = [booking(null, "2027-01-11T12:00:00Z", "2027-01-11T13:00:00Z")];
  assert.ok(slots({ ...base, bookings: taken }).includes("11:00"));
  const spaced = slots({ ...base, bookings: taken, bufferMinutes: 30 });
  assert.ok(spaced.includes("10:30") && spaced.includes("13:30"));
  assert.ok(!spaced.includes("11:00") && !spaced.includes("13:00"));
});
