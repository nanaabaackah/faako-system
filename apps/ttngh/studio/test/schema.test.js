import { test } from "node:test";
import assert from "node:assert/strict";
import { schemaTypes } from "../schema/index.js";
import { contentIssues, validateCmsDocuments } from "../../src/lib/cms-validation.js";
const image={asset:{_ref:"image-test"},url:"https://cdn.sanity.io/images/test/production/test.webp",width:800,height:600,alt:"People in a discussion"};
const body=[{_key:"block",_type:"block",style:"normal",children:[{_key:"span",_type:"span",text:"Approved test body.",marks:[]}],markDefs:[]}];
const base={_id:"test",title:"Test publication",slug:{current:"test-publication"},summary:"A clear test summary.",body,seo:{description:"A sufficiently detailed description used to validate the CMS publication boundary."},image,author:"Test author",publishedAt:"2025-01-01T00:00:00Z"};
const resource={...base,_type:"resource",owner:"Editor",reviewer:"Reviewer",lastReviewed:"2025-01-01T00:00:00Z",reviewState:"approved",sources:[{title:"Source",url:"https://example.org/source"}]};
test("all approved document types exist without a testimonial type",()=>{assert.equal(schemaTypes.length,13);assert.ok(schemaTypes.some(schema=>schema.name==="pageContent"));assert.ok(schemaTypes.some(schema=>schema.name==="galleryAlbum"));assert.ok(!schemaTypes.some(schema=>schema.name==="testimonial"));for(const schema of schemaTypes)assert.ok(schema.validation);});
test("editor fields are grouped and safe workflow defaults reduce repetitive setup",()=>{
 for(const schema of schemaTypes){
  assert.deepEqual(schema.groups.map(group=>group.name),["content","governance","advanced"]);
  assert.ok(schema.fields.every(field=>["content","governance","advanced"].includes(field.group)));
  assert.ok(!schema.fields.some(field=>field.name==="publishState"));
 }
 const event=schemaTypes.find(schema=>schema.name==="event");
 assert.equal(event.initialValue.registrationState,"not-open");
 assert.equal(event.initialValue.timezone,"Africa/Accra");
 assert.equal(event.fields.find(field=>field.name==="calendarUid").group,"advanced");
 assert.equal(event.fields.find(field=>field.name==="owner").group,"governance");
 for(const [type,key] of [["programme","safeguardingState"],["resource","reviewState"],["teamMember","consentStatus"],["impactStat","verificationStatus"]]) {
  assert.equal(schemaTypes.find(schema=>schema.name===type).initialValue[key],"pending");
 }
});
test("approved resource passes both editor and build validation",()=>{assert.deepEqual(contentIssues(resource),[]);assert.equal(validateCmsDocuments([resource]).length,1);});
test("native Sanity drafts and releases are excluded without a second publication state",()=>{assert.equal(validateCmsDocuments([{...resource,_id:"drafts.test"},{...resource,_id:"versions.release.test"}]).length,0);assert.equal(validateCmsDocuments([{...resource,publishState:"draft"}]).length,1);});
test("resources require reviewer, source, review date and relevant urgent notice",()=>{for(const patch of [{reviewer:""},{sources:[]},{lastReviewed:""},{reviewState:"pending"},{urgentSupportRelevant:true}])assert.throws(()=>validateCmsDocuments([{...resource,...patch}]));});
test("missing image/alt and unsafe links fail publication",()=>{for(const patch of [{image:null},{image:{...image,alt:""}},{image:{...image,url:"https://evil.example/image"}},{actionHref:"javascript:alert(1)"}])assert.throws(()=>validateCmsDocuments([{...base,_type:"newsArticle",...patch}]));});
test("homepage hero imagery is editable and validated at the publication boundary",()=>{
 const schema=schemaTypes.find(schema=>schema.name==="homePage");
 assert.ok(schema.fields.some(field=>field.name==="heroImage"));
 assert.ok(schema.fields.some(field=>field.name==="pathways"));
 const page={_id:"home",_type:"homePage",publishState:"published",heroTitle:"Peace Over Everything.",heroSubtitle:"Approved introduction",introduction:"Approved mission copy",heroImage:image,actions:[{label:"Donate",href:"/support-us"},{label:"Explore",href:"/programmes"}],pathways:[{title:"Support",description:"Approved support route",icon:"question",href:"/resources"},{title:"Programmes",description:"Approved programme route",icon:"people",href:"/contact?topic=programmes"},{title:"Partners",description:"Approved partner route",icon:"heart",href:"/contact?topic=partnerships"}]};
 assert.equal(validateCmsDocuments([page]).length,1);
 assert.throws(()=>validateCmsDocuments([{...page,heroImage:{...image,alt:""}}]));
 assert.throws(()=>validateCmsDocuments([{...page,actions:[{label:"Wrong",href:"/about"}]}]));
 assert.throws(()=>validateCmsDocuments([{...page,pathways:page.pathways.slice(0,2)}]));
});
test("inner page presentation is editable without exposing design controls",()=>{
 const page={_id:"about-page",_type:"pageContent",pageKey:"about",heroTitle:"About TTNGH",heroIntro:"Approved page introduction",heroLinks:[{label:"Our story",href:"/about#story"}],sections:[{sectionKey:"values",heading:"Our values",items:[{title:"Empathy",description:"Compassion and respect for every person's journey."}]}],faqs:[{question:"What is TTNGH?",answer:"A community-centred mental health organisation in Ghana."}],scrollHref:"/support-us"};
 assert.equal(validateCmsDocuments([page]).length,1);
 assert.throws(()=>validateCmsDocuments([page,{...page,_id:"about-copy"}]));
 assert.throws(()=>validateCmsDocuments([{...page,heroLinks:[{label:"Unsafe",href:"https://outside.example"}]}]));
 const schema=schemaTypes.find(item=>item.name==="pageContent");
 assert.ok(schema.fields.some(field=>field.name==="heroImage"));
 assert.ok(schema.fields.some(field=>field.name==="sections"));
 assert.ok(schema.fields.some(field=>field.name==="faqs"));
 assert.ok(!schema.fields.some(field=>["color","font","html","script"].includes(field.name)));
 assert.throws(()=>validateCmsDocuments([{...page,sections:[{...page.sections[0],sectionKey:"support-purpose"}]}]));
 assert.throws(()=>validateCmsDocuments([{...page,sections:[{...page.sections[0],items:[{...page.sections[0].items[0],href:"https://outside.example",linkLabel:"Unsafe"}]}]}]));
});
test("slug collisions and malformed slugs fail",()=>{assert.throws(()=>validateCmsDocuments([resource,resource]));assert.throws(()=>validateCmsDocuments([{...resource,slug:{current:"../bad"}}]));});
test("impact statistics must be verified and sourced",()=>{const stat={_type:"impactStat",_id:"stat",publishState:"published",value:"10",label:"Test count",period:"2025",source:"Approved test source",owner:"Owner",verificationStatus:"verified"};assert.equal(validateCmsDocuments([stat]).length,1);for(const patch of [{source:""},{period:""},{verificationStatus:"pending"}])assert.throws(()=>validateCmsDocuments([{...stat,...patch}]));});
test("team publication requires one consented founder and approved public links",()=>{const member={_id:"person",_type:"teamMember",name:"Test person",role:"Test role",biography:"Approved biography",quote:"Approved founder quote",isFounder:true,image,consentStatus:"approved"};assert.equal(validateCmsDocuments([member]).length,1);assert.throws(()=>validateCmsDocuments([{...member,consentStatus:"withdrawn"}]));assert.throws(()=>validateCmsDocuments([{...member,publicLinks:[{href:"https://example.org"}]}]));assert.throws(()=>validateCmsDocuments([{...member,isFounder:false}]));assert.throws(()=>validateCmsDocuments([member,{...member,_id:"second-founder"}]));});
test("gallery albums require approved consented Sanity photographs",()=>{const album={_id:"album",_type:"galleryAlbum",title:"Test album",slug:{current:"test-album"},summary:"Approved album summary",photos:[{...image,consentStatus:"approved"}]};assert.equal(validateCmsDocuments([album]).length,1);assert.throws(()=>validateCmsDocuments([{...album,photos:[{...image,consentStatus:"withdrawn"}]}]));});
test("programme safeguarding gate and event date ordering",()=>{assert.ok(contentIssues({...base,body:"Programme body",_type:"programme"}).some(message=>message.includes("Safeguarding")));assert.ok(contentIssues({...base,_type:"event",start:"2025-01-02",end:"2025-01-01"}).some(message=>message.includes("Event end")));});
test("news and resources use constrained Portable Text without raw HTML",()=>{const schema=schemaTypes.find(item=>item.name==="newsArticle");const field=schema.fields.find(item=>item.name==="body");assert.equal(field.type,"array");assert.ok(!JSON.stringify(field).includes("html"));assert.throws(()=>validateCmsDocuments([{...base,_type:"newsArticle",body:[{_type:"html",value:"<script>"}]}]));});
test("the founder is a single required reference in Site settings",()=>{
 const settings=schemaTypes.find(schema=>schema.name==="siteSettings");
 const founder=settings.fields.find(field=>field.name==="founder");
 assert.equal(founder.type,"reference");
 assert.deepEqual(founder.to,[{type:"teamMember"}]);
 assert.ok(founder.validation);
 const legacy=schemaTypes.find(schema=>schema.name==="teamMember").fields.find(field=>field.name==="isFounder");
 assert.equal(legacy.hidden,true);
 assert.equal(legacy.readOnly,true);
});
test("the founder migration reuses the existing profile and never guesses",async()=>{
 const { founderReferenceFrom } = await import("../migrations/set-founder-reference/plan.js");
 assert.deepEqual(founderReferenceFrom(["team-anthonia"]),{_type:"reference",_ref:"team-anthonia"});
 assert.throws(()=>founderReferenceFrom([]));
 assert.throws(()=>founderReferenceFrom(["a","b"]));
});

