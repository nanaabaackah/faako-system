// Post-trip feedback is off unless TWE_FEEDBACK_ENABLED=true and a dedicated
// link secret is configured. The in-app setting must also be enabled before
// any automatic request is created.
const environments = ["development", "test", "staging", "production"];
const siteOrigins = { production: "https://travelwitheasegh.com", staging: "https://staging.travelwitheasegh.com" };

function readKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw new Error("TWE_FEEDBACK_LINK_SECRET must be a 32-byte base64url secret.");
  const key = Buffer.from(value, "base64url");
  if (key.length !== 32 || key.toString("base64url") !== value) throw new Error("Invalid TWE_FEEDBACK_LINK_SECRET.");
  return key;
}

function localOrigin(value) {
  const raw = value || "http://localhost:4328";
  const url = new URL(raw);
  if (url.origin !== raw || !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("TWE_PUBLIC_SITE_ORIGIN must be a local origin outside staging and production.");
  return url.origin;
}

export function readFeedbackConfig(env = process.env) {
  if (env.TWE_FEEDBACK_ENABLED !== "true") return null;
  const environment = env.APP_ENV || "development";
  if (!environments.includes(environment)) throw new Error("Invalid feedback environment.");
  const key = readKey(env.TWE_FEEDBACK_LINK_SECRET);
  for (const other of [env.TWE_PROPOSAL_SHARING_SECRET, env.TWE_ENQUIRY_CONTINUATION_SECRET, env.TWE_INVITATION_DELIVERY_SECRET]) {
    if (other && Buffer.from(other, "base64url").equals(key)) throw new Error("Feedback links require a distinct secret.");
  }
  const siteOrigin = siteOrigins[environment] || localOrigin(env.TWE_PUBLIC_SITE_ORIGIN);
  return Object.freeze({ environment, key, siteOrigin });
}
