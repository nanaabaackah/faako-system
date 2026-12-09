// One presentation map connects the public journey to the CMS. It describes
// editorial order and ownership only; storage schemas remain authoritative in
// the API and shared records are never duplicated by this map.
const section = (id, label, options = {}) => Object.freeze({ id, label, ...options });

export const pagePresentation = Object.freeze({
  home: [
    section("hero", "Hero", { imageSlots: ["hero"], fieldKeys: ["heroSignature", "heroSecondaryPath", "heroSecondary", "heroScroll"] }),
    section("about", "About introduction", { sharedPage: "about", fieldKeys: ["aboutCta"] }),
    section("services", "Our services", { sharedPage: "services", imageSlots: ["services-feature"], fieldKeys: ["servicesCta"] }),
    section("featured-packages", "Featured packages", { sharedPage: "packages", fieldKeys: ["featuredHeading", "featuredBody", "featuredCta"] }),
    section("how-it-works", "How It Works", { sharedPage: "how-it-works" }),
    section("travel-footprint", "Travel Footprint", { sharedPage: "travel-footprint" }),
    section("travel-tips", "Before You Go / Travel Tips", { sharedPage: "journal", fieldKeys: ["tipsHeading", "tipsCta"] }),
    section("closing-cta", "Closing CTA", { fieldKeys: ["closingHeading", "closingBody", "closingCta"] }),
    section("traveller-reviews", "Traveller Reviews", { fieldKeys: ["reviewsHeading"], reviews: true }),
    section("enquiry", "Enquiry section", { sharedPage: "contact" }),
    section("footer", "Footer", { sharedPage: "footer" }),
  ],
  packages: [
    section("introduction", "Packages introduction", { imageSlots: ["header"] }),
    section("package-listing", "Filters and package cards", { collection: "packages", fieldKeys: ["listingCta"] }),
    section("package-detail", "Individual package details", { collection: "packages", fieldKeys: ["overviewHeading", "highlightsHeading", "inclusionsHeading", "exclusionsHeading", "transportHeading", "accommodationHeading", "itineraryHeading", "galleryHeading", "importantHeading", "pricedHeading"] }),
    section("package-enquiry", "Package enquiry", { fieldKeys: ["enquireCta", "detailHeading"] }),
    section("related-content", "Related journeys and Journal", { fieldKeys: ["relatedHeading", "journalHeading"] }),
  ],
  services: [
    section("introduction", "Services introduction", { imageSlots: ["header"] }),
    section("service-listing", "Service cards", { collection: "entries", fieldKeys: ["cardCta"] }),
    section("service-detail", "Individual service details", { collection: "entries", fieldKeys: ["detailCta", "processCta", "relatedHeading"] }),
  ],
  "how-it-works": [
    section("introduction", "Introduction", { imageSlots: ["feature"] }),
    section("homepage-stepper", "Homepage process stepper", { fieldKeys: ["packageTab", "planningTab", "detailsLink", "finishHeading", "finishBody", "finishCta"] }),
    section("package-process", "Package booking process", { collection: "processFlows.package", fieldKeys: ["packageTitle", "packageExample", "packageExamplePath", "packageExampleAction", "packageExampleCta", "packageTermsCta"] }),
    section("planning-process", "Personal planning process", { collection: "processFlows.planning", fieldKeys: ["planningTitle", "planningExample", "planningExampleAction", "planningTermsCta"] }),
    section("readiness", "Travel Readiness Session", { sharedPage: "services", fieldKeys: ["readinessPath", "readinessBody", "readinessCta"] }),
  ],
  journal: [
    section("introduction", "Journal introduction", { imageSlots: ["header"] }),
    section("featured-story", "Featured story", { collection: "articles", fieldKeys: ["featuredHeading", "browseCta"] }),
    section("journal-listing", "Journal listing", { collection: "articles", fieldKeys: ["archiveHeading", "archiveBody"] }),
    section("article-detail", "Individual Journal articles", { collection: "articles", fieldKeys: ["relatedReading", "relatedJourneys", "keepReading"] }),
  ],
  about: [
    section("introduction", "About introduction", { imageSlots: ["header"] }),
    section("story", "Our story", { imageSlots: ["story"], collection: "entries" }),
  ],
  faqs: [section("introduction", "FAQ introduction", { imageSlots: ["header"] }), section("questions", "Questions and answers", { collection: "entries" })],
  contact: [section("introduction", "Contact introduction", { imageSlots: ["header"] }), section("contact-details", "Contact details"), section("enquiry", "Enquiry section", { fieldKeys: ["enquiryHeading", "enquiryBody", "enquiryCta", "whatsappCta"] })],
  "travel-footprint": [section("introduction", "Travel Footprint introduction", { imageSlots: ["header"] }), section("verified-countries", "Verified countries", { collection: "footprint" })],
  privacy: [section("introduction", "Privacy introduction", { imageSlots: ["header"] }), section("privacy-sections", "Privacy sections", { collection: "entries" })],
  terms: [section("introduction", "Terms introduction", { imageSlots: ["header"] }), section("planning-terms", "Planning terms", { collection: "entries" }), section("package-terms", "Package terms", { collection: "entries" })],
  cookies: [section("introduction", "Cookie information introduction", { imageSlots: ["header"] }), section("cookie-sections", "Cookie information", { collection: "entries" })],
  footer: [section("footer-content", "Footer content", { imageSlots: ["footer-background"] }), section("footer-navigation", "Navigation and contact links", { collection: "footerLinks" })],
  navigation: [section("navigation", "Navigation labels")],
  "site-appearance": [section("brand", "Brand assets"), section("shared-imagery", "Shared CTA imagery", { imageSlots: ["footer-background", "cta-headphones", "cta-tablet", "cta-laptop", "cta-phone", "cta-camera"] })],
});

// Kept out of the normal page selector because /travel-tips now redirects to
// Journal. Existing records remain readable and publish-compatible.
export const legacyEditorialPages = Object.freeze({
  "travel-tips": { label: "Legacy Travel Tips", replacement: "journal" },
});

export const sectionsForPage = page => pagePresentation[page] || [section("introduction", "Page content")];
