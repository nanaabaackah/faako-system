import assert from "node:assert/strict";
import test from "node:test";
import { getBuildInfo } from "./buildInfo.js";

test("reports the package version and a short commit", () => {
  const info = getBuildInfo({ RAILWAY_GIT_COMMIT_SHA: "6c5f9686eca4bf555b1b525fa5d8c967b635dfe5" });
  assert.match(info.version, /^\d+\.\d+\.\d+/);
  assert.notEqual(info.version, "0.0.0");
  assert.equal(info.commit, "6c5f9686e");
  assert.equal(getBuildInfo({}).commit, null);
  assert.equal(getBuildInfo({ RAILWAY_GIT_COMMIT_SHA: "not a commit" }).commit, null);
});
