import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createTravelPlanDraft, createTravelPlanSection, addMissingTravelPlanSections, travelPlanSectionOptions, formatTravelPlanMoney, formatTravelPlanDate, formatTravelPlanDateRange, getTravelPlanLayouts, formatTravelPlanLabel } from "../src/lib/travelPlanDraft.js";
import { createWorkspaceFixture } from "./fixtures/workspace.js";

const source = path => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("new Travel Plans use the shared versioned body and valid section defaults", () => {
  const draft = createTravelPlanDraft({ start: new Date("2026-09-20T00:00:00Z"), durationDays: 6 });
  assert.equal(draft.schemaVersion, 1);
  assert.equal(draft.trip.currency, "GHS");
  assert.equal(draft.trip.startDate, "2026-09-20");
  assert.equal(draft.trip.endDate, "2026-09-25");
  assert.equal(draft.sections[0].type, "overview");
  const itinerary = createTravelPlanSection("itinerary", draft.trip.startDate);
  assert.equal(itinerary.content.days[0].date, draft.trip.startDate);
  const budget = createTravelPlanSection("budget", draft.trip.startDate, "GHS");
  assert.equal(budget.content.currency, "GHS");
  assert.equal(budget.content.options[0].lines.length, 1);
  assert.equal(formatTravelPlanMoney(260000, "USD"), "US$2,600.00");
});

test("Travel Plan section editor covers every structured content family", () => {
  const editor = source("components/TravelPlanSectionEditor.jsx");
  for (const component of ["Overview", "Flights", "Accommodation", "Itinerary", "Budget", "Entries", "Checklist", "Safety"]) {
    assert.match(editor, new RegExp(`function ${component}\\(`));
  }
  assert.match(editor, /Add experience/);
  const builder = source("components/TravelPlanBuilder.jsx");
  const attachments = source("components/BookingAttachments.jsx");
  assert.match(builder, /section.type==="documents"&&record.stage==="pack"\?<BookingAttachments/);
  assert.match(attachments, /data\?\.uploadEnabled/);
  assert.match(attachments, /Contains no passports, visas, identity or medical documents/);
  assert.match(attachments, /classification:"standard"/);
  assert.doesNotMatch(editor, /gamma\.app|🇹🇷|✈️|✅|❌|💰/u);
});

test("portal navigation exposes one Travel Plans workspace with proposal and pack children", () => {
  const app = source("App.jsx");
  const modules = source("lib/portalModules.js");
  const navigation = source("components/PortalNavigation.jsx");
  assert.match(app, /\["plans", "Proposals", session\?\.user\.permissions\?\.includes\("plans\.read"\)\]/);
  assert.match(app, /\["packs", "Travel Packs", session\?\.user\.permissions\?\.includes\("plans\.read"\)\]/);
  assert.match(modules, /\["travel-plans", "Travel Plans", "travel-plans", \[\["plans", "Proposals"\], \["packs", "Travel Packs"\]\], "travel"\]/);
  assert.match(navigation, /"plans",\s+"content"/);
});

