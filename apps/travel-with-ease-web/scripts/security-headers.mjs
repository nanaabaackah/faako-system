import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Cloudflare Pages ignores longer lines, which would drop the policy.
const lineLimit = 2000;

/** Hash every script written into a page. External files and JSON-LD need none. */
export function inlineScriptHashes(html) {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(([, attributes]) => !/\ssrc\s*=/i.test(attributes) && !/type\s*=\s*["']?application\/(?:ld\+)?json/i.test(attributes))
    .map(([, , code]) => `'sha256-${createHash("sha256").update(code.replace(/\r\n?/g, "\n")).digest("base64")}'`);
}

export function apiOrigin(value) {
  if (!value) return "";
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("PUBLIC_API_BASE_URL must be a web address.");
  return url.origin;
}

/** Add this build's own scripts and API to each policy in the header file. */
export function completeSecurityHeaders(headers, { hashes, api }) {
  const scripts = [...new Set(hashes)].sort().join(" ");
  const completed = headers
    .replaceAll("script-src 'self'", `script-src 'self'${scripts ? ` ${scripts}` : ""}`)
    .replaceAll("connect-src 'self'", `connect-src 'self'${api ? ` ${api}` : ""}`);
  for (const line of completed.split("\n")) if (line.length > lineLimit) throw new Error("A security header is longer than Cloudflare Pages allows. Move an inline script to its own file.");
  return completed;
}

export async function writeSecurityHeaders(directory, apiBaseUrl) {
  const files = (await readdir(directory, { recursive: true })).filter(name => name.endsWith(".html"));
  const pages = await Promise.all(files.map(name => readFile(path.join(directory, name), "utf8")));
  const file = path.join(directory, "_headers");
  await writeFile(file, completeSecurityHeaders(await readFile(file, "utf8"), {
    hashes: pages.flatMap(inlineScriptHashes), api: apiOrigin(apiBaseUrl),
  }));
}
