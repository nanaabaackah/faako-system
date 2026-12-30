import { inlineRuns, richTextBlocks } from "../content/rich-text.js";
import { firstName, greetingFor, tripLine, tripName } from "./trip-details.js";
import { transactionalDefaults } from "./transactional-templates.js";

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );

// Format only the small approved text dialect; every literal is HTML-escaped.
function emailMessage(value) {
  const inline = text => inlineRuns(text).map(run => {
    const safe = escapeHtml(run.text).replace(/\n/g, "<br>");
    return run.type === "bold" ? `<strong>${safe}</strong>` : run.type === "italic" ? `<em>${safe}</em>` : safe;
  }).join("");
  const style = 'style="font-size:16px;line-height:1.65"';
  return richTextBlocks(value).map(block => {
    if (block.type === "paragraph") return `<p ${style}>${inline(block.text)}</p>`;
    const tag = block.type === "ordered" ? "ol" : "ul";
    const start = tag === "ol" && Number.isSafeInteger(block.start) && block.start > 0 ? ` start="${block.start}"` : "";
    return `<${tag}${start} ${style}>${block.items.map(item => `<li>${inline(item)}</li>`).join("")}</${tag}>`;
  }).join("");
}
function plainEmailMessage(value) {
  const plain = text => inlineRuns(text).map(run => run.text).join("");
  return richTextBlocks(value).map(block => block.type === "paragraph" ? plain(block.text) :
    block.items.map((item, index) => `${block.type === "ordered" ? (block.start || 1) + index + "." : "-"} ${plain(item)}`).join("\n")).join("\n\n");
}

// Brand and approved contact channels only; omit private business identifiers.
export const defaultEnquiryCopy = Object.freeze({
  subject: "Your {{trip}}, {{firstName}}",
  heading: "Your {{trip}}",
  message:
    "Thank you for getting in touch about your {{trip}}. We’d love to help you plan it.",
  ctaLabel: "Visit Travel With Ease",
});
export const defaultInvitationCopy = Object.freeze({
  subject: "You’re invited to the Travel With Ease workspace",
  heading: "Join your Travel With Ease team",
  message:
    "You’ve been invited to the Travel With Ease team. Use the invitation code to activate your account.",
  ctaLabel: "Open staff workspace",
});

export function enquiryTemplate({
  name = "",
  test = false,
  copy = defaultEnquiryCopy,
  ctaUrl = "https://travelwitheasegh.com",
  continuation = false,
  questionnaireSubmitted = false,
  context = {},
} = {}) {
  const safe = value => typeof value === "string" ? [...value].map(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? " " : character).join("").trim().slice(0, 160) : "";
  const details = context.details && typeof context.details === "object" ? context.details : {};
  const answers = details.answers && typeof details.answers === "object" ? details.answers : {};
  const destination = safe(details.destination) || safe(answers["541981576"]) || safe(answers["300000010"]);
  const values = { customer: safe(name) || "traveller", firstName: firstName(name), trip: tripName(destination), service: safe(context.serviceTitle) || "your travel plans", package: safe(context.packageTitle) || "your selected package" };
  const interpolate = (value, key) => {
    // Without a usable name, "Your trip, {{firstName}}" reads "Your trip".
    const named = values.firstName && !(key === "subject" && values.trip.includes(","));
    return (named ? value : value.replace(/,?\s*\{\{firstName\}\}/g, "")).replace(/\{\{(customer|firstName|trip|service|package)\}\}/g, (_, name) => values[name]);
  };
  const limits = { subject: 160, heading: 160, message: 6000, ctaLabel: 60, continuationCtaLabel: 60 };
  copy = Object.fromEntries(Object.entries(copy).map(([key, value]) => [key, interpolate(value, key).trim().slice(0, limits[key] || 160)]));
  const heading = test ? "Email delivery preview" : copy.heading;
  const message = test
    ? "This is a test of the Travel With Ease email template. No enquiry, booking or payment was created by this preview."
    : copy.message;
  const next = test ? "" : questionnaireSubmitted ? "We’ll look through them and be in touch soon."
    : continuation ? "Tell us a little more and we’ll start shaping your trip. This link is open for 14 days." : "We’ll be in touch soon.";
  const reference = typeof context.reference === "string" ? context.reference.slice(0, 8).toUpperCase() : "";
  const effectiveCopy = continuation
    ? { ...copy, ctaLabel: copy.continuationCtaLabel || "Complete your trip details" }
    : copy;
  return brandedEmail({
    heading,
    message,
    greeting: greetingFor(name),
    copy: effectiveCopy,
    subject: test ? "Travel With Ease — email delivery preview" : copy.subject,
    ctaUrl,
    client: {
      trip: test ? "" : tripLine({
        packageTitle: context.packageTitle, destination,
        dates: details.travelTimeframe || answers["2025794352"] || answers["300000011"],
        travellers: details.travellers ?? answers["836507955"] ?? answers["300000015"],
      }),
      next,
      smallPrint: `${reference ? `Ref ${reference} · ` : ""}This isn’t a booking or payment confirmation.`,
    },
  });
}

