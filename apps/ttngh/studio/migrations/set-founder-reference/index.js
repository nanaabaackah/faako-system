import { at, defineMigration, patch, setIfMissing } from "sanity/migrate";
import { founderReferenceFrom } from "./plan.js";

// Dry run: `pnpm --dir apps/ttngh/studio exec sanity migration run set-founder-reference --project <project-id> --dataset staging`
// Apply only after the dry run is reviewed, adding `--no-dry-run`.
export default defineMigration({
  title: "Set the Site settings founder from the existing founder profile",
  documentTypes: ["siteSettings"],
  filter: "!defined(founder)",
  async *migrate(documents, context) {
    const founderIds = await context.client.fetch('*[_type == "teamMember" && isFounder == true && !(_id in path("drafts.**")) && !(_id in path("versions.**"))]._id');
    const founder = founderReferenceFrom(founderIds);
    for await (const doc of documents()) yield patch(doc._id, at("founder", setIfMissing(founder)));
  },
});
