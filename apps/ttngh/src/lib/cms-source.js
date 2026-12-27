import { validateCmsDocuments } from "./cms-validation.js";
const imageProjection = `{"url": asset->url,"width":asset->metadata.dimensions.width,"height":asset->metadata.dimensions.height,alt}`;
const query = `*[_type in ["siteSettings","homePage","pageContent","programme","newsArticle","resource","teamMember","impactStat","partner","galleryAlbum","eventStory","mediaCoverage"] && !(_id in path("drafts.**")) && !(_id in path("versions.**"))]{
_id,_type,title,slug,summary,"body":select(_type in ["newsArticle","resource"]=>body[]{_key,_type,style,listItem,level,children[]{_key,_type,text,marks},markDefs[]{_key,_type,href},caption,"url":asset->url,"width":asset->metadata.dimensions.width,"height":asset->metadata.dimensions.height,alt},body),seo{...,"socialImage":select(defined(socialImage.asset)=>socialImage${imageProjection})},organisationName,"founder":founder._ref,tagline,email,phone,whatsapp,address,socials,registrationDetails,
heroTitle,heroSubtitle,"heroImage":select(defined(heroImage.asset)=>heroImage${imageProjection}),introduction,actions,pathways,"featuredProgrammes":featuredProgrammes[]._ref,"featuredEvent":featuredEvent._ref,"featuredUpdates":featuredUpdates[]._ref,"impact":impact[]._ref,"partners":partners[]._ref,
pageKey,heroAccent,heroIntro,heroLinks,sections[]{sectionKey,heading,intro,items[]{title,description,eyebrow,linkLabel,href,"image":select(defined(image.asset)=>image${imageProjection})}},faqs,scrollTitle,scrollText,scrollLabel,scrollHref,scrollFrameTitle,"scrollImage":select(defined(scrollImage.asset)=>scrollImage${imageProjection}),
category,audience,format,availability,location,actionLabel,actionHref,safeguardingState,owner,author,publishedAt,reviewer,lastReviewed,reviewState,sources,urgentSupportRelevant,urgentSupportNotice,
"relatedProgramme":relatedProgramme._ref,"relatedProgrammes":relatedProgrammes[]._ref,"relatedResources":relatedResources[]._ref,
publisher,reportUrl,links,"gallery":gallery->slug.current,"supportingImage":select(defined(supportingImage.asset)=>supportingImage${imageProjection}),
name,role,biography,quote,isFounder,publicLinks,publicLinksApproved,consentStatus,sortOrder,value,label,period,source,verificationStatus,link,context,
photos[]{caption,consentStatus,"url":image.asset->url,"width":image.asset->metadata.dimensions.width,"height":image.asset->metadata.dimensions.height,"alt":image.alt},
"image":select(defined(image.asset)=>image${imageProjection}),"logo":select(defined(logo.asset)=>logo${imageProjection})
}`;
let cached;
const buildEnv = import.meta.env || {};
export const requiredPageKeys = ["about","programmes","events","news","resources","team","get-involved","support-us","contact","gallery","impact"];
export function assertRequiredCmsContent(documents) {
 const types=new Set(documents.map(doc=>doc._type));
 const pages=new Set(documents.filter(doc=>doc._type==="pageContent").map(doc=>doc.pageKey));
 const founders=documents.filter(doc=>doc._type==="teamMember"&&doc.isFounder);
 if(!types.has("siteSettings")||!types.has("homePage")||!types.has("programme")||founders.length!==1||requiredPageKeys.some(key=>!pages.has(key))) throw new Error("Required TTNGH CMS content is incomplete; deployment stopped");
}
export async function fetchCmsDocuments(env, request = fetch) {
 const project=env.SANITY_PROJECT_ID?.trim(),dataset=env.SANITY_DATASET?.trim();
 if(!project&&!dataset&&env.TTNGH_CMS_REQUIRED!=="true")return [];
 if(!/^[a-z0-9]+$/.test(project||"")||!/^[a-z0-9_-]+$/.test(dataset||""))throw new Error("Configure the TTNGH Sanity project and dataset");
 const url=new URL(`https://${project}.api.sanity.io/v2025-02-19/data/query/${dataset}`);
 url.searchParams.set("query",query);url.searchParams.set("perspective","published");
 const response=await request(url,{headers:env.SANITY_READ_TOKEN?{Authorization:`Bearer ${env.SANITY_READ_TOKEN}`}:{},signal:AbortSignal.timeout(15000),redirect:"error"});
 if(!response.ok)throw new Error("CMS unavailable; deployment stopped");
 const documents=validateCmsDocuments((await response.json()).result);
 if(env.TTNGH_CMS_REQUIRED==="true")assertRequiredCmsContent(documents);
 return documents;
}
export function getCmsDocuments(){return cached??=fetchCmsDocuments(buildEnv);}
export const cmsConfigured = Boolean(buildEnv.SANITY_PROJECT_ID || buildEnv.SANITY_DATASET || buildEnv.TTNGH_CMS_REQUIRED === "true");
export async function contentOfType(type){return (await getCmsDocuments()).filter(doc=>doc._type===type).sort((a,b)=>(a.sortOrder||0)-(b.sortOrder||0));}
export const contentPath=doc=>`/${{programme:"programmes",newsArticle:"news",resource:"resources",eventStory:"events/stories",mediaCoverage:"news/coverage"}[doc._type]}/${doc.slug.current}`;
