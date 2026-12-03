import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { readConfig } from "../src/config.js";

const clientIp = async (trust, forwarded) => {
  const app = express();
  app.set("trust proxy", trust);
  app.get("/", (req, res) => res.json({ ip: req.ip }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/`, { headers: { "X-Forwarded-For": forwarded } });
    return (await response.json()).ip;
  } finally { await new Promise(resolve => server.close(resolve)); }
};

test("proxy trust is bounded and disabled by default", () => {
  assert.equal(readConfig({ APP_ENV: "test", ALLOWED_ORIGINS: "http://localhost:4328" }).trustedProxyHops, 0);
  for (const value of ["-1", "3", "all", "1.5"]) assert.throws(
    () => readConfig({ APP_ENV: "test", ALLOWED_ORIGINS: "http://localhost:4328", TWE_TRUST_PROXY_HOPS: value }),
    /TWE_TRUST_PROXY_HOPS/,
  );
});

test("forwarded client headers are ignored at zero and bounded to one verified hop", async () => {
  const spoofed = "198.51.100.10, 203.0.113.20";
  assert.match(await clientIp(0, spoofed), /127\.0\.0\.1/);
  assert.equal(await clientIp(1, spoofed), "203.0.113.20");
});
