// Case studies.
import content from './siteContent.js';

export const projectDetails = content.caseStudies;

export const projectDetailsBySlug = Object.fromEntries(
  projectDetails.map((project) => [project.slug, project]),
);
