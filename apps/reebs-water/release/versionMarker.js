import { readFileSync } from "node:fs";

// /version.json identifies the deployed Water build: its product SemVer and the
// exact source commit. Cloudflare Pages sets CF_PAGES_COMMIT_SHA; CI sets
// GITHUB_SHA. Anything that is not a hexadecimal commit id is left out.
const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/i;

export const resolveBuildCommit = (env = {}) =>
  [env.CF_PAGES_COMMIT_SHA, env.GITHUB_SHA]
    .map((value) => String(value || "").trim().toLowerCase())
    .find((value) => COMMIT_PATTERN.test(value)) || null;

export const buildVersionMarker = ({ version, env = {} }) => ({
  app: "reebs-water",
  version: String(version),
  commit: resolveBuildCommit(env),
});

export const waterVersionMarker = (env = process.env) => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  return {
    name: "reebs-water-version-marker",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: `${JSON.stringify(buildVersionMarker({ version, env }), null, 2)}\n`,
      });
    },
  };
};
