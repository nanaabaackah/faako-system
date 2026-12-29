import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("template copy sends no request unless a content URL is given (WEB-04)", () => {
  const provider = read("../../packages/core/src/templateConfig.tsx");
  assert.doesNotMatch(provider, /fetch\(["'`]\/api\//, "no fixed /api request on every page");
  assert.match(provider, /if \(previewConfig \|\| !contentUrl\) return;/);
  assert.match(provider, /useState<boolean>\(\(\) => !previewConfig && Boolean\(contentUrl\)\)/);
  assert.match(provider, /const savedConfig = contentUrl \? await saveTemplateConfig\(contentUrl, nextConfig\) : nextConfig;/);
  // REEBS has no template content yet (CMS is v2; the API answers {"content":null}),
  // so no island passes a URL and no page spends a request on it.
  for (const file of readdirSync(new URL("../src/components/islands/", import.meta.url))) {
    assert.doesNotMatch(read(`src/components/islands/${file}`), /contentUrl=/, file);
  }
});
