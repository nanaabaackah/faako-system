import assert from "node:assert/strict";
import test from "node:test";
import { countries } from "@faako/validation";
import { searchCountries } from "../src/lib/countries.js";

const first = query => searchCountries(countries, query)[0]?.code;

test("countries are found by name, code, accents and common names", () => {
  for (const [query, code] of [["ghana", "GH"], ["gh", "GH"], ["uae", "AE"], ["uk", "GB"], ["usa", "US"], ["cote d'ivoire", "CI"], ["sao tome", "ST"], ["reunion", "RE"], ["zanzibar", "TZ"], ["niger", "NE"], ["gambia", "GM"], ["hong", "HK"], ["ireland", "IE"]]) assert.equal(first(query), code, query);
  assert.equal(searchCountries(countries, "").length, 250);
  assert.equal(searchCountries(countries, "atlantis").length, 0);
});
