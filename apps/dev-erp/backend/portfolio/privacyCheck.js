// Before publishing, look for things that should not reach the public site.
// Secrets block publishing. Other findings are warnings the publisher confirms, and only
// new ones are shown: anything already on the live site (or, before the first publish,
// in the imported site content) is public already.

const SECRETS = [
  ["a payment provider secret key", /\bsk_(?:live|test)_[A-Za-z0-9]{10,}/g],
  ["a GitHub access token", /\bgh[pousr]_[A-Za-z0-9]{20,}/g],
  ["an AWS access key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ["a Slack token", /\bxox[abpr]-[A-Za-z0-9-]{10,}/g],
  ["an email service API key", /\bre_[A-Za-z0-9]{16,}/g],
  ["a bearer token", /\bBearer\s+[A-Za-z0-9._-]{20,}/g],
  ["a database address with a password", /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s:@/]+:[^\s@/]+@[^\s]+/gi],
];

const WARNINGS = [
  ["an email address", /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ["a link to a code repository", /https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org)\/[^\s"')]+/gi],
  ["an internal address", /\b(?:localhost(?::\d+)?|127\.0\.0\.1(?::\d+)?|(?:10|192\.168)\.\d{1,3}\.\d{1,3}(?:\.\d{1,3})?|[\w-]+\.(?:up\.)?railway\.(?:app|internal)|[\w-]+\.pages\.dev|api\.dev\.nanaabaackah\.com)\b/gi],
  ["a price", /(?:GHS|GH₵|₵|USD|US\$|CAD|C\$|\$|€|£)\s?\d[\d,]*(?:\.\d+)?\b|\b\d[\d,]*(?:\.\d+)?\s?(?:GHS|cedis|USD|CAD|dollars)\b/gi],
];

// A profile page (github.com/name) is public by design; a repository path may be private.
const isProfileLink = (text) => /^https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org)\/[\w.-]+\/?$/i.test(text);

const strings = (value, path = [], found = []) => {
  if (Array.isArray(value)) value.forEach((item, index) => strings(item, [...path, index], found));
  else if (value && typeof value === "object") Object.entries(value).forEach(([key, item]) => strings(item, [...path, key], found));
  else if (typeof value === "string") found.push([path.join("."), value]);
  return found;
};

// Secrets are never echoed back in full, even to the publisher.
const mask = (text) => (text.length <= 8 ? "****" : `${text.slice(0, 4)}…${text.slice(-2)}`);

const scan = (content) => {
  const contactEmail = String(content?.contact?.email || "").toLowerCase();
  const blocking = [];
  const warnings = [];
  for (const [path, text] of strings(content)) {
    for (const [kind, pattern] of SECRETS) {
      for (const match of text.matchAll(pattern)) blocking.push({ path, kind, excerpt: mask(match[0]) });
    }
    for (const [kind, pattern] of WARNINGS) {
      for (const match of text.matchAll(pattern)) {
        const found = match[0];
        if (kind === "an email address" && found.toLowerCase() === contactEmail) continue;
        if (kind === "a link to a code repository" && isProfileLink(found)) continue;
        warnings.push({ path, kind, excerpt: found });
      }
    }
  }
  return { blocking, warnings };
};

/** Findings in the draft. Warnings already present in the public baseline are left out. */
export const checkPortfolioPrivacy = (content, baseline = null) => {
  const { blocking, warnings } = scan(content);
  const known = new Set(baseline ? scan(baseline).warnings.map((item) => `${item.kind}|${item.excerpt}`) : []);
  return { blocking, warnings: warnings.filter((item) => !known.has(`${item.kind}|${item.excerpt}`)) };
};
