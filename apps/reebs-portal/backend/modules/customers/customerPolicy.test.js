import assert from "node:assert/strict";
import test from "node:test";
import { isCustomerIdentityConflict, parseCustomerPage, parseCustomerScope } from "./customerPolicy.js";

test("Customer commercial scope defaults to Core and Water remains explicit", () => {
  assert.equal(parseCustomerScope(), "core");
  assert.equal(parseCustomerScope("consolidated"), "core");
  assert.equal(parseCustomerScope("water"), "water");
});

test("Customer pagination is bounded", () => {
  assert.deepEqual(parseCustomerPage({ page: "2", pageSize: "500" }), {
    page: 2,
    pageSize: 100,
    offset: 100,
  });
});

test("only unique violations on customer identity keys count as identity conflicts", () => {
  assert.equal(isCustomerIdentityConflict({ code: "23505", constraint: "customer_org_normalizedEmail_active_key" }), true);
  assert.equal(isCustomerIdentityConflict({ code: "23505", constraint: "customer_org_normalizedPhone_active_key" }), true);
  assert.equal(isCustomerIdentityConflict({ code: "23505", constraint: "customer_organizationId_email_key" }), true);
  assert.equal(isCustomerIdentityConflict({ code: "23505", constraint: "customer_organizationId_reference_key" }), false);
  assert.equal(isCustomerIdentityConflict({ code: "23503", constraint: "customer_org_normalizedPhone_active_key" }), false);
  assert.equal(isCustomerIdentityConflict(null), false);
});
