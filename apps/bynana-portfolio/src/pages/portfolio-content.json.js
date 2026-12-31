// The site's editable content as one JSON document, for Dev ERP to import.
// Everything in it is already public on the site. The build fails if the content
// does not pass the shared format, so an invalid document is never published.
import { parsePortfolioContent } from '@faako/validation/portfolio-content';
import { portfolioContent } from '../content/portfolioContent.js';

export const prerender = true;

export function GET() {
  const result = parsePortfolioContent(portfolioContent);
  if (!result.success) {
    const issues = result.issues.map((item) => `${item.path}: ${item.message}`).join('\n');
    throw new Error(`Portfolio content does not pass the shared format:\n${issues}`);
  }
  return new Response(JSON.stringify(result.data), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
