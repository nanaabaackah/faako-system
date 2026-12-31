import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  PORTFOLIO_CONTACT_ICON_KEYS,
  PORTFOLIO_HOME_ICON_KEYS,
  PORTFOLIO_STATIC_PAGES,
  parsePortfolioContent,
} from '@faako/validation/portfolio-content';
import { portfolioContent } from '../src/content/portfolioContent.js';

const publicFile = (sitePath) => new URL(`../public${decodeURI(sitePath)}`, import.meta.url);
const strings = (value, at = '', found = []) => {
  if (Array.isArray(value)) value.forEach((item, index) => strings(item, `${at}.${index}`, found));
  else if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => strings(item, `${at}.${key}`, found));
  else if (typeof value === 'string') found.push([at.slice(1), value]);
  return found;
};

test('the portfolio content passes the shared format', () => {
  const result = parsePortfolioContent(portfolioContent);
  assert.equal(result.success, true, result.success ? '' : result.issues.map((item) => `${item.path}: ${item.message}`).join('\n'));
});

test('the content is plain data that survives a round trip as JSON', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(portfolioContent)), portfolioContent);
});

test('every image and document the content names is one of the site\'s files', () => {
  const files = strings(portfolioContent).filter(([, value]) => /^\/(imgs|documents)\//.test(value));
  assert.ok(files.length > 50, 'expected the content to reference the site images');
  const missing = files.filter(([, value]) => !existsSync(publicFile(value)));
  assert.deepEqual(missing, []);
});

test('internal links lead to pages the site builds', () => {
  const pages = new Set([
    ...PORTFOLIO_STATIC_PAGES.filter((page) => page !== '/404'),
    ...portfolioContent.caseStudies.map((study) => `/projects/${study.slug}`),
    ...portfolioContent.articlePages.map((page) => `/blog/${page.slug}`),
  ]);
  const links = strings(portfolioContent).filter(([at, value]) => /(^|\.)href$/.test(at) && value.startsWith('/') && !value.startsWith('/documents/'));
  const broken = links.filter(([, value]) => !pages.has(value.replace(/[?#].*$/, '').replace(/(.)\/$/, '$1')));
  assert.deepEqual(broken, []);
});

test('the pages can show every icon the format allows', () => {
  const iconMap = (file) => {
    const source = readFileSync(new URL(`../src/views/${file}`, import.meta.url), 'utf8');
    const body = source.match(/const ICONS = \{([\s\S]*?)\};/);
    assert.ok(body, `${file} should define its ICONS map`);
    return new Set(body[1].split(/[\s,]+/).filter(Boolean));
  };
  const home = iconMap('Home.jsx');
  const contact = iconMap('Contact.jsx');
  assert.deepEqual(PORTFOLIO_HOME_ICON_KEYS.filter((key) => !home.has(key)), []);
  assert.deepEqual(PORTFOLIO_CONTACT_ICON_KEYS.filter((key) => !contact.has(key)), []);
});
