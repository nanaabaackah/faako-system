import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  API_ORIGIN_MARKER,
  DEFAULT_API_ORIGIN,
  fillApiOrigin,
  resolveApiOrigin,
} from "../vite/apiConnectSrc.mjs";

test("RB-27: the CSP names the API origin this build talks to", () => {
  assert.equal(resolveApiOrigin({}), DEFAULT_API_ORIGIN);
  assert.equal(
    resolveApiOrigin({ VITE_API_BASE_URL: "https://staging-api.reebspartythemes.com/api/" }),
    "https://staging-api.reebspartythemes.com",
  );
  assert.equal(
    resolveApiOrigin({ VITE_BACKEND_BASE_URL: "http://localhost:8888" }),
    "http://localhost:8888",
  );
  assert.equal(
    resolveApiOrigin({ VITE_API_BASE_URL: "https://portal.reebspartythemes.com" }),
    DEFAULT_API_ORIGIN,
    "a frontend host is never the API",
  );
  assert.equal(resolveApiOrigin({ VITE_API_BASE_URL: "javascript:alert(1)" }), DEFAULT_API_ORIGIN);
});

test("RB-27: a _headers file without the marker fails the build", () => {
  assert.throws(() => fillApiOrigin("connect-src 'self'"), /Missing __API_ORIGIN__/);
  assert.equal(
    fillApiOrigin(`connect-src 'self' ${API_ORIGIN_MARKER}`, {}),
    `connect-src 'self' ${DEFAULT_API_ORIGIN}`,
  );
});

// The portal joins this list in its own release, with its _headers change.
for (const app of ["reebs-website"]) {
  test(`RB-27: ${app} connect-src no longer allows any https: origin or localhost`, () => {
    const headers = readFileSync(new URL(`../../apps/${app}/public/_headers`, import.meta.url), "utf8");
    const connectSrc = headers.match(/connect-src([^;]*)/)?.[1] || "";
    assert.match(connectSrc, /__API_ORIGIN__/);
    assert.doesNotMatch(connectSrc, /\shttps:(\s|$)|localhost|\sws:|\swss:/);
    const build = JSON.parse(readFileSync(new URL(`../../apps/${app}/package.json`, import.meta.url), "utf8")).scripts.build;
    assert.match(build, /scripts\/vite\/apiConnectSrc\.mjs dist/);
  });
}
