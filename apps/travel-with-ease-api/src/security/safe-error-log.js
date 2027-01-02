// Error logs carry only what helps find a fault without exposing anyone:
// the error class, a short machine code (for example a Postgres SQLSTATE or
// ECONNREFUSED), the route pattern and the request ID. Error messages,
// stacks, raw URLs, query strings and request bodies are never logged,
// because they can hold names, email addresses, amounts or link secrets.

const SAFE_TOKEN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
// Every router is mounted on fixed lowercase words (/api/agent/travel-plans),
// never on a parameter, so only such segments are kept from the real URL.
const MOUNT_SEGMENT = /^[a-z][a-z0-9-]{0,39}$/;

const safeToken = (value) => {
  const text = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  return typeof text === "string" && SAFE_TOKEN.test(text) ? text : null;
};

export function safeErrorFields(error) {
  const named = typeof error?.name === "string" && error.name !== "Error" ? error.name : error?.constructor?.name;
  const errorName = safeToken(named) || "Error";
  const errorCode = safeToken(error?.code);
  return errorCode ? { errorName, errorCode } : { errorName };
}

// The pattern the request matched, such as /api/agent/travel-plans/:reference.
// Express 5 clears req.baseUrl before the app-level error handler runs, so the
// mount prefix is rebuilt from the leading URL segments the pattern does not
// cover. Anything that is not a fixed mount word is dropped.
export function routePattern(req) {
  const pattern = req?.route?.path;
  if (typeof pattern !== "string") return "unmatched";
  const routeSegments = pattern.split("/").filter(Boolean);
  const pathSegments = String(req.originalUrl || req.url || "").split("?")[0].split("/").filter(Boolean);
  const prefix = pathSegments.slice(0, Math.max(0, pathSegments.length - routeSegments.length));
  const segments = prefix.every((segment) => MOUNT_SEGMENT.test(segment)) ? [...prefix, ...routeSegments] : routeSegments;
  return `/${segments.join("/")}`.slice(0, 200);
}

export const requestFailureFields = (req, error) => ({
  requestId: req?.requestId,
  method: safeToken(req?.method) || "unknown",
  route: routePattern(req),
  ...safeErrorFields(error),
});
