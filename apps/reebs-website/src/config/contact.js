import { REEBS_CONTACT } from "@faako/config";

// The REEBS phone and WhatsApp number come from @faako/config (owner, 27 Dec 2026), so
// every page and the portal use the same one.
export const REEBS_PHONE_DISPLAY = REEBS_CONTACT.phoneDisplay;
export const REEBS_PHONE_E164 = REEBS_CONTACT.phoneE164;
export const REEBS_PHONE_HREF = REEBS_CONTACT.phoneHref;
export const REEBS_WHATSAPP_NUMBER = REEBS_CONTACT.whatsappNumber;
export const REEBS_WHATSAPP_URL = REEBS_CONTACT.whatsappUrl;
// Shown in phone fields as the expected format; deliberately not a real number.
export const PHONE_INPUT_PLACEHOLDER = "+233 XX XXX XXXX";
