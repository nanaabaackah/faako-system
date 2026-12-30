import { setPlaceTimeZone } from "@faako/validation";

const zoneOf = (airports, code) => airports.find(airport => airport.code === code)?.timeZone;
// A zone that differs from the airport's own was chosen by staff, so keep it.
const zoneIsSuggested = (airports, place) => !place.timeZone || place.timeZone === zoneOf(airports, place.code);

// The clock time never changes with the airport; only its zone is suggested.
export function chooseAirport(airports, place, airport) {
  const next = { ...place, location: airport.place, code: airport.code };
  return zoneIsSuggested(airports, place) ? setPlaceTimeZone(next, airport.timeZone || undefined) : next;
}

// An airport outside the list: its code and zone are no longer known.
export function typeAirport(airports, place, location) {
  if (location === place.location) return place;
  const next = { ...place, location };
  delete next.code;
  return zoneIsSuggested(airports, place) && place.code ? setPlaceTimeZone(next, undefined) : next;
}

export function zoneHint(airports, place) {
  const zone = zoneOf(airports, place.code);
  return zone && place.timeZone && zone !== place.timeZone ? `${place.code} uses ${zone.replaceAll("_", " ")}` : undefined;
}
