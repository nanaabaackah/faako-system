import { contentOfType } from "./cms-source.js";

export async function getPageContent(pageKey) {
  return (await contentOfType("pageContent")).find((page) => page.pageKey === pageKey);
}

export function pageSection(page, sectionKey, fallback) {
  const section = page?.sections?.find((candidate) => candidate.sectionKey === sectionKey);
  return section ? {
    ...fallback,
    heading: section.heading || fallback.heading,
    intro: section.intro || fallback.intro,
    items: section.items?.length ? section.items.map(item=>({...item,...(item.image?{image:imageProps(item.image)}:{})})) : fallback.items,
  } : fallback;
}

export function pageFaqs(page, fallback) {
  return page?.faqs?.length ? page.faqs : fallback;
}

const imageProps = (image) => image && ({
  src: `${image.url}?w=1600&auto=format`,
  alt: image.alt,
  width: image.width,
  height: image.height,
});

export function pageHeroProps(page, fallback) {
  if (!page) return fallback;
  return {
    ...fallback,
    title: page.heroTitle || fallback.title,
    accent: page.heroAccent || fallback.accent,
    intro: page.heroIntro || fallback.intro,
    links: page.heroLinks?.length ? page.heroLinks.map(({ label, href }) => [label, href]) : fallback.links,
    images: page.heroImage ? [imageProps(page.heroImage)] : fallback.images,
  };
}

export function pageCtaProps(page, fallback) {
  if (!page) return fallback;
  const image = imageProps(page.scrollImage);
  return {
    ...fallback,
    title: page.scrollTitle || fallback.title,
    text: page.scrollText || fallback.text,
    linkLabel: page.scrollLabel || fallback.linkLabel,
    href: page.scrollHref || fallback.href,
    frameTitle: page.scrollFrameTitle || fallback.frameTitle,
    ...(image ? { image: image.src, alt: image.alt } : {}),
  };
}
