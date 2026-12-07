// Search metadata is token data, never markup. Use the same normalisation
// for the build-time index and the browser's queries.
export function normaliseSearchText(value = "") {
  return String(value).toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();
}