test("Travel Plans workspace connects live list, create, autosave, revision and approval routes", () => {
  const workspace = source("components/TravelPlans.jsx");
  const builder = source("components/TravelPlanBuilder.jsx");
  assert.match(workspace, /\/api\/agent\/travel-plans\?\$\{filter\}/);
  assert.match(workspace, /`stage=\$\{viewStage\[view\]\}/);
  assert.match(workspace, /pageSize = 25/);
  assert.match(workspace, /if \(!active\) return/);
  assert.match(workspace, /offset=\$\{offset\}/);
  assert.match(workspace, /api\.post\("\/api\/agent\/travel-plans"/);
  assert.match(workspace, /\/api\/agent\/inquiries/);
  assert.match(builder, /createDraftAutosave/);
  assert.match(builder, /onSaved: \(result, replace\) =>/);
  assert.match(builder, /if \(replace && result\.body\)/);
  assert.match(builder, /onClick=\{requestBack\}/);
  assert.match(builder, /if \(saveState\.dirty\) setConfirmExit\(true\)/);
  assert.match(builder, /<ERPConfirmDialog open=\{confirmExit\}/);
  assert.match(builder, /\/draft`/);
  assert.match(builder, /\/revisions`/);
  assert.match(builder, /transition\(updating\?"update\/review":"submit-review"\)/);
  assert.match(builder, /transition\(updating\?"update\/approve":"approve"\)/);
  assert.match(builder, /transition\("start-update"\)/);
  assert.match(builder, /transition\("start-proposal-update"\)/);
  assert.match(builder, /transition\("update\/publish"\)/);
  assert.match(builder, /Clients continue to see the previous approved version/);
  for (const operation of ["duplicateSection", "removeSection", "moveSection", "visible: !item.visible", "createTravelPlanSection"]) assert.match(builder, new RegExp(operation.replaceAll("!", "\\!")));
});

test("Travel Plan preview renders the client projection through the shared client document", () => {
  const preview = source("components/TravelPlanPreview.jsx");
  const builder = source("components/TravelPlanBuilder.jsx");
  const styles = source("styles/travel-plans.css");
  assert.doesNotMatch(preview, /gamma\.app|🇹🇷|✈️|✅|❌|💰/u);
  assert.match(preview, /import \{ TravelDocumentView \} from "@faako\/ui\/travel-document"/);
  assert.match(preview, /\/client-preview`/);
  assert.match(preview, /"X-CSRF-Token": session\.csrfToken/);
  assert.match(preview, /photoMedia\[photo\.ref\]/);
  // No local projection: hidden sections and staff-only fields are removed by the API.
  assert.doesNotMatch(preview, /bookingReference|section\.visible|draftTotal/);
  assert.match(builder, /const TravelPlanPreview = lazy\(\(\) => import\("\.\/TravelPlanPreview\.jsx"\)\)/);
  // The preview dialog is the only place the client document renders.
  assert.equal(builder.match(/<TravelPlanPreview /g).length, 1);
  assert.match(builder, /previewOpen&&<LoadBoundary [^>]+><Suspense fallback=\{null\}><TravelPlanPreview /);
  assert.match(builder, /Their existing link opens this version/);
  assert.doesNotMatch(builder, /revision-bound link/);
  assert.match(styles, /html\[data-admin-theme="dark"\]/);
  assert.match(styles, /\.twe-staff-document-preview\.private-proposal/);
});

test("workspace preview uses the API client projection", async () => {
  const fixture = createWorkspaceFixture({ role: "owner", interactivePreview: true });
  for (const stage of ["proposal", "pack"]) {
    const plan = (await fixture.get(`/api/agent/travel-plans?stage=${stage}`)).items[0];
    const record = await fixture.get(`/api/agent/travel-plans/${plan.reference}`);
    const preview = await fixture.post(`/api/agent/travel-plans/${plan.reference}/client-preview`, { json: { body: record.body } });
    assert.equal(preview.kind, stage);
    assert.equal(preview.document.cover.headline, record.body.cover.headline);
    // Proposals never carry booking references; packs carry only those staff
    // marked "show to traveller" (the demo pack marks both of its references).
    const shown = JSON.stringify(preview.document).match(/"bookingReference":"[^"]+"/g) || [];
    assert.deepEqual(shown, stage === "pack" ? ['"bookingReference":"DEMO01"', '"bookingReference":"HOTEL-DEMO"'] : []);
    await assert.rejects(fixture.post(`/api/agent/travel-plans/${plan.reference}/client-preview`, { json: { body: { invalid: true } } }), { status: 400 });
  }
});

