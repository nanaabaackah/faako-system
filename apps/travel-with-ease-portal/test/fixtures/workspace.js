// Test-only synthetic fixtures. Never imported by application code or builds.
import { defaultTemplateCopies, defaultCopyForTemplate, emailTemplateOptions, packageTemplateOption, packageTemplatePattern, renderEmailTemplate } from "../../../travel-with-ease-api/src/notifications/template-catalogue.js";
import { transactionalDefaults, transactionalTemplateOptions } from "../../../travel-with-ease-api/src/notifications/transactional-templates.js";
import { staffNotification } from "../../../travel-with-ease-api/src/notifications/resend.js";
import { INTAKE_FORM_ID, defaultIntakeDefinition, intakeDefinitionSchema } from "../../../travel-with-ease-api/src/enquiries/intake-definition.js";
import { DETAILED_FORM_ID, defaultDetailedDefinition, detailedDefinitionSchema } from "../../../travel-with-ease-api/src/enquiries/questionnaires/configuration.js";
import { ROLE_PERMISSIONS } from "../../../travel-with-ease-api/src/auth/permissions.js";
import { clientPreview } from "../../../travel-with-ease-api/src/travel-plans/client-preview.js";
import { brandContrastChecks } from "../../../travel-with-ease-api/src/content/brand.js";
import { conversionSummary } from "../../../travel-with-ease-api/src/travel-plans/conversion.js";
import { confirmedTrip } from "../../../travel-with-ease-api/src/travel-plans/lifecycle.js";
import { websiteSectionOrder } from "../../src/lib/websiteSections.js";
import { addMissingTravelPlanSections, createTravelPlanDraft } from "../../src/lib/travelPlanDraft.js";
import { createFeedbackFixture } from "./feedback.js";
import { createRetentionFixture } from "./retention.js";
import { createPaymentsFixture } from "./payments.js";
import { createCloseoutFixture } from "./closeout.js";
import { createQuestionnaireInvitationFixture } from "./questionnaire-invitations.js";
import { QUESTIONNAIRE_ID, QUESTIONNAIRE_VERSION, applicableQuestionIds, branching, questions } from "../../../travel-with-ease-api/src/enquiries/questionnaires/index.js";
import { validatedQuestionnaireSnapshot } from "../../../travel-with-ease-api/src/enquiries/questionnaire-validation.js";
import { hasIntakeAnswers, hasQuestionnaireAnswers, questionnaireEditIssues, questionnaireModel, questionnaireSnapshot, withContactAnswers } from "../../../travel-with-ease-api/src/enquiries/answer-edits.js";

