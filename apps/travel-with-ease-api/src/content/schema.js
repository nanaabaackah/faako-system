import { z } from "zod";
import { countryCodes } from "@faako/validation";
import { packageOccasions, serviceSlug } from "./catalogue-constants.js";
import { editorialFields } from "./editorial-fields.js";
import { withUpdatedPackageFlow } from "./process-flow.js";
import { placementSlots } from './placement-catalogue.js';
import { brandColorDefaults, brandContrastChecks, buttonRadiusRange, buttonShapes } from "./brand.js";

export const pageNames = [
  "home",
  "about",
  "services",
  "how-it-works",
  "faqs",
  "testimonials",
  "contact",
  "journal",
  "packages",
  "travel-tips",
  "travel-footprint",
  "privacy",
  "terms",
  "cookies",
  "footer",
  'site-appearance',
];
export const pageSchema = z.enum(pageNames);
const text = (max) => z.string().trim().max(max);
const slug = text(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const imagePlacementSchema=z.object({
  imageId:z.string().uuid().nullable().default(null),mobileImageId:z.string().uuid().nullable().default(null),
  focalX:z.number().min(0).max(100).default(50),focalY:z.number().min(0).max(100).default(50),
  mobileFocalX:z.number().min(0).max(100).default(50),mobileFocalY:z.number().min(0).max(100).default(50),
  layout:z.enum(['default','left','right']).default('default'),alt:text(500).default(''),
}).strict();
const packageSchema = z
  .object({
    id: z.string().uuid(),
    slug,
    title: text(120).min(1),
    destination: text(100).min(1),
    // Read-only compatibility for drafts created before destination, occasion
    // and group-friendly became the approved package filter axes. The CMS no
    // longer exposes this ambiguous field and the public filter never reads it.
    category: text(60).default(""),
    tagline: text(200).default(""),
    occasions: z.array(z.enum(packageOccasions.map(item => item.value))).max(5).default([]).refine(items => new Set(items).size === items.length, "Choose each occasion once."),
    groupFriendly: z.boolean().default(false),
    homeFeatureOrder: z.number().int().min(0).max(2).optional(),
    nights: z.number().int().min(0).max(100).nullable().default(null),
    days: z.number().int().min(1).max(101).nullable().default(null),
    pricingStatus: z.enum(["indicative", "coming_soon"]).default("coming_soon"),
    referenceMonth: z.union([z.literal(""), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)]).default(""),
    priceDisclaimer: text(2000).default(""),
    tiers: z.array(z.object({
      id: slug, label: text(80).min(1), description: text(500).default(""),
      amountMinor: z.number().int().min(1).max(100_000_000_000).nullable().default(null),
      currency: z.literal("GHS").default("GHS"),
    }).strict()).max(8).default([]).refine(items => new Set(items.map(item => item.id)).size === items.length, "Tier IDs must be unique."),
    duration: text(60).default(""),
    dates: text(160).default(""),
    overview: text(6000).min(1),
    priceFrom: text(120).default(""),
    priceDisclosure: text(500).default(""),
    availability: z
      .enum(["enquiry", "available", "sold_out", "closed"])
      .default("enquiry"),
    imageId: z.string().uuid().nullable().default(null),
    imagePlacement:imagePlacementSchema.optional(),
    galleryImageIds: z.array(z.string().uuid()).max(12).default([]),
    retainApprovedGallery: z.boolean().default(true),
    retainApprovedImage: z.boolean().default(true),
    highlights: z.array(text(300).min(1)).max(20).default([]),
    inclusions: z.array(text(300).min(1)).max(20).default([]),
    exclusions: z.array(text(300).min(1)).max(20).default([]),
    transport: text(2000).default(""),
    accommodation: text(2000).default(""),
    important: text(2000).default(""),
    itinerary: z
      .array(
        z
          .object({
            day: z.number().int().min(1).max(100),
            title: text(120).min(1),
            text: text(2000).min(1),
          })
          .strict(),
      )
      .max(40)
      .default([])
      .refine(
        (items) => new Set(items.map((item) => item.day)).size === items.length,
        "Itinerary days must be unique.",
      ),
    relatedArticles: z.array(slug).max(8).default([]),
    relatedPackageSlugs: z.array(slug).max(8).default([]),
  })
  .strict()
  .refine(item => item.pricingStatus === "indicative"
    ? item.tiers.length > 0 && item.tiers.every(tier => tier.amountMinor !== null) && Boolean(item.referenceMonth) && Boolean(item.priceDisclaimer)
    : item.tiers.every(tier => tier.amountMinor === null),
  "Indicative prices require tiers, a reference month and the approved disclaimer; coming-soon packages cannot carry prices.");
