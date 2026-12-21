import assert from "node:assert/strict";
import test from "node:test";
import { registerEmailDeliveryRoutes, withDeliveryLog } from "./emailDeliveries.js";

const log = (send, create) => {
  const rows = [];
  const prisma = { emailDelivery: { create: create ?? (async ({ data }) => { rows.push(data); }) } };
  return { rows, sendEmail: withDeliveryLog({ prisma, send }) };
};
const message = { kind: "INVOICE", organizationId: 7, recipients: ["client@example.com"], subject: "Private subject", text: "Private text" };

test("a sent email is recorded without its subject or message", async () => {
  let passed;
  const { rows, sendEmail } = log(async (value) => { passed = value; return { deliveryRecipients: ["client@example.com"] }; });
  await sendEmail(message);
  assert.deepEqual(rows, [{ kind: "INVOICE", organizationId: 7, recipients: ["client@example.com"], status: "SENT", errorCode: null }]);
  assert.deepEqual(Object.keys(passed).sort(), ["recipients", "subject", "text"]);
});

test("a failure keeps only a code and is still thrown", async () => {
  const { rows, sendEmail } = log(async () => { throw Object.assign(new Error("client@example.com was refused"), { statusCode: 422 }); });
  await assert.rejects(sendEmail(message), /refused/);
  assert.equal(rows[0].status, "FAILED");
  assert.equal(rows[0].errorCode, "422");
  assert.ok(!JSON.stringify(rows).includes("refused"));
});

test("a record that cannot be saved never fails the email", async () => {
  const { sendEmail } = log(async () => ({ deliveryRecipients: [], id: "ok" }), async () => { throw new Error("database down"); });
  assert.equal((await sendEmail(message)).id, "ok");
});

test("an organisation admin sees only their organisation's emails", async () => {
  let handlers;
  const queries = [];
  const requireAdmin = () => {};
  registerEmailDeliveryRoutes({ get: (_path, ...rest) => { handlers = rest; } }, {
    prisma: { emailDelivery: { findMany: async (query) => { queries.push(query); return Array.from({ length: 31 }, (_, index) => ({ id: 100 - index })); } } },
    authMiddleware: () => {}, requireAdmin, isGlobalAdmin: (user) => user.global === true,
  });
  assert.ok(handlers.includes(requireAdmin));
  let body;
  await handlers.at(-1)({ user: { organizationId: 7 }, query: { beforeId: "200" } }, { json: (value) => { body = value; } });
  assert.deepEqual(queries[0].where, { organizationId: 7, id: { lt: 200 } });
  assert.equal(body.deliveries.length, 30);
  assert.equal(body.nextBeforeId, 71);
  await handlers.at(-1)({ user: { organizationId: 1, global: true }, query: {} }, { json: () => {} });
  assert.deepEqual(queries[1].where, {});
});
