export function proposalLinkFromHash(hash, mode = "proposal") {
  if (typeof hash !== "string" || !hash.startsWith("#")) return "";
  const params = new URLSearchParams(hash.slice(1));
  const tokens = params.getAll("access");
  if (tokens.length !== 1) return "";
  const token = tokens[0];
  // v1/p1 links carry a fixed expiry; v2/p2 links stay stable across amendments.
  const pattern = mode === "pack" ? /^(?:p1\.[0-9a-f-]{36}\.[0-9]{10,12}|p2\.[0-9a-f-]{36})\.[A-Za-z0-9_-]{43}$/ : /^(?:v1\.[0-9a-f-]{36}\.[0-9]{10}|v2\.[0-9a-f-]{36})\.[A-Za-z0-9_-]{43}$/;
  return pattern.test(token || "") ? token : "";
}
export const normalizeVerificationCode = value => String(value).replace(/[^0-9]/g, "").slice(0,6);
export function proposalMoney(amount,currency) {
  const format=new Intl.NumberFormat("en-GH",{style:"currency",currency});
  return format.format(amount / 10 ** format.resolvedOptions().maximumFractionDigits);
}
export function proposalDate(date) {
  return new Intl.DateTimeFormat("en-GH",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(date+"T00:00:00Z"));
}
export async function proposalRequest(base, action, payload, signal, fetcher=fetch, mode="proposal") {
  const actions = mode === "pack" ? ["view","request-code","verify-code"] : ["view","request-code","verify-code","decision"];
  if (!actions.includes(action)) throw new Error("Unknown private client action.");
  const namespace = mode === "pack" ? "travel-packs" : "proposals";
  const response=await fetcher(base.replace(/\/$/,"")+"/api/public/"+namespace+"/"+action,{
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

export function packAccessUntil(expiresAt) {
  const expiry=new Date(expiresAt).getTime();
  return Number.isFinite(expiry)?new Intl.DateTimeFormat("en-GH",{dateStyle:"long",timeZone:"UTC"}).format(new Date(expiry-1000)):"";
}

const documentExtensions={"application/pdf":".pdf","image/jpeg":".jpg","image/png":".png"};
export async function fetchPackDocument(base,link,entry,signal,fetcher=fetch) {
  const response=await fetcher(base.replace(/\/$/,"")+"/api/public/travel-packs/document",{
    method:"POST",credentials:"include",cache:"no-store",referrerPolicy:"no-referrer",
    headers:{"Content-Type":"application/json"},body:JSON.stringify({link,entryId:entry.id}),signal,
  });
  if(!response.ok){
    const error=new Error("Document unavailable. Please try again.");
    error.status=response.status;throw error;
  }
  const mime=response.headers.get("content-type")?.split(";")[0];
  if(!documentExtensions[mime]||mime!==entry.mimeType)throw new Error("Document format is invalid.");
  const blob=await response.blob();
  if(blob.size!==entry.byteSize||blob.size>25*1024*1024)throw new Error("Document size is invalid.");
  const name=String(entry.label||"Travel document").replace(/[\\/:*?"<>|]/g,"_").split("").map(char=>char.charCodeAt(0)<32?"_":char).join("").slice(0,120).trim()||"Travel document";
  return {blob,fileName:name.toLowerCase().endsWith(documentExtensions[mime])?name:name+documentExtensions[mime]};
}

export async function fetchPackPhoto(base,link,imageRef,signal,fetcher=fetch) {
  const response=await fetcher(base.replace(/\/$/,"")+"/api/public/travel-packs/image",{
    method:"POST",credentials:"include",cache:"no-store",referrerPolicy:"no-referrer",
    headers:{"Content-Type":"application/json"},body:JSON.stringify({link,imageRef}),signal,
  });
  if(!response.ok){const error=new Error("Photo unavailable.");error.status=response.status;throw error;}
  if(response.headers.get("content-type")?.split(";")[0]!=="image/webp")throw new Error("Photo format is invalid.");
  const blob=await response.blob();
  if(!blob.size||blob.size>10*1024*1024)throw new Error("Photo size is invalid.");
  return blob;
}
