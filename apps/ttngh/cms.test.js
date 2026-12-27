import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchCmsDocuments, contentPath, assertRequiredCmsContent } from "./src/lib/cms-source.js";
import { validateCmsDocuments, contentIssues } from "./src/lib/cms-validation.js";
import { readFileSync } from "node:fs";
import { galleryAlbums, eventStories, mediaCoverage } from "./studio/migrations/move-editorial-content/content.js";
import { planEditorialDrafts, imageFiles } from "./studio/migrations/move-editorial-content/plan.js";
import { storyFromCms, coverageFromCms, paragraphsOf, formatCoverageDate } from "./src/lib/editorial-content.js";
const moved = { galleryAlbums, eventStories, mediaCoverage };
test("moved content keeps every public address, with no invented event dates", () => {
  assert.deepEqual(eventStories.map(story => story.slug), ["african-science-academy","odorgonno-nilee-consult","vision-with-clarity","tema-school-outreach"]);
  assert.deepEqual(mediaCoverage.map(item => item.slug), ["mental-health-education-odorgonno","nilee-ttngh-school-engagement"]);
  assert.deepEqual(galleryAlbums.map(album => album.slug), ["african-science-academy","odorgonno-nilee-consult"]);
  for (const story of eventStories) { assert.ok(story.title && story.summary && story.paragraphs.length); assert.equal(story.startDate, undefined); }
});
test("coverage cites the supplied publishers with the dates in their report addresses", () => {
  assert.deepEqual(mediaCoverage.map(item => new URL(item.reportUrl).hostname), ["www.pulse.com.gh", "yemmey.com"]);
  for (const item of mediaCoverage) {
    assert.ok(item.summary.length < 320);
    assert.ok(item.reportUrl.includes(item.publishedAt.replaceAll("-", "/")) || item.reportUrl.includes(item.publishedAt.replaceAll("-", "")));
    assert.ok(item.paragraphs.join(" ").split(/\s+/).length < 150);
  }
});
test("every moved image is a bounded WebP in the site's public folder", () => {
  const files = imageFiles(moved);
  assert.equal(files.length, 14);
  for (const file of files) {
    const bytes = readFileSync(new URL("./public/" + file, import.meta.url));
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP", file);
    assert.ok(bytes.length < 400000, file);
  }
});
test("the move creates only drafts with stable ids that pass Studio validation", () => {
  const drafts = planEditorialDrafts(moved, file => `image-${file.replace(/\W/g, "")}-1600x1067-webp`);
  assert.equal(drafts.length, 8);
  assert.equal(new Set(drafts.map(doc => doc._id)).size, 8);
  for (const doc of drafts) {
    assert.match(doc._id, /^drafts\.(galleryAlbum|eventStory|mediaCoverage)\.[a-z0-9-]+$/);
    assert.equal(doc._id, `drafts.${doc._type}.${doc.slug.current}`);
    assert.deepEqual(contentIssues(doc), [], doc._id);
  }
  const story = drafts.find(doc => doc._id === "drafts.eventStory.odorgonno-nilee-consult");
  assert.equal(story.gallery._ref, "galleryAlbum.odorgonno-nilee-consult");
  assert.equal(story.gallery._weak, true);
  assert.throws(() => planEditorialDrafts({ ...moved, eventStories: [{ ...eventStories[0], gallery: "missing" }] }, () => "image-x"));
});
test("CMS stories and coverage map to the page shape without code fallbacks", () => {
  const image = { url: "https://cdn.sanity.io/images/p/d/a.webp", width: 1600, height: 1067, alt: "Alt" };
  const story = storyFromCms({ slug: { current: "s" }, title: "T", summary: "S", body: "One.\n\n Two. \n\n", image, photos: [image], gallery: "album", links: [] });
  assert.deepEqual(story.paragraphs, ["One.", "Two."]);
  assert.equal(story.image.src, `${image.url}?w=1600&auto=format`);
  assert.equal(story.photos[0].alt, "Alt");
  const coverage = coverageFromCms({ slug: { current: "c" }, title: "T", summary: "S", body: "One.", image, publisher: "P", publishedAt: "2026-10-22", reportUrl: "https://example.org/r" });
  assert.equal(coverage.supportingImage, undefined);
  assert.equal(coverage.href, "https://example.org/r");
  assert.equal(formatCoverageDate("2026-10-22"), "22 October 2026");
  assert.deepEqual(paragraphsOf(undefined), []);
  for (const file of ["src/components/EventStories.astro","src/components/PressCoverage.astro","src/pages/gallery.astro","src/pages/news/coverage/[slug].astro","src/pages/events/stories/[slug].astro"]) {
    assert.doesNotMatch(readFileSync(new URL("./" + file, import.meta.url), "utf8"), /content\/(press|event-stories|gallery)/, file);
  }
});
const settings = {_id:"siteSettings",_type:"siteSettings",publishState:"published",organisationName:"Test organisation",tagline:"Test tagline",summary:"Test summary",email:"test@example.org"};
test("news cards open local summaries and cite the full external report", () => {
  const cards=readFileSync(new URL("./src/components/PressCoverage.astro",import.meta.url),"utf8");
  const detail=readFileSync(new URL("./src/pages/news/coverage/[slug].astro",import.meta.url),"utf8");
  assert.match(cards,/href=\{`\/news\/coverage\/\$\{item.slug\}`\}/);
  assert.match(detail,/href=\{story.href\}/);
  assert.match(detail,/<time datetime=\{story.publishedAt\}>/);
  const gallery=readFileSync(new URL("./src/pages/gallery.astro",import.meta.url),"utf8");
  assert.match(gallery,/contentOfType\("galleryAlbum"\)/);
  assert.doesNotMatch(gallery,/fallbackAlbums/);
});
test("CMS is optional locally but required/partial configuration fails closed", async () => {
  assert.deepEqual(await fetchCmsDocuments({}), []);
  for (const env of [{TTNGH_CMS_REQUIRED:"true"},{SANITY_PROJECT_ID:"fixture"},{SANITY_PROJECT_ID:"../bad",SANITY_DATASET:"production"}]) await assert.rejects(fetchCmsDocuments(env));
});
test("CMS uses published perspective, private build token and non-redirecting requests", async () => {
  const docs = await fetchCmsDocuments({SANITY_PROJECT_ID:"fixture",SANITY_DATASET:"production",SANITY_READ_TOKEN:"fixture-only"}, async (url, options) => {
    assert.equal(url.searchParams.get("perspective"), "published");
    assert.match(url.searchParams.get("query"), /drafts\.\*\*/);
    assert.match(url.searchParams.get("query"), /versions\.\*\*/);
    assert.equal(options.headers.Authorization,"Bearer fixture-only");
    assert.equal(options.redirect,"error");
    return {ok:true,json:async()=>({result:[settings,{...settings,_id:"drafts.siteSettings"}]})};
  });
  assert.equal(docs.length,1);
});
test("CMS outages and malformed records stop deployment", async () => {
  const env={SANITY_PROJECT_ID:"fixture",SANITY_DATASET:"production"};
  await assert.rejects(fetchCmsDocuments(env, async()=>({ok:false})));
  await assert.rejects(fetchCmsDocuments(env, async()=>({ok:true,json:async()=>({result:{}})})));
  await assert.rejects(fetchCmsDocuments(env, async()=>({ok:true,json:async()=>({result:[{...settings,email:"invalid"}]})})));
});
test("required production content fails closed instead of silently using fallbacks",()=>{
 assert.throws(()=>assertRequiredCmsContent([settings]));
});
test("singleton collisions fail and content paths preserve public route families", () => {
  assert.throws(()=>validateCmsDocuments([settings,{...settings,_id:"duplicate"}]));
  for (const [type,path] of [["programme","programmes"],["newsArticle","news"],["resource","resources"],["eventStory","events/stories"],["mediaCoverage","news/coverage"]]) assert.equal(contentPath({_type:type,slug:{current:"approved-content"}}),`/${path}/approved-content`);
});
const personImage = {url:"https://cdn.sanity.io/images/test/production/person.webp",width:800,height:1000,alt:"A team member"};
const person = (id, extra = {}) => ({_id:id,_type:"teamMember",name:`Person ${id}`,role:"Role",biography:"Approved biography",quote:"Approved quote.",image:personImage,consentStatus:"approved",...extra});
test("the founder is chosen once in Site settings and other legacy flags are ignored", () => {
  const docs = validateCmsDocuments([{...settings,founder:"b"}, person("a",{isFounder:true}), person("b")]);
  assert.deepEqual(docs.filter(doc=>doc.isFounder).map(doc=>doc._id), ["b"]);
});
test("a founder reference to an unpublished profile names the fix", () => {
  assert.throws(()=>validateCmsDocuments([{...settings,founder:"missing"}, person("a")]), /founder selected in Site settings/);
});
test("until Site settings names a founder, exactly one legacy founder flag is accepted", () => {
  assert.equal(validateCmsDocuments([settings, person("a",{isFounder:true}), person("b")]).filter(doc=>doc.isFounder).length, 1);
  assert.throws(()=>validateCmsDocuments([settings, person("a",{isFounder:true}), person("b",{isFounder:true})]), /Choose the founder in Site settings/);
  assert.throws(()=>validateCmsDocuments([settings, person("a")]), /Choose the founder in Site settings/);
});
test("the founder needs a quote but other team members do not", () => {
  assert.equal(validateCmsDocuments([{...settings,founder:"a"}, person("a"), person("b",{quote:""})]).length, 3);
  assert.throws(()=>validateCmsDocuments([{...settings,founder:"a"}, person("a",{quote:""})]), /founder profile needs a quote/);
});
test("build errors name the document that needs fixing", () => {
  assert.throws(()=>validateCmsDocuments([{...settings,founder:"a"}, person("a"), person("b",{consentStatus:"pending"})]), /teamMember "Person b"/);
});
