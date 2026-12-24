import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (file) => readFileSync(new URL(file, import.meta.url), "utf8");

test("activation presents a clear invitation action without revealing identity implementation", () => {
  const activation = source("../src/components/Activation.jsx");
  assert.match(activation, /Activate your account/);
  assert.match(activation, /Signed in as/);
  assert.match(activation, /invitation\.expiresAt/);
  assert.match(activation, /invitation\.role/);
  assert.match(activation, /Check account status/);
  assert.match(activation, /Try another account/);
  assert.doesNotMatch(activation, /status\.subject/);
  assert.match(activation, /\(error \|\| status\.status === "disabled"\)/);
  assert.doesNotMatch(activation, /Your identity has passed Cloudflare|Your role is determined by the invitation|Activate your approved account/);
});

test("global portal avoids duplicate success toasts, sign-out buttons and routine connection checks", () => {
  const app = source("../src/App.jsx");
  const account = source("../src/components/AccountSettings.jsx");
  const navigation = source("../src/components/PortalNavigation.jsx");
  assert.doesNotMatch(app, /The server confirmed the action|pushToast|updateToast/);
  assert.match(app, /!dirty && state\.error/);
  assert.doesNotMatch(app, /Sign out all devices/);
  assert.match(account, /Sign out all devices/);
  assert.match(navigation, /aria-label="Sign out"/);
  assert.match(app, /AppBottomBar businessName="Travel With Ease" variant="footer"/);
});

test("account and staff views present verified email without exposing identity-provider claims", () => {
  const account = source("../src/components/AccountSettings.jsx");
  const staff = source("../src/components/StaffAccess.jsx");
  assert.match(account, /Verified email/);
  assert.match(staff, /Verified email/);
  assert.match(staff, /user\.email/);
  assert.doesNotMatch(account + staff, /user\.(?:subject|issuer|audience)|session\.user\.(?:subject|issuer|audience)/);
});

