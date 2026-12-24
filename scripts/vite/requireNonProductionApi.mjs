// Stops a staging or preview build from silently talking to a live API.
// Several apps fall back to their production API when no address is set, so a
// missing Cloudflare variable on a non-production branch would point staging at
// real data. On a Cloudflare Pages build of any branch other than main, this
// requires an API address and rejects the app's production API hosts.
// Builds of main and local builds are unaffected.
//
// Usage: node requireNonProductionApi.mjs --production-host <host> [...] <VAR> [...]
// Variables are checked in order and the first non-empty one is used, matching
// the apps' own lookup order.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isNonProductionPagesBuild } from "./nonProductionNoindex.mjs";

export function checkNonProductionApi({ env = process.env, variables, productionHosts }) {
  if (!variables?.length || !productionHosts?.length) {
    throw new Error("Name at least one API variable and one production host.");
  }
  if (!isNonProductionPagesBuild(env)) return { checked: false };

  const name = variables.find((variable) => String(env[variable] ?? "").trim());
  if (!name) {
    throw new Error(`Branch ${env.CF_PAGES_BRANCH} has no API address (${variables.join(" or ")}), so the app would fall back to its live API. Set it to the staging API in this Cloudflare project's settings.`);
  }
  let host;
  try {
    host = new URL(String(env[name]).trim()).hostname.toLowerCase();
  } catch {
    throw new Error(`${name} on branch ${env.CF_PAGES_BRANCH} is not a full URL.`);
  }
  if (productionHosts.map((value) => value.toLowerCase()).includes(host)) {
    throw new Error(`${name} on branch ${env.CF_PAGES_BRANCH} points at the live API (${host}). Use the staging API for non-production builds.`);
  }
  return { checked: true, variable: name, host };
}

export const parseArguments = (args) => {
  const productionHosts = [];
  const variables = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--production-host") productionHosts.push(args[(index += 1)]);
    else variables.push(args[index]);
  }
  return { productionHosts: productionHosts.filter(Boolean), variables };
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = checkNonProductionApi(parseArguments(process.argv.slice(2)));
    console.log(result.checked
      ? `Non-production API check passed: ${result.variable} -> ${result.host}.`
      : "Non-production API check skipped (production or local build).");
  } catch (error) {
    console.error(`Non-production API check failed: ${error.message}`);
    process.exit(1);
  }
}