export function invitationTemplate({
  copy = defaultInvitationCopy,
  code = "",
  role = "",
  expiresAt = "",
  portalOrigin = "https://portal.travelwitheasegh.com",
} = {}) {
  const automatic = typeof code === "string" && /^[A-Za-z0-9_-]{43}$/.test(code) &&
    ["owner", "editor"].includes(role) && Number.isFinite(Date.parse(expiresAt));
  if (code && !automatic) throw new Error("Invalid invitation delivery parameters.");
  const activation = automatic
    ? `Your invitation role: ${role}.\nYour one-time activation code: ${code}\nInvitation expires: ${new Date(expiresAt).toISOString()}.\n\nUse only your approved work identity to activate this invitation.`
    : "Your workspace owner will share the one-time activation code separately through an approved private channel.";
  return brandedEmail({
    heading: copy.heading,
    greeting: "Hello,",
    message: `${automatic ? copy.message.replace("Contact the person who invited you for your activation code and instructions.", "Your activation code and instructions are included below.") : copy.message}\n\n${activation}\n\nSign in with your approved work account and enter your invitation code. This email alone does not grant workspace access. Never share your password or verification codes.`, 
    copy,
    subject: copy.subject,
    ctaUrl: `${portalOrigin}/`,
  });
}

// Client emails pass `client` for the personal layout. Staff emails omit it and
// keep their established markup.
function brandedEmail({
  heading,
  message,
  greeting,
  copy,
  subject,
  ctaUrl = "https://travelwitheasegh.com",
  client = null,
}) {
  const automatic = client ? client.smallPrint :
    "This email was sent automatically by Travel With Ease.";
  const paragraph = 'style="font-size:16px;line-height:1.65"';
  const trip = client?.trip ? `<p style="margin:20px 0;padding:14px 16px;background:#f4ede3;font-size:16px;line-height:1.5;font-weight:bold">${escapeHtml(client.trip).replace(/ (travellers?)$/, "&nbsp;$1")}</p>` : "";
  const next = client?.next ? `<p ${paragraph}>${escapeHtml(client.next)}</p>` : "";
  const signOff = client ? `<p style="margin:28px 0 0;font-size:16px;line-height:1.65">Talk soon,<br>Nana</p>` : "";
  const button = copy.ctaLabel ? `
<p style="margin:28px 0 8px"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:14px 20px;background:#010c33;color:#ffffff;text-decoration:none;font-weight:bold">${escapeHtml(copy.ctaLabel)}</a></p>` : "";
  const body = [heading, greeting, plainEmailMessage(message), client?.trip, client?.next, copy.ctaLabel && `${copy.ctaLabel}: ${ctaUrl}`, client && "Talk soon,\nNana"].filter(Boolean).join("\n\n");
  const text = `${body}\n\nTravel With Ease\ninfo@travelwitheasegh.com | +233 20 838 7020\nWhatsApp: https://wa.me/233208387020\nWebsite: https://travelwitheasegh.com\nInstagram: https://www.instagram.com/travelwitheasegh/\nTikTok: https://www.tiktok.com/@travelwitheaseghana\n\n${automatic}`;
  // Inline styles and presentation tables are intentional for email clients.
  const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(heading)}</title></head>
