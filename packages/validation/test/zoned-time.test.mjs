import test from "node:test";
import assert from "node:assert/strict";
import { isTimeZone, matchesTimeZone, setPlaceTime, setPlaceTimeZone, wallTime, zonedDateTime } from "../src/index.js";

test("clock times take the offset of their zone on that date", () => {
  assert.equal(zonedDateTime("2027-04-12T08:00", "Africa/Accra"), "2027-04-12T08:00:00Z");
  assert.equal(zonedDateTime("2027-01-10T09:00", "Europe/London"), "2027-01-10T09:00:00Z");
  assert.equal(zonedDateTime("2027-07-10T09:00", "Europe/London"), "2027-07-10T09:00:00+01:00");
  assert.equal(zonedDateTime("2027-01-10T09:00", "Asia/Kathmandu"), "2027-01-10T09:00:00+05:45");
  assert.equal(zonedDateTime("2027-01-10T09:00", "America/Toronto"), "2027-01-10T09:00:00-05:00");
});
test("skipped times are refused and repeated times use the first", () => {
  assert.equal(zonedDateTime("2027-03-28T01:30", "Europe/London"), null);
  assert.equal(zonedDateTime("2027-10-31T01:30", "Europe/London"), "2027-10-31T01:30:00+01:00");
  assert.ok(matchesTimeZone("2027-10-31T01:30:00+01:00", "Europe/London"));
  assert.ok(matchesTimeZone("2027-10-31T01:30:00Z", "Europe/London"));
  assert.ok(!matchesTimeZone("2027-03-28T01:30:00Z", "Europe/London"));
  assert.ok(!matchesTimeZone("2027-07-10T09:00:00Z", "Europe/London"));
});
test("a westward date-line flight can arrive earlier by the clock", () => {
  const departure = zonedDateTime("2027-06-02T09:00", "Pacific/Auckland"), arrival = zonedDateTime("2027-06-01T17:00", "Pacific/Honolulu");
  assert.ok(Date.parse(arrival) > Date.parse(departure));
});
test("editing a place never shifts the entered clock time", () => {
  const legacy = { location: "Accra", dateTime: "2027-04-12T08:00:00.000Z" };
  assert.equal(wallTime(setPlaceTime(legacy, "2027-04-12T14:00").dateTime), "2027-04-12T14:00");
  const zoned = setPlaceTimeZone(legacy, "Europe/Istanbul");
  assert.deepEqual(zoned, { location: "Accra", dateTime: "2027-04-12T08:00:00+03:00", timeZone: "Europe/Istanbul" });
  assert.equal(setPlaceTime(zoned, "2027-04-12T14:00").dateTime, "2027-04-12T14:00:00+03:00");
  assert.deepEqual(setPlaceTimeZone(zoned, undefined), { location: "Accra", dateTime: "2027-04-12T08:00:00Z" });
  assert.equal(setPlaceTime({ ...legacy, dateTime: "" }, "2027-04-12T14:00").dateTime, "2027-04-12T14:00:00Z");
});
test("only IANA zones are accepted", () => {
  assert.ok(isTimeZone("Africa/Accra"));
  for (const bad of ["", "Mars/Base", "+03:00", null, "Europe/Istanbul; drop"]) assert.ok(!isTimeZone(bad));
});
