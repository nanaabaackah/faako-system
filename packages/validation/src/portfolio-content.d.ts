import type { z } from "zod";

/** The byNana portfolio's editable content document. See portfolio-content.js for every field. */
export interface PortfolioContent {
  version: 1;
  home: Record<string, unknown>;
  about: Record<string, unknown>;
  resume: Record<string, unknown>;
  projectsPage: { projects: Record<string, unknown>[] };
  contact: { email: string; links: Record<string, unknown>[]; focusAreas: string[] };
  caseStudies: (Record<string, unknown> & { slug: string })[];
  articles: Record<string, unknown>;
  articlePages: (Record<string, unknown> & { slug: string })[];
  pageSeo: Record<string, { title: string; description: string; schemaType?: "ProfilePage"; noIndex?: boolean }>;
}

export interface PortfolioContentIssue {
  /** Where the problem is, for example "home.stats.0.label". */
  path: string;
  message: string;
}

export declare const PORTFOLIO_CONTENT_VERSION: 1;
export declare const PORTFOLIO_HOME_ICON_KEYS: readonly string[];
export declare const PORTFOLIO_CONTACT_ICON_KEYS: readonly string[];
export declare const PORTFOLIO_STATIC_PAGES: readonly string[];
export declare const PORTFOLIO_ABOUT_LISTS: readonly string[];
export declare const portfolioContentSchema: z.ZodType<PortfolioContent>;
export declare function parsePortfolioContent(value: unknown):
  | { success: true; data: PortfolioContent }
  | { success: false; issues: PortfolioContentIssue[] };
