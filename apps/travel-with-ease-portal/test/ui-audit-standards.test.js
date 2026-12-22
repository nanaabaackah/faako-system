import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const portal = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

const tokenMap = (source, name) => {
  const block = source.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\n\\};`))[1];
  return Object.fromEntries([...block.matchAll(/"(--sys-[a-z-]+)":\s*"([^"]+)"/g)].map(([, key, value]) => [key, value]));
};

test("CMS light and dark themes define the same tokens, including status colours", () => {
  const source = portal("lib/admin-theme.js");
  const light = tokenMap(source, "light"), dark = tokenMap(source, "dark");
  assert.deepEqual(Object.keys(dark).sort(), Object.keys(light).sort());
  for (const tone of ["success", "warning", "danger", "info"]) {
    assert.ok(dark[`--sys-${tone}-soft`], `dark ${tone} surface`);
    assert.notEqual(dark[`--sys-${tone}-soft`], light[`--sys-${tone}-soft`]);
  }
  const appSystem = readFileSync(new URL("../appSystem.js", import.meta.url), "utf8");
  for (const [key, value] of Object.entries(light).filter(([key]) => /success|warning|danger|info/.test(key))) {
    assert.ok(appSystem.includes(`"${key}": "${value}"`), `${key} matches appSystem`);
  }
});

test("status chips and clickable cards use shared tokens", () => {
  const plans = portal("styles/travel-plans.css"), global = portal("styles/global.css");
  assert.doesNotMatch(plans, /travel-plan-list__meta > span[^{]*\{[^}]*#(?:e2f2e8|fbeccb|eef1f7)/);
  assert.match(global, /translateY\(var\(--sys-hover-lift\)\)/);
  assert.match(global, /var\(--sys-motion-base\) var\(--sys-ease-standard\)/);
});
