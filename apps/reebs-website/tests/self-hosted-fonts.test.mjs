import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("R7: Modak, Baloo 2, Nunito and Inter are served from the website, not Google Fonts", () => {
  const global = read("src/styles/global.css");
  assert.doesNotMatch(global, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.match(global, /@import "\.\/fonts\.css";/);
  const fonts = read("src/styles/fonts.css");
  for (const family of ["Modak", "Baloo 2", "Nunito", "Inter"]) {
    assert.match(fonts, new RegExp(`font-family: '${family}';`), family);
  }
  const files = [...fonts.matchAll(/url\("\/fonts\/([^"]+)"\)/g)].map((match) => match[1]);
  assert.equal(files.length, 8);
  for (const file of files) assert.ok(existsSync(new URL(`../public/fonts/${file}`, import.meta.url)), file);
  assert.equal((fonts.match(/font-display: swap;/g) || []).length, 8);
});

test("R7: each self-hosted font ships with its OFL licence", () => {
  for (const name of ["modak", "baloo-2", "nunito", "inter"]) {
    assert.match(read(`public/fonts/licences/${name}-OFL.txt`), /SIL OPEN FONT LICENSE Version 1\.1/i, name);
  }
});

test("WEB-02: no font comes from another host; the unused Holiday Mango is not loaded", () => {
  const headers = read("public/_headers");
  assert.doesNotMatch(headers, /fonts\.googleapis\.com|fonts\.gstatic\.com|fonts\.cdnfonts\.com/);
  assert.match(headers, /font-src 'self' data:;/);
  assert.match(headers, /style-src 'self' 'unsafe-inline';/);
  assert.doesNotMatch(read("src/styles/global.css"), /cdnfonts|holiday-mango/i);
  assert.equal(existsSync(new URL("../public/fonts/HolidayMango.woff", import.meta.url)), false);
});
