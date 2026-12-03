import { test } from "node:test";
import assert from "node:assert/strict";
import { schemaTypes } from "../schema/index.js";
import { contentIssues, validateCmsDocuments } from "../../src/lib/cms-validation.js";
const image={asset:{_ref:"image-test"},url:"https://cdn.sanity.io/images/test/production/test.webp",width:800,height:600,alt:"People in a discussion"};
const base={_id:"test",publishState:"published",title:"Test publication",slug:{current:"test-publication"},summary:"A clear test summary.",body:"Approved test body.",seo:{description:"A sufficiently detailed description used to validate the CMS publication boundary."},image,author:"Test author",publishedAt:"2025-01-01T00:00:00Z"};
const resource={...base,_type:"resource",owner:"Editor",reviewer:"Reviewer",lastReviewed:"2025-01-01T00:00:00Z",reviewState:"approved",sources:[{title:"Source",url:"https://example.org/source"}]};
test("all nine requested document types exist without a testimonial type",()=>{assert.equal(schemaTypes.length,9);assert.ok(!schemaTypes.some(schema=>schema.name==="testimonial"));for(const schema of schemaTypes)assert.ok(schema.validation);});
test("editor fields are grouped and safe workflow defaults reduce repetitive setup",()=>{
 for(const schema of schemaTypes){
  assert.deepEqual(schema.groups.map(group=>group.name),["content","governance","advanced"]);
  assert.ok(schema.fields.every(field=>["content","governance","advanced"].includes(field.group)));
  assert.equal(schema.initialValue.publishState,"draft");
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
test("drafts, releases and unpublished records are excluded",()=>{assert.equal(validateCmsDocuments([{...resource,_id:"drafts.test"},{...resource,_id:"versions.release.test"},{...resource,publishState:"draft"}]).length,0);});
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
test("slug collisions and malformed slugs fail",()=>{assert.throws(()=>validateCmsDocuments([resource,resource]));assert.throws(()=>validateCmsDocuments([{...resource,slug:{current:"../bad"}}]));});
test("impact statistics must be verified and sourced",()=>{const stat={_type:"impactStat",_id:"stat",publishState:"published",value:"10",label:"Test count",period:"2025",source:"Approved test source",owner:"Owner",verificationStatus:"verified"};assert.equal(validateCmsDocuments([stat]).length,1);for(const patch of [{source:""},{period:""},{verificationStatus:"pending"}])assert.throws(()=>validateCmsDocuments([{...stat,...patch}]));});
test("team publication requires consent and approved public links",()=>{const member={_id:"person",_type:"teamMember",publishState:"published",name:"Test person",role:"Test role",biography:"Approved biography",image,consentStatus:"approved"};assert.equal(validateCmsDocuments([member]).length,1);assert.throws(()=>validateCmsDocuments([{...member,consentStatus:"withdrawn"}]));assert.throws(()=>validateCmsDocuments([{...member,publicLinks:[{href:"https://example.org"}]}]));});
test("programme safeguarding gate and event date ordering",()=>{assert.ok(contentIssues({...base,_type:"programme"}).some(message=>message.includes("Safeguarding")));assert.ok(contentIssues({...base,_type:"event",start:"2025-01-02",end:"2025-01-01"}).some(message=>message.includes("Event end")));});