test("isolated workspace preview keeps Travel Plan creation and autosave in memory", async () => {
  const fixture = createWorkspaceFixture({ role: "owner", interactivePreview: true });
  const initial = await fixture.get("/api/agent/travel-plans?stage=proposal");
  assert.equal(initial.items.length, 3);
  const body = createTravelPlanDraft({ start: new Date("2027-01-10T00:00:00Z") });
  const created = await fixture.post("/api/agent/travel-plans", { json: { sourceKind: "scratch", sourceId: null, body } });
  const saved = await fixture.post(`/api/agent/travel-plans/${created.reference}/draft`, { json: { expectedVersion: 1, body: { ...body, trip: { ...body.trip, title: "Saved locally" } } } });
  assert.equal(saved.version, 2);
  assert.equal(saved.body.trip.title, "Saved locally");
  assert.equal((await fixture.get(`/api/agent/travel-plans/${created.reference}/revisions`)).items.length, 2);
});

test("isolated workspace keeps published travel plans live while an update is edited and published",async()=>{
  const fixture=createWorkspaceFixture({role:"owner",interactivePreview:true});
  const listed=await fixture.get("/api/agent/travel-plans?stage=proposal");
  const reference=listed.items[0].reference;
  const approved=await fixture.post(`/api/agent/travel-plans/${reference}/approve`,{json:{expectedVersion:1}});
  const started=await fixture.post(`/api/agent/travel-plans/${reference}/start-update`,{json:{expectedVersion:approved.version}});
  const title=started.body.trip.title+" — revised";
  const saved=await fixture.post(`/api/agent/travel-plans/${reference}/draft`,{json:{expectedVersion:started.version,body:{...started.body,trip:{...started.body.trip,title}}}});
  assert.equal(saved.status,"approved");
  assert.equal(saved.amendment_status,"draft");
  const accepted=await fixture.post(`/api/agent/travel-plans/${reference}/update/approve`,{json:{expectedVersion:saved.version}});
  const published=await fixture.post(`/api/agent/travel-plans/${reference}/update/publish`,{json:{expectedVersion:accepted.version}});
  assert.equal(published.amendment_status,null);
  assert.equal(published.body.trip.title,title);
  assert.ok(published.client_updated_at);
});


test("Travel Plans only advertise supported layouts and tolerate incomplete draft values", () => {
  assert.deepEqual(getTravelPlanLayouts("flights"), ["editorial", "classic", "immersive", "tickets"]);
  assert.deepEqual(getTravelPlanLayouts("dining"), ["editorial", "classic", "immersive", "split"]);
  assert.equal(formatTravelPlanLabel("ready_for_review"), "Ready for review");
  assert.equal(formatTravelPlanDate("invalid"), "Dates to be confirmed");
  assert.equal(formatTravelPlanMoney(100, "U"), "Check pricing");
  assert.equal(formatTravelPlanMoney(Number.MAX_SAFE_INTEGER + 1, "USD"), "Check pricing");
  const builder = source("components/TravelPlanBuilder.jsx");
  const workspace = source("components/TravelPlans.jsx");
  assert.match(builder, /if \(actionLock\.current\) return/);
  assert.match(workspace, /if \(createLock\.current\) return/);
  // The client document and staff preview share one stylesheet.
  const styles = readFileSync(new URL("../../../packages/ui/src/travel-document/travel-document.css", import.meta.url), "utf8");
  for (const type of ["flights", "accommodation", "itinerary", "budget", "dining", "packing"]) {
    for (const layout of getTravelPlanLayouts(type)) {
      if (layout !== "timeline") assert.ok(styles.includes('data-layout="' + layout + '"'));
    }
  }
});

test("Travel Plan dates accept API timestamps and lists render one concise range fallback", () => {
  assert.equal(formatTravelPlanDate("2027-02-12T00:00:00.000Z"), "12 Feb 2027");
  assert.equal(formatTravelPlanDateRange("2027-02-12", "2027-02-19T00:00:00.000Z"), "12–19 Feb 2027");
  assert.equal(formatTravelPlanDateRange("2027-02-28", "2027-03-03"), "28 Feb – 3 Mar 2027");
  assert.equal(formatTravelPlanDateRange("", ""), "Dates to be confirmed");
  assert.equal(formatTravelPlanDateRange("2027-03-03", "2027-02-28"), "Dates to be confirmed");
  const workspace = source("components/TravelPlans.jsx");
  assert.match(workspace, /formatTravelPlanDateRange\(item\.start_date, item\.end_date\)/);
  assert.doesNotMatch(workspace, /formatTravelPlanDate\(item\.start_date\).*formatTravelPlanDate\(item\.end_date\)/s);
});