import { readFileSync } from "node:fs";
import { AltFromLibraryInput, LIBRARY_ALT_PREFIX, LIBRARY_SOURCE, libraryAlt } from "../schema/alt-from-library.js";
const libraryAsset = alt => ({ description: LIBRARY_ALT_PREFIX + alt, source: { name: LIBRARY_SOURCE } });
test("library images supply their approved alt text",()=>{
 assert.equal(libraryAlt(libraryAsset("Students seated in the church pews.")),"Students seated in the church pews.");
 assert.equal(libraryAlt(libraryAsset("  Trimmed text.  ")),"Trimmed text.");
 assert.equal(libraryAlt(libraryAsset("x".repeat(400))).length,300);
});
test("only media-library assets fill alt text",()=>{
 for(const asset of [null,{},{description:LIBRARY_ALT_PREFIX+"Text"},{description:LIBRARY_ALT_PREFIX+"Text",source:{name:"Unsplash"}},{description:"Some other note",source:{name:LIBRARY_SOURCE}},{description:42,source:{name:LIBRARY_SOURCE}}])
  assert.equal(libraryAlt(asset),"");
});
test("alt prefix and source match what the media pipeline writes to Sanity",()=>{
 const sync=readFileSync(new URL("../../../../services/ttngh-api/src/media/sync.js",import.meta.url),"utf8");
 assert.ok(sync.includes(JSON.stringify(LIBRARY_ALT_PREFIX)),"description prefix drifted from exportToSanity");
 assert.ok(sync.includes(JSON.stringify(LIBRARY_SOURCE)),"source name drifted from exportToSanity");
});
test("every image field's alt text uses the library auto-fill input",()=>{
 const found=[];
 const walk=(field,where)=>{
  if(!field||typeof field!=="object")return;
  if(field.type==="image"){
   const alt=(field.fields||[]).find(child=>child.name==="alt");
   found.push(where);
   assert.ok(alt,`${where} has no alt field`);
   assert.equal(alt.components?.input,AltFromLibraryInput,`${where} alt does not auto-fill`);
   assert.ok(alt.validation,`${where} alt lost its validation`);
  }
  for(const child of field.fields||[])walk(child,`${where}.${child.name}`);
  for(const child of field.of||[])walk(child,`${where}[]`);
 };
 for(const schema of schemaTypes)for(const field of schema.fields)walk(field,`${schema.name}.${field.name}`);
 assert.ok(found.length>=10,`expected many image fields, found ${found.length}`);
 assert.ok(found.some(where=>where.includes("[]")),"inline/array images were not checked");
});
// Studio validates raw documents, whose images are asset references with no URL.
const studioImage = { _type: "image", asset: { _ref: "image-abc-800x600-jpg", _type: "reference" }, alt: "A described photograph" };
test("Studio can publish page sections, gallery photos and inline images that use asset references", () => {
  const page = { _id: "pageContent.events", _type: "pageContent", pageKey: "events", heroTitle: "Events", heroIntro: "Intro",
    sections: [{ _key: "s", sectionKey: "recurring-events", heading: "Recurring", items: [{ _key: "i", title: "Item", description: "Text", image: studioImage }] }] };
  assert.deepEqual(contentIssues(page), []);
  const album = { _id: "album", _type: "galleryAlbum", title: "Album", slug: { current: "album" }, summary: "Summary",
    photos: [{ _key: "p", image: studioImage, caption: "Caption", consentStatus: "approved" }] };
  assert.deepEqual(contentIssues(album), []);
  const block = { _key: "b", _type: "block", style: "normal", children: [{ _key: "c", _type: "span", text: "Body", marks: [] }], markDefs: [] };
  const article = { _id: "news", _type: "newsArticle", title: "News", slug: { current: "news" }, summary: "Summary", author: "Author", publishedAt: "2026-12-01T00:00:00Z",
    seo: { description: "A fifty character or longer search description for this article." }, image: studioImage, body: [block, { _key: "m", ...studioImage }] };
  assert.deepEqual(contentIssues(article), []);
});
test("Studio still blocks images without an asset or alternative text", () => {
  for (const image of [{ _type: "image", alt: "No asset" }, { ...studioImage, alt: "" }]) {
    const album = { _id: "album", _type: "galleryAlbum", title: "Album", slug: { current: "album" }, summary: "Summary", photos: [{ _key: "p", image, consentStatus: "approved" }] };
    assert.ok(contentIssues(album).some(message => message.includes("alternative text")));
  }
});
test("the build still requires a Sanity CDN URL with dimensions", () => {
  const page = image => ({ _id: "pageContent.events", _type: "pageContent", pageKey: "events", heroTitle: "Events", heroIntro: "Intro",
    sections: [{ sectionKey: "recurring-events", heading: "Recurring", items: [{ title: "Item", description: "Text", image }] }] });
  assert.deepEqual(contentIssues(page({ url: "https://cdn.sanity.io/images/x/y/a.jpg", width: 800, height: 600, alt: "Described" })), []);
  for (const image of [{ url: "https://cdn.sanity.io/images/x/y/a.jpg", alt: "No size" }, { url: "https://example.org/a.jpg", width: 8, height: 6, alt: "Wrong host" }, { url: null, width: null, height: null, alt: "Unset" }])
    assert.ok(contentIssues(page(image)).length, JSON.stringify(image));
  const block = { _type: "block", style: "normal", children: [{ text: "Body" }], markDefs: [] };
  const article = { _type: "newsArticle", title: "News", slug: "news", summary: "Summary", author: "Author", publishedAt: "2026-12-01T00:00:00Z", seo: { description: "A fifty character or longer search description for this article." }, image: { url: "https://cdn.sanity.io/a.jpg", alt: "x" } };
  assert.ok(contentIssues({ ...article, body: [block, { _type: "image", url: "https://example.org/a.jpg", width: 8, height: 6, alt: "Wrong host" }] }).some(message => message.includes("approved Sanity assets")));
});

