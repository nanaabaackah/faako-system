import { z } from "zod";
import { emailSchema } from "@faako/validation";

export class FeedbackError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Empty optional text becomes undefined, so "" never reaches the database.
const optionalText = maximum => z.preprocess(value => typeof value === "string" && !value.trim() ? undefined : value,
  z.string().trim().min(1).max(maximum).optional());
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value, "Enter a valid date.");

export const displayNameChoices = Object.freeze(["initial", "first_name", "anonymous"]);
export const feedbackStatuses = Object.freeze(["scheduled", "sent", "submitted", "expired", "cancelled"]);
export const publicationStatuses = Object.freeze(["awaiting_approval", "published", "unpublished", "withdrawn", "declined"]);
export const followUpStatuses = Object.freeze(["follow_up", "reviewed", "resolved"]);

export const feedbackSubmissionSchema = z.object({
  rating: z.number().int().min(1).max(5),
  review: optionalText(3000),
  privateNote: optionalText(3000),
  publishConsent: z.boolean().default(false),
  displayName: z.enum(displayNameChoices).default("initial"),
  idempotencyKey: z.string().uuid(),
}).strict().superRefine((value, context) => {
  if (value.publishConsent && !value.review) context.addIssue({ code: z.ZodIssueCode.custom, path: ["review"], message: "Write a review to let us share it." });
});

export const feedbackSettingsSchema = z.object({
  enabled: z.boolean(),
  requestDelayHours: z.number().int().min(1).max(720),
  reminderIntervalDays: z.number().int().min(1).max(60),
  maxReminders: z.number().int().min(0).max(3),
  linkValidityDays: z.number().int().min(7).max(180),
  followUpThreshold: z.number().int().min(1).max(5),
  recipientStaffIds: z.array(z.string().uuid()).max(20),
  expectedVersion: z.number().int().min(0),
}).strict();

export const standaloneRequestSchema = z.object({
  recipientName: z.string().trim().min(1).max(160),
  recipientEmail: emailSchema,
  tripLabel: z.string().trim().min(1).max(160),
  destination: optionalText(160),
  tripEndDate: isoDate,
  enquiryId: z.string().uuid().optional(),
}).strict();

export const followUpSchema = z.object({
  status: z.enum([...followUpStatuses, "note"]),
  note: optionalText(2000),
}).strict().superRefine((value, context) => {
  if (value.status === "note" && !value.note) context.addIssue({ code: z.ZodIssueCode.custom, path: ["note"], message: "Write a note." });
});

export const feedbackListSchema = z.object({
  view: z.enum(["all", "pending", "awaiting_approval", "published", "private", "follow_up"]).default("all"),
  q: z.string().trim().max(120).optional(),
  planId: z.string().uuid().optional(),
  destination: z.string().trim().max(160).optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  status: z.enum(feedbackStatuses).optional(),
  publication: z.enum(publicationStatuses).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
}).strict();

export const summaryQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
}).strict();

/** "Ama K.", "Ama" or a neutral label, from the traveller's own name. */
export function reviewDisplayName(fullName, choice) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  if (choice === "anonymous" || !parts.length) return "Travel With Ease traveller";
  const first = parts[0].slice(0, 60);
  if (choice === "first_name" || parts.length === 1) return first;
  return `${first} ${parts.at(-1)[0].toUpperCase()}.`;
}

export const firstName = fullName => String(fullName || "").trim().split(/\s+/)[0]?.slice(0, 60) || "";
