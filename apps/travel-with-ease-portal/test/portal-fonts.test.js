import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { portalFonts, preparePortalFonts } from "../scripts/prepare-portal-fonts.mjs";

const portal = new URL("../", import.meta.url);

test("portal fonts and their licences are committed with the pinned bytes, so CI never downloads them", async () => {
  await preparePortalFonts();
  const tracked = execFileSync("git", ["ls-files", "-s", "public/fonts/twe"], { cwd: portal, encoding: "utf8" })
    .trim().split("\n").map(line => { const [, blob, , path] = line.split(/\s+/); return [path.split("/").at(-1), blob]; });
  assert.deepEqual(Object.fromEntries(tracked), Object.fromEntries(portalFonts.map(([, file, hash]) => [file, hash])));
  const script = await readFile(new URL("scripts/prepare-portal-fonts.mjs", portal), "utf8");
  assert.doesNotMatch(script, /\bfetch\(/, "Starting the portal must not need the network");
});
