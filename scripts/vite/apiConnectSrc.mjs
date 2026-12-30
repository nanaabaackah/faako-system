// Fills __API_ORIGIN__ in a built _headers file with the API origin this build talks to,
// so the CSP connect-src names one API instead of allowing any https: origin (RB-27).
// It resolves the origin the same way the browser code does (packages/core organization.ts):
// VITE_API_BASE_URL, then VITE_BACKEND_BASE_URL, ignoring a frontend host, else production.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const API_ORIGIN_MARKER = "__API_ORIGIN__";
export const DEFAULT_API_ORIGIN = "https://api.reebspartythemes.com";
const FRONTEND_HOSTNAMES = new Set([
  "portal.reebspartythemes.com",
  "reebspartythemes.com",
  "www.reebspartythemes.com",
]);

const originOf = (value) => {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    if (FRONTEND_HOSTNAMES.has(url.hostname.toLowerCase())) return "";
    return url.origin;
  } catch {
    return "";
  }
};

export const resolveApiOrigin = (env = process.env) =>
  originOf(env.VITE_API_BASE_URL) || originOf(env.VITE_BACKEND_BASE_URL) || DEFAULT_API_ORIGIN;

export const fillApiOrigin = (headersText, env = process.env) => {
  const source = String(headersText || "");
  if (!source.includes(API_ORIGIN_MARKER)) {
    throw new Error(`Missing ${API_ORIGIN_MARKER} in _headers; the CSP connect-src would be incomplete.`);
  }
  return source.replaceAll(API_ORIGIN_MARKER, resolveApiOrigin(env));
};

export async function applyApiOrigin(distDirectory, env = process.env) {
  const headersPath = path.join(distDirectory, "_headers");
  const filled = fillApiOrigin(await readFile(headersPath, "utf8"), env);
  await writeFile(headersPath, filled, "utf8");
  return resolveApiOrigin(env);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) {
    console.error("Usage: node scripts/vite/apiConnectSrc.mjs <distDirectory>");
    process.exitCode = 1;
  } else {
    const origin = await applyApiOrigin(path.resolve(target));
    console.log(`CSP connect-src API origin: ${origin}`);
  }
}
