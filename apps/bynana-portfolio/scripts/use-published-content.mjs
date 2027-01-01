// Before Astro builds, replace the repository's content with the snapshot published from
// Dev ERP, when publishing is set up. Runs on every build:
//
// - No PORTFOLIO_SNAPSHOT_URL or PORTFOLIO_BUILD_TOKEN: keep the repository content.
// - Cloudflare branch = PORTFOLIO_PREVIEW_BRANCH (default "portfolio-preview"): the preview snapshot.
// - Cloudflare branch = "main", or a build outside Cloudflare: the live snapshot.
// - Any other branch: keep the repository content, so code previews stay predictable.
// - Nothing published yet: keep the repository content.
// - Anything else going wrong: fail the build, so Cloudflare keeps the live site as it was.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parsePortfolioContent } from '@faako/validation/portfolio-content';

const CONTENT_PATH = fileURLToPath(new URL('../src/content/site-content.json', import.meta.url));
const RESUME_PATH = fileURLToPath(new URL('../public/documents/Nana Aba Ackah Resume.pdf', import.meta.url));
const TIMEOUT_MS = 30_000;
const MAX_PDF_BYTES = 5 * 1024 * 1024;

export const snapshotTarget = (env) => {
  if (!env.CF_PAGES_BRANCH) return 'live';
  if (env.CF_PAGES_BRANCH === (env.PORTFOLIO_PREVIEW_BRANCH || 'portfolio-preview')) return 'preview';
  return env.CF_PAGES_BRANCH === 'main' ? 'live' : null;
};

export async function usePublishedContent({ env = process.env, fetchImpl = fetch, contentPath = CONTENT_PATH, resumePath = RESUME_PATH, log = console.log } = {}) {
  const base = String(env.PORTFOLIO_SNAPSHOT_URL || '').trim().replace(/\/+$/, '');
  const token = String(env.PORTFOLIO_BUILD_TOKEN || '').trim();
  if (!base || !token) { log('Publishing is not set up; building the content in the repository.'); return { used: 'repository' }; }
  if (!base.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw new Error('PORTFOLIO_SNAPSHOT_URL must use https.');
  const target = snapshotTarget(env);
  if (!target) { log(`Branch ${env.CF_PAGES_BRANCH} builds the content in the repository.`); return { used: 'repository' }; }

  const request = (path) => fetchImpl(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  const response = await request(`/api/public/portfolio/snapshot?target=${target}`);
  if (response.status === 404) { log(`Nothing is published for ${target} yet; building the content in the repository.`); return { used: 'repository' }; }
  if (!response.ok) throw new Error(`Dev ERP answered ${response.status} for the ${target} snapshot.`);
  const snapshot = await response.json();
  const result = parsePortfolioContent(snapshot.content);
  if (!result.success) {
    throw new Error(`The ${target} snapshot does not pass the content format:\n${result.issues.map((item) => `${item.path}: ${item.message}`).join('\n')}`);
  }

  let pdf = null;
  if (snapshot.resumePdf) {
    const pdfResponse = await request(`/api/public/portfolio/snapshot/resume.pdf?target=${target}`);
    if (!pdfResponse.ok) throw new Error(`Dev ERP answered ${pdfResponse.status} for the ${target} résumé PDF.`);
    pdf = Buffer.from(await pdfResponse.arrayBuffer());
    if (!pdf.length || pdf.length > MAX_PDF_BYTES || pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(`The ${target} résumé PDF is not a valid PDF.`);
  }

  // Both files are checked before either is written, so a failure never leaves half an update.
  await writeFile(contentPath, `${JSON.stringify(result.data, null, 2)}\n`);
  if (pdf) await writeFile(resumePath, pdf);
  log(`Building the ${target} snapshot: publication ${snapshot.publicationId}, draft version ${snapshot.revision}${pdf ? ', with its résumé PDF' : ''}.`);
  return { used: target, publicationId: snapshot.publicationId, revision: snapshot.revision, resumePdf: Boolean(pdf) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  usePublishedContent().catch((error) => {
    console.error(`Stopping the build: ${error.message}`);
    process.exit(1);
  });
}
