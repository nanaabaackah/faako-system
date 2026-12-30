# Countries and destinations

**Country list.** `packages/validation/src/countries.js` is the only list: the
249 ISO 3166-1 countries and territories plus Kosovo. The API accepts its codes
and the CMS shows its names in a searchable field. Common names also match, such
as "UK", "UAE" and "Zanzibar" (counted under Tanzania).

**Trip destinations.** A proposal or Travel Pack can list up to 20 ordered stops,
each a country with an optional city, in `trip.destinations`. `trip.destination`
is the trip's short name in lists, emails and the cover.

- With stops listed, the short name is built from them ("Istanbul, Turkey ·
  Nairobi, Kenya"; country names only if that runs past 160 characters). The
  editor hides the Destination text box, and the API rebuilds the name on every
  save, so the two can't disagree. Staff type the destination only for a plan
  with no stops.

- Proposals show the stops under the trip name. Packs and their PDF show them in
  "Your trip at a glance". Without stops, documents look as they did.
- Changing stops is not a material proposal change.
- Stops added only in a pack survive a proposal update. If the proposal lists its
  own, those are used.
- No migration is needed. Older builds reject revisions saved with stops, so roll
  forward once staff use them.

**Website map.** The travel footprint accepts every country. Countries too small
for the map outline are drawn as a point
(`apps/travel-with-ease-web/src/lib/footprint-small-countries.json`). Antarctica
is outside the map and appears in the list only.
