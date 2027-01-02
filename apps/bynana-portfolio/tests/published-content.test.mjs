import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { portfolioContent } from '../src/content/portfolioContent.js';
import { snapshotTarget, usePublishedContent } from '../scripts/use-published-content.mjs';

const env = { PORTFOLIO_SNAPSHOT_URL: 'https://api.example', PORTFOLIO_BUILD_TOKEN: 'build-secret', CF_PAGES_BRANCH: 'main' };
const pdf = Buffer.from('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF\n');
const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, arrayBuffer: async () => new ArrayBuffer(0) });

const workspace = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'portfolio-content-'));
  const contentPath = path.join(dir, 'site-content.json');
  const resumePath = path.join(dir, 'resume.pdf');
  writeFileSync(contentPath, '{"repository":true}');
  writeFileSync(resumePath, 'repository pdf');
  const uploadsDir = path.join(dir, 'uploads');
  mkdirSync(uploadsDir);
  writeFileSync(path.join(uploadsDir, 'old-0000000000.webp'), 'stale');
  return { contentPath, resumePath, uploadsDir, read: () => [readFileSync(contentPath, 'utf8'), readFileSync(resumePath, 'utf8')] };
};

test('the live branch builds the live snapshot, the preview branch the preview one, other branches the repository', () => {
  assert.equal(snapshotTarget({}), 'live');
  assert.equal(snapshotTarget({ CF_PAGES_BRANCH: 'main' }), 'live');
  assert.equal(snapshotTarget({ CF_PAGES_BRANCH: 'portfolio-preview' }), 'preview');
  assert.equal(snapshotTarget({ CF_PAGES_BRANCH: 'staging', PORTFOLIO_PREVIEW_BRANCH: 'staging' }), 'preview');
  assert.equal(snapshotTarget({ CF_PAGES_BRANCH: 'feat/something' }), null);
});

test('without publishing set up, or on another branch, the repository content is built unchanged', async () => {
  const files = workspace();
  const fetchImpl = async () => { throw new Error('should not fetch'); };
  assert.equal((await usePublishedContent({ env: {}, fetchImpl, ...files, log: () => {} })).used, 'repository');
  assert.equal((await usePublishedContent({ env: { ...env, CF_PAGES_BRANCH: 'feat/x' }, fetchImpl, ...files, log: () => {} })).used, 'repository');
  assert.deepEqual(files.read(), ['{"repository":true}', 'repository pdf']);
});

test('a published snapshot and its résumé PDF replace the repository files', async () => {
  const files = workspace();
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push([url, options.headers.Authorization, options.redirect]);
    return url.endsWith('resume.pdf?target=live')
      ? { ok: true, status: 200, arrayBuffer: async () => pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.length) }
      : json({ publicationId: 12, revision: 7, content: portfolioContent, resumePdf: true });
  };
  const result = await usePublishedContent({ env, fetchImpl, ...files, log: () => {} });
  assert.deepEqual(result, { used: 'live', publicationId: 12, revision: 7, resumePdf: true, images: 0 });
  assert.deepEqual(requests, [
    ['https://api.example/api/public/portfolio/snapshot?target=live', 'Bearer build-secret', 'error'],
    ['https://api.example/api/public/portfolio/snapshot/resume.pdf?target=live', 'Bearer build-secret', 'error'],
  ]);
  assert.deepEqual(JSON.parse(readFileSync(files.contentPath, 'utf8')), portfolioContent);
  assert.deepEqual(readFileSync(files.resumePath), pdf);
});

test('before anything is published, the repository content is built', async () => {
  const files = workspace();
  assert.equal((await usePublishedContent({ env, fetchImpl: async () => json({ error: 'none' }, 404), ...files, log: () => {} })).used, 'repository');
  assert.deepEqual(files.read(), ['{"repository":true}', 'repository pdf']);
});

test('any other problem stops the build and leaves both files as they were', async () => {
  const broken = structuredClone(portfolioContent);
  broken.home.heroTitle = '';
  const cases = [
    [async () => json({}, 500), /answered 500/],
    [async () => { throw new Error('offline'); }, /offline/],
    [async () => json({ publicationId: 1, revision: 1, content: broken }), /home\.heroTitle: Fill this in\./],
    [async (url) => (url.includes('resume.pdf') ? { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('<html>').buffer } : json({ publicationId: 1, revision: 1, content: portfolioContent, resumePdf: true })), /not a valid PDF/],
  ];
  for (const [fetchImpl, message] of cases) {
    const files = workspace();
    await assert.rejects(usePublishedContent({ env, fetchImpl, ...files, log: () => {} }), message);
    assert.deepEqual(files.read(), ['{"repository":true}', 'repository pdf']);
  }
  await assert.rejects(usePublishedContent({ env: { ...env, PORTFOLIO_SNAPSHOT_URL: 'http://api.example' }, ...workspace(), log: () => {} }), /must use https/);
});

// A minimal WebP file: the RIFF/WEBP header is what the build checks.
const webp = (fill) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(16, fill)]);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const withUpload = (imagePath) => {
  const content = structuredClone(portfolioContent);
  content.home.portraitImage = imagePath;
  return content;
};
const binary = (bytes) => ({ ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) });

test('uploaded images the snapshot uses are downloaded, checked and written; stale ones go', async () => {
  const files = workspace();
  const image = webp(1);
  const imagePath = '/imgs/uploads/team-photo-0123456789.webp';
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(url);
    return url.includes('/snapshot/image')
      ? binary(image)
      : json({ publicationId: 3, revision: 9, content: withUpload(imagePath), images: [{ path: imagePath, checksum: sha256(image) }] });
  };
  const result = await usePublishedContent({ env, fetchImpl, ...files, log: () => {} });
  assert.equal(result.images, 1);
  assert.equal(requests[1], `https://api.example/api/public/portfolio/snapshot/image?target=live&path=${encodeURIComponent(imagePath)}`);
  assert.deepEqual(readdirSync(files.uploadsDir), ['team-photo-0123456789.webp']);
  assert.deepEqual(readFileSync(path.join(files.uploadsDir, 'team-photo-0123456789.webp')), image);
});

test('an uploaded image that is missing, altered or oddly named stops the build before anything is written', async () => {
  const image = webp(2);
  const imagePath = '/imgs/uploads/team-photo-0123456789.webp';
  const snapshot = (images, content = withUpload(imagePath)) => json({ publicationId: 3, revision: 9, content, images });
  const cases = [
    [async () => snapshot([]), /does not include: \/imgs\/uploads\/team-photo-0123456789\.webp/],
    [async () => snapshot([{ path: '/imgs/uploads/../../secret.webp', checksum: sha256(image) }]), /unexpected address/],
    [async (url) => (url.includes('/snapshot/image') ? binary(webp(3)) : snapshot([{ path: imagePath, checksum: sha256(image) }])), /does not match/],
    [async (url) => (url.includes('/snapshot/image') ? binary(Buffer.from('<svg></svg>')) : snapshot([{ path: imagePath, checksum: sha256(image) }])), /not a valid WebP/],
    [async (url) => (url.includes('/snapshot/image') ? json({}, 404) : snapshot([{ path: imagePath, checksum: sha256(image) }])), /answered 404 for the image/],
  ];
  for (const [fetchImpl, message] of cases) {
    const files = workspace();
    await assert.rejects(usePublishedContent({ env, fetchImpl, ...files, log: () => {} }), message);
    assert.deepEqual(files.read(), ['{"repository":true}', 'repository pdf']);
    assert.equal(existsSync(path.join(files.uploadsDir, 'old-0000000000.webp')), true);
  }
});
