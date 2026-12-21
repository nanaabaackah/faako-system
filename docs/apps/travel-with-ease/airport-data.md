# Airport list

The travel plan builder searches 4,134 airports with scheduled flights by code,
name, city or country. Choosing one fills the airport, its code and its time
zone. The typed clock time never changes. A time zone chosen by staff is kept,
with a hint when it differs from the airport's own. Airports outside the list
can be typed.

- Data: `apps/travel-with-ease-portal/src/data/airports.json`, generated on
  21 December 2026. It is a separate chunk (about 83 KB compressed) fetched when
  an airport field is first used. No API key or paid service is involved.
- Sources: OurAirports (public domain), mwgg/Airports (MIT, time zones only) and
  the IANA `zone.tab` (public domain).
- A zone outside the airport's country, or far from its longitude, is dropped.
  241 small airports therefore have no suggested zone and staff choose it.
- Refresh with `scripts/build-airports.mjs` in the portal, then run its tests and
  review the diff. Saved travel plans hold their own copy and do not change.
