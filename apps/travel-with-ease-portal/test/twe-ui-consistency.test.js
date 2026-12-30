import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const portal = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
const web = path => readFileSync(new URL("../../travel-with-ease-web/src/" + path, import.meta.url), "utf8");

test("private proposal controls have complete TWE color tokens and visible selected choices", () => {
  const styles = readFileSync(new URL("../../../packages/ui/src/travel-document/travel-document.css", import.meta.url), "utf8"), client = web("components/ProposalClient.jsx");
  for (const token of ["text", "surface", "border", "accent", "accent-contrast"]) assert.ok(styles.includes("--sys-" + token + ":"));
  assert.match(styles, /\.ui-choice--radio[^{}]*:checked[^{}]*\{[^}]*border-color: var\(--brand-navy\)/);
  assert.match(styles, /\.ui-choice--checkbox[^{}]*:checked[^{}]*\{[^}]*background: var\(--brand-navy\)[^}]*color: #fff/);
  assert.match(styles, /\.ui-choice__input:focus-visible/);
  assert.match(client, /<Radio[^>]*checked=\{choice===value\}/);
  assert.match(client, /<Checkbox[^>]*checked=\{terms\}/);
  assert.match(client, /disabled=\{!terms\|\|Boolean\(busy\)\}/);
});

test("travel plan payment values align and mobile actions retain status feedback", () => {
  const styles = portal("styles/travel-plans.css"), builder = portal("components/TravelPlanBuilder.jsx"), global = portal("styles/global.css");
  assert.match(builder, /<dl className="travel-plan-payment-summary">/);
  assert.match(styles, /\.travel-plan-payment-summary dd \{ margin: 0;/);
  assert.match(styles, /\.travel-plan-payment-summary dd \{ text-align: end;/);
  assert.match(builder, /<PreviewModal open=\{previewOpen\}/);
  assert.match(builder, /aria-haspopup="dialog"/);
  assert.doesNotMatch(global, /\.portal-shell \.twe-action-button \.action-icon\s*\{[^}]*display:\s*none/);
  assert.match(global, /\.twe-action-button\.is-loading \.action-icon \{ display: inline-flex;/);
});

test("staff preview actions use the shared accessible modal instead of inline panels", () => {
  const previewModal = portal("components/PreviewModal.jsx");
  assert.match(previewModal, /<ERPModal/);
  assert.match(previewModal, /closeOnBackdrop/);
  for (const component of ["WebsiteContent", "EmailTemplates", "IntakeFormEditor", "MediaLibrary", "RichTextField", "TravelPlanBuilder"]) {
    assert.match(portal(`components/${component}.jsx`), /<PreviewModal/);
  }
  assert.doesNotMatch(portal("components/WebsiteContent.jsx"), /cms-editor-view-switch/);
});

test("delivery and booking attachment choice controls use Faako and preserve delivery restrictions", () => {
  const delivery = portal("components/PackDeliveryPanel.jsx"), builder = portal("components/TravelPlanBuilder.jsx"), attachments = portal("components/BookingAttachments.jsx");
  assert.match(delivery, /<Checkbox key=\{item.email\}/);
  assert.match(delivery, /data\.deliveryEnabled&&data\.fullyPaid/);
  assert.match(delivery, /!assigned/);
  assert.match(delivery, /onPrimaryActionChange/);
  assert.match(builder, />Send Travel Pack<\/Button>/);
  assert.doesNotMatch(delivery, />Send travel pack<\/Button>/);
  assert.match(delivery, /loading=\{pending\("resend",share.id\)\}/);
  assert.match(attachments, /<FileUpload key=\{revision\}/);
  assert.match(attachments, /<Checkbox label="Contains no passports/);
  assert.doesNotMatch(delivery + attachments, /type="checkbox"/);
  assert.match(attachments, /progress === 100 \? <p className="twe-processing-status" role="status">/);
  assert.doesNotMatch(attachments, /loading=\{busy\}/);
  assert.match(attachments, /canWrite&&data\?\.uploadEnabled/);
});
