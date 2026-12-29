// The REEBS phone and WhatsApp number (owner, 27 Dec 2026), shared by the website and the
// portal's fallbacks. Pages typed it in one by one before, and two numbers had drifted in.
// A business phone saved in Portal Settings still overrides it on portal documents.
const PHONE_E164 = "+233277741943";

export const REEBS_CONTACT = Object.freeze({
  phoneDisplay: "+233 27 774 1943",
  phoneE164: PHONE_E164,
  phoneHref: `tel:${PHONE_E164}`,
  whatsappNumber: PHONE_E164.slice(1),
  whatsappUrl: `https://wa.me/${PHONE_E164.slice(1)}`,
  email: "info@reebspartythemes.com",
});