test("account appearance reuses the Faako persisted system, light and dark preference contract", () => {
  const app = source("../src/App.jsx");
  const account = source("../src/components/AccountSettings.jsx");
  const theme = source("../src/lib/admin-theme.js");
  const styles = source("../src/styles/global.css");
  const activityStyles = source("../src/styles/activity.css");
  const dashboardStyles = source("../src/styles/dashboard-navigation.css");
  const mediaStyles = source("../src/styles/media-library.css");
  const templateStyles = source("../src/styles/email-templates.css");
  assert.match(app, /ADMIN_PREFERENCES_CHANGE_EVENT/);
  assert.match(account, /ADMIN_THEME_OPTIONS/);
  assert.match(account, /writeAdminPreferences\(user\.reference/);
  assert.match(theme, /prefers-color-scheme: dark/);
  assert.match(theme, /--sys-surface/);
  assert.match(styles, /data-admin-theme="dark"/);
  assert.match(styles, /--twe-workspace-surface: #0d1628/);
  assert.match(styles, /\.ui-kpi-card/);
  assert.match(styles, /\.twe-bottom-nav/);
  assert.match(styles, /\.twe-admin-disclosure > summary/);
  assert.match(templateStyles, /\.twe-template-card\[aria-current\][\s\S]*?var\(--sys-accent-soft\)/);
  assert.match(mediaStyles, /\.twe-drive-file\[aria-pressed="true"\][\s\S]*?var\(--sys-accent-soft\)/);
  assert.match(activityStyles, /\.activity-mobile article[\s\S]*?var\(--sys-surface\)/);
  assert.match(dashboardStyles, /\.enquiry-row-action\[aria-current="true"\][\s\S]*?var\(--sys-accent-soft\)/);
  assert.doesNotMatch(dashboardStyles, /enquiry-row-action\[aria-current="true"\][^{]*\{[^}]*inset\s+3px/);
});

test("authorised staff can record an idempotent external enquiry without sending customer email", () => {
  const enquiries = source("../src/components/Enquiries.jsx");
  assert.match(enquiries, /Record customer enquiry/);
  assert.match(enquiries, /WhatsApp/);
  assert.match(enquiries, /idempotencyKey: crypto\.randomUUID\(\)/);
  assert.match(enquiries, /No customer email was sent/);
  assert.match(enquiries, /permissions\?\.includes\("enquiries\.write"\)/);
});

test("media and CMS copy do not expose developer or infrastructure setup details", () => {
  const media = source("../src/components/MediaLibrary.jsx");
  const mediaStyles = source("../src/styles/media-library.css");
  const contentEditor = source("../src/components/WebsiteContent.jsx");
  assert.doesNotMatch(media, /Baaba|R2 setup before uploads|notification worker/);
  assert.match(media, /Media uploads are unavailable/);
  assert.match(media, /\/api\/agent\/media\/drive\/\$\{id\}\/preview/);
  assert.match(media, /twe-drive-image/);
  assert.match(media, /\/api\/agent\/media\/drive\/import/);
  assert.match(media, /driveProgress\.completed/);
  assert.match(media, /current\.length < 10/);
  assert.match(media, /driveFailures\[id\]/);
  assert.match(mediaStyles, /\.twe-drive-selection-bar \{ position:sticky/);
  assert.match(mediaStyles, /\.twe-drive-file \.twe-drive-image[\s\S]*?aspect-ratio:4\/3/);
  assert.match(mediaStyles, /\.twe-drive-files \{ grid-template-columns:repeat\(2,minmax\(0,1fr\)\); \}/);
  assert.doesNotMatch(contentEditor, /November 16 two-path process|Re-select managed R2 images|free-checklist offers/);
  assert.match(contentEditor, /The site changes only after deployment is verified/);
  assert.doesNotMatch(contentEditor, /Your update is live only after deployment succeeds/);
});

test("Help menu presents a compact tutorial hub without an always-visible toolbar", () => {
  const tutorials = source("../src/components/TutorialWorkspace.jsx");
  const menuStart = tutorials.indexOf('<details className="tutorial-menu">');
  const menuEnd = tutorials.indexOf("</details>", menuStart);
  assert.ok(menuStart >= 0 && menuEnd > menuStart);
  const contents = tutorials.slice(menuStart, menuEnd);
  for (const label of [
    "Tutorial mode", "Available tutorials", "Resume tutorial",
    "Restart tutorial", "Mark tutorial completed",
  ]) assert.ok(contents.includes(label), `Missing ${label} from Help disclosure`);
  assert.match(contents, /Help &amp; tutorials/);
  assert.match(contents, /tutorial-card/);
  assert.doesNotMatch(tutorials, /Introduction completed\. Tutorials remain available/);
});

test("website removes technical configuration prose while keeping consent and pricing requirements", () => {
  const form = source("../../travel-with-ease-web/src/components/EnquiryForm.jsx");
  const wizard = source("../../travel-with-ease-web/src/components/EnquiryWizard.jsx");
  const cookie = source("../../travel-with-ease-web/src/components/CookieNotice.astro");
  const service = source("../../travel-with-ease-web/src/pages/services/[slug].astro");
  const packageDetail = source("../../travel-with-ease-web/src/components/PackageDetail.astro");
  assert.doesNotMatch(form + wizard, /security check needs configuration/);
  assert.match(form, /enquiry-consent/);
  assert.match(wizard, /enquiry-consent/);
  assert.match(cookie, /data-cookie-essential/);
  assert.match(cookie, /data-cookie-analytics/);
  assert.match(cookie, /Cookie settings in the footer/);
  assert.doesNotMatch(cookie, /Your privacy, your choice/);
  assert.doesNotMatch(service, /Let’s start with your plans|Your approximate budget and the support you need/);
  assert.match(packageDetail, /packageStartingPrice\(item\)/);
  assert.match(packageDetail, /booking/i);
});

test("new CMS editors retain Faako controls, concise labels and approved iconography", () => {
  const intake = source("../src/components/IntakeFormEditor.jsx");
  const detailed = source("../src/components/DetailedQuestionFields.jsx");
  const email = source("../src/components/EmailTemplates.jsx");
  const nav = source("../src/components/NavigationIcon.jsx");
  const fields = source("../../../packages/ui/src/components/Fields.tsx");
  const styles = source("../src/styles/global.css");
  for (const component of [intake,detailed,email,nav]) {
    assert.doesNotMatch(component, /(?:[\u{1F300}-\u{1FAFF}]|\uFE0F)/u);
    assert.doesNotMatch(component, /<select\b|<textarea\b/);
  }
  assert.match(intake, /content-editor twe-form-editor/);
  assert.doesNotMatch(intake, /<legend>\{field\.id\}/);
  assert.doesNotMatch(email, /\{definition\.description\}/);
  assert.doesNotMatch(email, /Browse templates|twe-template-catalogue/);
  assert.match(email, /TextField,/);
  assert.match(email, /import BuilderDisclosure/);
  assert.match(nav, /name="ArrowRight4"/);
  assert.match(fields, /ui-dropdown-field__caret" aria-hidden="true"><IconsaxIcon/);
  assert.match(fields, /ui-dropdown-field__option-mark" aria-hidden="true"><IconsaxIcon/);
  assert.match(styles, /-webkit-text-size-adjust: 100%/);
  assert.match(styles, /\.twe-form-editor/);
});
