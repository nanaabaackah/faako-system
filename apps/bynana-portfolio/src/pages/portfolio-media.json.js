// The site's own images, by their source names, for Dev ERP's image picker.
// Built from public/imgs; the build converts PNG and JPEG files to WebP, so the
// picker shows the .webp version and falls back to the original name.
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

export const prerender = true;

const IMAGE_FILE = /\.(?:png|jpe?g|webp|gif|svg|avif)$/i;

const listImages = (root, directory = root) => readdirSync(directory).flatMap((name) => {
  const full = path.join(directory, name);
  if (statSync(full).isDirectory()) return listImages(root, full);
  return IMAGE_FILE.test(name) ? [`/imgs/${path.relative(root, full).split(path.sep).join('/')}`] : [];
});

export function GET() {
  const root = path.resolve(process.cwd(), 'public/imgs');
  const images = listImages(root).sort();
  if (!images.length) throw new Error(`No site images found in ${root}.`);
  return new Response(JSON.stringify({ version: 1, images }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
