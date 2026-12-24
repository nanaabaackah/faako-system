import assert from "node:assert/strict";
import test from "node:test";
import { checkNonProductionApi, parseArguments } from "../vite/requireNonProductionApi.mjs";

const options = {
  variables: ["VITE_API_BASE_URL", "VITE_BACKEND_BASE_URL"],
  productionHosts: ["api.reebspartythemes.com"],
};
const pages = (branch, extra = {}) => ({ CF_PAGES: "1", CF_PAGES_BRANCH: branch, ...extra });

test("production and local builds are not checked", () => {
  assert.deepEqual(checkNonProductionApi({ ...options, env: pages("main") }), { checked: false });
  assert.deepEqual(checkNonProductionApi({ ...options, env: { CF_PAGES_BRANCH: "develop" } }), { checked: false });
});

test("a staging API passes", () => {
  const result = checkNonProductionApi({
    ...options,
    env: pages("develop", { VITE_API_BASE_URL: "https://staging-api.reebspartythemes.com" }),
  });
  assert.deepEqual(result, { checked: true, variable: "VITE_API_BASE_URL", host: "staging-api.reebspartythemes.com" });
});

test("a missing address fails instead of falling back to the live API", () => {
  assert.throws(() => checkNonProductionApi({ ...options, env: pages("develop", { VITE_API_BASE_URL: "  " }) }), /no API address/);
});

test("the live API fails on a non-production branch, in any letter case or with a path", () => {
  for (const value of ["https://api.reebspartythemes.com", "https://API.reebspartythemes.com/api/"]) {
    assert.throws(() => checkNonProductionApi({ ...options, env: pages("feature/x", { VITE_API_BASE_URL: value }) }), /live API/);
  }
});

test("the first configured variable wins, as in the apps", () => {
  assert.throws(() => checkNonProductionApi({
    ...options,
    env: pages("develop", { VITE_API_BASE_URL: "https://api.reebspartythemes.com", VITE_BACKEND_BASE_URL: "https://staging-api.reebspartythemes.com" }),
  }), /live API/);
  assert.equal(checkNonProductionApi({
    ...options,
    env: pages("develop", { VITE_BACKEND_BASE_URL: "https://staging-api.reebspartythemes.com" }),
  }).variable, "VITE_BACKEND_BASE_URL");
});

test("a value that is not a URL fails", () => {
  assert.throws(() => checkNonProductionApi({ ...options, env: pages("develop", { VITE_API_BASE_URL: "staging-api.reebspartythemes.com" }) }), /not a full URL/);
});

test("an unknown Pages branch fails", () => {
  assert.throws(() => checkNonProductionApi({ ...options, env: { CF_PAGES: "1" } }), /CF_PAGES_BRANCH is missing/);
});

test("arguments separate production hosts from variable names", () => {
  assert.deepEqual(parseArguments(["--production-host", "a.example", "VITE_X", "--production-host", "b.example", "VITE_Y"]), {
    productionHosts: ["a.example", "b.example"],
    variables: ["VITE_X", "VITE_Y"],
  });
  assert.throws(() => checkNonProductionApi({ env: pages("develop"), variables: [], productionHosts: ["a"] }), /at least one/);
});
