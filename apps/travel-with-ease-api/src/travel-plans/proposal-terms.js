import { ContentRepository, revisionReference } from "../content/repository.js";
import { inlineRuns, richTextBlocks } from "../content/rich-text.js";
import { TravelPlanError } from "./schema.js";

// Proposal terms are the Terms page as it is live on the website. When a
// proposal is sent, this text is copied onto it (proposal_terms_snapshots), so
// the client reads and accepts exactly that wording even if the page changes
// later. A draft edit reaches clients only once the page is published.
export const PROPOSAL_TERMS_MAX_LENGTH = 12000;

const plain = value => inlineRuns(value).map(run => run.text).join("");
const blocksText = value => richTextBlocks(value).map(block => block.type === "paragraph" ? plain(block.text)
  : block.items.map((item, index) => `${block.type === "ordered" ? `${block.start + index}.` : "•"} ${plain(item)}`).join("\n")).join("\n\n");

// Plain text for the client's "Read proposal terms" panel, in the website's
// order: the introduction, then each section heading and its terms.
export function proposalTermsText(body) {
  const entries = Array.isArray(body?.entries) ? body.entries : [];
  // Same grouping as the website: untagged legacy entries are A for the first four.
  const section = (entry, index) => entry.section || (index < 4 ? "A" : "B");
  const parts = [];
  if (typeof body?.body === "string" && body.body.trim()) parts.push(blocksText(body.body));
  entries.forEach((entry, index) => {
    const group = section(entry, index);
    if (index === 0 || group !== section(entries[index - 1], index - 1)) parts.push(`Section ${group}`);
    parts.push([plain(entry.heading || ""), blocksText(entry.text || ""), entry.attribution ? plain(entry.attribution) : ""]
      .map(part => part.trim()).filter(Boolean).join("\n"));
  });
  return parts.filter(Boolean).join("\n\n").trim();
}

// The published Terms page as { version, text }. The version is the revision
// reference staff see in the page's CMS history.
export async function publishedProposalTerms(client, organisationId) {
  const page = await new ContentRepository(client, organisationId).get("terms", true);
  const text = page ? proposalTermsText(page.body) : "";
  if (!text) throw new TravelPlanError(409, "conflict", "Publish the Terms page before sending proposals.");
  if (text.length > PROPOSAL_TERMS_MAX_LENGTH) throw new TravelPlanError(409, "conflict", "The Terms page is too long to attach to a proposal. Shorten it, publish it, then send again.");
  return { version: revisionReference({ id: page.revision_id, created_at: page.created_at }), text };
}
