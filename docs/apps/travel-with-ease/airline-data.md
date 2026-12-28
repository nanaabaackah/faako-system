# Airline list

The travel plan builder's **Airline** field searches 1,187 passenger airlines by
name, IATA code or country. Choosing one saves the airline's name as `carrier`
and its two-character code as the optional `carrierCode`. An airline that isn't
listed (charters, small carriers) can be typed, and it keeps just a name. Plans
saved before the list existed have no code and still validate.

- **Data:** `apps/travel-with-ease-portal/src/data/airlines.json`, generated on
  28 December 2026. Rows are `[code, name, country]`. It's a separate chunk
  (about 12 KB compressed) fetched when an airline field is first used. No API
  key or paid service is involved.
- **Source:** Wikidata, under CC0 1.0 (a public domain dedication). No
  attribution is required. Airlines with an IATA airline designator (P229) and
  no end date (P576).
- **Left out:** freight, helicopter, charter-only and training operators.
- **Reviewed fixes:** kept in `scripts/build-airlines.mjs`, applied on every
  refresh.
  - Africa World Airlines (AW, Ghana) and Uganda Airlines (UR) are added.
  - CHC Airways is removed from AW.
- **Refresh:**
  1. Export the query in `scripts/build-airlines.mjs` as CSV from
     query.wikidata.org.
  2. Run `node scripts/build-airlines.mjs <file.csv>` in the portal.
  3. Run the portal tests and review the diff.

  Saved travel plans keep their own copy and don't change.
- **Not used:** IATA's official airline directory, which is proprietary, and
  OpenFlights `airlines.dat`, which is under the ODbL (attribution and
  share-alike) and is no longer maintained.
