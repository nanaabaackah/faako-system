import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { travelPlanBodySchema } from "../../travel-with-ease-api/src/travel-plans/schema.js";
import { createTravelPlanDraft, addMissingTravelPlanSections } from "../src/lib/travelPlanDraft.js";

// Node needs an import attribute for JSON, so build the list as the module does.
const rows = JSON.parse(readFileSync(new URL("../src/data/airlines.json", import.meta.url)));
const source = readFileSync(new URL("../src/lib/airlines.js", import.meta.url), "utf8").replace('import("../data/airlines.json")', "Promise.resolve({ default: globalThis.__airlineRows })");
globalThis.__airlineRows = rows;
const { loadAirlines, searchAirlines, chooseAirline, typeAirline, shownAirline } = await import("data:text/javascript," + encodeURIComponent(source));
const airlines = await loadAirlines();
const names = query => searchAirlines(airlines, query).map(item => item.name);
const flight = { id: "d3000000-0000-4000-8000-000000000001", carrier: "Airline", departure: { location: "Accra", dateTime: "2027-07-10T09:00:00Z" }, arrival: { location: "London", dateTime: "2027-07-10T16:00:00Z" } };

test("the airline list is passenger airlines with valid codes, small enough to lazy-load", () => {
  assert.ok(rows.length > 1000);
  assert.equal(new Set(rows.map(([code, name]) => code + "|" + name)).size, rows.length);
  for (const [code, name, country] of rows) { assert.match(code, /^[A-Z0-9]{2}$/); assert.ok(name && name.length <= 120); assert.match(country, /^(?:[A-Z]{2})?$/); }
  assert.equal(rows.some(([, name]) => /cargo|freight|helicopter/i.test(name)), false);
  assert.ok(readFileSync(new URL("../src/data/airlines.json", import.meta.url)).length < 60_000);
  // Reviewed fixes for carriers Wikidata misses.
  assert.deepEqual(rows.find(([code]) => code === "AW"), ["AW", "Africa World Airlines", "GH"]);
  assert.ok(rows.some(([code, name]) => code === "UR" && name === "Uganda Airlines"));
});

test("airlines are found by name, code and country, exact code first", () => {
  assert.equal(names("kq")[0], "Kenya Airways");
  assert.equal(names("BA")[0], "British Airways");
  assert.equal(names("kenya")[0], "Kenya Airways");
  assert.ok(names("ghana").includes("Africa World Airlines"));
  assert.ok(names("norwegian").includes("Norwegian Air Shuttle"));
  assert.equal(names("aer lingus")[0], "Aer Lingus");
  assert.deepEqual(names("   "), []);
  assert.deepEqual(names("no such airline anywhere"), []);
});

test("choosing stores the name and code; typing keeps a custom airline without a code", () => {
  const kenya = airlines.find(item => item.code === "KQ");
  const chosen = chooseAirline(flight, kenya);
  assert.deepEqual([chosen.carrier, chosen.carrierCode, shownAirline(chosen)], ["Kenya Airways", "KQ", "Kenya Airways (KQ)"]);
  const custom = typeAirline(airlines, chosen, "  Accra Private Charters ");
  assert.deepEqual([custom.carrier, "carrierCode" in custom, shownAirline(custom)], ["Accra Private Charters", false, "Accra Private Charters"]);
  assert.equal(typeAirline(airlines, flight, "kq").carrierCode, "KQ");
  assert.equal(typeAirline(airlines, flight, "british airways").carrier, "British Airways");
  // A code shared by more than one airline is kept as typed, not guessed.
  const shared = rows.map(([code]) => code).find((code, index, all) => all.indexOf(code) !== index);
  assert.equal("carrierCode" in typeAirline(airlines, flight, shared), false);
});

test("older plans without an airline code still validate, and a bad code is refused", () => {
  const body = addMissingTravelPlanSections(createTravelPlanDraft({ start: new Date("2027-07-10T00:00:00Z") }));
  const withFlights = items => ({ ...body, sections: body.sections.map(section => section.type === "flights" ? { ...section, content: { items } } : section) });
  assert.equal(travelPlanBodySchema.safeParse(withFlights([{ ...flight, carrier: "Demo Air" }])).success, true);
  assert.equal(travelPlanBodySchema.safeParse(withFlights([{ ...flight, carrier: "Kenya Airways", carrierCode: "KQ" }])).success, true);
  for (const carrierCode of ["kq", "KQA", "", "K"]) assert.equal(travelPlanBodySchema.safeParse(withFlights([{ ...flight, carrierCode }])).success, false, carrierCode);
});

test("the flight editor uses the airline picker", () => {
  const editor = readFileSync(new URL("../src/components/TravelPlanSectionEditor.jsx", import.meta.url), "utf8");
  assert.match(editor, /<AirlineField flight=\{item\} onChange=\{next => update\(index, next\)\}\/>/);
  assert.doesNotMatch(editor, /<TextField label="Airline"/);
  const field = readFileSync(new URL("../src/components/AirlineField.jsx", import.meta.url), "utf8");
  assert.match(field, /label="Airline" required/);
  assert.match(field, /emptyMessage=/);
  assert.match(field, /createLabel=/);
});
