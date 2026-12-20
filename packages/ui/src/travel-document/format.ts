// Formatting shared by the client document and the CMS preview. Dates in the
// projection are calendar dates; render them in UTC so no day shifts.
export function travelMoney(amountMinor: number, currency: string): string {
  const format = new Intl.NumberFormat("en-GH", { style: "currency", currency });
  return format.format(amountMinor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

export function travelDate(date: string): string {
  return new Intl.DateTimeFormat("en-GH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

export function travelDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-GH", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(value)) + " UTC";
}

// Flight times keep the offset they were entered with instead of converting.
export function travelLocalDateTime(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Intl.DateTimeFormat("en-GH", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(match[1] + "T00:00:00Z"));
  return date + " · " + match[2] + " " + (match[3] === "Z" ? "UTC" : "UTC" + match[3]);
}

export function travelUpdatedDate(value: string): string {
  return new Intl.DateTimeFormat("en-GH", { dateStyle: "medium", timeZone: "Africa/Accra" }).format(new Date(value));
}

export function travelAccessUntil(expiresAt: string): string {
  const expiry = new Date(expiresAt).getTime();
  return Number.isFinite(expiry) ? new Intl.DateTimeFormat("en-GH", { dateStyle: "long", timeZone: "UTC" }).format(new Date(expiry - 1000)) : "";
}
