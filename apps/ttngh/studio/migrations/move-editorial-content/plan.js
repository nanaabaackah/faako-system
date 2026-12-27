/**
 * Builds the Sanity drafts for the content moved out of the website code.
 * Pure: `assetFor(file)` returns the uploaded image asset id for a path under
 * apps/ttngh/public, so the plan can be checked without touching Sanity.
 *
 * Documents get stable ids (`<type>.<slug>`) and are created only as drafts,
 * so an editor reviews and publishes each one. Existing documents are never
 * changed.
 */
export const documentId = (type, slug) => `${type}.${slug}`;

const imageOf = (assetFor, { file, alt }) => ({ _type: "image", asset: { _type: "reference", _ref: assetFor(file) }, alt });
const photosOf = (assetFor, photos) => photos.map((photo, index) => ({ _key: `photo-${index + 1}`, image: imageOf(assetFor, photo), consentStatus: "approved" }));
const albumRef = slug => slug && { _type: "reference", _ref: documentId("galleryAlbum", slug), _weak: true, _strengthenOnPublish: { type: "galleryAlbum" } };
const seoFrom = summary => {
  if (summary.length < 50 || summary.length > 160) throw new Error(`Summary must be 50–160 characters to reuse as the search description: "${summary}"`);
  return { description: summary };
};
const draft = (type, slug, fields) => ({ _id: `drafts.${documentId(type, slug)}`, _type: type, slug: { _type: "slug", current: slug }, ...fields });

export function planEditorialDrafts({ galleryAlbums, eventStories, mediaCoverage }, assetFor) {
  const albums = new Set(galleryAlbums.map(album => album.slug));
  const checkAlbum = slug => { if (slug && !albums.has(slug)) throw new Error(`Unknown gallery album "${slug}"`); return slug; };
  return [
    ...galleryAlbums.map((album, index) => draft("galleryAlbum", album.slug, {
      title: album.title, summary: album.summary, photos: photosOf(assetFor, album.photos), sortOrder: index + 1,
    })),
    ...eventStories.map((story, index) => draft("eventStory", story.slug, {
      title: story.title, summary: story.summary, seo: seoFrom(story.summary),
      image: imageOf(assetFor, story.image), body: story.paragraphs.join("\n\n"),
      photos: photosOf(assetFor, story.photos),
      ...(story.gallery ? { gallery: albumRef(checkAlbum(story.gallery)) } : {}),
      links: story.links.map((link, linkIndex) => ({ _key: `link-${linkIndex + 1}`, label: link.label, href: link.href })),
      sortOrder: index + 1,
    })),
    ...mediaCoverage.map((item, index) => draft("mediaCoverage", item.slug, {
      title: item.title, summary: item.summary, seo: seoFrom(item.summary),
      publisher: item.publisher, publishedAt: item.publishedAt, reportUrl: item.reportUrl,
      image: imageOf(assetFor, item.image), supportingImage: imageOf(assetFor, item.supportingImage),
      body: item.paragraphs.join("\n\n"),
      ...(item.gallery ? { gallery: albumRef(checkAlbum(item.gallery)) } : {}),
      sortOrder: index + 1,
    })),
  ];
}

/** Every image file the plan uploads, once each. */
export function imageFiles({ galleryAlbums, eventStories, mediaCoverage }) {
  return [...new Set([
    ...galleryAlbums.flatMap(album => album.photos),
    ...eventStories.flatMap(story => [story.image, ...story.photos]),
    ...mediaCoverage.flatMap(item => [item.image, item.supportingImage]),
  ].map(image => image.file))];
}
