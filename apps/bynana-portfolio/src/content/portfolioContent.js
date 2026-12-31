// All editable portfolio content as one document in the shared format
// (@faako/validation/portfolio-content). Dev ERP imports it, and later publishes
// snapshots in the same shape for the build to use.
import * as about from './about.js';
import * as blog from './blogPosts.js';
import { blogPostDetails } from './blogPostDetails.js';
import * as contact from './contact.js';
import * as home from './home.js';
import { projectDetails } from './projectDetails.js';
import { projects } from './projectsPage.js';
import * as resume from './resume.js';
import { staticPageSeo } from './seo.js';

export const portfolioContent = {
  version: 1,
  home: {
    heroTitle: home.HERO_TITLE,
    heroSubtitle: home.HERO_SUBTITLE,
    blurbTitle: home.BLURB_TITLE,
    blurbBody: home.BLURB_BODY,
    portraitImage: home.PORTRAIT_IMAGE,
    experienceStart: { year: home.EXPERIENCE_START_YEAR, monthIndex: home.EXPERIENCE_START_MONTH_INDEX },
    statsHeadline: home.STATS_HEADLINE,
    statsIntro: home.STATS_INTRO,
    stats: home.STATS,
    services: home.SERVICES,
    experience: home.EXPERIENCE_TIMELINE,
    skills: home.SKILL_LOGOS,
    projects: home.HOME_PROJECTS,
  },
  about: {
    services: about.SERVICES,
    stackColumns: about.STACK_COLUMNS,
    blogPosts: about.BLOG_POSTS,
    projects: about.PROJECTS,
    skills: about.SKILLS,
    certificates: about.CERTIFICATES,
    education: about.EDUCATION,
    clarity: about.ABOUT_CLARITY,
    rows: about.ABOUT_ROWS,
  },
  resume: {
    stats: resume.stats,
    experience: resume.experience,
    projectHighlights: resume.projectHighlights,
    skillGroups: resume.skillGroups,
    certifications: resume.certifications,
    meta: resume.resumeMeta,
  },
  projectsPage: { projects },
  contact: {
    email: contact.CONTACT_EMAIL,
    links: contact.contactLinks,
    focusAreas: contact.contactFocusAreas,
  },
  caseStudies: projectDetails,
  articles: {
    featured: blog.featuredPost,
    cards: blog.articles,
    quickNotes: blog.quickNotes,
    readingList: blog.readingList,
  },
  articlePages: blogPostDetails,
  pageSeo: staticPageSeo,
};
