import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("portal risky actions use accessible dialogs instead of browser confirms", () => {
  const files = ["App.jsx", "components/WebsiteContent.jsx", "components/MediaLibrary.jsx", "components/EmailTemplates.jsx", "components/StaffAccess.jsx", "components/AccountSettings.jsx"];
  const combined = files.map(source).join("\n");
  assert.doesNotMatch(combined, /window\.confirm/);
  assert.match(combined, /ERPConfirmDialog/);
  assert.match(source("components/WebsiteContent.jsx"), /ERPModal[\s\S]*Publication progress/);
});

test("TWE actions expose stable loading and reduced-motion states", () => {
  const button = source("components/ActionButton.jsx");
  const styles = source("styles/global.css");
  assert.match(button, /aria-busy/);
  assert.match(button, /loadingLabel/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /twe-action-spinner/);
  assert.match(styles, /\.action-icon\s*\{[\s\S]*?align-items: center;[\s\S]*?justify-content: center;[\s\S]*?line-height: 0;/);
});

test("logo editing uses the same compact modal action sizing as the CMS", () => {
  const media = source("components/MediaLibrary.jsx");
  const mediaStyles = source("styles/media-library.css");
  const brandStyles = source("styles/brand-appearance.css");
  assert.match(media, /className="twe-brand-edit-rotate"/);
  assert.match(mediaStyles, /\.twe-media-picker-modal \.twe-action-button\s*\{[\s\S]*?min-height:44px;[\s\S]*?border-radius:7px;/);
  assert.match(brandStyles, /\.twe-brand-edit-rotate\s*\{[^}]*height:44px;/);
});

test("media uploads report measurable transfer progress before indeterminate processing", () => {
  const media = source("components/MediaLibrary.jsx");
  const transport = source("lib/upload.js");
  assert.match(transport, /request\.upload\.addEventListener\("progress"/);
  assert.match(transport, /lengthComputable/);
  assert.match(transport, /withCredentials = true/);
  assert.match(media, /<progress aria-label="Image transfer progress" max="100" value=\{uploadProgress \?\? undefined\}/);
  assert.match(transport, /Math\.min\(99, Math\.floor/);
  assert.match(transport, /request\.upload\.addEventListener\("load", \(\) => onProgress\?\.\(100\)\)/);
  assert.match(media, /<Button type="submit" disabled=\{Boolean\(uploadStage\)\}>/);
  assert.doesNotMatch(media, /loading=\{Boolean\(uploadStage\)\}/);
  assert.match(media, /Processing and storing image/);
  assert.doesNotMatch(media, /setState\(\{ loading: true[^}]*\}\);\s*try \{\s*const path = replacement/);
  assert.match(media, /setDriveStage\("browsing"\)/);
  assert.match(media, /setDriveStage\("importing"\)/);
  assert.match(media, /The library remains available/);
  assert.match(media, /setPreviewBusy\(item\.id\)/);
  assert.match(media, /setArchiveBusy\(true\)/);
  assert.match(media, /session\.user\.role === "platform_admin"/);
  assert.match(media, /technical\?\.provider === "google_drive"/);
  assert.match(media, /<summary>Technical details<\/summary>/);
  assert.match(media, /\/api\/agent\/media\/logo\/upload/);
  assert.match(media, /Choose the logo version/);
  assert.match(media, /Use original/);
  assert.match(media, /Use transparent/);
});

test("routine portal mutations use the shared toast system", () => {
  for (const file of ["components/WebsiteContent.jsx", "components/Enquiries.jsx", "components/MediaLibrary.jsx", "components/EmailTemplates.jsx"]) {
    assert.match(source(file), /useToast/);
    assert.match(source(file), /pushToast/);
  }
});

test("POST and PATCH portal writes share the session and pending-write guard", () => {
  const app = source("App.jsx");
  assert.match(app, /post: \(\.\.\.args\) => mutate\("post", \.\.\.args\)/);
  assert.match(app, /patch: \(\.\.\.args\) => mutate\("patch", \.\.\.args\)/);
});

test("only the selected enquiry action animates; mutation does not show a page skeleton", () => {
  const enquiry = source("components/Enquiries.jsx");
  assert.match(enquiry, /setSaving\(nextStatus\)/);
  assert.match(enquiry, /loading=\{saving === value\}/);
  assert.match(enquiry, /loading=\{saving === "manual"\}/);
  assert.doesNotMatch(enquiry, /saving && <AnimatedLoadingState/);
});
test("publication and Drive operations have one primary progress indicator", () => {
  const content = source("components/WebsiteContent.jsx");
  const media = source("components/MediaLibrary.jsx");
  assert.match(content, /setPublicationBusy\(action\)/);
  assert.match(content, /setPublicationBusy\("check"\)/);
  assert.match(content, /publicationBusy \? \(\{ check: "Checking saved changes/);
  assert.doesNotMatch(content, /loading=\{publicationBusy\}/);
  assert.match(media, /aria-label="Drive import progress"/);
  assert.doesNotMatch(media, /loading=\{driveStage === "(?:browsing|importing)"\}/);
});

test("template and profile operations have action-specific feedback", () => {
  const email = source("components/EmailTemplates.jsx");
  const account = source("components/AccountSettings.jsx");
  assert.match(email, /setOperation\(kind\)/);
  assert.match(email, /preview: "Building preview…"/);
  assert.match(email, /loading=\{historyLoading\}/);
  assert.match(account, /api\.upload\("\/api\/auth\/profile\/photo"/);
  assert.match(account, /onProgress:setPhotoProgress/);
  assert.match(account, /loading=\{state\.operation === "profile"\}/);
  assert.match(account, /aria-label="Photograph transfer progress"/);
  assert.doesNotMatch(account, /loading=\{state\.busy\}/);
});

test("package selection uses shared accessible choice controls", () => {
  const editor = source("components/PackageEditor.jsx");
  const css = source("styles/global.css");
  assert.match(editor, /className="twe-package-occasions"/);
  assert.match(editor, /<Checkbox key=\{occasion.value\} label=\{occasion.label\}/);
  assert.match(editor, /<Checkbox label="Group-friendly"/);
  assert.doesNotMatch(editor, /type="checkbox"/);
  const nativeEditorInput = css.match(/\.content-editor input[^,\n]+/)[0];
  for (const excluded of [".ui-field__input", ".ui-date-field__native", '[type="checkbox"]', '[type="radio"]']) {
    assert.ok(nativeEditorInput.includes(":not(" + excluded + ")"), "Legacy input rules exclude " + excluded);
  }
  const theme = source("lib/admin-theme.js");
  const shared = readFileSync(new URL("../../../packages/ui/src/form-controls.css", import.meta.url), "utf8");
  assert.match(theme, /root\.style\.colorScheme = root\.getAttribute\("data-admin-theme"\) === "dark" \? "dark" : "light"/);
  assert.match(shared, /\.ui-choice--checkbox[^{}]*\{[^}]*background:var\(--sys-accent\)/);
  assert.match(shared, /\.ui-choice__indicator\s*\{[^}]*color:var\(--sys-accent-contrast\)/);
});
test("form editors report the current operation instead of a saved state", () => {
  const form = source("components/IntakeFormEditor.jsx");
  assert.match(form, /setOperation\("history"\)/);
  assert.match(form, /setOperation\(action\)/);
  assert.match(form, /activate: "Activating form…"/);
  assert.doesNotMatch(form, /setBusy\(/);
});

test("image geometry is visible only in Superadmin views", () => {
  const placement = source("components/ImagePlacements.jsx");
  const media = source("components/MediaLibrary.jsx");
  assert.match(placement, /canEditGeometry && <p>Recommended width/);
  assert.match(placement, /canEditGeometry && chosen\[value\.imageId\]/);
  assert.match(placement, /canEditGeometry && chosen\[value\.mobileImageId\]/);
  assert.match(media, /const canViewDimensions = session\.user\.role === "platform_admin"/);
  assert.match(media, /canViewDimensions && item\.width && item\.height/);
  assert.match(placement, /Choose a higher-resolution image/);
  assert.doesNotMatch(media, /message="Loading images…"/);
});

test("portalled CMS dialogs retain responsive TWE styles and prevent dismissing pending enquiry saves", () => {
  assert.match(source("components/Enquiries.jsx"), /closeDisabled=\{Boolean\(saving\)\}/);
  const css = source("styles/global.css");
  assert.match(css, /body \.ui-erp-modal \{ min-width: 0; max-height: calc\(100dvh/);
  assert.match(css, /ui-erp-dialog__header h2 \{ font-family: var\(--twe-font-display\)/);
  assert.match(css, /ui-erp-dialog__footer \.ui-erp-action \{ flex: 1 1 auto; white-space: normal/);
});

test("compact lists retain important fields and full-width actions", () => {
  const css = source("styles/global.css");
  assert.match(css, /grid-row: 1 \/ 3;\s*display: grid;\s*justify-items: end/);
  assert.match(css, /text-overflow: ellipsis/);
  assert.match(source("styles/activity.css"), /\.staff-row-email \{ display:none; \}/);
  assert.match(source("styles/media-library.css"), /bottom: calc\(88px \+ env\(safe-area-inset-bottom/);
  assert.match(source("components/Enquiries.jsx"), /className="enquiry-row-action" type="button"/);
  assert.match(source("components/StaffAccess.jsx"), /className="staff-row-email"/);
});

test("account and activity actions use explicit shared icons and portal layers inherit brand fonts", () => {
  const icons = source("components/NavigationIcon.jsx");
  assert.match(icons, /settings: "People"/);
  assert.match(icons, /activity: "DocumentText"/);
  assert.match(source("components/PortalNavigation.jsx"), /<NavigationIcon name=\{id\}/);
  assert.match(source("styles/typography.css"), /body :is\(\.portal-shell,\.ui-erp-modal,\.ui-erp-drawer\)/);
});

test("portal builds guard static entry and individual asset sizes without counting lazy chunks as initial dependencies", () => {
  const config = readFileSync(new URL("../vite.config.js", import.meta.url), "utf8");
  assert.match(config, /entry\.imports\.forEach\(visit\)/);
  assert.doesNotMatch(config, /entry\.dynamicImports\.forEach\(visit\)/);
  assert.match(config, /initialJs > 180000 \|\| largestJs > 160000 \|\| largestCss > 40000/);
  assert.match(config, /plugins: \[react\(\), portalPerformanceBudget\(\)\]/);
});

test("routine CMS action outcomes use shared toasts without duplicate inline result sentences", () => {
  for (const file of ["MediaLibrary", "AccountSettings", "StaffAccess", "Invitations", "IntakeFormEditor", "EmailTemplates", "WebsiteContent", "Enquiries"]) {
    assert.match(source("components/" + file + ".jsx"), /useToast/);
    assert.match(source("components/" + file + ".jsx"), /pushToast/);
  }
  for (const file of ["MediaLibrary", "EmailTemplates", "IntakeFormEditor"]) {
    assert.doesNotMatch(source("components/" + file + ".jsx"), /<p role="status">\{(?:state\.message|notice)\}<\/p>/);
  }
  assert.doesNotMatch(source("components/AccountSettings.jsx"), /title="Profile updated" message=/);
  assert.match(source("components/MediaLibrary.jsx"), /title: failed\.length \? "Some images could not be imported" : "Drive import complete"/);
  assert.match(source("components/EmailTemplates.jsx"), /title: "Test email accepted by provider"/);
  assert.match(source("components/Enquiries.jsx"), /title: "Enquiry not recorded"/);
  assert.match(source("components/Invitations.jsx"), /Single-use invitation code/);
});


test("TWE shared controls preserve consent, media file names and measured upload progress", () => {
  const web = file => readFileSync(new URL("../../travel-with-ease-web/src/components/" + file, import.meta.url), "utf8");
  assert.match(web("EnquiryForm.jsx"), /<Checkbox className="enquiry-consent" name="consent" checked=\{form.consent\} onChange=\{update\} required/);
  assert.match(web("EnquiryWizard.jsx"), /<Checkbox className="enquiry-consent" checked=\{consent\}[\s\S]*?required label=\{route === "group"/);
  const cookie = web("CookieNotice.astro");
  assert.match(cookie, /@faako\/ui\/form-controls.css/);
  assert.match(cookie, /type="checkbox" data-cookie-analytics-choice disabled=\{!privacyAvailable\}/);
  assert.match(cookie, /save\(choiceInput.checked && !choiceInput.disabled\)/);
  assert.doesNotMatch(cookie, /client:(?:load|idle|visible|only)/);
  assert.match(source("components/MediaLibrary.jsx"), /<FileUpload label="Image" name="image"[^>]*required/);
  assert.match(source("components/AccountSettings.jsx"), /<FileUpload className="profile-photo-picker"/);
  assert.match(source("components/Activation.jsx"), /<FileUpload id="account-migration-file"/);
  assert.doesNotMatch(source("styles/global.css"), /\.twe-native-choice|\.file-picker/);
});
