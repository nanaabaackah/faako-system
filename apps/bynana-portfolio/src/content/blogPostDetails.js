// Article pages.
import content from './siteContent.js';

export const blogPostDetails = content.articlePages;

export const blogPostDetailsBySlug = Object.fromEntries(
  blogPostDetails.map((post) => [post.slug, post]),
);