// A complete Full Trip Planning questionnaire, so answer corrections can be tried.
function plannedQuestionnaireDemo(timestamp) {
  const contact = { name: "Demo Planner", email: "planner@example.invalid", phone: "+233200000000" };
  const answers = { [branching.serviceRouterQuestionId]: "I want full trip planning (itinerary, accommodation, activities, bookings)" };
  const fixed = { "476632894": contact.name, "1078451195": contact.phone, "214964047": contact.email, "836507955": "2", [branching.visaQuestionId]: "No" };
  for (const id of applicableQuestionIds({}, answers)) {
    const question = questions[id];
    if (answers[id] !== undefined || !(question.required || fixed[id])) continue;
    answers[id] = fixed[id] ?? (question.type === "DATE_RANGE" ? "2027-03-01 to 2027-03-10" : question.type === "CHECKBOX" ? question.options.slice(0, 1)
      : question.type === "MULTIPLE_CHOICE" ? question.options[0] : "Synthetic answer for interface testing");
  }
  return {
    id: "10000000-0000-4000-8000-000000000003", kind: "personalised", status: "new", service: "Full Trip Planning", serviceId: "full_planning", version: 1, contact,
    details: {
      source: "website_progressive_enquiry", entryType: "general", enquiryType: "trip", service: "full_planning", destination: "Zanzibar",
      travelTimeframe: "March 2027", travellers: 2, budget: "", selectedServiceId: "full_planning", selectedServiceTitle: "Full Trip Planning",
      ...validatedQuestionnaireSnapshot({ questionnaireId: QUESTIONNAIRE_ID, questionnaireVersion: QUESTIONNAIRE_VERSION, context: {}, answers }),
    },
    created_at: timestamp,
  };
}
export function createWorkspaceFixture({role='owner', interactivePreview=false, closeoutTrips=false}={}) {
  if(!Object.hasOwn(ROLE_PERMISSIONS,role))role='owner';
  const templates = new Map([...Object.entries(defaultTemplateCopies), ...Object.entries(transactionalDefaults)].map(([slug, defaults]) => [slug, { version: 0, draft: { ...defaults }, active: { ...defaults }, active_version: null }]));
  for (const option of transactionalTemplateOptions.filter(item => !item.editable)) templates.set(option.slug, { version: 0, draft: null, active: null, active_version: null, editable: false });
  const formSpecs = { intake: { formId: INTAKE_FORM_ID, defaults: defaultIntakeDefinition, schema: intakeDefinitionSchema }, detailed: { formId: DETAILED_FORM_ID, defaults: defaultDetailedDefinition, schema: detailedDefinitionSchema } };
  const forms = new Map(Object.entries(formSpecs).map(([key,spec]) => [key,{ formId: spec.formId, revision:0, activeVersion:1,draft:spec.defaults(),history:new Map([[1,spec.defaults()]]) }]));
  const publicFormRecord = ({formId,revision,activeVersion,draft}) => ({formId,revision,activeVersion,draft});
  const session = {
    user: { reference: "STAFF-100000000001", role, permissions: [...ROLE_PERMISSIONS[role]], email:"owner@example.invalid", emailVerified:true,
      firstName:"Demo",lastName:"Owner",preferredName:"",telephone:"",appearance:"system",displayName:"Demo Owner",hasPhoto:false,photoUrl:null,workspace:"Travel With Ease" },
    csrfToken: "synthetic-not-a-credential",
  };
  const timestamp = "2026-10-27T09:00:00.000Z";
  const enquiries = [
    {
      id: "10000000-0000-4000-8000-000000000001",
      kind: "personalised",
      status: "new",
      service: "Group Trip Planning",
      serviceId: "group",
      version: 1,
      contact: {
        name: "Demo Traveller",
        email: "traveller@example.invalid",
        phone: "",
      },
      details: {
        destination: "Example destination",
        travelTimeframe: "2027-02-12 to 2027-02-19",
        travellers: 4,
        notes: "Synthetic enquiry for interface testing only.",
      },
      created_at: timestamp,
    },
    {
      id: "10000000-0000-4000-8000-000000000002",
      kind: "package",
      status: "contacted",
      version: 1,
      contact: {
        name: "Alexandra-Montgomery-Worthington-with-an-unusually-long-client-name",
        email: "alexandra.montgomery.worthington+responsive-regression@example.invalid",
        phone: "",
      },
      details: {
        destination: "The Greater Accra–Istanbul–Cappadocia–Antalya multi-city itinerary with an unusually long destination label",
        package: "A deliberately long multi-destination package name for responsive regression coverage across compact screens",
      },
      created_at: timestamp,
    },
  ];
  if (interactivePreview) enquiries.push(plannedQuestionnaireDemo(timestamp));
  const pages = new Map();
  const history = new Map();
  const demoMedia = [];
  const staff=[{reference:'STAFF-100000000002',displayName:'Demo Editor',email:'editor@example.invalid',role:'editor',active:true},{reference:'STAFF-100000000001',displayName:'Demo Owner',email:'owner@example.invalid',role,active:true}];
  const events=[{reference:'ACT-20261027-DEMO01',action:'content.saved',actorName:'Demo Owner',created_at:timestamp}];
  const initialTravelBody = createTravelPlanDraft({ start: new Date("2026-09-20T00:00:00Z"), durationDays: 6 });
  initialTravelBody.trip = { ...initialTravelBody.trip, title: "Istanbul with the Squad", destination: "Istanbul, Türkiye", travellerLabel: "Demo Traveller" };
  initialTravelBody.cover = { ...initialTravelBody.cover, headline: "Istanbul with the Squad", subheading: "Six days of culture, food and time together." };
  const demoPackBody=addMissingTravelPlanSections(createTravelPlanDraft({start:new Date("2027-04-12T00:00:00Z"),durationDays:7}));
  demoPackBody.trip={...demoPackBody.trip,title:"Istanbul editorial Travel Pack",destination:"Istanbul, Türkiye",travellerLabel:"Demo Traveller"};
  demoPackBody.cover={...demoPackBody.cover,headline:"Istanbul, thoughtfully planned",subheading:"A private seven-day guide for the journey."};
  demoPackBody.packDetails={welcome:"Welcome to your private Travel Pack.",purpose:"Group journey",practicalInfo:"Keep this guide available throughout the trip.",insurance:"Review your travel insurance before departure."};
  demoPackBody.trip.travellerCount=4;
  Object.assign(demoPackBody.packDetails,{signOff:"With love,",signature:"Abena",plannerNote:"Message me on WhatsApp at any time during the trip.",facts:[{id:"d1000000-0000-4000-8000-000000000001",label:"Time zone",value:"GMT+3"},{id:"d1000000-0000-4000-8000-000000000002",label:"Currency",value:"Turkish lira (TRY)"}],onArrival:["Buy an Istanbulkart at the airport","Message the group when you land"]});
  // Reference-pack sample data (fictional), so browser checks exercise every block.
  const demoId=n=>"d2000000-0000-4000-8000-"+String(n).padStart(12,"0");
  const demoContent={
    flights:{items:[{id:demoId(1),carrier:"Demo Air",flightNumber:"DA 101",direction:"outbound",departure:{location:"Accra",code:"ACC",terminal:"3",dateTime:"2027-04-12T08:00:00Z",timeZone:"Africa/Accra"},arrival:{location:"Istanbul",code:"IST",dateTime:"2027-04-12T17:30:00+03:00",timeZone:"Europe/Istanbul"},cabin:"Economy",stops:"Non-stop",seat:"Window",holdBaggage:"1 × 23 kg",cabinBaggage:"1 × 8 kg",checkIn:"Opens 3 hours before departure",policies:["Carry your printed hotel booking"],bookingReference:"DEMO01",showBookingReference:true},
      // Out of order on purpose: overnight return, then the connection before it.
      {id:demoId(12),carrier:"Demo Air",flightNumber:"DA 104",direction:"return",departure:{location:"Dubai",code:"DXB",terminal:"1",dateTime:"2027-04-18T22:45:00+04:00",timeZone:"Asia/Dubai"},arrival:{location:"Accra",code:"ACC",terminal:"3",dateTime:"2027-04-19T03:20:00Z",timeZone:"Africa/Accra"},cabin:"Economy",stops:"Non-stop",holdBaggage:"1 × 23 kg"},
      {id:demoId(13),carrier:"Demo Air",flightNumber:"DA 103",direction:"connection",departure:{location:"Istanbul Sabiha Gökçen International",code:"SAW",dateTime:"2027-04-18T14:00:00+03:00",timeZone:"Europe/Istanbul"},arrival:{location:"Dubai",code:"DXB",terminal:"1",dateTime:"2027-04-18T19:25:00+04:00",timeZone:"Asia/Dubai"},cabin:"Economy"},
      {id:demoId(14),carrier:"Demo Regional",flightNumber:"DR 7",direction:"internal",departure:{location:"Istanbul",code:"IST",dateTime:"2027-04-14T09:00:00Z"},arrival:{location:"Izmir",code:"ADB",dateTime:"2027-04-14T10:10:00Z"}}]},
    accommodation:{items:[{id:demoId(2),name:"Demo Hotel Sultanahmet",location:"Sultanahmet, Istanbul",checkIn:"2027-04-12",checkOut:"2027-04-18",checkInTime:"14:00",checkOutTime:"11:00",room:"Two twin rooms",inclusions:["Breakfast","Airport transfer"],phone:"+90 000 000 0000",email:"stay@example.com",directionsUrl:"https://maps.example.com/demo-hotel",arrivalTransfer:"Your driver waits in arrivals holding a Travel With Ease sign.",bookingReference:"HOTEL-DEMO",showBookingReference:true,media:[]}]},
    dining:{items:[{id:demoId(3),heading:"Demo lokanta",text:"Home-style lunch near the bazaar.",cuisine:"Turkish",priceLevel:2,media:[]}]},
    safety:{emergency:[{id:demoId(4),label:"Emergency",value:"112"}],guidance:["Keep valuables close in crowded areas"],dos:["Cover shoulders in mosques"],donts:["Accept unofficial taxis"]},
    essentials:{items:[{id:demoId(5),label:"Power",value:"Type C/F, 230 V"},{id:demoId(6),label:"Tipping",value:"About 10% in restaurants"}]},
    spending:{currency:demoPackBody.trip.currency,items:[{id:demoId(7),category:"Meals",estimatedMinor:150000,actualMinor:120000,notes:"Per person"},{id:demoId(8),category:"Transport",estimatedMinor:40000}]},
  };
  demoPackBody.sections=demoPackBody.sections.map(section=>({...section,...(section.type==="flights"?{layout:"tickets",summary:"Outbound flight and baggage"}:section.type==="itinerary"?{layout:"timeline"}:{}),...(demoContent[section.type]?{content:demoContent[section.type]}:{})}));
  demoPackBody.sections=demoPackBody.sections.map(section=>section.type==="itinerary"?{...section,content:{days:section.content.days.map(day=>({...day,city:"Istanbul"}))}}:section);
  const travelPlans = new Map([["TP-A10000000001", {
    id: "a1000000-0000-4000-8000-000000000001", reference: "TP-A10000000001", stage: "proposal", status: "draft", source_kind: "enquiry",
    title: initialTravelBody.trip.title, destination: initialTravelBody.trip.destination, start_date: initialTravelBody.trip.startDate, end_date: initialTravelBody.trip.endDate,
    currency: initialTravelBody.trip.currency, version: 1, body: initialTravelBody, updated_at: timestamp,
    revisions: [{ version: 1, stage: "proposal", actorName: "Demo Owner", created_at: timestamp }],
  }],...(interactivePreview?[["TP-A10000000002",{
    id:"a1000000-0000-4000-8000-000000000002",reference:"TP-A10000000002",stage:"pack",status:"approved",source_kind:"enquiry",
    title:demoPackBody.trip.title,destination:demoPackBody.trip.destination,start_date:demoPackBody.trip.startDate,end_date:demoPackBody.trip.endDate,
    currency:demoPackBody.trip.currency,version:1,body:demoPackBody,updated_at:timestamp,client_updated_at:timestamp,
    approved_revision_id:"demo-pack-approved-1",proposal_snapshot_revision_id:"demo-proposal-snapshot-1",
    // Synthetic group: the API reports a pack made from a group proposal and who accepted it.
    group_trip:true,group_travellers:["Ama Demo","Kofi Demo","Esi Demo"],
    revisions:[{version:1,stage:"pack",actorName:"Demo Owner",created_at:timestamp}],
  }],["TP-A10000000003",{
    id:"a1000000-0000-4000-8000-000000000003",reference:"TP-A10000000003",stage:"proposal",status:"viewed",source_kind:"enquiry",
    title:"Group proposal with requested changes",destination:initialTravelBody.trip.destination,start_date:initialTravelBody.trip.startDate,end_date:initialTravelBody.trip.endDate,
    currency:initialTravelBody.trip.currency,version:1,body:{...structuredClone(initialTravelBody),trip:{...initialTravelBody.trip,title:"Group proposal with requested changes"}},updated_at:timestamp,client_updated_at:timestamp,
    approved_revision_id:"demo-proposal-approved-3",changes_requested:true,revisions:[{version:1,stage:"proposal",actorName:"Demo Owner",created_at:timestamp}],
  }],["TP-A10000000004",{
    id:"a1000000-0000-4000-8000-000000000004",reference:"TP-A10000000004",stage:"proposal",status:"approved",source_kind:"enquiry",
    title:"Older proposal for a solo trip",destination:initialTravelBody.trip.destination,start_date:initialTravelBody.trip.startDate,end_date:initialTravelBody.trip.endDate,
    currency:initialTravelBody.trip.currency,version:1,body:{...structuredClone(initialTravelBody),trip:{...initialTravelBody.trip,title:"Older proposal for a solo trip"}},updated_at:timestamp,
    approved_revision_id:"demo-proposal-approved-4",proposal_allowed:false,proposal_shared:false,revisions:[{version:1,stage:"proposal",actorName:"Demo Owner",created_at:timestamp}],
  }]]:[])]);
  // Trips at each closeout stage, dated relative to today so they stay current.
  if (closeoutTrips) {
    const isoDay = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    const trip = (n, title, status, start, end, demoCloseout) => {
      const body = structuredClone(demoPackBody);
      body.trip = { ...body.trip, title, startDate: isoDay(start), endDate: isoDay(end) };
      const reference = "TP-A1000000000" + n;
      travelPlans.set(reference, { id: "a1000000-0000-4000-8000-00000000000" + n, reference, stage: "pack", status, source_kind: "enquiry", title, destination: body.trip.destination,
        start_date: body.trip.startDate, end_date: body.trip.endDate, currency: body.trip.currency, version: 1, body, updated_at: timestamp, client_updated_at: timestamp,
        approved_revision_id: "demo-pack-approved-" + n, demoCloseout, revisions: [{ version: 1, stage: "pack", actorName: "Demo Owner", created_at: timestamp }] });
    };
    trip(5, "Cape Town family trip", "delivered", -32, -25, { feedback: 1, follow_up: 1 });
    trip(6, "Marrakech long weekend", "delivered", -6, -3, { pack_delivery: 1 });
    trip(7, "Lisbon team offsite", "approved", -2, 3, {});
    trip(8, "Zanzibar honeymoon", "approved", 20, 27, {});
  }
  let signedIn = true;
  const fail = (status, message) => {
    throw Object.assign(new Error(message), { status });
  };
  const copy = (value) => structuredClone(value);
  const feedback = createFeedbackFixture({ session, fail, copy, plans: travelPlans });
  const retention = createRetentionFixture({ session, fail, copy, enquiries, plans: travelPlans });
  const invitations = createQuestionnaireInvitationFixture({ session, fail, copy, enquiries });
  const payments = createPaymentsFixture({ session, fail, copy, plans: travelPlans, timestamp });
  const closeout = createCloseoutFixture({ session, fail, copy, plans: travelPlans, payments });
  const pageBody = (page) => ({
    heading: `Demo ${page}`,
    body: "Synthetic draft. Changes stay in this browser tab and disappear on reload.",
    ctaLabel: "",
    ctaPath: "/#plan",
    seoTitle: `Demo ${page}`,
    seoDescription: "Local demonstration only.",
    imageId: null,
    entries: page==='services'?[{id:'30000000-0000-4000-8000-000000000009',heading:'Sample service',text:'Synthetic service for image editing practice.',attribution:''}]:[],
    contactEmail: "",
    contactPhone: "",
    articles:
      page === "journal"
        ? [
            {
              slug: "sample-travel-guide",
              title: "Sample travel guide",
              excerpt: "Synthetic editorial for the demo workspace.",
              body: "Prepare your dates, destination ideas and budget before making an enquiry. This is demonstration content, not a published TWE article.",
              date: "2026-10-30",
            },
          ]
        : [],
    tips: page === "travel-tips" ? [{
      slug: "demo-preparation-checklist",
      title: "Demo preparation checklist",
      excerpt: "Synthetic advice for exploring the editor, not approved travel guidance.",
      body: "Use this sample to try editing, image selection and draft preview. Changes stay in this tab; nothing is published.",
      category: "Before You Go", featured: true, order: 0, imageId: null, relatedArticle: "sample-travel-guide",
    }] : [],
    packages: page === "packages" ? [{
      id: "30000000-0000-4000-8000-000000000001", slug: "sample-journey", title: "Sample journey", destination: "Example destination", overview: "Synthetic package for editing practice. Not a real offer.", availability: "enquiry", category: "", duration: "", dates: "", priceFrom: "", priceDisclosure: "", imageId: null, galleryImageIds: [], highlights: [], inclusions: [], exclusions: [], transport: "", accommodation: "", important: "", itinerary: [], relatedArticles: [], relatedPackageSlugs: [],
    }] : [],
    footprint:
      page === "travel-footprint"
        ? [
            { countryCode: "KE", total: 12, status: "verified" },
            { countryCode: "TZ", total: 4, status: "verified" },
            { countryCode: "GH", total: 2, status: "verified" },
          ]
        : [],
  });
  return {
    async get(path) {
      const url = new URL(path, "http://demo.invalid");
      if (url.pathname === "/api/auth/status")
        return { configured: true, mode: "cloudflare_access" };
      if (url.pathname === "/api/auth/activation") return { status: "active" };
      if (url.pathname === "/api/auth/tutorials") return { progress: { status: "completed", enabled: false, completed: [], revision: 1 }, catalogue: [], version: 1 };
      if (url.pathname === "/api/auth/session")
        return signedIn
          ? copy(session)
          : fail(401, "Demo signed out. Reload to start again.");
      if (url.pathname === "/api/auth/profile") return { profile: copy(session.user) };
      if (!signedIn) return fail(401, "Demo signed out.");
      const retentionResult = retention.get(url);
      if (retentionResult !== undefined) return retentionResult;
      const feedbackResult = feedback.get(url);
      if (feedbackResult !== undefined) return feedbackResult;
      const invitationResult = invitations.get(url);
      if (invitationResult !== undefined) return invitationResult;
      if (url.pathname === "/api/agent/inquiries/summary") {
        return { counts: Object.fromEntries(["new", "contacted", "closed"].map(status => [status, enquiries.filter(item => item.status === status).length])) };
      }
      if (url.pathname === "/api/agent/inquiries") {
        const items = enquiries.filter(
          (item) =>
            (!url.searchParams.get("status") ||
              item.status === url.searchParams.get("status")) &&
            (!url.searchParams.get("kind") ||
              item.kind === url.searchParams.get("kind")) &&
            (!url.searchParams.get("service") ||
              item.serviceId === url.searchParams.get("service")) &&
            [item.contact.name, item.contact.email, item.details.destination, item.id].join(" ").toLowerCase()
              .includes((url.searchParams.get("search") || "").trim().toLowerCase()),
        ).map((item) => ({
          id: item.id,
          kind: item.kind,
          status: item.status,
          created_at: item.created_at,
          contact: { name: item.contact.name },
          category: item.kind === "package" ? "package" : "general",
          service: item.service || null,
          serviceId: item.serviceId || null,
          package: item.details.package || null,
          packageId: null,
        }));
        return copy({ items, nextOffset: null });
      }
      const editForm = url.pathname.match(/^\/api\/agent\/inquiries\/([^/]+)\/edit-form$/);
      if (editForm) {
        const item = enquiries.find(value => value.id === editForm[1]);
        if (!item) return fail(404, "Demo enquiry not found.");
        // The demo uses the built-in questionnaire and first-enquiry fields.
        return { version: item.version, questionnaire: hasQuestionnaireAnswers(item.details) ? { available: true, definition: null } : null,
          intake: hasIntakeAnswers(item.details) ? { available: true, definition: null } : null };
      }
      const enquiryHistory = url.pathname.match(/^\/api\/agent\/inquiries\/([^/]+)\/(revisions|corrections)$/);
      if (enquiryHistory) {
        if (!enquiries.some(item => item.id === enquiryHistory[1])) return fail(404, "Demo enquiry not found.");
        return { items: [] };
      }
      if (url.pathname.startsWith("/api/agent/inquiries/"))
        return (
          copy(
            enquiries.find(
              (item) => item.id === url.pathname.split("/").at(-1),
            ),
          ) || fail(404, "Demo enquiry not found.")
        );
      if (url.pathname === "/api/agent/travel-plans/summary") {
        const counts = { proposal: { total: 0, statuses: {} }, pack: { total: 0, statuses: {} } };
        for (const plan of travelPlans.values()) {
          if (plan.status === "archived") continue;
          const stage = counts[plan.stage];
          stage.total++;
          stage.statuses[plan.status] = (stage.statuses[plan.status] || 0) + 1;
        }
        counts.lifecycle = { planning: 0, upcoming: 0, in_progress: 0, awaiting_closeout: 0, completed: 0, cancelled: 0, archived: 0, overdue: 0 };
        for (const plan of [...travelPlans.values()].map(closeout.decorate)) {
          counts.lifecycle[plan.lifecycle]++;
          if (plan.closeout_overdue) counts.lifecycle.overdue++;
        }
        return copy(counts);
      }
      if (url.pathname === "/api/agent/travel-plans/attention") {
        const live = [...travelPlans.values()].filter(plan => plan.status !== "archived").map(({ body: _body, revisions: _revisions, ...plan }) => plan);
        const list = items => ({ total: items.length, items: items.slice(0, 6) });
        const soon = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), today = new Date().toISOString().slice(0, 10);
        return copy({
          reviews: list(live.filter(plan => plan.status === "ready_for_review" || plan.amendment_status === "ready_for_review")),
          responses: list(live.filter(plan => plan.stage === "proposal" && (plan.changes_requested || plan.status === "accepted"))),
          payments: list([]),
          credit: list(payments.credit()),
          upcoming: list(live.filter(plan => plan.start_date >= today && plan.start_date <= soon && (plan.stage === "pack" || plan.status === "accepted"))),
          closeout: list(live.map(closeout.decorate).filter(plan => plan.lifecycle === "awaiting_closeout")
            .sort((a, b) => Number(b.closeout_overdue) - Number(a.closeout_overdue) || a.end_date.localeCompare(b.end_date)).map(plan => ({ ...plan, overdue: plan.closeout_overdue }))),
        });
      }
      if (url.pathname === "/api/agent/travel-plans") {
        const stage = url.searchParams.get("stage");
        const status = url.searchParams.get("status"), lifecycle = url.searchParams.get("lifecycle");
        const trips = url.searchParams.get("trips") === "true", overdue = url.searchParams.get("overdue") === "true";
        return copy({ items: [...travelPlans.values()].map(closeout.decorate).filter(item => (!stage || item.stage === stage) && (!status || item.status === status)
          && (!trips || confirmedTrip(item)) && (!lifecycle || item.lifecycle === lifecycle) && (!overdue || item.closeout_overdue)).map(({ body: _body, revisions: _revisions, ...item }) => item) });
      }
      const closeoutResult = closeout.get(url);
      if (closeoutResult !== undefined) return closeoutResult;
      const paymentsResult = payments.get(url);
      if (paymentsResult !== undefined) return paymentsResult;
      const participantsMatch=url.pathname.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/participants$/);
      if(participantsMatch){
        if(!travelPlans.has(participantsMatch[1]))return fail(404,"Demo travel plan not found.");
        const asked=participantsMatch[1]==="TP-A10000000003";
        const people=asked?[{id:"demo-participant-a",name:"Demo Traveller A",email:"traveller-a@example.test",decision:"changes_requested",decided_at:timestamp},{id:"demo-participant-b",name:"Demo Traveller B",email:"traveller-b@example.test",decision:"pending",decided_at:null}]:[];
        return {items:people,total:people.length,accepted:0,pending:asked?1:0,declined:0,changesRequested:asked?1:0,allAccepted:false,deliveryEnabled:false,
          feedback:asked?[{id:"demo-feedback-a",name:"Demo Traveller A",email:"traveller-a@example.test",decision:"changes_requested",comment:"Could we fly out on the Friday instead?\nWe would also love a hotel with a pool.",decided_at:timestamp,version:1,current:true,option_name:null}]:[]};
      }
      const conversionMatch=url.pathname.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/conversion$/);
      if(conversionMatch){
        const plan=travelPlans.get(conversionMatch[1]);
        if(!plan)return fail(404,"Demo travel plan not found.");
        if(plan.stage!=="proposal")return fail(409,"Only an approved proposal can become a travel pack.");
        return copy(conversionSummary(plan.body,[{name:"Demo Traveller",decision:"accepted",selected_option_id:null}]));
      }
      const packDeliveryMatch=url.pathname.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/pack-delivery$/);
      if(packDeliveryMatch){
        if(!travelPlans.has(packDeliveryMatch[1]))return fail(404,"Demo travel plan not found.");
        return {deliveryEnabled:false,fullyPaid:true,status:"approved",version:1,group:true,recipients:[],shares:[],documents:[]};
      }
      if(url.pathname==="/api/agent/communications"){
        // A record shows one synthetic message; the central history is empty.
        const onRecord=url.searchParams.has("reference"),status=url.searchParams.get("status");
        const counts={queued:0,sent:0,delivered:onRecord?1:0,delayed:0,bounced:0,failed:0,suppressed:0,complained:0};
        const items=onRecord&&(!status||status==="delivered")?[{id:"00000000-0000-4000-8000-0000000000c1",business_record_type:"travel_plan",recipient_email:"traveller@example.test",subject:"Your Istanbul travel pack, Demo",template_key:"travel-pack",status:"delivered",created_at:"2026-10-27T10:00:00.000Z",status_updated_at:"2026-10-27T10:01:00.000Z",last_error_code:null,events:[{type:"delivered",occurredAt:"2026-10-27T10:01:00.000Z",code:null}]}]:[];
        return {counts,hasMore:false,items};
      }
      const travelPlanMatch = url.pathname.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})(\/revisions)?$/);
      if (travelPlanMatch) {
        const plan = travelPlans.get(travelPlanMatch[1]);
        if (!plan) return fail(404, "Demo travel plan not found.");
        return copy(travelPlanMatch[2] ? { items: plan.revisions } : closeout.decorate(plan));
      }
      const formMatch = url.pathname.match(/^\/api\/agent\/enquiry-forms\/(intake|detailed)(\/history)?$/);
      if (formMatch) {
        const form = forms.get(formMatch[1]);
        return formMatch[2] ? { items: [...form.history.keys()].reverse().map(version=>({version,activated_at:timestamp})) } : copy(publicFormRecord(form));
      }
      if (url.pathname === "/api/agent/templates/catalogue") {
        return copy({ items: [...emailTemplateOptions, ...transactionalTemplateOptions].filter(option => option.automated || ROLE_PERMISSIONS[role].includes("templates.manage")) });
      }
      if (/^\/api\/agent\/templates(?:\/[^/]+)?$/.test(url.pathname)) {
        const slug = url.pathname.split("/")[4] || "enquiry-acknowledgement";
        if (!templates.has(slug) && packageTemplatePattern.test(slug) && (pages.get("packages")?.body || pageBody("packages")).packages.map(packageTemplateOption).some(option => option?.slug === slug)) {
          const defaults = defaultCopyForTemplate(slug);
          templates.set(slug, { version: 0, draft: copy(defaults), active: copy(defaults), active_version: null });
        }
        if (!templates.has(slug)) return fail(400, "Unknown email template.");
        return copy(templates.get(slug));
      }
      if (url.pathname === "/api/agent/media")
        return copy({
          items: demoMedia,
          configured: false,
          driveConfigured: true,
        });
      if (url.pathname === "/api/agent/media/drive")
        return copy({
          configured: true,
          nextPageToken: "",
          items: [
            {
              id: "synthetic_drive_photo",
              name: "Demo photo — no Drive connection",
              mimeType: "image/webp",
              size: 1024,
              version: "1",
              importedId: demoMedia[0]?.id || null,
              archived: false,
            },
          ],
        });
      if (url.pathname === "/api/agent/administration/staff")
        return copy({items:staff});
      if(url.pathname==='/api/auth/invitations')return {items:[]};
      if(url.pathname==='/api/agent/administration/staff-events')return {items:[]};
      if(['/api/agent/administration/activity','/api/agent/administration/security-activity'].includes(url.pathname))
        return copy({items:events.filter(event=>!url.searchParams.get('category')||url.searchParams.get('category')==='all'||event.action.startsWith(url.searchParams.get('category')+'.')),nextCursor:null});
      if(url.pathname==='/api/agent/administration/diagnostics')return {environment:'local demo',database:'Simulated — no database connection',authentication:'Synthetic session',hostedAcceptance:'Not evaluated in demo',publication:[],notifications:[]};
      if (url.pathname === "/api/agent/content/publication-jobs")
        return { items: [] };
      if (url.pathname === "/api/agent/content")
        return {
          items: websiteSectionOrder.map((slug) => ({
            id: slug,
            slug,
            version: pages.get(slug)?.version || 1,
            draft_revision_id: `demo-${slug}-draft`,
            published_revision_id: null,
          })),
        };
      const match = url.pathname.match(
        /^\/api\/agent\/content\/([a-z]+(?:-[a-z]+)*)(?:\/(preview|revisions))?$/,
      );
      if (match) {
        const page = match[1];
        if (!pages.has(page))
          pages.set(page, { version: 1, body: pageBody(page) });
        return copy(
          match[2] === "revisions"
            ? { items: history.get(page) || [] }
            : pages.get(page),
        );
      }
      return fail(404, "This operation is not part of the local demo.");
    },
    async patch(path, { json } = {}) {
      const match = path.match(/^\/api\/agent\/inquiries\/([^/]+)$/);
      if (!match) return fail(404, "This operation is not part of the local demo.");
      const item = enquiries.find(value => value.id === match[1]);
      if (!item || item.version !== json?.expectedVersion) return fail(409, "Demo enquiry changed. Refresh.");
      if (!String(json.reason || "").trim()) return fail(400, "Record why this correction is needed.");
      const contact = { ...item.contact, ...Object.fromEntries(["name", "email", "phone"].filter(key => json[key] !== undefined).map(key => [key, json[key]])) };
      if (!contact.email && !contact.phone) return fail(400, "Keep at least one email address or phone number.");
      const details = copy(item.details);
      if (json.summary !== undefined) details.summary = json.summary;
      if (json.intake) {
        const values = { ...json.intake };
        delete values.additionalAnswers;
        Object.assign(details, values);
      }
      if (json.answers) {
        const model = questionnaireModel(details);
        const answers = withContactAnswers(model, json.answers, contact);
        const issues = questionnaireEditIssues(details, model, answers, contact);
        if (issues.length) throw Object.assign(new Error("Check the corrected answers."), { status: 400,
          issues: issues.map(issue => ({ field: issue.path.join("."), code: issue.code, message: issue.message })) });
        Object.assign(details, questionnaireSnapshot(details, model, answers));
      }
      Object.assign(item, { contact, details, version: item.version + 1 });
      return copy(item);
    },
    async post(path, { json } = {}) {
      // Rendering is separately tested against real Astro private previews.
      if (path.endsWith("/visual-preview")) return null;
      const retentionResult = signedIn ? retention.post(path, json) : undefined;
      if (retentionResult !== undefined) return retentionResult;
      const feedbackResult = signedIn ? feedback.post(path, json) : undefined;
      if (feedbackResult !== undefined) return feedbackResult;
      const invitationResult = signedIn ? invitations.post(path, json) : undefined;
      if (invitationResult !== undefined) return invitationResult;
      const closeoutResult = signedIn ? closeout.post(path, json) : undefined;
      if (closeoutResult !== undefined) return closeoutResult;
      const paymentsResult = signedIn ? payments.post(path, json) : undefined;
      if (paymentsResult !== undefined) return paymentsResult;
      if (path === "/api/auth/logout" || path === "/api/auth/logout-all") {
        signedIn = false;
        return { signedOut: true };
      }
      if (!signedIn) return fail(401, "Demo signed out.");
      const previewMatch = path.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/client-preview$/);
      if (previewMatch) {
        // Same server projection the API applies, so the demo preview matches.
        const plan = travelPlans.get(previewMatch[1]);
        if (!plan) return fail(404, "Travel plan not found.");
        try { return copy(clientPreview(plan.stage, json.body)); }
        catch { return fail(400, "Check the highlighted fields."); }
      }
      if (path === "/api/agent/travel-plans") {
        const reference = `TP-A1${String(travelPlans.size + 1).padStart(10, "0")}`;
        const stage = json.stage || "proposal";
        if (stage === "proposal" && json.sourceKind === "enquiry" && enquiries.find(item => item.id === json.sourceId)?.serviceId !== "group") return fail(409, "Proposals are only for group trips. Create a travel plan instead.");
        const plan = {
          id: `a1000000-0000-4000-8000-${String(travelPlans.size + 1).padStart(12, "0")}`, reference, stage, status: "draft", source_kind: json.sourceKind,
          title: json.body.trip.title, destination: json.body.trip.destination, start_date: json.body.trip.startDate, end_date: json.body.trip.endDate,
          currency: json.body.trip.currency, version: 1, body: copy(json.body), updated_at: new Date().toISOString(),
          revisions: [{ version: 1, stage, actorName: session.user.displayName, created_at: new Date().toISOString() }],
          // Same rule as the API: only scratch and template packs can be marked as a group trip.
          group_trip: false, group_trip_marked: false, group_trip_switchable: stage === "pack" && json.sourceKind !== "enquiry",
        };
        travelPlans.set(reference, plan);
        return copy(plan);
      }
      const groupTripMatch = path.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/group-trip$/);
      if (groupTripMatch) {
        const plan = travelPlans.get(groupTripMatch[1]);
        if (!plan) return fail(404, "Demo travel plan not found.");
        if (!session.user.permissions.includes("plans.write")) return fail(403, "Editing requires travel plan write access.");
        if (typeof json.groupTrip !== "boolean" || Object.keys(json).length !== 1) return fail(400, "Check the highlighted fields.");
        if (!plan.group_trip_switchable) return fail(409, "Only a travel pack made from scratch or a template can be marked as a group trip.");
        const extraSeats = plan.body.sections.some(section => section.type === "flights" && section.content.items.some(item => (item.seats || []).filter(seat => seat?.trim()).length > 1));
        if (!json.groupTrip && plan.group_trip_marked && extraSeats) return fail(409, "Clear the extra seat boxes on each flight before turning off Group trip.");
        Object.assign(plan, { group_trip_marked: json.groupTrip, group_trip: json.groupTrip });
        return copy({ reference: plan.reference, group_trip_marked: json.groupTrip, group_trip: json.groupTrip });
      }
      const travelPlanAction = path.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/(draft|submit-review|approve|return-draft|start-update|start-proposal-update|turn-into-travel-plan|update\/(?:review|approve|return|publish|discard))$/);
      if (travelPlanAction) {
        const plan = travelPlans.get(travelPlanAction[1]);
        if (!plan) return fail(404, "Demo travel plan not found.");
        if (json.expectedVersion !== plan.version) return fail(409, "Demo travel plan changed. Reload.");
        if (travelPlanAction[2] === "draft") {
          if ((plan.amendment_status || plan.status) !== "draft") return fail(409, "Only drafts can be edited.");
          plan.body = copy(json.body); plan.version++;
          if(!plan.amendment_status)plan.status = "draft";
          Object.assign(plan, { title: plan.body.trip.title, destination: plan.body.trip.destination, start_date: plan.body.trip.startDate, end_date: plan.body.trip.endDate, currency: plan.body.trip.currency, updated_at: new Date().toISOString() });
          plan.revisions.unshift({ version: plan.version, stage: plan.stage, actorName: session.user.displayName, created_at: plan.updated_at });
          if(plan.amendment_status)plan.amendment_status="draft";
        } else if(travelPlanAction[2]==="turn-into-travel-plan") {
          if(plan.stage!=="proposal"||plan.proposal_allowed!==false||plan.proposal_shared)return fail(409,"Only a proposal that has not been sent can become a travel plan.");
          plan.version++;Object.assign(plan,{stage:"pack",status:"draft",approved_revision_id:null,proposal_allowed:undefined,updated_at:new Date().toISOString()});
          plan.revisions.unshift({version:plan.version,stage:"pack",actorName:session.user.displayName,created_at:plan.updated_at});
        } else if(travelPlanAction[2]==="start-update") {
          if(!plan.approved_revision_id||plan.amendment_status)return fail(409,"This demo plan cannot start an update.");
          plan.version++;plan.amendment_status="draft";plan.revisions.unshift({version:plan.version,stage:plan.stage,actorName:session.user.displayName,created_at:new Date().toISOString()});
        } else if(travelPlanAction[2]==="start-proposal-update") {
          if(plan.stage!=="pack"||!plan.approved_revision_id||!plan.proposal_snapshot_revision_id)return fail(409,"This demo pack cannot start a linked proposal.");
          const linkedId=`a1000000-0000-4000-8000-${String(travelPlans.size+1).padStart(12,"0")}`;
          const linkedReference=`TP-A1${String(travelPlans.size+1).padStart(10,"0")}`;
          const linked={...copy(plan),id:linkedId,reference:linkedReference,stage:"proposal",status:"draft",version:1,related_pack_id:plan.id,approved_revision_id:null,proposal_snapshot_revision_id:null,amendment_status:null,client_updated_at:null,revisions:[{version:1,stage:"proposal",actorName:session.user.displayName,created_at:new Date().toISOString()}]};
          travelPlans.set(linkedReference,linked);
          return copy(linked);
        } else if(travelPlanAction[2].startsWith("update/")) {
          const action=travelPlanAction[2].split("/")[1];
          if(action==="review"){
            if(!ROLE_PERMISSIONS[role].includes("plans.review.submit")||plan.amendment_status!=="draft")return fail(403,"Only an Editor can submit this update.");
            plan.amendment_status="ready_for_review";
          } else {
            if(!ROLE_PERMISSIONS[role].includes("plans.approve")&&!(action==="discard"&&plan.amendment_status==="draft"))return fail(403,"Approval requires Owner or Superadmin.");
            if(action==="approve")plan.amendment_status="approved";
            if(action==="return")plan.amendment_status="draft";
            if(action==="discard"){
              plan.amendment_status=null;
              if(plan.approved_body)plan.body=copy(plan.approved_body);
            }
            if(action==="publish"){
              if(plan.amendment_status!=="approved")return fail(409,"Approve this update before publishing.");
              plan.amendment_status=null;plan.client_updated_at=new Date().toISOString();plan.approved_revision_id=`demo-approved-${plan.version}`;plan.approved_body=copy(plan.body);
            }
          }
        } else if (travelPlanAction[2] === "submit-review") {
          if (!ROLE_PERMISSIONS[role].includes("plans.review.submit")) return fail(403, "Only an Editor can submit for review.");
          if (plan.status !== "draft") return fail(409, "Demo plan must be a draft.");
          plan.status = "ready_for_review";
        } else {
          if (!ROLE_PERMISSIONS[role].includes("plans.approve")) return fail(403, "Approval requires Owner or Superadmin.");
          if (travelPlanAction[2] === "return-draft") {
            if (!["approved", "ready_for_review"].includes(plan.status)) return fail(409, "Demo plan cannot be returned.");
            plan.status = "draft";
          } else {
            if (!["draft", "ready_for_review"].includes(plan.status)) return fail(409, "Demo plan must be a draft or ready for review.");
            plan.status = "approved";plan.approved_revision_id=`demo-approved-${plan.version}`;plan.client_updated_at=new Date().toISOString();plan.approved_body=copy(plan.body);
          }
        }
        return copy(plan);
      }
      const restoration = path.match(/^\/api\/agent\/content\/([a-z]+(?:-[a-z]+)*)\/revert\/([^/]+)$/);
      if (interactivePreview && restoration) {
        const page = restoration[1], current = pages.get(page);
        const revision = history.get(page)?.find(item => item.reference === restoration[2] || item.id === restoration[2]);
        if (!revision?.body) return fail(404, "Synthetic revision not found.");
        if (current?.version !== json.expectedVersion) return fail(409, "Synthetic draft changed. Refresh.");
        const restored = { version: current.version + 1, body: copy(revision.body) };
        const id = `demo-revision-${restored.version}`;
        const reference = `REV-20261027-${String(restored.version).padStart(12,'0')}`;
        pages.set(page, restored);
        history.set(page, [{ id, reference, version: restored.version, body: copy(restored.body), actorName:session.user.displayName, created_at: new Date().toISOString() }, ...history.get(page)]);
        return copy({ ...restored, revisionId: id });
      }
      const staffAction=path.match(/^\/api\/agent\/administration\/staff\/([^/]+)\/(role|status|revoke-sessions)$/);
      if(staffAction){
        const target=staff.find(user=>user.reference===staffAction[1]);
        if(!target)return fail(404,'Demo account not found.');
        if(staffAction[2]==='role'){
          if(role!=='platform_admin'||!['owner','editor'].includes(json.role))return fail(403,'Role management requires Superadmin.');
          if(target.role!==json.expectedRole)return fail(409,'Refresh the changed demo role.');
          const previous=target.role;target.role=json.role;
          events.unshift({reference:`ACT-20261027-${String(events.length+1).padStart(6,'0')}`,action:'staff.role_changed',actorName:session.user.displayName,affectedName:target.displayName,previous_role:previous,next_role:target.role,approval_reference:json.approvalReference,created_at:new Date().toISOString()});
        }else if(staffAction[2]==='status')target.active=json.active;
        return copy(target);
      }
      if(path==='/api/auth/profile'){
        Object.assign(session.user,json,{displayName:json.preferredName||[json.firstName,json.lastName].filter(Boolean).join(' ')||session.user.email});
        return {profile:copy(session.user)};
      }
      if(path==='/api/auth/profile/photo/remove'){session.user.hasPhoto=false;session.user.photoUrl=null;return {profile:copy(session.user)};}
      const formAction = path.match(/^\/api\/agent\/enquiry-forms\/(intake|detailed)\/(draft|activate|restore)$/);
      if (formAction) {
        const form = forms.get(formAction[1]);
        if (json.expectedRevision !== form.revision) return fail(409,"Reload the changed demo form.");
        if (formAction[2] === "activate") {
          if (!ROLE_PERMISSIONS[role].includes("content.publish")) return fail(403,"Activation requires Owner or Superadmin.");
          form.activeVersion++;
          form.history.set(form.activeVersion,copy(form.draft));
        } else if (formAction[2] === "restore") {
          if (!form.history.has(json.version)) return fail(404,"Version not found.");
          form.draft=copy(form.history.get(json.version));
        } else {
          const checked=formSpecs[formAction[1]].schema.safeParse(json.definition);
          if (!checked.success) return fail(400,"Check form configuration.");
          form.draft=checked.data;
        }
        form.revision++;
        return copy(publicFormRecord(form));
      }
      const templateAction = path.match(/^\/api\/agent\/templates\/(?:([^/]+)\/)?(preview|draft|activate)$/);
      if (templateAction) {
        const slug = templateAction[1] || "enquiry-acknowledgement";
        let template = templates.get(slug);
        if (!template) return fail(400, "Unknown email template.");
        if (templateAction[2] === "preview" && slug === "enquiry-staff-notification") return { ...staffNotification({ from: "", environment: "staging", portalOrigin: "https://portal.travelwitheasegh.com" }, "a1b2c3d4-0000-4000-8000-000000000000"), preview: true, demo: true };
        if (templateAction[2] !== "preview" && template.editable === false) return fail(409, "This email is set by the system.");
        if (templateAction[2] === "preview") return { ...renderEmailTemplate(slug, json, (pages.get("packages")?.body || pageBody("packages")).packages.map(packageTemplateOption).find(option => option?.slug === slug)?.label), preview: true, demo: true };
        if (json.expectedVersion !== template.version) return fail(409, "Reload the changed demo template.");
        const activate = path.endsWith("/activate");
        template = { ...template, ...(activate ? { active: copy(template.draft), active_version: template.version } : { draft: copy(json.copy) }), version: template.version + 1 };
        templates.set(slug, template);
        return copy(template);
      }
      if (path === "/api/agent/media/drive/import") {
        if (
          json?.fileId !== "synthetic_drive_photo" ||
          json?.version !== "1" ||
          !json?.alt?.trim()
        )
          return fail(
            400,
            "Choose the synthetic image and complete its alt text.",
          );
        const unchanged = demoMedia.length > 0;
        if (!unchanged)
          demoMedia.push({
            id: "20000000-0000-4000-8000-000000000001",
            alt_text: json.alt,
            rights: "TWE-owned photography; approved Drive folder.",
            width: 1280,
            height: 720,
            byte_size: 1024,
            created_at: timestamp,
          });
        return { id: demoMedia[0].id, unchanged, demo: true };
      }
      if (path === "/api/agent/media/drive/import-batch") {
        if (!Array.isArray(json?.items) || !json.items.length || json.items.length > 10)
          return fail(400, "Choose between one and ten synthetic images.");
        const results = json.items.map((item) => {
          if (
            item?.fileId !== "synthetic_drive_photo" ||
            item?.version !== "1" ||
            !item?.alt?.trim()
          ) {
            return {
              fileId: item?.fileId || "unknown",
              status: "failed",
              message: "Choose the synthetic image and complete its alt text.",
            };
          }
          const unchanged = demoMedia.length > 0;
          if (!unchanged)
            demoMedia.push({
              id: "20000000-0000-4000-8000-000000000001",
              alt_text: item.alt,
              rights: "TWE-owned photography; approved Drive folder.",
              width: 1280,
              height: 720,
              byte_size: 1024,
              created_at: timestamp,
            });
          return {
            fileId: item.fileId,
            status: unchanged ? "unchanged" : "imported",
            id: demoMedia[0].id,
            unchanged,
            demo: true,
          };
        });
        return { results };
      }
      const archiveMedia = path.match(/^\/api\/agent\/media\/([^/]+)\/archive$/);
      if (archiveMedia) {
        const index = demoMedia.findIndex((item) => item.id === archiveMedia[1]);
        if (index < 0) return fail(404, "Demo image not found.");
        demoMedia.splice(index, 1);
        return { archived: true };
      }
      const enquiry = path.match(/^\/api\/agent\/inquiries\/([^/]+)\/status$/);
      if (enquiry) {
        const item = enquiries.find((value) => value.id === enquiry[1]);
        if (!item || item.version !== json.expectedVersion)
          return fail(409, "Demo enquiry changed. Refresh.");
        if (!["new", "contacted", "closed"].includes(json.status))
          return fail(400, "Invalid demo status.");
        item.status = json.status;
        item.version++;
        return copy(item);
      }
      const draft = path.match(
        /^\/api\/agent\/content\/([a-z]+(?:-[a-z]+)*)\/draft$/,
      );
      if (draft) {
        const page = draft[1],
          current = pages.get(page);
        if (current?.version !== json.expectedVersion)
          return fail(409, "Demo draft changed. Refresh.");
        // Mirrors the API schema's brand contrast rule.
        const contrast = json.body?.branding && brandContrastChecks(json.body.branding).find(check => !check.passes);
        if (contrast)
          return fail(400, `${contrast.label} needs a contrast of at least ${contrast.minimum}:1 (now ${contrast.ratio}:1).`);
        const item = { version: current.version + 1, body: copy(json.body) };
        pages.set(page, item);
        history.set(page, [
          {
            id: `demo-revision-${item.version}`,
            version: item.version,
            ...(interactivePreview ? { body: copy(item.body) } : {}),
            created_at: timestamp,
          },
          ...(history.get(page) || []),
        ]);
        return copy(item);
      }
      return fail(
        503,
        "Demo only: publishing, uploads, staff provisioning and history restoration require the authenticated backend. No action was performed.",
      );
    },
  };
}
