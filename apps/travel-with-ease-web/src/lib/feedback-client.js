// The feedback link lives in the URL fragment, so it never reaches a server
// log, analytics or a referrer. It opens one traveller's feedback form only.
const tokenPattern = /^f1\.[0-9a-f-]{36}\.[1-9][0-9]{0,4}\.[0-9]{10}\.[A-Za-z0-9_-]{43}$/;
export function feedbackTokenFromHash(hash) {
  if (typeof hash !== "string" || !hash.startsWith("#")) return "";
  const tokens = new URLSearchParams(hash.slice(1)).getAll("t");
  return tokens.length === 1 && tokenPattern.test(tokens[0]) ? tokens[0] : "";
}
export async function feedbackRequest(base, action, payload, signal, fetcher = fetch) {
  if (!["context", "submit", "withdraw"].includes(action)) throw new Error("Unknown feedback action.");
  const response = await fetcher(base.replace(/\/$/, "") + "/api/public/feedback/" + action, {
    method: "POST", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal,
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.data) {
    const error = new Error(json?.error?.message || "We couldn’t reach Travel With Ease. Please try again.");
    error.status = response.status;
    throw error;
  }
  return json.data;
}
// "21 March 2027": the last day the link works, in Ghana time.
export const feedbackClosingDate = value => value
  ? new Intl.DateTimeFormat("en-GH", { dateStyle: "long", timeZone: "UTC" }).format(new Date(new Date(value).getTime() - 1000)) : null;
