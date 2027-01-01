// Compare two portfolio builds page by page, to prove a content change is invisible.
//
//   node scripts/compare-builds.mjs <before-dist> <after-dist>
//
// Pages must match exactly, apart from build file-name hashes, Astro's island ids and
// the build-time clock on Contact. Styles are compared separately: each page must apply
// the same style blocks. A change in their order is reported, because it can matter when
// two blocks style the same element. Exits 1 when pages or style blocks differ.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const [before, after] = process.argv.slice(2);
if (!before || !after || !existsSync(before) || !existsSync(after)) {
  console.error("Usage: node scripts/compare-builds.mjs <before-dist> <after-dist>");
  process.exit(2);
}

const STYLE_TAG = /<style[^>]*>([\s\S]*?)<\/style>|<link rel="stylesheet" href="([^"]+)"[^>]*>/g;
const unhash = (text) => text.replace(/(\/_astro\/[\w.-]+?)\.[A-Za-z0-9_-]{8}(\.\w+)/g, "$1$2");

const listPages = (root, dir = root) => readdirSync(dir).flatMap((name) => {
  const full = path.join(dir, name);
  if (statSync(full).isDirectory()) return listPages(root, full);
  return name.endsWith(".html") ? [path.relative(root, full)] : [];
});

const pageContent = (html) => unhash(html.replace(STYLE_TAG, ""))
  .replace(/ uid="[^"]+"/g, ' uid=""')
  .replace(/<dd>\d{1,2}:\d{2} [AP]M GMT/g, "<dd>CLOCK");

const styleBlocks = (root, html) => [...html.matchAll(STYLE_TAG)].map((match) => {
  const css = match[1] !== undefined ? match[1] : readFileSync(path.join(root, match[2]), "utf8");
  return unhash(css).replace(/\s+/g, " ").trim();
});

const firstDifference = (a, b) => {
  let index = 0;
  while (index < a.length && a[index] === b[index]) index += 1;
  return `\n    before: …${a.slice(Math.max(0, index - 80), index + 120)}\n    after:  …${b.slice(Math.max(0, index - 80), index + 120)}`;
};

const beforePages = listPages(before).sort();
const afterPages = listPages(after).sort();
const problems = [];
const reordered = [];

for (const page of beforePages.filter((name) => !afterPages.includes(name))) problems.push(`missing ${page}`);
for (const page of afterPages.filter((name) => !beforePages.includes(name))) problems.push(`added ${page}`);

for (const page of beforePages.filter((name) => afterPages.includes(name))) {
  const beforeHtml = readFileSync(path.join(before, page), "utf8");
  const afterHtml = readFileSync(path.join(after, page), "utf8");
  const a = pageContent(beforeHtml);
  const b = pageContent(afterHtml);
  if (a !== b) problems.push(`content differs on ${page}${firstDifference(a, b)}`);

  const beforeStyles = styleBlocks(before, beforeHtml);
  const afterStyles = styleBlocks(after, afterHtml);
  if (JSON.stringify([...beforeStyles].sort()) !== JSON.stringify([...afterStyles].sort())) {
    problems.push(`styles differ on ${page}`);
  } else if (JSON.stringify(beforeStyles) !== JSON.stringify(afterStyles)) {
    const moved = beforeStyles.map((block, index) => [index, afterStyles.indexOf(block)]).filter(([from, to]) => from !== to);
    reordered.push(`${page}: ${moved.map(([from, to]) => `"${beforeStyles[from].slice(0, 40)}…" ${from}→${to}`).join(", ")}`);
  }
}

console.log(`${beforePages.length} pages before, ${afterPages.length} after.`);
if (reordered.length) {
  console.log(`Same styles, different order on ${reordered.length} page(s). Check no two moved blocks style the same element:`);
  for (const line of [...new Set(reordered.map((line) => line.replace(/^[^:]+: /, "")))]) console.log(`  ${line}`);
}
if (problems.length) {
  console.log(`${problems.length} problem(s):`);
  for (const problem of problems) console.log(`  ${problem}`);
  process.exit(1);
}
console.log("Every page matches.");
