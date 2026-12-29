// Email delivery status as staff read it, shared by the CMS send panels.
export const emailLabel = { queued: "Queued", sent: "Sent", delivered: "Delivered", delayed: "Delayed", bounced: "Bounced", failed: "Failed", suppressed: "Not sent", complained: "Marked as spam" };
export const emailTone = value => value === "delivered" ? "success" : ["failed", "bounced", "complained", "suppressed"].includes(value) ? "danger" : "neutral";
