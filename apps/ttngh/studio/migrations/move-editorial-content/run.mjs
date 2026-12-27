// Copies the gallery albums, event stories and media coverage that used to be
// hard-coded in the website into Sanity, as drafts for an editor to publish.
//
// Dry run (default; uploads and writes nothing):
//   SANITY_STUDIO_PROJECT_ID=<id> SANITY_STUDIO_DATASET=staging \
//     pnpm --dir apps/ttngh/studio exec sanity exec migrations/move-editorial-content/run.mjs --with-user-token
// Apply, after reviewing the dry run, by adding `-- --apply` to the end.
//
// It never changes or replaces a document that already exists (draft or
// published), so running it twice is safe.
import { createReadStream } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { getCliClient } from "sanity/cli";
import * as content from "./content.js";
import { imageFiles, planEditorialDrafts } from "./plan.js";

const apply = process.argv.includes("--apply");
// "raw" so the existence check sees drafts as well as published documents.
const client = getCliClient({ apiVersion: "2025-02-19" }).withConfig({ perspective: "raw" });
const publicDir = fileURLToPath(new URL("../../../public/", import.meta.url));
const { dataset } = client.config();

const files = imageFiles(content);
const placeholder = file => `image-pending-${basename(file)}`;
const planned = planEditorialDrafts(content, placeholder);
const ids = planned.flatMap(doc => [doc._id, doc._id.replace(/^drafts\./, "")]);
const existing = new Set(await client.fetch("*[_id in $ids]._id", { ids }));
const toCreate = planned.filter(doc => !existing.has(doc._id) && !existing.has(doc._id.replace(/^drafts\./, "")));

console.log(`Dataset: ${dataset}. ${planned.length} documents planned, ${planned.length - toCreate.length} already exist, ${toCreate.length} to create as drafts.`);
for (const doc of planned) console.log(`  ${toCreate.includes(doc) ? "create" : "skip  "} ${doc._id}  ${doc.title}`);
if (!toCreate.length) process.exit(0);
console.log(`${files.length} image files would be uploaded (Sanity stores identical files once).`);
if (!apply) { console.log("Dry run only. Add `-- --apply` to create the drafts."); process.exit(0); }

const assets = new Map();
for (const file of files) {
  const asset = await client.assets.upload("image", createReadStream(publicDir + file), { filename: basename(file), source: { name: "TTNGH website archive", id: file } });
  assets.set(file, asset._id);
}
const documents = planEditorialDrafts(content, file => assets.get(file)).filter(doc => toCreate.some(item => item._id === doc._id));
const transaction = client.transaction();
for (const doc of documents) transaction.createIfNotExists(doc);
await transaction.commit({ visibility: "async" });
console.log(`Created ${documents.length} drafts. Review and publish them in Studio: gallery albums first, then event stories and media coverage.`);
