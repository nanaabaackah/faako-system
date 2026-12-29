import { REEBS_PUBLIC_COMMERCE } from "@faako/config";
import { REEBS_WHATSAPP_NUMBER } from "./contact.js";

// While online ordering and booking are both paused, the storefront shows no cart (owner
// decision, 27 Dec 2026): no cart icon, View cart buttons or cart drawer, and products
// lead with an enquiry instead. Everything comes back when either is switched on.
export const STOREFRONT_CART_ENABLED =
  REEBS_PUBLIC_COMMERCE.checkoutEnabled || REEBS_PUBLIC_COMMERCE.bookingEnabled;

// The number used across the site lives in ./contact.js.
export const STOREFRONT_WHATSAPP_NUMBER = REEBS_WHATSAPP_NUMBER;

export const buildWhatsAppEnquiryUrl = (itemName = "") => {
  const name = String(itemName || "").trim();
  const message = name
    ? `Hello REEBS, I would like to ask about ${name}.`
    : "Hello REEBS, I would like to ask about an item on your website.";
  return `https://wa.me/${STOREFRONT_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
};
