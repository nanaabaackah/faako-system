import assert from "node:assert/strict";
import test from "node:test";
import { addDays, formatBookingTime, isValidTimezone, localTimeToDate, resolveBookingTimezone, toLocalParts } from "./bookingTime.js";
import { getHolidayLabels } from "./holidays.js";
import { holidayError, resolvePublicBookingTimes } from "./publicBookingRules.js";

const at = (value) => new Date(value);

test("local parts and conversion follow the organisation timezone", () => {
  assert.deepEqual(toLocalParts(at("2026-12-22T02:30:00Z"), "Africa/Accra"), { dateKey: "2026-12-22", weekday: 2, minutes: 150 });
  assert.deepEqual(toLocalParts(at("2026-12-22T02:30:00Z"), "America/Toronto"), { dateKey: "2026-12-21", weekday: 1, minutes: 21 * 60 + 30 });
  assert.equal(localTimeToDate("2026-12-22", 540, "Africa/Accra").toISOString(), "2026-12-22T09:00:00.000Z");
  assert.equal(localTimeToDate("2026-07-07", 540, "America/Toronto").toISOString(), "2026-07-07T13:00:00.000Z");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});

test("daylight-saving changes keep the same wall-clock hour and skip missing times", () => {
  assert.equal(localTimeToDate("2026-03-07", 540, "America/Toronto").toISOString(), "2026-03-07T14:00:00.000Z");
  assert.equal(localTimeToDate("2026-03-09", 540, "America/Toronto").toISOString(), "2026-03-09T13:00:00.000Z");
  assert.equal(localTimeToDate("2026-03-08", 150, "America/Toronto"), null);
  assert.equal(localTimeToDate("2026-11-02", 540, "America/Toronto").toISOString(), "2026-11-02T14:00:00.000Z");
});

test("timezones are validated and fall back to Ghana", () => {
  assert.equal(isValidTimezone("America/Toronto"), true);
  for (const value of ["Mars/Base", "", null, "+01:00", "x".repeat(80)]) assert.equal(isValidTimezone(value), false);
  assert.equal(resolveBookingTimezone(undefined), "Africa/Accra");
  assert.match(formatBookingTime(at("2026-07-07T13:00:00Z"), "America/Toronto"), /Tuesday.*7 July 2026.*09:00 \(America\/Toronto\)/);
});

test("holidays use the local calendar day, including around midnight", () => {
  assert.deepEqual(getHolidayLabels("2026-04-03"), ["CA: Good Friday", "GH: Good Friday"]);
  assert.deepEqual(getHolidayLabels("2026-04-06"), ["GH: Easter Monday"]);
  assert.deepEqual(getHolidayLabels("2026-05-18"), ["CA: Victoria Day"]);
  assert.deepEqual(getHolidayLabels("2026-12-04"), ["GH: Farmers' Day"]);
  assert.deepEqual(getHolidayLabels("2026-12-21"), []);
  // 02:00 UTC on Boxing Day is still Christmas evening in Toronto; 02:00 UTC on 27 Dec is Boxing Day there.
  assert.match(holidayError(at("2026-12-27T02:00:00Z"), "America/Toronto"), /Boxing Day/);
  assert.equal(holidayError(at("2026-12-27T02:00:00Z"), "Africa/Accra"), null);
});

test("public bookings are limited even when the end time is supplied", () => {
  const now = at("2026-12-21T09:00:00Z");
  const startAt = at("2026-12-22T09:00:00Z");
  const resolve = (extra) => resolvePublicBookingTimes({ startAt, timezone: "Africa/Accra", now, ...extra });
  assert.equal(resolve({}).endAt.toISOString(), "2026-12-22T10:00:00.000Z");
  assert.equal(resolve({ endAt: at("2026-12-22T13:00:00Z") }).endAt.toISOString(), "2026-12-22T13:00:00.000Z");
  assert.match(resolve({ endAt: at("2026-12-29T09:00:00Z") }).error, /between 15 minutes and 4 hours/);
  assert.match(resolve({ endAt: at("2026-12-22T09:05:00Z") }).error, /between 15 minutes/);
  assert.match(resolve({ endAt: at("2026-12-22T08:00:00Z") }).error, /after start/);
  assert.match(resolve({ startAt: at("2026-12-21T09:01:00Z") }).error, /future/);
  // Friday evening in Toronto is already Saturday in UTC.
  assert.equal(resolve({ startAt: at("2027-01-09T01:00:00Z"), timezone: "America/Toronto" }).error, undefined);
  assert.match(resolve({ startAt: at("2027-01-09T01:00:00Z") }).error, /Weekend/);
});
