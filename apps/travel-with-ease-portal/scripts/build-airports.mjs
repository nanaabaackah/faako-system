// Regenerates src/data/airports.json. Run only to refresh the list:
//   node scripts/build-airports.mjs <airports.csv> <airports.json> <zone.tab>
// Sources: OurAirports airports.csv (public domain) for airports with scheduled
// service; mwgg/Airports airports.json (MIT) for time zones; IANA zone.tab
// (public domain) to reject a zone that does not belong to the country.
import { readFile, writeFile } from "node:fs/promises";

const [csvPath, zonesPath, tabPath] = process.argv.slice(2);
if (!tabPath) throw new Error("Usage: build-airports.mjs <airports.csv> <airports.json> <zone.tab>");

function parseCsv(text) {
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i], row = rows.at(-1);
    if (quoted) { if (char !== '"') row[row.length - 1] += char; else if (text[i + 1] === '"') { row[row.length - 1] += char; i += 1; } else quoted = false; }
    else if (char === '"') quoted = true;
    else if (char === ",") row.push("");
    else if (char === "\n") rows.push([""]);
    else if (char !== "\r") row[row.length - 1] += char;
  }
  const [head, ...body] = rows;
  return body.filter(row => row.length === head.length).map(row => Object.fromEntries(head.map((key, index) => [key, row[index]])));
}

// The city travellers know, where the source names a suburb or local spelling.
const cities = { ACC: "Accra", ATH: "Athens", AVV: "Melbourne", BGY: "Milan", BRU: "Brussels", BSL: "Basel", BVA: "Paris", CFU: "Corfu", CGN: "Cologne", CIA: "Rome", CDG: "Paris", CPH: "Copenhagen", CRL: "Brussels", DMK: "Bangkok", DPS: "Denpasar, Bali", DUS: "Düsseldorf", EDI: "Edinburgh", EMA: "Nottingham", EWR: "New York", FCO: "Rome", FLR: "Florence", GOA: "Genoa", GRU: "São Paulo", GVA: "Geneva", HND: "Tokyo", IAD: "Washington", IOM: "Isle of Man", IST: "Istanbul", JFK: "New York", KEF: "Reykjavik", KUL: "Kuala Lumpur", LCY: "London", LGA: "New York", LGW: "London", LHR: "London", LIN: "Milan", LTN: "London", LYS: "Lyon", MRS: "Marseille", MUC: "Munich", MXP: "Milan", NAP: "Naples", NRT: "Tokyo", ORY: "Paris", SAW: "Istanbul", SEN: "London", STN: "London", SVO: "Moscow", TPE: "Taipei", TRN: "Turin", TRS: "Trieste", VCE: "Venice", VRN: "Verona", ZNZ: "Zanzibar", ZRH: "Zurich" };
// Border airports where the source has the neighbouring country's zone.
const zoneFixes = { CXI: "Pacific/Kiritimati", GOM: "Africa/Lubumbashi", IGU: "America/Sao_Paulo", MLN: "Africa/Ceuta", NRN: "Europe/Berlin", PRN: "Europe/Belgrade", TIJ: "America/Tijuana", YAM: "America/Toronto", YXX: "America/Vancouver" };

const countryZones = {};
for (const line of (await readFile(tabPath, "utf8")).split("\n")) if (line && !line.startsWith("#")) { const [code, , zone] = line.split("\t"); (countryZones[code] ||= []).push(zone); }
const suggested = Object.fromEntries(Object.values(JSON.parse(await readFile(zonesPath, "utf8"))).filter(item => item.iata).map(item => [item.iata, item.tz]));
const offset = zone => { const at = new Date("2027-01-15T00:00:00Z"); return (Date.parse(at.toLocaleString("en-US", { timeZone: zone }) + " UTC") - at) / 3600000; };

function zoneFor(row) {
  const code = row.iata_code, zones = countryZones[row.iso_country] || [];
  if (zoneFixes[code]) return zoneFixes[code];
  if (zones.length === 1) return zones[0];
  // China keeps Beijing time nationally; only Xinjiang also uses local time.
  if (row.iso_country === "CN" && row.iso_region !== "CN-XJ" && row.iso_region !== "CN-65") return "Asia/Shanghai";
  const zone = suggested[code];
  if (!zones.includes(zone)) return "";
  // A reused code can point at another airport in the same country.
  return row.iso_country !== "CN" && Math.abs(offset(zone) - Number(row.longitude_deg) / 15) > 3 ? "" : zone;
}

const size = { large_airport: 0, medium_airport: 1 };
const airports = parseCsv(await readFile(csvPath, "utf8"))
  .filter(row => row.scheduled_service === "yes" && /^[A-Z]{3}$/.test(row.iata_code) && row.type !== "closed")
  .map(row => [row.iata_code, row.name.trim().replaceAll("İ", "I"), cities[row.iata_code] || row.municipality.split(/\s*[(/,]/)[0].trim(), row.iso_country, zoneFor(row), size[row.type] ?? 2])
  .sort((a, b) => a[5] - b[5] || a[0].localeCompare(b[0]));
if (airports.length < 3000 || new Set(airports.map(item => item[0])).size !== airports.length) throw new Error("Unexpected airport source data.");
await writeFile(new URL("../src/data/airports.json", import.meta.url), "[\n" + airports.map(item => JSON.stringify(item)).join(",\n") + "\n]\n");
console.log(airports.length, "airports;", airports.filter(item => !item[4]).length, "without a time zone");
