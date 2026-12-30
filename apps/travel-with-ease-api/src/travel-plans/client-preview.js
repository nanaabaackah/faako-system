import { projectProposal } from "./proposal-client.js";
import { buildPackProjection } from "./pack-client.js";
import { travelPlanBodySchema } from "./schema.js";

// Staff-only preview of a working draft through the exact projection a client
// receives. Nothing is stored, no client capability is created and no client
// route is involved. Photo references map to media identifiers for the
// permissioned staff media route; clients only ever receive opaque references.
// Booking documents reach a traveller through per-recipient grants, so the
// preview lists the standard documents a traveller could be granted. Sensitive
// documents are never shown to clients and are omitted here as well.
export function clientPreview(stage, raw) {
  const body = travelPlanBodySchema.parse(raw);
  if (stage === "proposal") return { kind: "proposal", document: projectProposal(body), photoMedia: {}, documents: [] };
  const documents = body.sections
    .filter(section => section.visible && section.type === "documents")
    .flatMap(section => section.content.items)
    .filter(item => item.classification === "standard")
    .map(item => ({ id: item.id, label: item.label, description: item.description ?? null }));
  const { pack, photoRefs } = buildPackProjection({ ...body, sections: body.sections.filter(section => section.type !== "documents") });
  return { kind: "pack", document: pack, photoMedia: Object.fromEntries(photoRefs), documents };
}
