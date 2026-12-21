import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readHeaders = () => readFile(new URL("../../public/_headers", import.meta.url), "utf8");

test("the live site runs no inline scripts or analytics, and calls only its own API", async () => {
  const policy = (await readHeaders()).match(/Content-Security-Policy: (.*)/)[1];
  const directive = (name) => policy.split("; ").find((part) => part.startsWith(`${name} `)) || "";
  assert.equal(directive("script-src"), "script-src 'self' https://static.cloudflareinsights.com");
  assert.equal(directive("script-src-elem"), "");
  assert.equal(directive("connect-src"), "connect-src 'self' https://*.nanaabaackah.com https://cloudflareinsights.com");
  assert.doesNotMatch(policy, /google-analytics|googletagmanager|localhost/);
});

test("the dashboard weather widget may ask for location, and nothing else is allowed", async () => {
  const headers = await readHeaders();
  assert.match(headers, /Permissions-Policy: camera=\(\), geolocation=\(self\), microphone=\(\), payment=\(\), usb=\(\)/);
});