export const tipCategories = [
  "Before You Go",
  "Packing Smart",
  "Airport Guides",
  "Travel Documents",
  "Destination Preparation",
  "Safety and Practical Advice",
];
const tipSchema = z
  .object({
    slug: text(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    title: text(120).min(1),
    excerpt: text(240).min(1),
    body: text(6000).min(1),
    category: z.enum(tipCategories),
    featured: z.boolean().default(false),
    imagePlacement:imagePlacementSchema.optional(),
    order: z.number().int().min(0).max(999).default(0),
    imageId: z.string().uuid().nullable().default(null),
    relatedArticle: z
      .union([z.literal(""), text(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)])
      .default(""),
  })
  .strict();
// Zanzibar is counted under Tanzania (TZ).
const articleSchema = z
  .object({
    slug: text(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    title: text(120).min(1),
    excerpt: text(240).min(1),
    body: text(6000).min(1),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine(
        (value) =>
          !Number.isNaN(Date.parse(value)) &&
          new Date(value).toISOString().slice(0, 10) === value,
      ),
    category: text(80).default("Travel stories"),
    // Optional editorial taxonomy and article-specific website CTAs.
    series: z.enum(["", "Before you fly", "Visas and entry", "Destinations"]).default(""),
    ctaLabel: text(60).default(""),
    ctaPath: z.enum(["", "/#plan", "/services/travel-readiness-session", "/packages/nairobi", "/packages"]).default(""),
    relatedArticleSlugs: z.array(slug).max(8).default([]),
    homeTipOrder: z.number().int().min(1).max(3).optional(),
    featuredOnJournal: z.boolean().default(false),
    author: text(120).default(""),
    imagePlacement:imagePlacementSchema.optional(),
    imageId: z.string().uuid().nullable().default(null),
    galleryImageIds: z.array(z.string().uuid()).max(12).default([]),
    retainApprovedGallery: z.boolean().default(true),
    retainApprovedImage: z.boolean().default(true),
    relatedPackageSlugs: z.array(slug).max(8).default([]),
  })
  .strict();
export const contentBodySchema = z
  .object({
    heading: text(120).min(1),
    body: text(6000),
    branding: z.object({
      headingFont: z.enum(["poiret-one", "quicksand", "inter", "outfit"]).default("poiret-one"),
      bodyFont: z.enum(["quicksand", "inter", "outfit"]).default("quicksand"),
      headerLogoId: z.string().uuid().nullable().default(null),
      scrolledLogoId: z.string().uuid().nullable().default(null),
      footerLogoId: z.string().uuid().nullable().default(null),
      footerLogoSet: z.boolean().optional(),
      faviconId: z.string().uuid().nullable().default(null),
      socialImageId: z.string().uuid().nullable().default(null),
      logoSizes: z.object({
        headerDesktop: z.number().int().min(60).max(180).optional(),
        headerMobile: z.number().int().min(60).max(160).optional(),
        scrolledDesktop: z.number().int().min(24).max(52).optional(),
        scrolledMobile: z.number().int().min(24).max(48).optional(),
        footerDesktop: z.number().int().min(80).max(240).optional(),
        footerMobile: z.number().int().min(80).max(240).optional(),
      }).strict().optional(),
      // Unset colours and button settings use the approved TWE defaults.
      colors: z.object(Object.fromEntries(Object.keys(brandColorDefaults).map(key => [key, z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit HEX colour such as #010c33.").optional()]))).strict().optional(),
      buttonShape: z.enum(Object.keys(buttonShapes)).optional(),
      buttonRadius: z.number().int().min(buttonRadiusRange.min).max(buttonRadiusRange.max).optional(),
    }).strict().superRefine((branding, context) => {
      for (const check of brandContrastChecks(branding)) {
        if (!check.passes) context.addIssue({ code: z.ZodIssueCode.custom, path: ["colors"], message: `${check.label} needs a contrast of at least ${check.minimum}:1 (now ${check.ratio}:1).` });
      }
    // prefault parses {} through the schema so the font and logo defaults apply.
    }).prefault({}),
    editorialCopy: z.record(z.string(), text(2000).min(1)).default({}),
    reviews: z.array(z.object({
      id: z.string().uuid().optional(),
      fullReview: text(9000).min(1).optional(),
      preview: text(3000).min(1).optional(),
      more: text(6000).optional(),
      rating: z.number().int().min(1).max(5).optional(),
      // Optional attribution. Feedback reviews carry the traveller's chosen
      // display name and link back to the feedback they came from.
      displayName: text(80).min(1).optional(),
      destination: text(160).min(1).optional(),
      featured: z.boolean().optional(),
      source: z.enum(["staff", "feedback"]).optional(),
      feedbackId: z.string().uuid().optional(),
    }).strict().superRefine((review, context) => {
      if (!review.fullReview && !review.preview) context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A full traveller review is required.",
      });
    })).max(30).optional(),
    ctaLabel: text(60).default(""),
    ctaPath: z
      .enum(["/#plan", "/about", "/services", "/destinations", "/packages", "/journal", "/travel-tips", "/contact", "/how-it-works", "/travel-footprint"])
      .default("/#plan"),
    seoTitle: text(70).min(1),
    seoDescription: text(180).min(1),
    imageId: z.string().uuid().nullable().default(null),
    // Two independently editable, client-approved booking flows. Optional for
    // other CMS pages; never substitute a combined flow for missing data.
    processFlows: z.object({
      package: z.object({
        steps: z.array(z.object({
          heading: text(160).min(1),
          text: text(2000).min(1),
        }).strict()).min(1).max(12),
        // Explicit step-count edits must not trigger the legacy four-to-five
        // package migration on later autosaves or publications.
        customStepCount: z.boolean().default(false),
        example: text(2500).min(1),
        exampleSteps: z.array(z.object({ heading: text(160).min(1), text: text(2000).min(1) }).strict()).min(1).max(12).optional(),
      }).strict(),
      planning: z.object({
        steps: z.array(z.object({
          heading: text(160).min(1),
          text: text(2000).min(1),
        }).strict()).min(1).max(12),
        example: text(2500).min(1),
        exampleSteps: z.array(z.object({ heading: text(160).min(1), text: text(2000).min(1) }).strict()).min(1).max(12).optional(),
      }).strict(),
    }).strict().optional(),
    entries: z
      .array(
        z
          .object({
            id:z.string().uuid().optional(),
            imagePlacement:imagePlacementSchema.optional(),
            heading: text(160).min(1),
            serviceSlug: slug.optional(),
            section: z.enum(["A", "B"]).optional(),
            // Independent listing/home card copy; legacy pages fall back to text.
            cardSummary: text(240).optional(),
            text: text(2000).min(1),
            attribution: text(160).default(""),
          })
          .strict(),
      )
      .max(30)
      .default([]),
    contactEmail: z
      .union([z.literal(""), z.string().email().max(254)])
      .default(""),
    imagePlacements:z.record(z.string(), imagePlacementSchema).default({}),
    contactPhone: text(40)
      .regex(/^[+0-9 ()-]*$/)
      .default(""),
    footerLinks: z.array(z.object({
      id: z.string().uuid(),
      group: z.enum(["explore", "social", "contact", "legal"]),
      label: text(120).min(1),
      href: text(500).refine(value => value.startsWith("/") || /^https:\/\//.test(value) || /^(mailto:|tel:)/.test(value), "Enter a supported internal or secure external link."),
      visible: z.boolean().default(true),
      order: z.number().int().min(0).max(999).default(0),
    }).strict()).max(40).default([]).refine(items => new Set(items.map(item => item.id)).size === items.length, "Footer link IDs must be unique."),
    // About only: a name and a logo from the media library, with an optional
    // secure link to the accrediting body.
    accreditations: z.array(z.object({
      id: z.string().uuid(),
      name: text(120).min(1, "Enter the accreditation's name."),
      logoId: z.string({ error: "Choose a logo." }).uuid({ error: "Choose a logo." }),
      url: text(500).refine(value => value === "" || (/^https:\/\/[^\s]+$/.test(value) && URL.canParse(value)), "Enter a secure link starting with https://.").default(""),
    }).strict()).max(24).default([]).refine(items => new Set(items.map(item => item.id)).size === items.length, "Accreditation IDs must be unique."),
    articles: z
      .array(articleSchema)
      .max(20)
      .default([])
      .refine(
        (items) =>
          new Set(items.map((item) => item.slug)).size === items.length,
        "Article URLs must be unique.",
      ).refine(items => items.filter(item => item.featuredOnJournal).length <= 1,
        "Select only one featured Journal article."),
    tips: z
      .array(tipSchema)
      .max(30)
      .default([])
      .refine(
        (items) =>
          new Set(items.map((item) => item.slug)).size === items.length,
        "Tip URLs must be unique.",
      ),
    packages: z
      .array(packageSchema)
      .max(30)
      .default([])
      .refine(
        (items) =>
          new Set(items.map((item) => item.slug)).size === items.length &&
          new Set(items.map((item) => item.id)).size === items.length,
        "Package IDs and URLs must be unique.",
      ),
    footprint: z
      .array(
        z
          .object({
            countryCode: z.enum(countryCodes),
            total: z.number().int().min(0).max(1_000_000),
            status: z.literal("verified"),
          })
          .strict(),
      )
      .max(countryCodes.length)
      .default([])
      .refine(
        (items) =>
          new Set(items.map((item) => item.countryCode)).size === items.length,
        "Choose each country once.",
      ),
    experienceCountries: z.array(z.object({
      countryCode: z.enum(countryCodes),
      source: z.enum(["founder", "business"]),
      visitCount: z.number().int().min(1).max(1_000_000).nullable().default(null),
      countQualifier: z.enum(["exact", "approximate", "at_least", "unspecified"]).default("unspecified"),
    }).strict().refine(row => row.visitCount === null
      ? row.countQualifier === "unspecified" : row.countQualifier !== "unspecified",
    "Specify whether the supplied visit count is exact, approximate or a lower bound."))
      .max(countryCodes.length).default([])
      .refine(rows => new Set(rows.map(row => row.countryCode)).size === rows.length,
        "Travel experience countries must be unique."),
  })
  .strict();
export function contentForPage(page, body) {
  pageSchema.parse(page);
  const value = contentBodySchema.parse(body);
  const editorialKeys = new Set([
    ...(editorialFields[page] || []).map(([key]) => key),
    ...(page === "site-appearance" ? (editorialFields.footer || []).map(([key]) => key) : []),
  ]);
  for (const [key, copy] of Object.entries(value.editorialCopy)) {
    if (!editorialKeys.has(key)) throw new ContentError(400, "validation_error", "Choose a supported editorial field for this section.");
    const routePatterns = {
      heroSecondaryPath: /^\/(?:packages|services|how-it-works|about|journal)(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/,
      packageExamplePath: /^\/packages\/[a-z0-9]+(?:-[a-z0-9]+)*$/,
      readinessPath: /^\/services\/[a-z0-9]+(?:-[a-z0-9]+)*$/,
    };
    if (Object.hasOwn(routePatterns, key) && !routePatterns[key].test(copy)) throw new ContentError(400, "validation_error", "Choose a valid internal website destination.");
    if (key === "heroSignature" && copy.length > 100) throw new ContentError(400, "validation_error", "Keep the handwritten phrase within 100 characters.");
    const socialPatterns = { instagramUrl: /^https:\/\/www\.instagram\.com\/[a-zA-Z0-9_.]+\/?$/, tiktokUrl: /^https:\/\/www\.tiktok\.com\/@[a-zA-Z0-9_.]+\/?$/, whatsappUrl: /^https:\/\/wa\.me\/[1-9][0-9]{6,14}$/ };
    if (Object.hasOwn(socialPatterns, key) && !socialPatterns[key].test(copy)) throw new ContentError(400, "validation_error", "Enter a valid Instagram, TikTok or WhatsApp profile link.");
  }
  if (page !== "home" && value.reviews !== undefined) throw new ContentError(400, "validation_error", "Edit traveller reviews in Home.");
  if (page !== "footer" && value.footerLinks.length) throw new ContentError(400, "validation_error", "Edit footer links in Footer.");
  if (page !== "about" && value.accreditations.length) throw new ContentError(400, "validation_error", "Edit accreditations in About.");
  const allowed=new Set(placementSlots(page).map(slot=>slot.id));
  for(const [key,placement] of Object.entries(value.imagePlacements)) {
    if(!allowed.has(key)||(!placementSlots(page).find(slot=>slot.id===key)?.split&&placement.layout!=='default')) throw new ContentError(400,'validation_error','Choose a supported image placement and layout for this section.');
  }
  if (page === "services") {
    const slugs = value.entries.map(entry => entry.serviceSlug || serviceSlug(entry.heading));
    if (slugs.some(key => !key) || new Set(slugs).size !== slugs.length) throw new ContentError(400, "validation_error", "Service URLs must be unique.");
  } else if (value.entries.some(entry => entry.serviceSlug)) throw new ContentError(400, "validation_error", "Service URLs belong in Services.");
  if (page !== "terms" && value.entries.some(entry => entry.section)) throw new ContentError(400, "validation_error", "Terms Section A/B grouping belongs in Terms.");
  if (page === "terms") {
    // Legacy revisions have four A entries followed by B entries. Preserve that
    // boundary until an editor explicitly tags each entry; never reorder terms.
    const sectionOrder = value.entries.map((entry, index) => entry.section || (index < 4 ? "A" : "B"));
    if (sectionOrder.some((section, index) => section === "A" && sectionOrder.slice(0, index).includes("B")))
      throw new ContentError(400, "validation_error", "Section A terms must precede Section B terms.");
  }
  const entryIds=value.entries.map(entry=>entry.id).filter(Boolean);
  const recordPlacements=[...value.entries,...value.packages,...value.articles,...value.tips].map(record=>record.imagePlacement).filter(Boolean);
  if(recordPlacements.some(placement=>placement.layout!=='default'))throw new ContentError(400,'validation_error','Record photographs use the existing card or gallery layout.');
  if(new Set(entryIds).size!==entryIds.length)throw new ContentError(400,'validation_error','Each content entry needs its own stable identifier.');
  if (
    (page !== "journal" && value.articles.length) ||
    (page !== "travel-tips" && value.tips.length) ||
    (page !== "packages" && value.packages.length) ||
    (page !== "travel-footprint" && (value.footprint.length || value.experienceCountries.length))
  ) {
    throw new ContentError(
      400,
      "validation_error",
      "Use the packages, journal, travel tips or travel footprint section for those records.",
    );
  }
  if (page === "how-it-works" && value.processFlows) value.processFlows = withUpdatedPackageFlow(value.processFlows);
  return value;
}
export const saveContentSchema = z
  .object({
    expectedVersion: z.number().int().min(0),
    body: contentBodySchema,
  })
  .strict();
export const versionSchema = z
  .object({ expectedVersion: z.number().int().min(1) })
  .strict();

export class ContentError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function contentMediaIds(body) {
  return [
    ...new Set(
      [
        body.imageId,
        body.branding?.headerLogoId,
        body.branding?.scrolledLogoId,
        body.branding?.footerLogoId,
        body.branding?.faviconId,
        body.branding?.socialImageId,
        ...[...Object.values(body.imagePlacements||{}),...body.entries.map(entry=>entry.imagePlacement),...body.tips.map(tip=>tip.imagePlacement),...[...body.packages,...body.articles].map(item=>item.imagePlacement)].filter(Boolean).flatMap(placement=>[placement.imageId,placement.mobileImageId]),
        ...body.tips.map((tip) => tip.imageId),
        ...(body.accreditations || []).map((item) => item.logoId),
        ...[...body.packages, ...body.articles].flatMap((item) => [
          item.imageId,
          ...item.galleryImageIds,
        ]),
      ].filter(Boolean),
    ),
  ];
}
