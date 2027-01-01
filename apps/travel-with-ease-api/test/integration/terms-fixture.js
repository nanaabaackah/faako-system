import { randomUUID } from "node:crypto";
import { contentForPage } from "../../src/content/schema.js";
import { publishedProposalTerms } from "../../src/travel-plans/proposal-terms.js";

// Publishes a Terms page revision the way website publication does (a new
// revision becomes the draft and the published body), and returns the terms a
// proposal sent now would carry.
export async function publishTerms(pool, organisationId, editorId, wording) {
  let item = (await pool.query("SELECT id,version FROM twe.content_items WHERE organisation_id=$1 AND kind='page' AND slug='terms'", [organisationId])).rows[0];
  if (!item) {
    item = { id: randomUUID(), version: 0 };
    await pool.query("INSERT INTO twe.content_items(id,organisation_id,kind,slug,version) VALUES($1,$2,'page','terms',0)", [item.id, organisationId]);
  }
  // A complete Terms page, validated like a CMS save, so later publication checks accept it.
  const body = contentForPage("terms", { heading: "Booking and planning terms", body: "Read these terms alongside your proposal.",
    seoTitle: "Terms", seoDescription: "Booking and planning terms.", entries: [{ heading: "Planning fee", text: wording, attribution: "", section: "A" }] });
  const revision = randomUUID(), version = item.version + 1;
  await pool.query("INSERT INTO twe.content_revisions(id,organisation_id,content_id,version,body,editor_id) VALUES($1,$2,$3,$4,$5,$6)",
    [revision, organisationId, item.id, version, body, editorId]);
  await pool.query(`UPDATE twe.content_items SET version=$3,draft_revision_id=$4,published_revision_id=$4,published_body=$5,publication_initialized=true
    WHERE organisation_id=$1 AND id=$2`, [organisationId, item.id, version, revision, body]);
  return publishedProposalTerms(pool, organisationId);
}
