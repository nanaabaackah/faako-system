export function proposalLinkFromHash(hash) {
  const token = new URLSearchParams(String(hash || "").replace(/^#/, "")).get("access");
  return /^v1\.[0-9a-f-]{36}\.[0-9]{10}\.[A-Za-z0-9_-]{43}$/.test(token || "") ? token : "";
}
export const normalizeVerificationCode = value => String(value).replace(/[^0-9]/g, "").slice(0,6);
export function proposalMoney(amount,currency) {
  const format=new Intl.NumberFormat("en-GH",{style:"currency",currency});
  return format.format(amount / 10 ** format.resolvedOptions().maximumFractionDigits);
}
export function proposalDate(date) {
  return new Intl.DateTimeFormat("en-GH",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(date+"T00:00:00Z"));
}
export async function proposalRequest(base, action, payload, signal, fetcher=fetch) {
  if (!["view","request-code","verify-code","decision"].includes(action)) throw new Error("Unknown proposal action.");
  const response=await fetcher(base.replace(/\/$/,"")+"/api/public/proposals/"+action,{
    method:"POST",credentials:"include",cache:"no-store",referrerPolicy:"no-referrer",
    headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal,
  });
  const json=await response.json().catch(()=>null);
  if (!response.ok || !json?.data) {
    const error=new Error(json?.error?.message || "We could not complete the request. Please try again.");
    error.status=response.status;
    throw error;
  }
  return json.data;
}
