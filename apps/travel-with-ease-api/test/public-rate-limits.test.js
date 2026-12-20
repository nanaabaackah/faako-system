import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { createLimiter } from "../src/app.js";
import { proposalPublicRoutes } from "../src/travel-plans/proposal-public-routes.js";
import { packPublicRoutes } from "../src/travel-plans/pack-public-routes.js";
import { shareIdFromLink, CLIENT_CEILING_FACTOR } from "../src/travel-plans/public-limits.js";

const origin = "https://staging.travelwitheasegh.com";
const shareId = (n) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const proposalLink = (n) => `v1.${shareId(n)}.1900000000.${"a".repeat(43)}`;
const packLink = (n) => `p1.${shareId(n)}.1900000000.${"b".repeat(43)}`;

async function serve(context, mount) {
  const app = express();
  app.use(express.json());
  mount(app);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  return (path, body) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body),
  });
}

test("share identifiers are read only from well-formed private links", () => {
  assert.equal(shareIdFromLink(proposalLink(1)), shareId(1));
  assert.equal(shareIdFromLink(packLink(2)), shareId(2));
  assert.equal(shareIdFromLink("v2." + shareId(3) + "." + "a".repeat(43)), shareId(3));
  assert.equal(shareIdFromLink("p2." + shareId(4) + "." + "a".repeat(43)), shareId(4));
  for (const value of [undefined, null, 7, "", "v3." + shareId(1) + ".1", "v1.not-a-uuid.1900000000.x"]) assert.equal(shareIdFromLink(value), null);
});

test("one traveller exhausting a proposal link does not block other links from the same address", async (context) => {
  let sent = 0;
  const service = { environment: "test", requestCode: async () => { sent += 1; return { sent: true, retryAfterSeconds: 60 }; } };
  const send = await serve(context, (app) => app.use("/api/public/proposals", proposalPublicRoutes({ service, allowedOrigins: [origin], limiter: createLimiter })));
  for (let i = 0; i < 10; i += 1) assert.equal((await send("/api/public/proposals/request-code", { link: proposalLink(1) })).status, 200);
  const limited = await send("/api/public/proposals/request-code", { link: proposalLink(1) });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  // A group of twelve travellers on one office or mobile-carrier address.
  for (let n = 2; n <= 13; n += 1) assert.equal((await send("/api/public/proposals/request-code", { link: proposalLink(n) })).status, 200, `link ${n}`);
  assert.equal(sent, 22);
});

test("a single address minting links still meets the address ceiling", async (context) => {
  const service = { environment: "test", requestCode: async () => ({ sent: true }) };
  const send = await serve(context, (app) => app.use("/api/public/proposals", proposalPublicRoutes({ service, allowedOrigins: [origin], limiter: createLimiter })));
  const ceiling = 10 * CLIENT_CEILING_FACTOR;
  for (let n = 1; n <= ceiling; n += 1) assert.equal((await send("/api/public/proposals/request-code", { link: proposalLink(n) })).status, 200);
  assert.equal((await send("/api/public/proposals/request-code", { link: proposalLink(ceiling + 1) })).status, 429);
});

test("travel pack verification is limited per pack link", async (context) => {
  const service = { environment: "test", requestCode: async () => ({ sent: true }) };
  const send = await serve(context, (app) => app.use("/api/public/travel-packs", packPublicRoutes({ service, allowedOrigins: [origin], limiter: createLimiter })));
  for (let i = 0; i < 10; i += 1) assert.equal((await send("/api/public/travel-packs/request-code", { link: packLink(1) })).status, 200);
  assert.equal((await send("/api/public/travel-packs/request-code", { link: packLink(1) })).status, 429);
  assert.equal((await send("/api/public/travel-packs/request-code", { link: packLink(2) })).status, 200);
});

test("a full per-link table evicts the oldest bucket instead of rejecting every new link", () => {
  let now = 0;
  const limiter = createLimiter({ limit: 1, windowMs: 1000, maxClients: 2, clock: () => now, key: (req) => req.key, evictWhenFull: true });
  const request = (key) => {
    let status = 200;
    const res = { setHeader() {}, status(code) { status = code; return this; }, json() {} };
    limiter({ key, requestId: "test" }, res, () => {});
    return status;
  };
  assert.equal(request("a"), 200);
  assert.equal(request("b"), 200);
  assert.equal(request("c"), 200);
  assert.equal(request("b"), 429);
  now = 1001;
  assert.equal(request("b"), 200);
});
