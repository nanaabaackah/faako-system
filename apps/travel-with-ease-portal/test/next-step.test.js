import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { enquiryNextStep, travelPlanNextStep } from "../src/lib/nextStep.js";

test("each travel plan status points to one next step", () => {
  const proposal = status => ({ stage: "proposal", status });
  assert.equal(travelPlanNextStep(proposal("draft")), "Finish and send for review");
  assert.equal(travelPlanNextStep(proposal("ready_for_review")), "Review and approve");
  assert.equal(travelPlanNextStep(proposal("approved")), "Send to the client");
  assert.equal(travelPlanNextStep(proposal("viewed")), "Waiting for the client");
  assert.equal(travelPlanNextStep({ ...proposal("viewed"), changes_requested: true }), "Read the requested changes");
  assert.equal(travelPlanNextStep(proposal("accepted")), "Create the travel pack");
  assert.equal(travelPlanNextStep({ ...proposal("accepted"), has_pack: true }), "Apply to the travel pack");
  assert.equal(travelPlanNextStep(proposal("expired")), null);
  assert.equal(travelPlanNextStep({ stage: "pack", status: "approved" }), "Send the travel pack");
  assert.equal(travelPlanNextStep({ stage: "pack", status: "delivered" }), null);
  // An update in progress comes first, whatever the published status.
  assert.equal(travelPlanNextStep({ stage: "pack", status: "delivered", amendment_status: "draft" }), "Finish the update");
  assert.equal(travelPlanNextStep({ stage: "pack", status: "delivered", amendment_status: "ready_for_review" }), "Review and approve");
  assert.equal(travelPlanNextStep({ stage: "pack", status: "delivered", amendment_status: "approved" }), "Send the updated travel pack");
  assert.equal(enquiryNextStep({ status: "new" }), "Contact the client");
  assert.equal(enquiryNextStep({ status: "contacted" }), "Create a proposal");
  assert.equal(enquiryNextStep({ status: "closed" }), null);
});

test("the dashboard leads with what needs attention and every row opens its record", () => {
  const dashboard = readFileSync(new URL("../src/components/Dashboard.jsx", import.meta.url), "utf8");
  assert.match(dashboard, /"\/api\/agent\/travel-plans\/attention", canPlans/);
  assert.ok(dashboard.indexOf("<NeedsAttention") < dashboard.indexOf('aria-label="Workspace indicators"'));
  for (const title of ["New enquiries", "Waiting for approval", "Client responses", "Payments due", "Credit to resolve", "Starting in the next 30 days"]) assert.match(dashboard, new RegExp(title));
  assert.match(dashboard, /className="dashboard-enquiry-link" type="button" onClick=\{row\.open\}/);
  assert.match(dashboard, /planReference: item\.reference/);
});

test("the dashboard lists packs holding credit above the planning fee, with the amount and next step", async () => {
  const dashboard = readFileSync(new URL("../src/components/Dashboard.jsx", import.meta.url), "utf8");
  assert.match(dashboard, /\["reviews", "responses", "payments", "credit", "closeout", "upcoming"\]/);
  assert.match(dashboard, /travelMoney\(item\.creditMinor, item\.currency\) \+ " paid above the planning fee"/);
  assert.match(dashboard, /next: "Refund or keep as credit"/);
  const repository = readFileSync(new URL("../../travel-with-ease-api/src/travel-plans/repository.js", import.meta.url), "utf8");
  assert.match(repository, /query\("COALESCE\(paid\.amount,0\) > t\.fee_minor"/);
});
