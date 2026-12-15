// Test-only synthetic fixtures. Never imported by application code or builds.
import { defaultTemplateCopies, defaultCopyForTemplate, emailTemplateOptions, packageTemplateOption, packageTemplatePattern, renderEmailTemplate } from "../../../travel-with-ease-api/src/notifications/template-catalogue.js";
import { INTAKE_FORM_ID, defaultIntakeDefinition, intakeDefinitionSchema } from "../../../travel-with-ease-api/src/enquiries/intake-definition.js";
import { DETAILED_FORM_ID, defaultDetailedDefinition, detailedDefinitionSchema } from "../../../travel-with-ease-api/src/enquiries/questionnaires/configuration.js";
import { ROLE_PERMISSIONS } from "../../../travel-with-ease-api/src/auth/permissions.js";
import { websiteSectionOrder } from "../../src/lib/websiteSections.js";
import { createTravelPlanDraft } from "../../src/lib/travelPlanDraft.js";
export function createWorkspaceFixture({role='owner', interactivePreview=false}={}) {
  if(!Object.hasOwn(ROLE_PERMISSIONS,role))role='owner';
  const templates = new Map(Object.entries(defaultTemplateCopies).map(([slug, defaults]) => [slug, { version: 0, draft: { ...defaults }, active: { ...defaults }, active_version: null }]));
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
      version: 1,
      contact: {
        name: "Demo Traveller",
        email: "traveller@example.invalid",
        phone: "",
      },
      details: {
        destination: "Example destination",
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
        name: "Sample Guest",
        email: "guest@example.invalid",
        phone: "",
      },
      details: { package: "Example package — not an actual offer" },
      created_at: timestamp,
    },
  ];
  const pages = new Map();
  const history = new Map();
  const demoMedia = [];
  const staff=[{reference:'STAFF-100000000002',displayName:'Demo Editor',email:'editor@example.invalid',role:'editor',active:true},{reference:'STAFF-100000000001',displayName:'Demo Owner',email:'owner@example.invalid',role,active:true}];
  const events=[{reference:'ACT-20261027-DEMO01',action:'content.saved',actorName:'Demo Owner',created_at:timestamp}];
  const initialTravelBody = createTravelPlanDraft({ start: new Date("2026-09-20T00:00:00Z"), durationDays: 6 });
  initialTravelBody.trip = { ...initialTravelBody.trip, title: "Istanbul with the Squad", destination: "Istanbul, Türkiye", travellerLabel: "Demo Traveller" };
  initialTravelBody.cover = { ...initialTravelBody.cover, headline: "Istanbul with the Squad", subheading: "Six days of culture, food and time together." };
  const travelPlans = new Map([["TP-A10000000001", {
    id: "a1000000-0000-4000-8000-000000000001", reference: "TP-A10000000001", stage: "proposal", status: "draft", source_kind: "enquiry",
    title: initialTravelBody.trip.title, destination: initialTravelBody.trip.destination, start_date: initialTravelBody.trip.startDate, end_date: initialTravelBody.trip.endDate,
    currency: initialTravelBody.trip.currency, version: 1, body: initialTravelBody, updated_at: timestamp,
    revisions: [{ version: 1, stage: "proposal", actorName: "Demo Owner", created_at: timestamp }],
  }]]);
  let signedIn = true;
  const fail = (status, message) => {
    throw Object.assign(new Error(message), { status });
  };
  const copy = (value) => structuredClone(value);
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
      if (url.pathname === "/api/agent/inquiries/summary") {
        return { counts: Object.fromEntries(["new", "contacted", "closed"].map(status => [status, enquiries.filter(item => item.status === status).length])) };
      }
      if (url.pathname === "/api/agent/inquiries") {
        const items = enquiries.filter(
          (item) =>
            (!url.searchParams.get("status") ||
              item.status === url.searchParams.get("status")) &&
            (!url.searchParams.get("kind") ||
              item.kind === url.searchParams.get("kind")),
        ).map((item) => ({
          id: item.id,
          kind: item.kind,
          status: item.status,
          created_at: item.created_at,
          contact: { name: item.contact.name },
          category: item.kind === "package" ? "package" : "general",
          service: null,
          serviceId: null,
          package: item.details.package || null,
          packageId: null,
        }));
        return copy({ items, nextOffset: null });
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
        return copy(counts);
      }
      if (url.pathname === "/api/agent/travel-plans") {
        const stage = url.searchParams.get("stage");
        const status = url.searchParams.get("status");
        return copy({ items: [...travelPlans.values()].filter(item => (!stage || item.stage === stage) && (!status || item.status === status)).map(({ body: _body, revisions: _revisions, ...item }) => item) });
      }
      const travelPlanMatch = url.pathname.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})(\/revisions)?$/);
      if (travelPlanMatch) {
        const plan = travelPlans.get(travelPlanMatch[1]);
        if (!plan) return fail(404, "Demo travel plan not found.");
        return copy(travelPlanMatch[2] ? { items: plan.revisions } : plan);
      }
      const formMatch = url.pathname.match(/^\/api\/agent\/enquiry-forms\/(intake|detailed)(\/history)?$/);
      if (formMatch) {
        const form = forms.get(formMatch[1]);
        return formMatch[2] ? { items: [...form.history.keys()].reverse().map(version=>({version,activated_at:timestamp})) } : copy(publicFormRecord(form));
      }
      if (url.pathname === "/api/agent/templates/catalogue") {
        const packageOptions = (pages.get("packages")?.body || pageBody("packages")).packages.map(packageTemplateOption).filter(Boolean);
        return copy({ items: [...emailTemplateOptions.filter(option => option.automated || ROLE_PERMISSIONS[role].includes("templates.manage")), ...packageOptions] });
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
    async post(path, { json } = {}) {
      // Rendering is separately tested against real Astro private previews.
      if (path.endsWith("/visual-preview")) return null;
      if (path === "/api/auth/logout" || path === "/api/auth/logout-all") {
        signedIn = false;
        return { signedOut: true };
      }
      if (!signedIn) return fail(401, "Demo signed out.");
      if (path === "/api/agent/travel-plans") {
        const reference = `TP-A1${String(travelPlans.size + 1).padStart(10, "0")}`;
        const plan = {
          id: `a1000000-0000-4000-8000-${String(travelPlans.size + 1).padStart(12, "0")}`, reference, stage: "proposal", status: "draft", source_kind: json.sourceKind,
          title: json.body.trip.title, destination: json.body.trip.destination, start_date: json.body.trip.startDate, end_date: json.body.trip.endDate,
          currency: json.body.trip.currency, version: 1, body: copy(json.body), updated_at: new Date().toISOString(),
          revisions: [{ version: 1, stage: "proposal", actorName: session.user.displayName, created_at: new Date().toISOString() }],
        };
        travelPlans.set(reference, plan);
        return copy(plan);
      }
      const travelPlanAction = path.match(/^\/api\/agent\/travel-plans\/(TP-[A-F0-9]{12})\/(draft|submit-review|approve|return-draft)$/);
      if (travelPlanAction) {
        const plan = travelPlans.get(travelPlanAction[1]);
        if (!plan) return fail(404, "Demo travel plan not found.");
        if (json.expectedVersion !== plan.version) return fail(409, "Demo travel plan changed. Reload.");
        if (travelPlanAction[2] === "draft") {
          if (plan.status !== "draft") return fail(409, "Only drafts can be edited.");
          plan.body = copy(json.body); plan.version++; plan.status = "draft";
          Object.assign(plan, { title: plan.body.trip.title, destination: plan.body.trip.destination, start_date: plan.body.trip.startDate, end_date: plan.body.trip.endDate, currency: plan.body.trip.currency, updated_at: new Date().toISOString() });
          plan.revisions.unshift({ version: plan.version, stage: plan.stage, actorName: session.user.displayName, created_at: plan.updated_at });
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
            plan.status = "approved";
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
