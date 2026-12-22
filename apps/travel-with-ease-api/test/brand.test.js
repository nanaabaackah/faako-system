import test from "node:test";
import assert from "node:assert/strict";
import { accentText, brandColors, brandContrastChecks, brandCssVariables, contrastRatio } from "../src/content/brand.js";
import { contentBodySchema } from "../src/content/schema.js";
import { assertImageLayoutAuthority } from "../src/content/image-layout-authority.js";

const body = branding => ({ heading: "Brand", body: "", seoTitle: "Brand", seoDescription: "Brand settings", branding });

test("the approved TWE brand is the default and adds no overrides", () => {
  assert.deepEqual(brandColors({}), { primary: "#010c33", accent: "#d8b56a", background: "#f4ede3", text: "#091331" });
  assert.equal(brandCssVariables({}), "");
  assert.equal(brandCssVariables({ colors: { primary: "#010C33" }, buttonShape: "rounded" }), "");
  assert.equal(accentText(brandColors({})), "#77551b");
  assert.ok(brandContrastChecks({}).every(check => check.passes));
});

test("contrast ratios follow WCAG 2", () => {
  assert.equal(contrastRatio("#000000", "#ffffff"), 21);
  assert.equal(contrastRatio("#ffffff", "#ffffff"), 1);
  assert.equal(contrastRatio("#767676", "#ffffff"), 4.54);
});

test("custom colours and buttons become website variables", () => {
  const css = brandCssVariables({ colors: { primary: "#123456", accent: "#c08a2e" }, buttonShape: "pill" });
  assert.match(css, /--brand-navy: #123456;/);
  assert.match(css, /--brand-gold: #c08a2e;/);
  assert.match(css, /--brand-gold-deep: #[0-9a-f]{6};/);
  assert.match(css, /--twe-radius-button: 999px;/);
  assert.doesNotMatch(css, /--brand-cream|--text:/);
  const deep = css.match(/--brand-gold-deep: (#[0-9a-f]{6})/)[1];
  assert.ok(contrastRatio(deep, "#f4ede3") >= 4.5);
  assert.match(brandCssVariables({ buttonShape: "pill", buttonRadius: 12 }), /--twe-radius-button: 12px;/);
});

test("saved brand colours must be valid HEX and readable", () => {
  assert.equal(contentBodySchema.safeParse(body({ colors: { primary: "#123456" }, buttonShape: "square" })).success, true);
  assert.equal(contentBodySchema.safeParse(body({ colors: { primary: "navy" } })).success, false);
  assert.equal(contentBodySchema.safeParse(body({ colors: { tertiary: "#123456" } })).success, false);
  const unreadable = contentBodySchema.safeParse(body({ colors: { text: "#d9d2c8" } }));
  assert.equal(unreadable.success, false);
  assert.match(unreadable.error.issues[0].message, /Text on background needs a contrast of at least 4.5:1/);
  assert.equal(contentBodySchema.safeParse(body({ buttonRadius: 30 })).success, false);
});

test("only Superadmin can set an exact button radius", () => {
  const previous = contentBodySchema.parse(body({}));
  const next = contentBodySchema.parse(body({ buttonRadius: 10 }));
  assert.throws(() => assertImageLayoutAuthority(previous, next, { role: "owner" }), { status: 403 });
  assert.doesNotThrow(() => assertImageLayoutAuthority(previous, next, { role: "platform_admin" }));
  assert.doesNotThrow(() => assertImageLayoutAuthority(previous, contentBodySchema.parse(body({ colors: { primary: "#123456" }, buttonShape: "pill" })), { role: "editor" }));
});

test("a draft with unreadable colours says which pair fails", async () => {
  const { default: express } = await import("express");
  const { contentRoutes } = await import("../src/content/routes.js");
  const allow = () => (req, res, next) => next();
  const auth = { requirePermission: allow, requireMutation: (req, res, next) => next() };
  const app = express().use(express.json()).use("/content", contentRoutes({ repository: { save: async () => ({ version: 2 }) }, auth }));
  const server = app.listen(0);
  try {
    const post = async draft => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/content/home/draft`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedVersion: 1, body: draft }) });
      return { status: response.status, json: await response.json() };
    };
    const unreadable = await post(body({ colors: { text: "#d9d2c8" } }));
    assert.equal(unreadable.status, 400);
    assert.match(unreadable.json.error.message, /^Text on background needs a contrast of at least 4.5:1/);
    const invalid = await post({ heading: "Brand" });
    assert.equal(invalid.json.error.message, "Check the content fields.");
  } finally {
    server.close();
  }
});
