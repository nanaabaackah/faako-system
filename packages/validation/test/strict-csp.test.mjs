import assert from "node:assert/strict";
import test from "node:test";

// Own file: node --test runs each file in its own process, so the global zod
// setting cannot change how the other validation tests run.
test("strict-csp import stops zod building a Function and validates the same way", async () => {
  const OriginalFunction = globalThis.Function;
  let constructed = 0;
  globalThis.Function = new Proxy(OriginalFunction, {
    construct(target, args) {
      constructed += 1;
      return Reflect.construct(target, args);
    },
  });
  try {
    await import("../src/strict-csp.js");
    const { contactInputSchema, loginInputSchema } = await import("../src/index.js");
    const valid = { name: "Ama", email: "ama@example.com", message: "Do you rent chairs?" };
    assert.equal(contactInputSchema.safeParse(valid).success, true);
    assert.equal(contactInputSchema.safeParse({ ...valid, email: "nope" }).success, false);
    assert.equal(loginInputSchema.safeParse({ email: "ama@example.com", password: "x" }).success, true);
    assert.equal(constructed, 0);
  } finally {
    globalThis.Function = OriginalFunction;
  }
});
