import assert from "node:assert/strict";
import test from "node:test";
import { REEBS_CONTACT } from "../index.js";

test("REEBS has one phone and WhatsApp number in matching formats", () => {
  assert.equal(REEBS_CONTACT.phoneDisplay, "+233 27 774 1943");
  assert.equal(REEBS_CONTACT.phoneDisplay.replace(/\s/g, ""), REEBS_CONTACT.phoneE164);
  assert.equal(REEBS_CONTACT.phoneHref, "tel:+233277741943");
  assert.equal(REEBS_CONTACT.whatsappUrl, "https://wa.me/233277741943");
  assert.ok(Object.isFrozen(REEBS_CONTACT));
});
