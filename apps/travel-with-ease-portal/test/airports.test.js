import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isTimeZone } from "@faako/validation";
import { searchAirports } from "../src/lib/airports.js";
import { chooseAirport, typeAirport, zoneHint } from "../src/lib/flightPlace.js";

// Node needs an import attribute for JSON, so build the list as the module does.
const rows = JSON.parse(readFileSync(new URL("../src/data/airports.json", import.meta.url)));
const source = readFileSync(new URL("../src/lib/airports.js", import.meta.url), "utf8").replace('import("../data/airports.json")', "Promise.resolve({ default: globalThis.__airportRows })");
globalThis.__airportRows = rows;
const { loadAirports } = await import("data:text/javascript," + encodeURIComponent(source));
const airports = await loadAirports();
const find = code => airports.find(item => item.code === code);
const codes = query => searchAirports(airports, query).map(item => item.code);

test("the airport list is complete, unique and has valid zones", () => {
  assert.ok(rows.length > 4000);
  assert.equal(new Set(rows.map(row => row[0])).size, rows.length);
  for (const [code, name, , country, zone] of rows) { assert.match(code, /^[A-Z]{3}$/); assert.ok(name); assert.match(country, /^[A-Z]{2}$/); assert.ok(!zone || isTimeZone(zone), code + zone); }
  assert.ok(Math.max(...airports.map(item => item.place.length)) <= 160);
});
test("airports are found by name, city, country and code", () => {
  assert.equal(find("ACC").label, "Accra – Kotoka International Airport (ACC)");
  assert.equal(find("LHR").label, "London – Heathrow Airport (LHR)");
  assert.equal(find("IST").label, "Istanbul – Istanbul Airport (IST)");
  assert.equal(codes("acc")[0], "ACC");
  assert.equal(codes("kotoka")[0], "ACC");
  for (const code of ["ACC", "KMS", "TML"]) assert.ok(codes("Ghana").includes(code));
  for (const code of ["LHR", "LGW", "STN", "LTN", "LCY"]) assert.ok(codes("london").includes(code), code);
  assert.deepEqual(codes("istanbul").slice(0, 2).sort(), ["IST", "SAW"]);
  assert.deepEqual(codes("Sao Paulo").slice(0, 2).sort(), ["CGH", "GRU"]);
  assert.ok(codes("malé").includes("MLE"));
  assert.deepEqual(codes("   "), []);
});
test("choosing an airport suggests its zone and keeps the clock time", () => {
  const place = { location: "Accra", dateTime: "2027-07-10T09:00:00Z" };
  const london = chooseAirport(airports, place, find("LHR"));
  assert.deepEqual(london, { location: "London – Heathrow Airport", code: "LHR", timeZone: "Europe/London", dateTime: "2027-07-10T09:00:00+01:00" });
  assert.equal(chooseAirport(airports, london, find("IST")).dateTime, "2027-07-10T09:00:00+03:00");
  const manual = { ...london, timeZone: "Africa/Accra", dateTime: "2027-07-10T09:00:00Z" };
  const moved = chooseAirport(airports, manual, find("IST"));
  assert.equal(moved.timeZone, "Africa/Accra", "a zone chosen by staff stays");
  assert.equal(zoneHint(airports, moved), "IST uses Europe/Istanbul");
  assert.equal(zoneHint(airports, london), undefined);
});
test("an airport outside the list can be typed", () => {
  const london = chooseAirport(airports, { location: "", dateTime: "2027-07-10T09:00:00Z" }, find("LHR"));
  const typed = typeAirport(airports, london, "Private airstrip");
  assert.deepEqual(typed, { location: "Private airstrip", dateTime: "2027-07-10T09:00:00Z" });
  const legacy = { location: "Accra", dateTime: "2027-07-10T09:00:00Z" };
  assert.equal(typeAirport(airports, legacy, "Accra"), legacy, "an unchanged record is untouched");
});
