import assert from "node:assert/strict";
import test from "node:test";
import { describeBulkFailures, runBulkAction } from "./bulkAction.js";

test("bulk actions finish every item and name the ones that failed", async () => {
  const outcome = await runBulkAction([1, 2, 3], async (id) => { if (id === 2) throw new Error("Payment link is open."); });
  assert.deepEqual(outcome.succeeded, [1, 3]);
  assert.equal(describeBulkFailures(outcome, "archived", (id) => `INV-${id}`), "1 of 3 was not archived. INV-2: Payment link is open.");
  assert.equal(describeBulkFailures({ succeeded: [1], failed: [] }, "archived", String), "");
});

test("long failure lists are shortened", async () => {
  const outcome = await runBulkAction([1, 2, 3, 4, 5], async () => { throw new Error("Refused."); });
  assert.match(describeBulkFailures(outcome, "deleted", String), /^5 of 5 were not deleted\. 1: Refused; 2: Refused; 3: Refused; and 2 more\.$/);
});
