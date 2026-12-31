import assert from "node:assert/strict";
import test from "node:test";
import {
  REEBS_ACTIVE_MODULES,
  REEBS_MODULE_INACTIVE,
  REEBS_MODULE_KEYS,
  isReebsModuleActive,
  isReebsModuleKey,
} from "./reebsModulePolicy.js";

test("REEBS v1.1.0 keeps exactly Dashboard, Stock, Customers, Suppliers, Settings, and Users & Permissions active", () => {
  assert.deepEqual([...REEBS_ACTIVE_MODULES].sort(), ["customers", "dashboard", "settings", "stock", "suppliers", "users"]);
  for (const key of Object.values(REEBS_MODULE_KEYS)) {
    assert.equal(isReebsModuleActive(key), REEBS_ACTIVE_MODULES.includes(key), key);
  }
});

test("unknown module keys are never treated as active", () => {
  assert.equal(isReebsModuleKey("water"), false);
  assert.equal(isReebsModuleActive("water"), false);
  assert.equal(isReebsModuleActive(undefined), false);
});

test("the policy cannot be changed at runtime", () => {
  assert.equal(Object.isFrozen(REEBS_ACTIVE_MODULES), true);
  assert.equal(Object.isFrozen(REEBS_MODULE_INACTIVE), true);
  assert.equal(REEBS_MODULE_INACTIVE.code, "MODULE_INACTIVE");
});
