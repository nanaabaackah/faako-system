import assert from "node:assert/strict";
import test from "node:test";
import { countries, countryCodes, countryName, destinationLabel, destinationsHeadline } from "../src/index.js";

test("the country list is complete, unique and named", () => {
  assert.equal(countries.length, 250); // 249 in ISO 3166-1, plus Kosovo.
  assert.equal(new Set(countryCodes).size, 250);
  assert.ok(countries.every(({ code, name }) => /^[A-Z]{2}$/.test(code) && name.trim() === name && name));
  assert.equal(countryName("GH"), "Ghana");
  assert.equal(countryName("toString"), undefined);
  assert.equal(destinationLabel({ place: "Cape Town", countryCode: "ZA" }), "Cape Town, South Africa");
  assert.equal(destinationLabel({ countryCode: "SG" }), "Singapore");
});

test("the trip headline is built from its stops and stays within 160 characters", () => {
  assert.equal(destinationsHeadline([{ countryCode: "TR", place: "Istanbul" }, { countryCode: "KE" }]), "Istanbul, Turkey · Kenya");
  const long = Array.from({ length: 12 }, (_, index) => ({ countryCode: index % 2 ? "KE" : "TR", place: "A very long place name number " + index }));
  assert.equal(destinationsHeadline(long), "Turkey · Kenya");
  const many = countryCodes.slice(0, 20).map(countryCode => ({ countryCode, place: "Somewhere quite far away" }));
  assert.ok(destinationsHeadline(many).length <= 160);
  assert.ok(destinationsHeadline(many).endsWith("…"));
});
