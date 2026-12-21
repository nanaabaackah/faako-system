import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the dashboard weather widget may ask for location, and nothing else is allowed", async () => {
  const headers = await readFile(new URL("../../public/_headers", import.meta.url), "utf8");
  assert.match(headers, /Permissions-Policy: camera=\(\), geolocation=\(self\), microphone=\(\), payment=\(\), usb=\(\)/);
});