test("event stories and media coverage are editable types with shared validation", () => {
  for (const name of ["eventStory", "mediaCoverage"]) assert.ok(schemaTypes.some(schema => schema.name === name), name);
  const studioImage = { asset: { _ref: "image-abc-1600x1067-webp" }, alt: "A described photo" };
  const seo = { description: "A clear search description that is long enough to pass the check." };
  const story = { _id: "drafts.eventStory.s", _type: "eventStory", title: "Story", slug: { current: "story" }, summary: "Summary", seo, image: studioImage, body: "Text.", photos: [{ _key: "p", image: studioImage, consentStatus: "approved" }], links: [{ _key: "l", label: "Coverage", href: "/news/coverage/x" }] };
  assert.deepEqual(contentIssues(story), []);
  assert.deepEqual(contentIssues({ ...story, photos: [] }), []);
  assert.ok(contentIssues({ ...story, photos: [{ _key: "p", image: studioImage, consentStatus: "pending" }] }).length);
  assert.ok(contentIssues({ ...story, links: [{ _key: "l", label: "Bad", href: "javascript:alert(1)" }] }).length);
  assert.ok(contentIssues({ ...story, body: "" }).length);
  const coverage = { _id: "drafts.mediaCoverage.c", _type: "mediaCoverage", title: "Coverage", slug: { current: "coverage" }, summary: "Summary", seo, image: studioImage, publisher: "Publisher", publishedAt: "2026-10-22", reportUrl: "https://example.org/report", body: "Text." };
  assert.deepEqual(contentIssues(coverage), []);
  for (const patch of [{ reportUrl: "/news" }, { reportUrl: "http://example.org" }, { publishedAt: "" }, { publishedAt: "22 Oct 2026" }, { publisher: "" }, { image: undefined }])
    assert.ok(contentIssues({ ...coverage, ...patch }).length, JSON.stringify(patch));
});
