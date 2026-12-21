// Apply the same bounded body budget at the API and standalone portal proxy.
export const TRAVEL_PLAN_JSON_LIMIT = "1mb";
export const isTravelPlanWrite = (method, pathname) =>
  method === "POST" && /^\/api\/agent\/travel-plans(?:\/TP-[A-F0-9]{12}\/(?:draft|client-preview))?\/?$/.test(pathname);
