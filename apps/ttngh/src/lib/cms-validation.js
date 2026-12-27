// Shared by Studio validation and the build boundary. Plain text is intentional: no CMS HTML.
export const cmsTypes = ["siteSettings", "homePage", "pageContent", "programme", "event", "newsArticle", "resource", "teamMember", "impactStat", "partner", "galleryAlbum", "eventStory", "mediaCoverage"];
export const validSlug = value => typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 96;
export const safeLink = value => {
  if (typeof value !== "string") return false;
  if (/^\/(?!\/)[a-z0-9/?=#&_%.-]*$/i.test(value) && !value.includes("\\")) return true;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password; } catch { return false; }
};
const meaningful = (value, max = 20000) => typeof value === "string" && !!value.trim() && value.length <= max;
// Studio sees an image as an asset reference; the build sees the projected
// Sanity CDN URL and dimensions. Accept either form, but check a URL strictly.
const imageProblem = image => {
  if (!image || !meaningful(image.alt, 300)) return "missing";
  if (image.url == null) return image.asset?._ref ? "" : "missing";
  try { const url = new URL(image.url); if (url.protocol !== "https:" || url.hostname !== "cdn.sanity.io") return "host"; } catch { return "missing"; }
  return [image.width, image.height].every(n => Number.isInteger(n) && n > 0) ? "" : "missing";
};
const portableTextIssues = body => {
  if (!Array.isArray(body)||!body.length) return ["Article content is required."];
  const issues=[];
  let textLength=0;
  for(const block of body){
    if(block?._type==="block"){
      if(!["normal","h2","h3","blockquote"].includes(block.style||"normal")||block.listItem&&!['bullet','number'].includes(block.listItem))issues.push("Article content uses an unsupported style.");
      for(const child of block.children||[])textLength+=(child.text||"").length;
      for(const mark of block.markDefs||[])if(mark._type!=="link"||!safeLink(mark.href))issues.push("Article links must use approved internal or HTTPS destinations.");
    }else if(block?._type==="image"){
      const problem=imageProblem(block);
      if(problem==="host")issues.push("Inline images must use approved Sanity assets.");
      else if(problem)issues.push("Inline images need an approved asset, dimensions and alternative text.");
    }else issues.push("Article content contains an unsupported block.");
  }
  if(!textLength||textLength>20000)issues.push("Article text must contain 1–20,000 characters.");
  return issues;
};
export function contentIssues(doc) {
  const issues = [];
  const require = (key, max) => { if (!meaningful(doc[key], max)) issues.push(`Provide ${key} within its length limit.`); };
  if (!cmsTypes.includes(doc._type)) return ["Unknown document type."];
  const titled = ["programme", "event", "newsArticle", "resource", "eventStory", "mediaCoverage"];
  if (titled.includes(doc._type)) {
    require("title", 120); require("summary", 320);
    if (!validSlug(doc.slug?.current ?? doc.slug)) issues.push("Use a lowercase, hyphenated, unique slug.");
    if (!meaningful(doc.seo?.description, 160) || doc.seo.description.length < 50) issues.push("SEO description must be 50–160 characters.");
  }
  const image = doc.image || doc.logo;
  const images = [doc.image, doc.logo, doc.heroImage, doc.scrollImage, doc.supportingImage].filter(Boolean);
  for (const [key, max] of [["socialTitle",120],["socialDescription",320]]) {
    if (doc.seo?.[key] != null && !meaningful(doc.seo[key], max)) issues.push(`Provide ${key} within its length limit.`);
  }
  const share = doc.seo?.socialImage;
  if (share) {
    if (!meaningful(share.alt, 300) || !(share.asset?._ref || share.url)) issues.push("Social image requires an asset and descriptive alt text.");
    if (share.url) {
      try {
        const url = new URL(share.url);
        if (url.protocol !== "https:" || url.hostname !== "cdn.sanity.io" || ![share.width,share.height].every(n => Number.isInteger(n) && n > 0)) issues.push("Social image requires a Sanity asset with dimensions.");
      } catch { issues.push("Invalid social image URL."); }
    }
  }
  if (["programme", "event", "newsArticle", "teamMember", "partner", "eventStory", "mediaCoverage"].includes(doc._type) && !image) issues.push("An approved image is required.");
  for (const candidate of images) if (!meaningful(candidate.alt, 300) || !(candidate.asset?._ref || candidate.url)) issues.push("Image asset and descriptive alt text are required.");
  for (const key of ["link", "registrationUrl", "onlineUrl", "actionHref"]) if (doc[key] && !safeLink(doc[key])) issues.push(`${key} must be a safe public URL.`);
  if (doc._type === "siteSettings") { require("organisationName", 120); require("tagline", 120); require("summary", 1000); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(doc.email || "")) issues.push("A public contact email is required."); for (const social of doc.socials || []) if (!safeLink(social.href) || !meaningful(social.label, 50)) issues.push("Provide a valid public social link and label."); }
  if (doc._type === "homePage") {
    require("heroTitle", 120); require("heroSubtitle", 320); require("introduction", 2000);
    const actions = doc.actions || [];
    if (actions.length && (actions.length !== 2 || actions[0]?.href !== "/support-us" || actions[1]?.href !== "/programmes")) issues.push("Hero buttons must preserve the approved donation and programme destinations.");
    for (const cta of actions) if (!safeLink(cta.href) || !meaningful(cta.label, 60)) issues.push("CTA label and safe destination are required.");
    const pathways = doc.pathways || [];
    if (pathways.length && pathways.length !== 3) issues.push("Provide all three visitor pathways.");
    for (const pathway of pathways) {
      if (!meaningful(pathway.title,80) || !meaningful(pathway.description,220) || !["question","people","heart"].includes(pathway.icon) || !safeLink(pathway.href) || !pathway.href.startsWith("/")) issues.push("Visitor pathways need approved copy, icon and internal destination.");
    }
  }
  if (doc._type === "pageContent") {
    if (!["about","programmes","events","news","resources","team","get-involved","support-us","contact","gallery","impact"].includes(doc.pageKey)) issues.push("Choose a supported public page.");
    require("heroTitle",120); require("heroIntro",500);
    for (const link of doc.heroLinks || []) if (!meaningful(link.label,60) || !safeLink(link.href) || !link.href.startsWith("/")) issues.push("Page navigation links must use an approved internal destination.");
    if (doc.scrollHref && (!safeLink(doc.scrollHref) || !doc.scrollHref.startsWith("/"))) issues.push("Page action must use an approved internal destination.");
    const pageSections={about:["values","roadmap"],programmes:["initiatives"],events:["recurring-events"],"get-involved":["support-paths","partnerships"],"support-us":["support-purpose"],impact:["milestones","roadmap"]};
    const sectionKeys=new Set();
    for(const section of doc.sections||[]){
      if(!(pageSections[doc.pageKey]||[]).includes(section.sectionKey)||sectionKeys.has(section.sectionKey))issues.push("Page sections must use unique types approved for this page.");
      sectionKeys.add(section.sectionKey);
      if(!meaningful(section.heading,160)||!Array.isArray(section.items)||!section.items.length||section.items.length>12)issues.push("Page sections need a heading and 1–12 items.");
      for(const item of section.items||[]){
        if(!meaningful(item.title,160)||!meaningful(item.description,1200))issues.push("Every page section item needs a title and description.");
        if((item.href&&!item.linkLabel)||(item.linkLabel&&!item.href)||(item.href&&(!safeLink(item.href)||!item.href.startsWith("/"))))issues.push("Section actions require a label and approved internal destination.");
        if(item.image&&imageProblem(item.image))issues.push("Section images require an approved asset, dimensions and alternative text.");
      }
    }
    if((doc.sections||[]).length>8)issues.push("A page can contain no more than eight editable sections.");
    if((doc.faqs||[]).length>12)issues.push("A page can contain no more than twelve FAQs.");
    for(const faq of doc.faqs||[])if(!meaningful(faq.question,240)||!meaningful(faq.answer,2000))issues.push("Every FAQ needs a question and answer.");
  }
  if (doc._type === "programme") { require("body"); require("owner", 160); require("audience", 600); require("format", 200); require("availability", 500); require("category", 120); if (doc.safeguardingState !== "approved") issues.push("Safeguarding approval is required before publication."); }
  if (doc._type === "event") {
    if (!["in-person", "online"].includes(doc.format)) issues.push("Choose the event format.");
    if (!["not-open", "open", "closed", "not-required"].includes(doc.registrationState)) issues.push("Choose the registration state.");
    require("description"); require("owner", 160); require("accessibility", 1200);
    if (!Number.isFinite(Date.parse(doc.start)) || !Number.isFinite(Date.parse(doc.end)) || Date.parse(doc.end) <= Date.parse(doc.start)) issues.push("Event end must follow a valid start.");
    try { new Intl.DateTimeFormat("en", { timeZone: doc.timezone }).format(); } catch { issues.push("Use an IANA timezone."); }
    if (!doc.timezone) issues.push("Timezone is required.");
    if (doc.format === "online" ? !doc.onlineUrl : !doc.venue) issues.push("Provide approved public venue or joining information.");
    if (doc.registrationState === "open" && !doc.registrationUrl) issues.push("Open registration requires a URL.");
    if (doc.capacity != null && (!Number.isSafeInteger(doc.capacity) || doc.capacity <= 0 || doc.capacityApproved !== true)) issues.push("Public capacity needs a positive whole number and approval.");
  }
  if (["newsArticle", "resource"].includes(doc._type)) { issues.push(...portableTextIssues(doc.body)); require("author", 160); if (!Number.isFinite(Date.parse(doc.publishedAt))) issues.push("Publication date is required."); }
  if (doc._type === "resource") {
    require("owner", 160); require("reviewer", 160);
    if (doc.reviewState !== "approved" || !Number.isFinite(Date.parse(doc.lastReviewed))) issues.push("Approved review and review date are required.");
    if (!Array.isArray(doc.sources) || !doc.sources.length || doc.sources.some(source => !safeLink(source.url) || !meaningful(source.title, 200))) issues.push("Provide named, linked sources.");
    if (doc.urgentSupportRelevant && !meaningful(doc.urgentSupportNotice, 2000)) issues.push("An approved urgent-support notice is required.");
  }
  if (doc._type === "teamMember") { require("name", 120); require("role", 160); require("biography", 5000); if (doc.consentStatus !== "approved") issues.push("Publication consent is required."); if (doc.publicLinks?.length && !doc.publicLinksApproved) issues.push("Public contact links require approval."); for (const link of doc.publicLinks || []) if (!safeLink(link.href)) issues.push("Invalid public team link."); }
  if (doc._type === "impactStat") { require("value", 60); require("label", 180); require("period", 180); require("source", 2000); require("owner", 160); if (doc.verificationStatus !== "verified") issues.push("Only verified impact can be published."); }
  if (doc._type === "partner") require("name", 120);
  if (doc._type === "galleryAlbum") {
    require("title",120); require("summary",500);
    if (!validSlug(doc.slug?.current??doc.slug)) issues.push("Use a lowercase, hyphenated, unique slug.");
    if (!Array.isArray(doc.photos)||!doc.photos.length) issues.push("Add at least one approved gallery photograph.");
  }
  if (doc._type === "galleryAlbum" || (doc._type === "eventStory" && doc.photos?.length)) {
    for (const photo of doc.photos||[]) {
      if (photo.consentStatus!=="approved") issues.push("Every gallery photograph requires publication consent.");
      if (imageProblem(photo.image || photo)) issues.push("Every gallery photograph needs an approved asset, dimensions and alternative text.");
    }
  }
  if (doc._type === "eventStory") {
    require("body", 5000);
    for (const link of doc.links || []) if (!meaningful(link.label, 60) || !safeLink(link.href)) issues.push("Related links need a label and an approved internal or HTTPS destination.");
  }
  if (doc._type === "mediaCoverage") {
    require("publisher", 120); require("body", 5000);
    if (!safeLink(doc.reportUrl) || !String(doc.reportUrl).startsWith("https://")) issues.push("Link to the publisher's full report with an HTTPS address.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(doc.publishedAt || "") || !Number.isFinite(Date.parse(doc.publishedAt))) issues.push("Give the date the publisher released the report.");
  }
  return issues;
}

export function validateCmsDocuments(documents) {
  if (!Array.isArray(documents)) throw new Error("Invalid CMS response");
  const publicDocuments = documents.filter(doc => doc && !/^(drafts|versions)\./.test(doc._id || ""));
  const founderId = resolveFounderId(publicDocuments);
  const used = new Set();
  return publicDocuments.map(doc => {
    const issues = contentIssues(doc);
    const key = ["siteSettings", "homePage"].includes(doc._type) ? doc._type : doc._type === "pageContent" ? `pageContent/${doc.pageKey}` : `${doc._type}/${doc.slug?.current || doc.slug || doc._id}`;
    if (used.has(key)) issues.push("Duplicate slug or singleton.");
    used.add(key);
    if (doc._type === "teamMember" && doc._id === founderId && !meaningfulText(doc.quote, 1000)) issues.push("The founder profile needs a quote.");
    if (issues.length) throw new Error(`CMS publication blocked (${doc._type} "${documentLabel(doc)}"): ${issues.join(" ")}`);
    for (const image of [doc.image, doc.logo, doc.heroImage, doc.scrollImage, doc.supportingImage,...(doc.sections||[]).flatMap(section=>(section.items||[]).map(item=>item.image).filter(Boolean))].filter(Boolean)) {
      const url = new URL(image.url);
      if (url.protocol !== "https:" || url.hostname !== "cdn.sanity.io" || ![image.width, image.height].every(n => Number.isInteger(n) && n > 0)) throw new Error("CMS image must be a valid Sanity asset with dimensions");
    }
    for (const photo of doc.photos||[]) {
      const url=new URL(photo.url);
      if(url.protocol!=="https:"||url.hostname!=="cdn.sanity.io")throw new Error("Gallery photographs must be approved Sanity assets");
    }
    const normalised = doc._type === "teamMember" ? {...doc, isFounder: doc._id === founderId} : doc;
    return normalised.slug && typeof normalised.slug === "string" ? {...normalised, slug: {current: normalised.slug}} : normalised;
  });
}

const meaningfulText = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const documentLabel = doc => String(doc.title || doc.name || doc.heroTitle || doc.pageKey || doc.organisationName || doc._id || "untitled").slice(0, 80);

/**
 * The founder is chosen once, on Site settings (`siteSettings.founder`), so a
 * second founder can never be published. Until that reference is set, the
 * legacy `teamMember.isFounder` flag is still accepted when exactly one
 * published profile carries it. Returns the founder's document id, or null
 * when no team profiles are published.
 */
export function resolveFounderId(documents) {
  const teamMembers = documents.filter(doc => doc._type === "teamMember");
  const settings = documents.find(doc => doc._type === "siteSettings");
  if (settings?.founder) {
    if (!teamMembers.some(member => member._id === settings.founder)) throw new Error("CMS publication blocked (siteSettings): The founder selected in Site settings must be a published team profile.");
    return settings.founder;
  }
  if (!teamMembers.length) return null;
  const flagged = teamMembers.filter(member => member.isFounder);
  if (flagged.length !== 1) throw new Error("CMS publication blocked (siteSettings): Choose the founder in Site settings.");
  return flagged[0]._id;
}
