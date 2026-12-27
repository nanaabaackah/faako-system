// Event stories and media coverage, read from the CMS at build time.
// Nothing falls back to code: without CMS content these pages are simply absent.
import { contentOfType } from "./cms-source.js";

const sized = (image, width = 1600) => image && { src: `${image.url}?w=${width}&auto=format`, width: image.width, height: image.height, alt: image.alt };
export const paragraphsOf = body => String(body || "").split(/\n\s*\n/).map(text => text.trim()).filter(Boolean);

export function storyFromCms(doc) {
  return {
    slug: doc.slug.current, title: doc.title, summary: doc.summary, seo: doc.seo,
    image: sized(doc.image), photos: (doc.photos || []).map(photo => sized(photo)),
    paragraphs: paragraphsOf(doc.body), gallery: doc.gallery || "", links: doc.links || [],
  };
}

export function coverageFromCms(doc) {
  return {
    slug: doc.slug.current, title: doc.title, summary: doc.summary, seo: doc.seo,
    publisher: doc.publisher, publishedAt: doc.publishedAt, href: doc.reportUrl,
    image: sized(doc.image), supportingImage: sized(doc.supportingImage),
    paragraphs: paragraphsOf(doc.body), gallery: doc.gallery || "",
  };
}

export const formatCoverageDate = date => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export async function eventStories() {
  return (await contentOfType("eventStory")).map(storyFromCms);
}

export async function mediaCoverage() {
  return (await contentOfType("mediaCoverage")).map(coverageFromCms)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}
