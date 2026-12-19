import { inlineRuns, richTextBlocks } from "../content/rich-text.js";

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
  subject: "Travel With Ease — enquiry received",
  heading: "We’ve received your enquiry",
  message:
    "We’ve received your enquiry. We’ll be in touch.",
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
  const greeting = name.trim()
    ? `Hello ${name.trim().slice(0, 160)},`
    : "Hello,";
  const safe = value => typeof value === "string" ? [...value].map(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? " " : character).join("").trim().slice(0, 160) : "";
  const values = { customer: safe(name) || "traveller", service: safe(context.serviceTitle) || "your travel plans", package: safe(context.packageTitle) || "your selected package" };
  const interpolate = value => value.replace(/\{\{(customer|service|package)\}\}/g, (_, key) => values[key]);
  const limits = { subject: 160, heading: 160, message: 6000, ctaLabel: 60, continuationCtaLabel: 60 };
  copy = Object.fromEntries(Object.entries(copy).map(([key, value]) => [key, interpolate(value).slice(0, limits[key] || 160)]));
  const heading = test ? "Email delivery preview" : questionnaireSubmitted ? "We’ve received your trip details" : copy.heading;
  const details = context.details && typeof context.details === "object" ? context.details : {};
  const answers = details.answers && typeof details.answers === "object" ? details.answers : {};
  const clean = value => {
    const result = safe(value);
    return result && !/^help me choose$/i.test(result) ? result : "";
  };
  const dateRange = value => {
    const match = /^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/.exec(clean(value));
    if (!match) return clean(value);
    const dates = match.slice(1).map(item => new Date(`${item}T00:00:00Z`));
    if (dates.some(date => !Number.isFinite(date.valueOf()))) return clean(value);
    const start = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(dates[0]);
    const end = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(dates[1]);
    return `${start}–${end}`;
  };
  const summary = [
    ["Destination", clean(details.destination) || clean(answers["541981576"]) || clean(answers["300000010"])],
    ["Trip type", clean(details.enquiryType) || clean(answers["1087568926"]) || clean(answers["300000006"])],
    ["Proposed travel dates", dateRange(details.travelTimeframe || answers["2025794352"] || answers["300000011"])],
    ["Travellers", Number.isSafeInteger(details.travellers) ? String(details.travellers) : clean(answers["836507955"]) || clean(answers["300000015"])],
    [context.packageTitle ? "Package" : "Service", clean(context.packageTitle) || clean(context.serviceTitle)],
    ["Enquiry reference", typeof context.reference === "string" ? context.reference.slice(0, 8).toUpperCase() : ""],
  ].filter(([, value]) => value);
  const summaryMessage = summary.length ? `\n\nYour enquiry details:\n${summary.map(([label, value]) => `- **${label}:** ${value}`).join("\n")}` : "";
  const message = test
    ? "This is a test of the Travel With Ease email template. No enquiry, booking or payment was created by this preview."
    : `${copy.message}${summaryMessage}${continuation ? "\n\nComplete your trip details using the link below. Valid for 14 days." : ""}\n\nThis acknowledgement is not a booking or payment confirmation.`;
  const effectiveCopy = continuation
    ? { ...copy, ctaLabel: copy.continuationCtaLabel || "Complete your trip details" }
    : copy;
  return brandedEmail({
    heading,
    message,
    greeting,
    copy: effectiveCopy,
    subject: test ? "Travel With Ease — email delivery preview" : copy.subject,
    ctaUrl,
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

function brandedEmail({
  heading,
  message,
  greeting,
  copy,
  subject,
  ctaUrl = "https://travelwitheasegh.com",
}) {
  const automatic =
    "This email was sent automatically by Travel With Ease.";
  const text = `${heading}\n\n${greeting}\n\n${plainEmailMessage(message)}\n\n${copy.ctaLabel}: ${ctaUrl}\n\nTravel With Ease\ninfo@travelwitheasegh.com | +233 20 020 9170\nWhatsApp: https://wa.me/233208387020\nWebsite: https://travelwitheasegh.com\nInstagram: https://www.instagram.com/travelwitheasegh/\nTikTok: https://www.tiktok.com/@travelwitheaseghana\n\n${automatic}`;
  // Inline styles and presentation tables are intentional for email clients.
  const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(heading)}</title></head>
<body style="margin:0;background:#f4ede3;color:#010c33;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff">
<tr><td style="padding:28px;background:#010c33"><a href="https://travelwitheasegh.com"><img src="https://travelwitheasegh.com/brand/Primary%20gold.png" width="208" alt="Travel With Ease" style="display:block;width:208px;max-width:100%;height:auto;border:0;color:#d8b56a"></a></td></tr>
<tr><td style="padding:32px 24px;border-top:4px solid #d8b56a"><h1 style="margin:0 0 24px;font-size:26px;line-height:1.3">${escapeHtml(heading)}</h1>
<p style="font-size:16px;line-height:1.65">${escapeHtml(greeting)}</p>${emailMessage(message)}
<p style="margin:28px 0 8px"><a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:14px 20px;background:#010c33;color:#ffffff;text-decoration:none;font-weight:bold">${escapeHtml(copy.ctaLabel)}</a></p></td></tr>
<tr><td style="padding:24px;background:#f4ede3;font-size:13px;line-height:1.7">
<p><a href="mailto:info@travelwitheasegh.com" style="color:#010c33">info@travelwitheasegh.com</a><br><a href="tel:+233200209170" style="color:#010c33">+233 20 020 9170</a> · <a href="https://wa.me/233208387020" style="color:#010c33">WhatsApp</a></p>
<p><a href="https://www.instagram.com/travelwitheasegh/" style="display:inline-block;padding:12px 8px 12px 0;color:#010c33"><img src="https://travelwitheasegh.com/brand/social/instagram.png" width="24" height="24" alt="" style="vertical-align:middle;border:0"> Instagram</a> <a href="https://www.tiktok.com/@travelwitheaseghana" style="display:inline-block;padding:12px 8px;color:#010c33"><img src="https://travelwitheasegh.com/brand/social/tiktok.png" width="24" height="24" alt="" style="vertical-align:middle;border:0"> TikTok</a></p>
<p style="border-top:1px solid #b6b1a9;padding-top:16px">${automatic}</p>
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

export function proposalDeliveryTemplate({staff=false,url,staging=false}) {
  const heading=staff?"Proposal delivery notice":"Your group proposal";
  return brandedEmail({
    heading,greeting:"Hello,",
    message:staff?"A group proposal has been issued. Sign in to the staff workspace to review delivery and acceptance.":"Your group proposal is ready to review. Open your private link and verify your email address before recording your decision. This link expires after seven days. Please do not forward it.",
    copy:{ctaLabel:staff?"Open staff workspace":"Review proposal"},
    subject:(staging?"[STAGING] ":"")+"Travel With Ease — "+heading,ctaUrl:url,
  });
}

export function proposalVerificationTemplate({code,staging=false,pack=false}) {
  if (!/^[0-9]{6}$/.test(code)) throw new Error("Invalid proposal verification code.");
  const heading=pack?"Your travel pack verification code":"Your proposal verification code";
  return brandedEmail({heading,greeting:"Hello,",message:"Your 6-digit verification code is "+code+". It expires in 10 minutes and can only be used once. Do not share this code. If you did not request it, ignore this email.",copy:{ctaLabel:"Visit Travel With Ease"},subject:(staging?"[STAGING] ":"")+"Travel With Ease — "+heading,ctaUrl:staging?"https://staging.travelwitheasegh.com":"https://travelwitheasegh.com"});
}

export function travelPackDeliveryTemplate({staff=false,url,accessUntil,staging=false}) {
  const heading=staff?"Travel pack delivery notice":"Your travel pack";
  return brandedEmail({
    heading,greeting:"Hello,",
    message:staff?"A travel pack has been issued. Sign in to the staff workspace to review delivery.":"Your travel pack is ready. Open your private link to view your trip details. It is available through "+accessUntil+" (Ghana time).",
    copy:{ctaLabel:staff?"Open staff workspace":"Open travel pack"},
    subject:(staging?"[STAGING] ":"")+"Travel With Ease — "+heading,ctaUrl:url,
  });
}
