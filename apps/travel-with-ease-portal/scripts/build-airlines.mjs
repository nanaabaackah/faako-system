// Regenerates src/data/airlines.json. Run only to refresh the list:
//   node scripts/build-airlines.mjs <wikidata-airlines.csv>
// Source: Wikidata (CC0 1.0, public domain dedication), exported as CSV from
// https://query.wikidata.org with this query:
//
//   SELECT ?airline ?iata ?icao ?name ?country WHERE {
//     ?airline wdt:P229 ?iata .
//     FILTER NOT EXISTS { ?airline wdt:P576 ?ended }
//     OPTIONAL { ?airline wdt:P230 ?icao }
//     OPTIONAL { ?airline wdt:P17 ?c . ?c wdt:P297 ?country }
//     ?airline rdfs:label ?name FILTER(LANG(?name) = "en")
//   }
//
// Review the diff of src/data/airlines.json before committing it.
import { readFile, writeFile } from "node:fs/promises";

const [csvPath] = process.argv.slice(2);
if (!csvPath) throw new Error("Usage: build-airlines.mjs <wikidata-airlines.csv>");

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

// Freight, helicopter, charter-only and training operators are not airlines a
// traveller books. Keep "Shuttle": Norwegian Air Shuttle is a passenger airline.
const notPassenger = /cargo|freight|logistics|helicopter|courier|parcel|charter|executive|flight training|academy|ambulance|medevac/i;
// Reviewed corrections where Wikidata has the wrong airline on a code or none.
const removals = new Set(["AW|CHC Airways"]);
const additions = [
  ["AW", "Africa World Airlines", "GH"],
  ["UR", "Uganda Airlines", "UG"],
];

const rows = parseCsv(await readFile(csvPath, "utf8"));
const airlines = new Map();
for (const row of rows) {
  const code = row.iata.trim().toUpperCase(), name = row.name.trim().replace(/\s+/g, " "), country = (row.country || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{2}$/.test(code) || !name || name.length > 120 || notPassenger.test(name) || removals.has(`${code}|${name}`)) continue;
  const key = `${code}|${name.toLowerCase()}`;
  if (!airlines.has(key) || (!airlines.get(key)[2] && country)) airlines.set(key, [code, name, /^[A-Z]{2}$/.test(country) ? country : ""]);
}
for (const [code, name, country] of additions) airlines.set(`${code}|${name.toLowerCase()}`, [code, name, country]);
const list = [...airlines.values()].sort((a, b) => a[1].localeCompare(b[1], "en") || a[0].localeCompare(b[0]));
await writeFile(new URL("../src/data/airlines.json", import.meta.url), "[\n" + list.map(row => JSON.stringify(row)).join(",\n") + "\n]\n");
console.log(`${list.length} airlines written.`);
