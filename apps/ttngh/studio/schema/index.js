import { contentIssues } from "../../src/lib/cms-validation.js";
import { text, choice, refs, ref, image, seo, slug, links } from "./fields.js";
const titled = [text("title", 120, true), slug, text("summary", 320, true), seo];
const date = name => ({ name, type: "datetime", validation: Rule => Rule.required() });
const bool = name => ({ name, type: "boolean", initialValue: false });
const order = { name: "sortOrder", type: "number", initialValue: 0 };
const founderField = {
 ...ref("founder","teamMember"), title:"Founder",
 description:"Choose the existing team profile shown as the founder on the About and Team pages. Only one founder can be selected, and that profile needs a quote.",
 options:{filter:"consentStatus == \"approved\""},
 validation:Rule=>Rule.required(),
};
const legacyFounderFlag = {...bool("isFounder"), title:"Founder (legacy)", description:"Replaced by the Founder field in Site settings.", hidden:true, readOnly:true};
const heroActions = {
 name: "actions", title: "Hero buttons", type: "array", description: "Edit button labels only. The first button always supports donations; the second always opens programmes.",
 validation: Rule=>Rule.required().length(2),
 of:[{type:"object",fields:[text("label",60,true),{name:"href",type:"string",readOnly:true,hidden:true}]}],
 initialValue:[{label:"Donate to our work",href:"/support-us"},{label:"Explore programmes",href:"/programmes"}],
};
const pathways = {
 name:"pathways", title:"Visitor pathways", type:"array", description:"Keep three clear routes for support, programme requests and partnerships.", validation:Rule=>Rule.required().length(3),
 of:[{type:"object",fields:[text("title",80,true),text("description",220,true),choice("icon",["question","people","heart"]),{...text("href",2048,true),description:"Use an approved internal website destination."}]}],
 initialValue:[
  {title:"Find support",description:"Access reviewed guidance and routes to mental health support.",icon:"question",href:"/resources"},
  {title:"Bring TTNGH to your space",description:"Request a school, workplace or community mental health session.",icon:"people",href:"/contact?topic=programmes"},
  {title:"Partner with us",description:"Collaborate, volunteer or support our programmes across Ghana.",icon:"heart",href:"/contact?topic=partnerships"},
 ],
};
const pageSections = {
 name:"sections", title:"Page sections", type:"array", description:"Edit and reorder approved editorial sections. Layout, colours and behaviour remain fixed by the website.",
 validation:Rule=>Rule.max(8),
 of:[{type:"object",fields:[
  choice("sectionKey",["values","roadmap","initiatives","support-paths","partnerships","support-purpose","recurring-events","milestones"]),
  text("heading",160,true),text("intro",600),
  {name:"items",type:"array",validation:Rule=>Rule.required().min(1).max(12),of:[{type:"object",fields:[text("title",160,true),text("description",1200,true),text("eyebrow",120),text("linkLabel",60),text("href",2048),image()]}]},
 ]}],
};
const pageFaqs = {name:"faqs",title:"Frequently asked questions",type:"array",validation:Rule=>Rule.max(12),of:[{type:"object",fields:[text("question",240,true),text("answer",2000,true)]}]};
const pageContentFields = [
 choice("pageKey",["about","programmes","events","news","resources","team","get-involved","support-us","contact","gallery","impact"]),
 text("heroTitle",120,true),text("heroAccent",120),text("heroIntro",500,true),image("heroImage"),links("heroLinks"),
 pageSections,pageFaqs,
 text("scrollTitle",160),text("scrollText",600),text("scrollLabel",60),text("scrollHref",2048),text("scrollFrameTitle",160),image("scrollImage"),seo,
];
const galleryPhoto = {name:"photos",type:"array",of:[{type:"object",fields:[image(),text("caption",240),choice("consentStatus",["pending","approved","withdrawn"],"pending")]}],validation:Rule=>Rule.required().min(1)};
const portableBody = {name:"body",title:"Article content",type:"array",description:"Use headings, lists and links to structure the publication. Raw HTML is not supported.",validation:Rule=>Rule.required().min(1),of:[
 {type:"block",styles:[{title:"Paragraph",value:"normal"},{title:"Heading 2",value:"h2"},{title:"Heading 3",value:"h3"},{title:"Quote",value:"blockquote"}],lists:[{title:"Bulleted list",value:"bullet"},{title:"Numbered list",value:"number"}],marks:{decorators:[{title:"Bold",value:"strong"},{title:"Italic",value:"em"}],annotations:[{name:"link",title:"Link",type:"object",fields:[{name:"href",type:"url",validation:Rule=>Rule.required().uri({allowRelative:true,scheme:["https"]})}]}]}},
 {...image("image"),fields:[text("alt",300,true,{description:"Describe the image in this article context."}),text("caption",240)]},
]};
const governanceFields = new Set(["owner", "reviewer", "reviewState", "lastReviewed", "safeguardingState", "consentStatus", "verificationStatus", "capacityApproved", "publicLinksApproved", "sources", "urgentSupportRelevant", "urgentSupportNotice"]);
const advancedFields = new Set(["seo", "calendarUid", "timezone", "sortOrder"]);
const fieldHelp = {
 owner: "Person responsible for keeping this content accurate.",
 reviewer: "Person who completed the content review.",
 sortOrder: "Optional display order. Lower numbers appear first.",
};
const editorField = field => ({
 ...field,
 group: advancedFields.has(field.name) ? "advanced" : governanceFields.has(field.name) ? "governance" : "content",
 ...(field.description || !fieldHelp[field.name] ? {} : { description: fieldHelp[field.name] }),
});
const initialValues = {
 programme: { safeguardingState: "pending" },
 event: { registrationState: "not-open", timezone: "Africa/Accra" },
 resource: { reviewState: "pending" },
 teamMember: { consentStatus: "pending" },
 impactStat: { verificationStatus: "pending" },
};
const documents = {
 siteSettings: [text("organisationName",120,true),text("tagline",120,true),text("summary",1000,true),text("email",160,true),text("phone",80),text("whatsapp",80),text("address",500),links("socials"),seo,text("registrationDetails",2000),founderField],
 homePage: [text("heroTitle",120,true),text("heroSubtitle",320,true),image("heroImage"),heroActions,pathways,text("introduction",2000,true),refs("featuredProgrammes",["programme"]),ref("featuredEvent","event"),refs("featuredUpdates",["newsArticle","resource"]),refs("impact",["impactStat"]),refs("partners",["partner"])],
 pageContent: pageContentFields,
 programme: [...titled,text("body",20000,true),text("category",120,true),text("audience",600,true),text("format",200,true),text("availability",500,true),text("location",500),image(),text("actionLabel",60),text("actionHref",2048),choice("safeguardingState",["pending","approved"]),text("owner",160,true)],
 event: [...titled,{name:"calendarUid",title:"Google Calendar UID",type:"string",description:"Optional exact UID from the public Google Calendar ICS feed (not the title or event URL). Use one published editorial record per UID; recurring occurrences share that record. Duplicate published UIDs block the website build.",validation:Rule=>Rule.max(512).custom(value=>!value || (value.trim() === value && !/[\s<>]/.test(value)) || "Paste the exact UID without spaces or markup.")},text("description",20000,true),date("start"),date("end"),{...text("timezone",80,true),initialValue:"Africa/Accra"},choice("format",["in-person","online"]),text("venue",180),text("address",400),text("onlineUrl",2048),text("registrationUrl",2048),choice("registrationState",["not-open","open","closed","not-required"]),{name:"capacity",type:"number",validation:Rule=>Rule.integer().positive()},bool("capacityApproved"),text("accessibility",1200,true),ref("relatedProgramme","programme"),image(),text("owner",160,true)],
 newsArticle: [...titled,portableBody,text("author",160,true),date("publishedAt"),image(),text("category",120),ref("relatedProgramme","programme")],
 resource: [...titled,portableBody,text("category",120),text("owner",160,true),text("author",160,true),text("reviewer",160,true),date("publishedAt"),date("lastReviewed"),choice("reviewState",["pending","approved"]),{name:"sources",type:"array",of:[{type:"object",fields:[text("title",200,true),{name:"url",type:"url",validation:Rule=>Rule.required().uri({scheme:["https"]})}]}]},bool("urgentSupportRelevant"),text("urgentSupportNotice",2000),refs("relatedResources",["resource"]),refs("relatedProgrammes",["programme"]),image()],
 teamMember: [text("name",120,true),text("role",160,true),text("biography",5000,true),legacyFounderFlag,{...text("quote",1000),description:"Required for the profile chosen as founder in Site settings."},image(),links("publicLinks"),bool("publicLinksApproved"),order,choice("consentStatus",["pending","approved","withdrawn"])],
 impactStat: [text("value",60,true),text("label",180,true),text("period",180,true),text("source",2000,true),text("owner",160,true),choice("verificationStatus",["pending","verified"])],
 partner: [text("name",120,true),image("logo"),text("link",2048),text("context",2000),order],
 galleryAlbum: [text("title",120,true),slug,text("summary",500,true),galleryPhoto,order],
};
export const schemaTypes = Object.entries(documents).map(([name, fields]) => ({
 name, type:"document", title:name.replace(/([A-Z])/g," $1").replace(/^./,c=>c.toUpperCase()),
 groups:[
  { name:"content", title:"Content", default:true },
  { name:"governance", title:"Review and publishing" },
  { name:"advanced", title:"Advanced settings" },
 ],
 fields:fields.map(editorField), initialValue:{...(initialValues[name]||{})},
 validation:Rule=>Rule.custom(doc=>!doc || contentIssues(doc).join(" ") || true),
 preview:{select:{title:["siteSettings"].includes(name)?"organisationName":name==="homePage"?"heroTitle":name==="pageContent"?"pageKey":name==="impactStat"?"label":["teamMember","partner"].includes(name)?"name":"title",media:name==="partner"?"logo":"image"}},
}));
