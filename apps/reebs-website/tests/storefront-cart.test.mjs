import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { REEBS_PUBLIC_COMMERCE } from "@faako/config";
import {
  STOREFRONT_CART_ENABLED,
  buildWhatsAppEnquiryUrl,
} from "../src/config/storefrontCommerce.js";
import { STOREFRONT_ACCOUNT_NAVIGATION } from "../src/config/storefrontNavigation.js";

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("R7: the cart is hidden while ordering and booking are both paused", () => {
  assert.equal(
    STOREFRONT_CART_ENABLED,
    REEBS_PUBLIC_COMMERCE.checkoutEnabled || REEBS_PUBLIC_COMMERCE.bookingEnabled
  );
  assert.equal(STOREFRONT_CART_ENABLED, false, "commerce is paused for v1.0.0");
  const hrefs = STOREFRONT_ACCOUNT_NAVIGATION.map((link) => link.href);
  assert.equal(hrefs.includes("/cart"), false);
  assert.equal(hrefs.includes("/checkout"), false);
});

test("R7: every cart control is behind the switch", () => {
  const navbar = read("components/Navbar/Navbar.jsx");
  assert.equal((navbar.match(/STOREFRONT_CART_ENABLED \? \(\s*<button/g) || []).length, 2, "desktop and mobile cart buttons");
  for (const island of ["createCatalogueRouteIsland.jsx", "createPublicRouteIsland.jsx", "StorefrontHeaderIsland.jsx"]) {
    assert.match(read(`components/islands/${island}`), /STOREFRONT_CART_ENABLED \? <CartOverlay \/> : null/, island);
  }
  for (const view of ["views/Shop/Shop.jsx", "views/Rentals/Rentals.jsx"]) {
    assert.match(read(view), /STOREFRONT_CART_ENABLED \? \(\s*<button[\s\S]{0,500}View cart/, view);
  }
  assert.match(read("components/islands/CartIsland.jsx"), /STOREFRONT_CART_ENABLED \? <Cart \{\.\.\.props\} \/> : <PublicCommercePaused \/>/);
  assert.match(read("components/Footer/Footer.jsx"), /STOREFRONT_CART_ENABLED \? \[\{ to: '\/checkout'/);
});

test("R7: products lead with a WhatsApp enquiry that names the item", () => {
  const url = new URL(buildWhatsAppEnquiryUrl("Giant Alphabet Floor Puzzle"));
  assert.equal(url.origin + url.pathname, "https://wa.me/233244238419");
  assert.equal(url.searchParams.get("text"), "Hello REEBS, I would like to ask about Giant Alphabet Floor Puzzle.");
  assert.match(new URL(buildWhatsAppEnquiryUrl()).searchParams.get("text"), /an item on your website/);
  const button = read("components/AddToCartButton/AddToCartButton.jsx");
  assert.match(button, /Enquire on WhatsApp/);
  assert.doesNotMatch(button, /Online ordering unavailable|Online booking unavailable/);
});
