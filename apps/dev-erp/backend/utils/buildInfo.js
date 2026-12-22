import { readFileSync } from "node:fs";
import process from "node:process";

const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

/** Which release is running. The commit is null outside Railway. */
export const getBuildInfo = (env = process.env) => ({
  version,
  commit: /^[0-9a-f]{7,40}$/i.test(env.RAILWAY_GIT_COMMIT_SHA || "") ? env.RAILWAY_GIT_COMMIT_SHA.slice(0, 9) : null,
});