test("Travel Plan builder and section editors use shared checkbox and date controls", () => {
  const builder = source("components/TravelPlanBuilder.jsx");
  const editor = source("components/TravelPlanSectionEditor.jsx");
  const styles = source("styles/travel-plans.css");
  for (const label of ["Start date", "End date"]) {
    assert.ok(builder.includes('<DateField label="' + label + '" clearable={false} required'));
  }
  for (const label of ["Check-in", "Check-out", "Date"]) {
    assert.ok(editor.includes('<DateField label="' + label + '" clearable={false}'));
  }
  assert.match(editor, /<Checkbox className="travel-plan-check" label="Recommended" checked=\{option.recommended\}/);
  assert.match(editor, /<Checkbox className="travel-plan-check" label="Required" checked=\{item.required\}/);
  assert.doesNotMatch(editor, /type="checkbox"|type="date"/);
  assert.doesNotMatch(styles, /\.travel-plan-check input/);
});


test("Travel Plan mutations use JSON serialization and creation uses shared date pickers", () => {
  const workspace = source("components/TravelPlans.jsx");
  const builder = source("components/TravelPlanBuilder.jsx");
  assert.match(workspace, /json: \{ stage: viewStage\[view\], sourceKind, sourceId:/);
  assert.match(builder, /json: \{ body: nextBody, expectedVersion \}/);
  assert.match(builder, /json: \{ expectedVersion: versionRef.current \}/);
  assert.doesNotMatch(workspace, /body: \{ sourceKind/);
  assert.doesNotMatch(builder, /body: \{ (?:body: nextBody|expectedVersion: versionRef)/);
  assert.match(workspace, /<DateField label="Start date" clearable=\{false\}/);
  assert.match(workspace, /<DateField label="End date" clearable=\{false\} required min=\{draft.trip.startDate\}/);
  assert.doesNotMatch(workspace, /type="date"/);
  assert.doesNotMatch(source("styles/travel-plans.css"), /\.travel-plans-workspace__header span\s*\{/);
});


test("Add all sections preserves existing content, order, defaults and the section limit", () => {
  const draft = createTravelPlanDraft({ start: new Date("2027-03-15T00:00:00Z") });
  draft.trip.currency = "GHS";
  draft.sections[0].content.summary = "Existing staff content";
  draft.sections.push(createTravelPlanSection("flights", draft.trip.startDate, draft.trip.currency));
  const expanded = addMissingTravelPlanSections(draft);
  assert.deepEqual(expanded.sections.slice(0, 2), draft.sections);
  assert.deepEqual(new Set(expanded.sections.map(section => section.type)), new Set(travelPlanSectionOptions.map(([type]) => type)));
  assert.equal(expanded.sections.length, travelPlanSectionOptions.length);
  assert.equal(new Set(expanded.sections.map(section => section.id)).size, expanded.sections.length);
  assert.equal(expanded.sections.find(section => section.type === "budget").content.currency, "GHS");
  assert.equal(expanded.sections.find(section => section.type === "itinerary").content.days[0].date, draft.trip.startDate);
  assert.equal(addMissingTravelPlanSections(expanded), expanded);
  const full = { ...draft, sections: Array.from({ length: 80 }, () => createTravelPlanSection("overview", draft.trip.startDate)) };
  assert.equal(addMissingTravelPlanSections(full), full);
});

test("Builder preview opens the shared modal from the sticky command bar", () => {
  const builder = source("components/TravelPlanBuilder.jsx");
  const command = builder.slice(builder.indexOf('className="travel-plan-builder__command"'), builder.indexOf("{error &&"));
  assert.match(command, /aria-haspopup="dialog"/);
  assert.match(command, /setPreviewOpen\(true\)/);
  assert.match(builder, /<PreviewModal open=\{previewOpen\}/);
  assert.match(builder, /aria-label="Preview size"/);
  assert.match(builder, /data-viewport=\{previewViewport\}/);
  assert.match(builder, />Desktop<.*>Mobile</s);
  assert.doesNotMatch(command, /setView/);
  assert.match(builder, /onClick=\{addAllSections\}>Add all sections/);
  assert.match(source("styles/travel-plans.css"), /\.travel-plan-builder__command\s*\{[^}]*position: sticky/);
});


test("Dashboard summary and filtered workspace links reflect approval transitions", async () => {
  const fixture = createWorkspaceFixture({ role: "editor" });
  const summary = "/api/agent/travel-plans/summary";
  assert.equal((await fixture.get(summary)).proposal.total, 1);
  assert.equal((await fixture.get(summary)).pack.total, 0);
  const { items } = await fixture.get("/api/agent/travel-plans?stage=proposal");
  const route = "/api/agent/travel-plans/" + items[0].reference;
  await assert.rejects(fixture.post(route + "/approve", { json: { expectedVersion: 1 } }), { status: 403 });
  await fixture.post(route + "/submit-review", { json: { expectedVersion: 1 } });
  assert.equal((await fixture.get(summary)).proposal.statuses.ready_for_review, 1);
  assert.equal((await fixture.get("/api/agent/travel-plans?stage=proposal&status=ready_for_review")).items.length, 1);
  assert.equal((await fixture.get("/api/agent/travel-plans?stage=proposal&status=draft")).items.length, 0);
  await assert.rejects(fixture.post(route + "/draft", { json: { expectedVersion: 1, body: createTravelPlanDraft() } }), { status: 409 });
  const owner = createWorkspaceFixture({ role: "owner" });
  await assert.rejects(owner.post(route + "/submit-review", { json: { expectedVersion: 1 } }), { status: 403 });
  await owner.post(route + "/approve", { json: { expectedVersion: 1 } });
  assert.equal((await owner.get(summary)).proposal.statuses.approved, 1);
  await owner.post(route + "/return-draft", { json: { expectedVersion: 1 } });
  assert.equal((await owner.get(summary)).proposal.statuses.draft, 1);
});

test("travel plans use a shared currency dropdown and explicit back navigation",()=>{
  const field=source("components/TravelCurrencyField.jsx"),builder=source("components/TravelPlanBuilder.jsx"),workspace=source("components/TravelPlans.jsx");
  assert.match(field,/<SelectField/);
  assert.match(builder,/Back to \{record.stage/);
  assert.match(workspace,/<TravelCurrencyField/);
  assert.doesNotMatch(builder,/<TextField label="Currency"/);
  assert.doesNotMatch(builder,/<p>Structure<\/p>/);
});

test("new reference-pack sections validate against the API schema and the trip budget stays pack-only", async () => {
  const { travelPlanBodySchema } = await import("../../travel-with-ease-api/src/travel-plans/schema.js");
  const { travelPlanSectionOptionsFor } = await import("../src/lib/travelPlanDraft.js");
  const draft = createTravelPlanDraft({ start: new Date("2027-03-15T00:00:00Z") });
  const pack = addMissingTravelPlanSections(draft, { stage: "pack" });
  const proposal = addMissingTravelPlanSections(draft, { stage: "proposal" });
  assert.equal(travelPlanBodySchema.safeParse(pack).success, true);
  assert.equal(travelPlanBodySchema.safeParse(proposal).success, true);
  assert.ok(pack.sections.some(section => section.type === "spending"));
  assert.ok(proposal.sections.some(section => section.type === "essentials"));
  assert.equal(proposal.sections.some(section => section.type === "spending"), false);
  assert.equal(travelPlanSectionOptionsFor("proposal").some(([type]) => type === "spending"), false);
});

test("staff see what each participant asked for, including while an update is open", async () => {
  const builder = source("components/TravelPlanBuilder.jsx");
  assert.match(builder, /\{record\.stage === "proposal" && \(!notGroupProposal\|\|record\.proposal_shared\) && <ProposalParticipantsPanel /);
  assert.match(builder, /if \(!showRoster\) return failed \?/);
  assert.match(builder, /className="travel-plan-feedback__comment">\{item\.comment\}</);
  const fixture = createWorkspaceFixture({ role: "owner", interactivePreview: true });
  const { feedback } = await fixture.get("/api/agent/travel-plans/TP-A10000000003/participants");
  assert.equal(feedback[0].decision, "changes_requested");
  assert.ok(feedback[0].name && feedback[0].comment);
});

test("a change request is shown instead of the group status, and response emails open the proposal", async () => {
  const { travelPlanStatus } = await import("../src/lib/travelPlanDraft.js");
  assert.equal(travelPlanStatus({ status: "declined", changes_requested: true }), "changes_requested");
  assert.equal(travelPlanStatus({ status: "declined", changes_requested: false }), "declined");
  // Publishing an update moves the plan on, even before the page reloads.
  assert.equal(travelPlanStatus({ status: "approved", changes_requested: true }), "approved");
  assert.match(source("App.jsx"), /initialReference=\{destination\.planReference\}/);
  assert.match(source("App.jsx"), /\^TP-\[A-F0-9\]\{12\}\$/);
});

test("section photos are added several at a time, within the space left", () => {
  const picker = source("components/TravelPlanPhotoPicker.jsx"), library = source("components/MediaLibrary.jsx");
  assert.match(picker, /maximumSelection:maximum-photos\.length/);
  assert.match(picker, /onChange\(\[\.\.\.photos,\.\.\.items\.map/);
  assert.match(library, /current\.length < maximumSelection/);
  assert.match(library, /onSelectMany\(selectedAssets\)/);
});

test("the proposal enquiry picker lists only group trips; travel packs list every enquiry", async () => {
  const plans = source("components/TravelPlans.jsx"), field = source("components/EnquiryField.jsx");
  assert.match(plans, /<EnquiryField [^>]*service=\{isPack \? "" : "group"\}/);
  assert.match(field, /\.\.\.\(service \? \{ service \} : \{\}\)/);
  const fixture = createWorkspaceFixture({ interactivePreview: true });
  const all = await fixture.get("/api/agent/inquiries");
  const group = await fixture.get("/api/agent/inquiries?service=group");
  assert.ok(all.items.length > group.items.length);
  assert.ok(group.items.length > 0);
  assert.ok(group.items.every(item => item.serviceId === "group"));
});

test("enquiries offer a proposal for group trips and a travel plan for everything else", () => {
  const enquiries = source("components/Enquiries.jsx"), app = source("App.jsx"), builder = source("components/TravelPlanBuilder.jsx"), plans = source("components/TravelPlans.jsx");
  assert.match(enquiries, /isGroupTrip\(selected\) \? "Create proposal" : "Create travel plan"/);
  assert.match(app, /navigate\(group \? "plans" : "packs", \{ createFromEnquiryId: id \}\)/);
  assert.match(plans, /if \(!isPack && !isGroupTrip\(enquiry\)\)/);
  // Older non-group proposals: no sending, resending or roster; revoke and conversion stay.
  assert.match(builder, /sendAllowed=\{!notGroupProposal\}/);
  for (const action of ["setLinkAction({action:\"resend\"", "setLinkAction({action:\"regenerate\"", "setConfirmSend(true)"]) {
    const index = builder.indexOf(action);
    assert.ok(index > 0 && builder.lastIndexOf("sendAllowed", index) > builder.lastIndexOf("<Button", index - 400), action);
  }
  assert.match(builder, /!notGroupProposal&&canWrite&&planningAllowed/);
  assert.match(builder, /Turn into travel plan<\/Button>/);
});
