const plain = value => value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
// Names people type that the official name does not contain.
const aliases = { AE: "uae", CD: "drc", CI: "cote d ivoire", CV: "cabo verde", CZ: "czechia", GB: "uk britain england scotland wales", MM: "burma", MO: "macau", NL: "holland", SZ: "swaziland", TL: "timor leste", TR: "turkiye", TZ: "zanzibar", US: "usa america" };

export function searchCountries(countries, query) {
  const text = plain(query);
  if (!text) return countries;
  const rank = country => {
    const name = plain(country.name).replace(/^the /, "");
    if (country.code.toLowerCase() === text || name === text || ` ${aliases[country.code]} `.includes(` ${text} `)) return 0;
    if (name.startsWith(text)) return 1;
    if (` ${name} ${aliases[country.code] || ""}`.includes(` ${text}`)) return 2;
    return name.includes(text) ? 3 : 9;
  };
  return countries.map(country => [rank(country), country]).filter(([value]) => value < 9).sort((a, b) => a[0] - b[0]).map(([, country]) => country);
}