<body style="margin:0;background:#f4ede3;color:#010c33;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff">
<tr><td style="padding:28px;background:#010c33"><a href="https://travelwitheasegh.com"><img src="https://travelwitheasegh.com/brand/Primary%20gold.png" width="208" alt="Travel With Ease" style="display:block;width:208px;max-width:100%;height:auto;border:0;color:#d8b56a"></a></td></tr>
<tr><td style="padding:32px 24px"><h1 style="margin:0 0 24px;font-size:26px;line-height:1.3">${escapeHtml(heading)}</h1>
<p style="font-size:16px;line-height:1.65">${escapeHtml(greeting)}</p>${emailMessage(message)}${trip}${next}${button}${signOff}</td></tr>
<tr><td style="padding:24px;background:#f4ede3;font-size:13px;line-height:1.7">
<p><a href="mailto:info@travelwitheasegh.com" style="color:#010c33">info@travelwitheasegh.com</a><br><a href="tel:+233208387020" style="color:#010c33">+233 20 838 7020</a> · <a href="https://wa.me/233208387020" style="color:#010c33">WhatsApp</a></p>
<p><a href="https://www.instagram.com/travelwitheasegh/" style="display:inline-block;padding:12px 8px 12px 0;color:#010c33"><img src="https://travelwitheasegh.com/brand/social/instagram.png" width="24" height="24" alt="" style="vertical-align:middle;border:0"> Instagram</a> <a href="https://www.tiktok.com/@travelwitheaseghana" style="display:inline-block;padding:12px 8px;color:#010c33"><img src="https://travelwitheasegh.com/brand/social/tiktok.png" width="24" height="24" alt="" style="vertical-align:middle;border:0"> TikTok</a></p>
<p style="border-top:1px solid #b6b1a9;padding-top:16px">${escapeHtml(automatic)}</p>
</td></tr></table></td></tr></table></body></html>`;
  return {
    subject,
    html,
    text,
  };
}


export function reviewNotificationTemplate({ heading, message, ctaUrl, staging = false }) {
  return brandedEmail({
    heading, message, greeting: "Hello,", copy: { ctaLabel: "Open staff workspace" },
    subject: (staging ? "[STAGING] " : "") + "Travel With Ease — " + heading, ctaUrl,
  });
}

const safeName = value => typeof value === "string" ? [...value].map(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? " " : character).join("").trim().slice(0, 160) : "";
const fillPattern = /\{\{(customer|firstName|trip|proposal|travelPack|code|paid|credit|fee)\}\}/g;
// Saved wording with the client's details. Without a usable first name, or when
// the document name already has a comma, ", {{firstName}}" is dropped from a
// subject so it never reads "Your trip, ," or doubles the comma.
function fillCopy(value, values, subjectNoun = "") {
  const named = values.firstName && !(subjectNoun && String(values[subjectNoun] || "").includes(","));
  return (named ? value : value.replace(/,?\s*\{\{firstName\}\}/g, "")).replace(fillPattern, (_, key) => values[key] ?? "").trim();
}
const documentValues = (name, destination, key, noun) => ({ customer: safeName(name) || "traveller", firstName: firstName(name), [key]: tripName(destination, noun) });
const documentSubject = (copy, values, key, updated, staging) => (staging ? "[STAGING] " : "") + fillCopy(updated ? copy.updatedSubject : copy.subject, values, key);
export const proposalSubject = ({ name, destination, updated = false, staging = false, copy = transactionalDefaults["proposal-client"] }) =>
  documentSubject(copy, documentValues(name, destination, "proposal", "proposal"), "proposal", updated, staging);
export const travelPackSubject = ({ name, destination, updated = false, staging = false, copy = transactionalDefaults["travel-pack-client"] }) =>
  documentSubject(copy, documentValues(name, destination, "travelPack", "travel pack"), "travelPack", updated, staging);
const staffNotice = ({ heading, message, url, staging }) => brandedEmail({
  heading, greeting: "Hello,", message, copy: { ctaLabel: "Open staff workspace" },
  subject: (staging ? "[STAGING] " : "") + "Travel With Ease — " + heading, ctaUrl: url,
});

export function proposalDeliveryTemplate({ staff = false, url, staging = false, name = "", destination = "", startDate, endDate, updated = false, openUntil = "", copy = transactionalDefaults["proposal-client"] }) {
  if (staff) return staffNotice({ heading: "Proposal delivery notice", message: "A group proposal has been issued. Sign in to the staff workspace to review delivery and acceptance.", url, staging });
  const values = documentValues(name, destination, "proposal", "proposal");
  return brandedEmail({
    heading: fillCopy(copy.heading, values), greeting: greetingFor(name),
    message: fillCopy(updated ? copy.updatedMessage : copy.message, values),
    copy: { ctaLabel: fillCopy(copy.ctaLabel, values) }, subject: documentSubject(copy, values, "proposal", updated, staging), ctaUrl: url,
    client: {
      trip: tripLine({ destination, startDate, endDate }),
      next: `Have a look and tell us what you think. Your link is ${openUntil ? `open until ${openUntil} and is ` : ""}just for you.`,
      smallPrint: "Opening your proposal doesn’t confirm a booking or payment.",
    },
  });
}

export function proposalVerificationTemplate({ code, staging = false, pack = false, name = "", destination = "", copy = transactionalDefaults[pack ? "travel-pack-verification" : "proposal-verification"] }) {
  if (!/^[0-9]{6}$/.test(code)) throw new Error("Invalid proposal verification code.");
  const values = { ...documentValues(name, destination, pack ? "travelPack" : "proposal", pack ? "travel pack" : "proposal"), code };
  const heading = fillCopy(copy.heading, values), message = fillCopy(copy.message, values);
  // The code is always in the email, even if a saved template lost it.
  const withCode = heading.includes(code) || message.includes(code) ? message : `${message}\n\nYour code: ${code}`;
  return brandedEmail({
    heading, greeting: greetingFor(name), message: withCode,
    copy: {}, subject: (staging ? "[STAGING] " : "") + fillCopy(copy.subject, values),
    client: { smallPrint: "If you didn’t ask for this code, you can ignore this email." },
  });
}

export function travelPackDeliveryTemplate({ staff = false, url, accessUntil, staging = false, name = "", destination = "", startDate, endDate, updated = false, copy = transactionalDefaults["travel-pack-client"] }) {
  if (staff) return staffNotice({ heading: "Travel pack delivery notice", message: "A travel pack has been issued. Sign in to the staff workspace to review delivery.", url, staging });
  const values = documentValues(name, destination, "travelPack", "travel pack");
  return brandedEmail({
    heading: fillCopy(copy.heading, values), greeting: greetingFor(name),
    message: fillCopy(updated ? copy.updatedMessage : copy.message, values),
    copy: { ctaLabel: fillCopy(copy.ctaLabel, values) }, subject: documentSubject(copy, values, "travelPack", updated, staging), ctaUrl: url,
    client: {
      trip: tripLine({ destination, startDate, endDate }),
      next: `Everything you need is inside. You can open it until ${accessUntil}.`,
      smallPrint: "This private link is just for you. Please don’t forward it.",
    },
  });
}

// Post-trip feedback. The link, its closing date and the small print are added
// here, so saved wording can never remove them. Staff alerts carry the rating
// only: names and comments stay in the signed-in workspace.
// The private questionnaire link, sent or resent by staff from the CMS.
export function questionnaireInvitationTemplate({ url, openUntil, staging = false, name = "", destination = "", copy = transactionalDefaults["questionnaire-invitation"] }) {
  const values = documentValues(name, destination, "trip", "trip");
  return brandedEmail({
    heading: fillCopy(copy.heading, values), greeting: greetingFor(name), message: fillCopy(copy.message, values),
    copy: { ctaLabel: fillCopy(copy.ctaLabel, values) },
    subject: (staging ? "[STAGING] " : "") + fillCopy(copy.subject, values, "trip"), ctaUrl: url,
    client: {
      trip: "",
      next: "Your answers go straight into your enquiry, so you won’t need to repeat anything you’ve already told us.",
      smallPrint: `This private link is just for you and works until ${openUntil}. Please don’t forward it.`,
    },
  });
}

// Amounts arrive already formatted ("US$25.00"), as staff saw them when sending.
export function overpaymentNoticeTemplate({ staging = false, name = "", destination = "", startDate, endDate, paid, credit, fee, copy = transactionalDefaults["overpayment-client"] }) {
  const values = { ...documentValues(name, destination, "trip", "trip"), paid, credit, fee };
  return brandedEmail({
    heading: fillCopy(copy.heading, values), greeting: greetingFor(name), message: fillCopy(copy.message, values),
    copy: {}, subject: (staging ? "[STAGING] " : "") + fillCopy(copy.subject, values, "trip"),
    client: {
      trip: tripLine({ destination, startDate, endDate }),
      next: "",
      smallPrint: "If anything here doesn’t match your records, reply to this email and we’ll check it with you.",
    },
  });
}

export function feedbackTemplate({ kind, url = "", staging = false, name = "", destination = "", startDate, endDate, openUntil = "", rating = null, followUp = false, copy = transactionalDefaults[`feedback-${kind}`] }) {
  if (kind === "staff") {
    const scored = Number.isInteger(rating) ? `A traveller rated their trip ${rating} out of 5.` : "A traveller shared feedback about their trip.";
    return staffNotice({ heading: followUp ? "Feedback needs follow-up" : "New traveller feedback", message: `${scored}${followUp ? " It needs follow-up." : ""} Sign in to the staff workspace to read it.`, url, staging });
  }
  const values = documentValues(name, destination, "trip", "trip");
  const thanks = kind === "thanks";
  return brandedEmail({
    heading: fillCopy(copy.heading, values), greeting: greetingFor(name), message: fillCopy(copy.message, values),
    copy: thanks ? {} : { ctaLabel: fillCopy(copy.ctaLabel, values) },
    subject: (staging ? "[STAGING] " : "") + fillCopy(copy.subject, values, "trip"), ctaUrl: url,
    client: {
      trip: thanks ? "" : tripLine({ destination, startDate, endDate }),
      next: thanks ? (openUntil ? `You can change your answer from the same link until ${openUntil}.` : "") : "Choose a star rating, and add a few words if you like. Sharing your review on our website is up to you.",
      smallPrint: thanks ? "We only publish reviews with your permission." : `This private link is just for you${openUntil ? ` and works until ${openUntil}` : ""}. Please don’t forward it.`,
    },
  });
}
