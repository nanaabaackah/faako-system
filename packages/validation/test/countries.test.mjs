import assert from "node:assert/strict";
import test from "node:test";
import { countries, countryCodes, countryName, destinationLabel } from "../src/index.js";

test("the country list is complete, unique and named", () => {
  assert.equal(countries.length, 250); // 249 in ISO 3166-1, plus Kosovo.
  assert.equal(new Set(countryCodes).size, 250);
  assert.ok(countries.every(({ code, name }) => /^[A-Z]{2}$/.test(code) && name.trim() === name && name));
  assert.equal(countryName("GH"), "Ghana");
  assert.equal(countryName("toString"), undefined);
  assert.equal(destinationLabel({ place: "Cape Town", countryCode: "ZA" }), "Cape Town, South Africa");
  assert.equal(destinationLabel({ countryCode: "SG" }), "Singapore");
});
