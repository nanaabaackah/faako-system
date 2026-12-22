import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const portal = path => readFileSync(new URL("../src/" + path, import.meta.url), "utf8");

const tokenMap = (source, name) => {
  const block = source.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\n\\};`))[1];
  return Object.fromEntries([...block.matchAll(/"(--sys-[a-z-]+)":\s*"([^"]+)"/g)].map(([, key, value]) => [key, value]));
};

test("CMS light and dark themes define the same tokens, including status colours", () => {
  const source = portal("lib/admin-theme.js");
  const light = tokenMap(source, "light"), dark = tokenMap(source, "dark");
  assert.deepEqual(Object.keys(dark).sort(), Object.keys(light).sort());
  for (const tone of ["success", "warning", "danger", "info"]) {
    assert.ok(dark[`--sys-${tone}-soft`], `dark ${tone} surface`);
    assert.notEqual(dark[`--sys-${tone}-soft`], light[`--sys-${tone}-soft`]);
  }
  const appSystem = readFileSync(new URL("../appSystem.js", import.meta.url), "utf8");
  for (const [key, value] of Object.entries(light).filter(([key]) => /success|warning|danger|info/.test(key))) {
    assert.ok(appSystem.includes(`"${key}": "${value}"`), `${key} matches appSystem`);
  }
});

test("status chips and clickable cards use shared tokens", () => {
  const plans = portal("styles/travel-plans.css"), global = portal("styles/global.css");
  assert.doesNotMatch(plans, /travel-plan-list__meta > span[^{]*\{[^}]*#(?:e2f2e8|fbeccb|eef1f7)/);
  assert.match(global, /translateY\(var\(--sys-hover-lift\)\)/);
  assert.match(global, /var\(--sys-motion-base\) var\(--sys-ease-standard\)/);
});

test("button icons follow one convention: actions lead, forward and disclosure trail", async () => {
  const { actionIconFor, iconPlacement } = await import("../src/lib/actionIcon.js");
  const cases = { "Create group proposal": "plus", "Save draft": "save", "Preview": "preview", "Edit enquiry": "edit",
    "Archive enquiry": "archive", "Remove question": "remove", "Duplicate": "copy", "Move step up": "move-up",
    "Send Travel Pack": "send", "Back to proposals": "back", "Previous": "back", "Next page": "arrow",
    "Open editor": "arrow", "Templates": null, "Cancel": null, "Hide code": "hide", "Mark Contacted": "check" };
  for (const [label, icon] of Object.entries(cases)) assert.equal(actionIconFor(label), icon, label);
  assert.equal(actionIconFor(["Create ", "travel pack"]), "plus");
  for (const icon of ["plus", "save", "back", "remove", "send", "move-up"]) assert.equal(iconPlacement(icon), "start", icon);
  for (const icon of ["arrow", "down", "up"]) assert.equal(iconPlacement(icon), "end", icon);
  const components = readFileSync(new URL("../src/components/ActionButton.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(components, /icon = "arrow"/);
});

test("every navigation icon exists, destinations are distinct and unknown names render nothing", async () => {
  const { navigationIcons } = await import("../src/lib/navigationIcons.js");
  const registry = readFileSync(new URL("../../../packages/ui/src/components/IconsaxIcon.tsx", import.meta.url), "utf8");
  for (const [name, icon] of Object.entries(navigationIcons)) assert.ok(registry.includes(`"${icon}":"<`), `${name} -> ${icon}`);
  const destinations = ["overview", "enquiries", "forms", "questionnaire", "travel-plans", "plans", "packs", "content", "appearance", "media", "templates", "staff", "settings", "activity", "system"];
  const used = destinations.map(name => navigationIcons[name]);
  assert.equal(new Set(used).size, used.length, "each CMS destination has its own icon");
  const component = portal("components/NavigationIcon.jsx");
  assert.match(component, /return icon \? <IconsaxIcon name=\{icon\} \/> : null;/);
  for (const file of ["components/TravelPlanBuilder.jsx", "components/Enquiries.jsx", "components/MediaLibrary.jsx", "App.jsx"]) {
    assert.doesNotMatch(portal(file), /iconPosition=/, file);
  }
});

