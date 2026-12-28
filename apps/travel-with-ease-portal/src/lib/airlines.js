// Passenger airlines with an IATA code (Wikidata, CC0), loaded only when an
// airline field is used. Rows are [code, name, country].
let pending;
const fold = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function describe([code, name, country], countries) {
  const countryName = country ? countries.of(country) || country : "";
  return { code, name, country, countryName, label: `${name} (${code})`, folded: fold(name), words: " " + fold([code, name, countryName].join(" ")) };
}

export function loadAirlines() {
  pending ||= import("../data/airlines.json").then(module => {
    const countries = new Intl.DisplayNames(["en"], { type: "region" });
    return module.default.map(row => describe(row, countries));
  }).catch(error => { pending = undefined; throw error; });
  return pending;
}

// Every typed word must start a word of the code, name or country. An exact
// code comes first, then names that start with the text.
export function searchAirlines(airlines, query, limit = 40) {
  const text = fold(query), words = text.split(" ").filter(Boolean);
  if (!words.length) return [];
  const rank = airline => airline.code.toLowerCase() === text ? 0 : airline.folded.startsWith(text) ? 1 : 2;
  return airlines.filter(airline => words.every(word => airline.words.includes(" " + word)))
    .map(airline => [rank(airline), airline]).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name, "en")).slice(0, limit).map(([, airline]) => airline);
}

// What a flight stores: the airline's name, and its code only when chosen
// from the list. Typed airlines (charters, small carriers) keep just a name.
export const chooseAirline = (flight, airline) => ({ ...flight, carrier: airline.name, carrierCode: airline.code });
export function typeAirline(airlines, flight, text) {
  const value = text.trim().slice(0, 120);
  const byCode = /^[a-z0-9]{2}$/i.test(value) ? airlines.filter(airline => airline.code === value.toUpperCase()) : [];
  if (byCode.length === 1) return chooseAirline(flight, byCode[0]);
  const byName = airlines.find(airline => airline.folded === fold(value));
  if (byName) return chooseAirline(flight, byName);
  const next = { ...flight, carrier: value };
  delete next.carrierCode;
  return next;
}
export const shownAirline = flight => flight.carrierCode && flight.carrier ? `${flight.carrier} (${flight.carrierCode})` : flight.carrier || "";
