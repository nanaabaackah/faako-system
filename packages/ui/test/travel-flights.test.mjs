import test from "node:test";
import assert from "node:assert/strict";
import { travelLocalDateTime } from "../src/travel-document/format.ts";
import { departureTimePassed, flightDepartureInstant, flightDuration, flightsByDeparture } from "../src/travel-document/flights.ts";

const flight = (name, departure, arrival = departure) => ({ carrier: name, departure: { location: "A", ...departure }, arrival: { location: "B", ...arrival } });
const accra = { dateTime: "2027-04-12T08:00:00Z", timeZone: "Africa/Accra" };
const tokyo = { dateTime: "2027-04-12T12:00:00+09:00", timeZone: "Asia/Tokyo" };

test("a ticket tears at the departure airport's clock, not the viewer's", () => {
  const late = Date.parse("2027-04-12T03:00:00Z");
  assert.equal(departureTimePassed(flight("T", tokyo), late - 1), false);
  assert.equal(departureTimePassed(flight("T", tokyo), late), true);
  assert.equal(departureTimePassed(flight("A", accra), late), false);
});
test("an amended departure recalculates the state", () => {
  const now = Date.parse("2027-04-12T09:00:00Z");
  assert.equal(departureTimePassed(flight("A", accra), now), true);
  assert.equal(departureTimePassed(flight("A", { ...accra, dateTime: "2027-04-12T11:00:00Z" }), now), false);
});
test("incomplete departures never tear", () => {
  const later = Date.parse("2030-01-01T00:00:00Z");
  for (const departure of [{ dateTime: accra.dateTime }, { dateTime: "", timeZone: "Africa/Accra" }, { dateTime: "2027-04-12T08:00", timeZone: "Africa/Accra" }]) {
    assert.equal(flightDepartureInstant(flight("X", departure)), null);
    assert.equal(departureTimePassed(flight("X", departure), later), false);
  }
});
test("flights are ordered by actual departure across time zones", () => {
  const list = [flight("accra", accra), flight("unknown", { dateTime: "" }), flight("tokyo", tokyo)];
  assert.deepEqual(flightsByDeparture(list).map(item => item.carrier), ["tokyo", "accra", "unknown"]);
  assert.equal(list[0].carrier, "accra", "the source order is untouched");
});
test("durations need comparable clocks", () => {
  assert.equal(flightDuration(flight("x", { dateTime: "2027-04-18T22:45:00+04:00", timeZone: "Asia/Dubai" }, { dateTime: "2027-04-19T03:20:00Z", timeZone: "Africa/Accra" })), "8h 35m");
  assert.equal(flightDuration(flight("x", accra, { dateTime: "2027-04-12T17:00:00Z" })), "");
});
test("older flights without a time zone show the entered time only", () => {
  assert.doesNotMatch(travelLocalDateTime("2027-04-12T09:00:00.000Z"), /UTC/);
  assert.match(travelLocalDateTime("2027-04-12T09:00:00.000Z"), /09:00$/);
  assert.match(travelLocalDateTime("2027-04-12T09:00:00Z", "Africa/Accra"), /09:00 UTC$/);
  assert.equal(flightDuration(flight("x", { dateTime: "2027-04-12T09:00:00Z" }, { dateTime: "2027-04-12T17:00:00Z" })), "");
  assert.equal(flightDuration(flight("x", { dateTime: "2027-04-12T09:00:00+01:00" }, { dateTime: "2027-04-12T17:00:00+03:00" })), "6h");
});