test("loading states use content-specific skeletons that never flash", () => {
  const files = ["App.jsx", "components/Enquiries.jsx", "components/TravelPlans.jsx", "components/MediaLibrary.jsx", "components/TravelPlanPreview.jsx", "components/TravelPlanBuilder.jsx", "components/WebsiteContent.jsx"];
  for (const file of files) {
    const source = portal(file);
    const loaders = source.match(/<AnimatedLoadingState\b[^>]*>/g) || [];
    for (const loader of loaders) assert.match(loader, /layout="(?:list|cards|form|document|detail)"/, `${file}: ${loader.slice(0, 80)}`);
  }
  const feedback = readFileSync(new URL("../../../packages/ui/src/components/Feedback.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../../packages/ui/src/ui.css", import.meta.url), "utf8");
  assert.match(feedback, /delayMs = 160/);
  assert.match(feedback, /<span className="sr-only">\{title\}<\/span>/);
  assert.match(css, /animation: ui-loading-reveal 1ms step-end var\(--ui-loading-delay, 160ms\) both/);
  assert.match(css, /@keyframes ui-loading-reveal \{\s*from \{ visibility: hidden; \}/);
});

test("manual save relies on the inline status, not a second success toast", () => {
  for (const file of ["components/TravelPlanBuilder.jsx", "components/WebsiteContent.jsx"]) {
    assert.doesNotMatch(portal(file), /title: "Draft saved"/, file);
  }
});

test("buttons share one shape in pages and modals, and builder actions stack on phones", () => {
  const css = portal("styles/global.css");
  assert.match(css, /body :is\(\.portal-shell,\.ui-erp-modal,\.ui-erp-drawer\) \.ui-button \{ border-radius: var\(--twe-radius-control\); \}/);
  assert.match(portal("styles/travel-plans.css"), /\.travel-plan-builder__actions \{ display: grid; grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 11rem\), 1fr\)\)/);
});

test("small controls keep a 44px hit area and staff emails have no coloured top border", () => {
  const ui = readFileSync(new URL("../../../packages/ui/src/ui.css", import.meta.url), "utf8");
  assert.match(ui, /\.ui-inline-notice__dismiss::before \{\s*content: "";\s*position: absolute;\s*inset: -8px -4px;/);
  assert.match(ui, /\.ui-app-bottom-bar__powered \{\s*padding-block: 11px;\s*margin-block: -11px;/);
  const email = readFileSync(new URL("../../travel-with-ease-api/src/notifications/enquiry-template.js", import.meta.url), "utf8");
  assert.doesNotMatch(email, /border-top:4px solid/);
});

test("stacked panels, bars and editors keep a gap instead of touching", () => {
  const css = portal("styles/global.css");
  assert.match(css, /\.twe-stack \{ display: grid; gap: var\(--twe-space-grid\); min-width: 0; \}/);
  assert.match(css, /\.workspace-panel > \.twe-history-disclosure:not\(:first-child\) \{ margin-top: var\(--twe-space-compact\); \}/);
  assert.match(portal("components/EmailTemplates.jsx"), /initialStatus=\{initialEmailStatus\}\/>:<div className="twe-stack">/);
  assert.match(portal("components/WebsiteContent.jsx"), /className="twe-cms-anchor twe-stack"/);
  assert.match(portal("styles/activation.css"), /\.staff-invitations \{\s*display: grid;\s*gap: var\(--twe-space-grid\);/);
  assert.match(portal("styles/rich-text.css"), /\.twe-rich-field \{ display: grid; gap: var\(--sys-space-2\);/);
});

test("the proposal editor asks for places once: stops set the destination headline", () => {
  const builder = portal("components/TravelPlanBuilder.jsx");
  assert.match(builder, /\{!body\.trip\.destinations\?\.length && <TextField label="Destination"/);
  assert.match(builder, /destination: destinationsHeadline\(value\)/);
});
