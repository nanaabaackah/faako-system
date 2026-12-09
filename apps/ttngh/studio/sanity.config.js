import { defineConfig } from "sanity";
import { structureTool } from "sanity/structure";
import { schemaTypes } from "./schema/index.js";
const projectId = process.env.SANITY_STUDIO_PROJECT_ID;
const dataset = process.env.SANITY_STUDIO_DATASET;
if (!projectId || !dataset) throw new Error("Configure SANITY_STUDIO_PROJECT_ID and SANITY_STUDIO_DATASET");
const singletons = ["siteSettings", "homePage"];
const pageKeys = ["about","programmes","events","news","resources","team","get-involved","support-us","contact","gallery","impact"];
const pageTitle = value => value.split("-").map(word=>word[0].toUpperCase()+word.slice(1)).join(" ");
export default defineConfig({
 name:"ttngh",title:"The Thriving Network GH",projectId,dataset,
 plugins:[structureTool({structure:S=>S.list().title("TTNGH content").items([
   ...singletons.map(type=>S.listItem().id(type).title(type==="homePage"?"Homepage":"Site settings").child(S.document().schemaType(type).documentId(type))),
   S.listItem().id("pages").title("Website pages").child(S.list().title("Website pages").items(pageKeys.map(page=>S.listItem().id(`page-${page}`).title(pageTitle(page)).child(S.document().schemaType("pageContent").documentId(`pageContent.${page}`).initialValueTemplate(`pageContent-${page}`))))),
   ...S.documentTypeListItems().filter(item=>!singletons.includes(item.getId())&&item.getId()!=="pageContent"),
 ])})],
 schema:{types:schemaTypes,templates:templates=>[...templates.filter(template=>!singletons.includes(template.schemaType)&&template.schemaType!=="pageContent"),...pageKeys.map(page=>({id:`pageContent-${page}`,title:`${pageTitle(page)} page`,schemaType:"pageContent",value:{pageKey:page}}))]},
 document:{actions:(actions,context)=>singletons.includes(context.schemaType)||context.schemaType==="pageContent"?actions.filter(action=>!["duplicate","delete"].includes(action.action)):actions},
});
