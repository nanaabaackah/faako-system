// Formatting shared by the client document and the CMS preview. Dates in the
// projection are calendar dates; render them in UTC so no day shifts.
export function travelMoney(amountMinor: number, currency: string): string {
  const format = new Intl.NumberFormat("en-GH", { style: "currency", currency });
  return format.format(amountMinor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

// Dining price levels (1–4) use the sign of the trip's currency, e.g. ₵₵ for
// GHS or $$ for USD. Amounts are never converted. Currencies without a single-
// character sign fall back to words.
export function travelPriceSymbol(currency?: string): string | null {
  if (!currency || !/^[A-Z]{3}$/.test(currency)) return null;
  try {
    const sign = new Intl.NumberFormat("en-GH", { style: "currency", currency, currencyDisplay: "narrowSymbol" })
      .formatToParts(0).find(part => part.type === "currency")?.value.replace(/^[A-Z]+(?=[^A-Z\s])/, "") || "";
    return [...sign].length === 1 ? sign : null;
  } catch {
    return null;
  }
}

export function travelPriceLevel(level: number, currency?: string): string {
  const sign = travelPriceSymbol(currency);
  return sign ? sign.repeat(level) : "Price " + level + " of 4";
}

export function travelDate(date: string): string {
  return new Intl.DateTimeFormat("en-GH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

export function travelDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-GH", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(value)) + " UTC";
}

// Flight times are the airport's clock. The offset appears only once the zone is
// known: older records end in "Z" as a placeholder, not as UTC.
export function travelLocalDateTime(value: string, timeZone?: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Intl.DateTimeFormat("en-GH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(match[1] + "T00:00:00Z"));
  const time = date + " · " + match[2];
  if (match[3] === "Z" && !timeZone) return time;
  return time + " " + (match[3] === "Z" ? "UTC" : "UTC" + match[3]);
}

export function travelUpdatedDate(value: string): string {
  return new Intl.DateTimeFormat("en-GH", { dateStyle: "medium", timeZone: "Africa/Accra" }).format(new Date(value));
}

export function travelAccessUntil(expiresAt: string): string {
  const expiry = new Date(expiresAt).getTime();
  return Number.isFinite(expiry) ? new Intl.DateTimeFormat("en-GH", { dateStyle: "long", timeZone: "UTC" }).format(new Date(expiry - 1000)) : "";
}

export function travelWeekdayDate(date: string): string {
  return new Intl.DateTimeFormat("en-GH", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

export function travelNights(checkIn: string, checkOut: string): number {
  return Math.max(0, Math.round((Date.parse(checkOut + "T00:00:00Z") - Date.parse(checkIn + "T00:00:00Z")) / 86400000));
}

// Flight duration from the offset-aware departure and arrival times.
export function travelDuration(departure: string, arrival: string): string {
  const minutes = Math.round((Date.parse(arrival) - Date.parse(departure)) / 60000);
  if (!Number.isFinite(minutes) || minutes <= 0) return "";
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours ? hours + "h" : "", rest ? rest + "m" : ""].filter(Boolean).join(" ");
}

// The planned stops, or the trip's destination when none are listed.
export function travelDestinations(trip: { destination: string; destinations?: string[] }): [string, string] {
  if (!trip.destinations?.length) return ["Destination", trip.destination];
  return [trip.destinations.length > 1 ? "Destinations" : "Destination", trip.destinations.join(" · ")];
}
