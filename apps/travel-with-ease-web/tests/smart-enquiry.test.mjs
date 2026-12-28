import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applicableQuestionIds, questionnaireRoute, questionnaireSteps, questions,
} from "../../travel-with-ease-api/src/enquiries/questionnaires/index.js";

const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("general, readiness, planning and package routes reach contact without deferred fields", () => {
  const choices = {
    readiness: "I need general travel advice to get ready (documents, budget, airport flow)",
    planning: "I want full trip planning (itinerary, accommodation, activities, bookings)",
  };
  for (const [expected, answer] of Object.entries(choices)) {
    const answers = { "1428564940": answer, "502234433": "No" };
    assert.equal(questionnaireRoute({}, answers), expected === "planning" ? "planning" : "safe_general");
    const ids = applicableQuestionIds({}, answers);
    assert.ok(ids.includes("476632894"));
    assert.equal(ids.includes("1811901185"), false);
    assert.equal(ids.includes("180737542"), false);
  }
  const packageIds = applicableQuestionIds({ packageId: "package-id" }, {});
  assert.ok(packageIds.includes("476632894"));
  assert.equal(packageIds.includes("1428564940"), false);
  assert.ok(questionnaireSteps.some((step) => step.id === "contact"));
  assert.equal(questions["1444304495"].maxSelections, 3);
});

test("group service uses the dedicated group-lead route and conditional questions", () => {
  const context = { serviceId: "group", serviceTitle: "Group Trip Planning" };
  assert.equal(questionnaireRoute(context, {}), "group");
  const initial = applicableQuestionIds(context, {});
  assert.ok(initial.includes("300000015"));
  assert.equal(initial.includes("300000010"), false);
  assert.equal(initial.includes("300000027"), false);
  assert.ok(questionnaireSteps.some((step) => step.id === "group-budget"));
  assert.equal(questions["300000015"].min, 4);
  assert.equal(questions["300000019"].maxSelections, 3);
});

test("short public form validates catalogue context and private wizard uses fragment-only continuation", () => {
  const form = source("components/EnquiryForm.jsx");
  const wizard = source("components/EnquiryWizard.jsx");
  const page = source("pages/plan-your-trip.astro");
  const service = source("pages/services/[slug].astro");
  const packageDetail = source("components/PackageDetail.astro");
  assert.match(form, /catalogue\.packages\.find/);
  assert.match(form, /catalogue\.services\.find/);
  assert.match(form, /opened a general enquiry instead/);
  assert.match(form, /This is not a booking/);
  assert.match(form, /ERPModal/);
  assert.match(form, /aria-busy/);
  assert.match(form, /ERPModal/);
  assert.doesNotMatch(form, /name="notes"|Anything else\?/);
  assert.match(wizard, /window\.location\.hash/);
  assert.match(wizard, /URLSearchParams\(window\.location\.hash\.slice\(1\)\)\.get\("continue"\)/);
  assert.match(wizard, /window\.history\.replaceState/);
  assert.match(wizard, /ERPModal/);
  assert.match(wizard, /Group Trip Planning is for four or more travellers/);
  assert.match(wizard, /Group Trip Planning is for four or more travellers/);
  assert.match(wizard, /dates of birth/);
  assert.match(page, /noIndex/);
  assert.match(page, /<EnquiryWizard client:load/);
  assert.doesNotMatch(page, /continuationToken|#continue=/);
  assert.doesNotMatch(form + wizard, /localStorage|sessionStorage/);
  assert.match(service, /\?service=\$\{service\.slug\}#plan/);
  assert.match(packageDetail, /\?package=\$\{encodeURIComponent\(item\.slug\)\}#plan/);
});

test("public card surfaces reuse tilt motion without overriding reduced-motion preferences", () => {
  const motion = source("components/EditorialMotion.astro");
  const styles = source("styles/editorial.css");
  assert.match(motion, /\.service-panel/);
  assert.match(motion, /\.traveller-reviews__card/);
  assert.doesNotMatch(motion, /\.cinematic-enquiry__card,/);
  assert.doesNotMatch(motion, /\.enquiry-wizard-page__card,/);
  assert.doesNotMatch(motion, /\.package-enquiry-panel",/);
  assert.match(motion, /\.closing-scene/);
  assert.match(motion, /!card\.closest\("\.tilted-card, \.cinematic-enquiry/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /--twe-card-tilt-x/);
});

test("public enquiry errors use the same opt-in toast without replacing confirmation dialogs", () => {
  for (const name of ["EnquiryForm", "EnquiryWizard"]) {
    const component = readFileSync(new URL("../src/components/" + name + ".jsx", import.meta.url), "utf8");
    assert.match(component, /<ToastProvider presentation="twe">/);
    assert.match(component, /@faako\/ui\/twe-feedback\.css/);
    assert.match(component, /pushToast\(\{ id:/);
    assert.match(component, /<ERPModal/);
  }
});

test("the footer enquiry form defers hydration while the dedicated questionnaire stays immediate", () => {
  const footer = readFileSync(new URL("../src/components/CinematicEnquiry.astro", import.meta.url), "utf8");
  const questionnaire = readFileSync(new URL("../src/pages/plan-your-trip.astro", import.meta.url), "utf8");
  assert.match(footer, /<EnquiryForm client:idle=\{\{ timeout: 1000 \}\}/);
  assert.match(questionnaire, /<EnquiryWizard client:load/);
});

test("flexible dates keep both date fields usable, optional, and add an optional flexibility choice", () => {
  const wizard = source("components/EnquiryWizard.jsx");
  const field = wizard.slice(wizard.indexOf("function TravelDateRange("), wizard.indexOf("export function Question("));
  assert.doesNotMatch(field, /disabled=\{flexible\}|disabled=\{state\.flexible\}/);
  assert.match(field, /required=\{question\.required && !state\.flexible\}/g);
  assert.match(field, /label="How flexible\? \(optional\)"/);
  assert.match(field, /TRAVEL_DATE_FLEXIBILITY\.map/);
  assert.match(field, /formatTravelDates\(\{ \.\.\.state, \.\.\.next \}\)/);
  assert.doesNotMatch(field, /onChange\(event\.target\.checked \? FLEXIBLE_TRAVEL_DATES/);
});
