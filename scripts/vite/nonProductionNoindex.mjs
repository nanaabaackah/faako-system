// Keeps staging and preview copies of public sites out of search engines.
// Cloudflare Pages builds every branch; only the production branch may be indexed.
// Local builds (no CF_PAGES) are left untouched so tests see the real output.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PRODUCTION_BRANCH = "main";
export const NOINDEX_VALUE = "noindex, nofollow, noarchive";

export const isNonProductionPagesBuild = (env = process.env) => {
  if (env.CF_PAGES !== "1") return false;
  // Fail loudly rather than guess: guessing wrong either de-indexes
  // production or lets staging be indexed.
  if (!env.CF_PAGES_BRANCH) {
    throw new Error("CF_PAGES_BRANCH is missing, so this Pages build cannot be classified as production or not.");
  }
  return env.CF_PAGES_BRANCH !== PRODUCTION_BRANCH;
};

const readOptional = async (file) => {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
};

export async function applyNonProductionNoindex(distDirectory, env = process.env) {
  if (!isNonProductionPagesBuild(env)) return false;
  const headersPath = path.join(distDirectory, "_headers");
  const existing = await readOptional(headersPath);
  await writeFile(headersPath, `/*\n  X-Robots-Tag: ${NOINDEX_VALUE}\n\n${existing}`, "utf8");
  await writeFile(path.join(distDirectory, "robots.txt"), "User-agent: *\nDisallow: /\n", "utf8");
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) {
    console.error("Usage: node nonProductionNoindex.mjs <dist directory>");
    process.exit(1);
  }
  const applied = await applyNonProductionNoindex(path.resolve(target));
  console.log(applied
    ? `Marked ${target} as not indexable (branch ${process.env.CF_PAGES_BRANCH}).`
    : "Indexing rules left unchanged (production or local build).");
}
