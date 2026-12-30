// Airports with scheduled flights, loaded only when an airport field is used.
let pending;
const fold = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ı", "i").replaceAll("ø", "o").replaceAll("ł", "l").replaceAll("ß", "ss").replaceAll("æ", "ae").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function describe([code, name, city, country, timeZone, size], countries) {
  // "London Heathrow Airport" in London reads better as "Heathrow Airport".
  const short = city && name.startsWith(city + " ") ? name.slice(city.length + 1) : name;
  const shown = /^(?:(?:international|regional|domestic|city|municipal) )*(?:airport|airfield)$/i.test(short) ? name : short;
  const place = city && city !== shown ? city + " – " + shown : shown;
  const countryName = countries.of(country) || country;
  return { code, country, timeZone, size, place, label: `${place} (${code})`, countryName, city: fold(city), words: " " + fold([code, name, city, countryName].join(" ")) };
}

export function loadAirports() {
  pending ||= import("../data/airports.json").then(module => {
    const countries = new Intl.DisplayNames(["en"], { type: "region" });
    return module.default.map(row => describe(row, countries));
  }).catch(error => { pending = undefined; throw error; });
  return pending;
}

// Every typed word must start a word of the code, name, city or country. An
// exact code comes first, then matching cities, then larger airports.
export function searchAirports(airports, query, limit = 40) {
  const text = fold(query), words = text.split(" ").filter(Boolean);
  if (!words.length) return [];
  const rank = airport => (airport.code.toLowerCase() === text ? 0 : airport.city.startsWith(text) ? 10 : 20) + airport.size;
  return airports.filter(airport => words.every(word => airport.words.includes(" " + word)))
    .map(airport => [rank(airport), airport]).sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, airport]) => airport);
}
