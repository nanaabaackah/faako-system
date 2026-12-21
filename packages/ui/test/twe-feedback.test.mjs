import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source = readFileSync(new URL("../src/components/Feedback.tsx",import.meta.url),"utf8");
test("TWE presentation is opt-in and exposes operation updates",()=>{
  assert.match(source,/presentation = "default"/);
  assert.match(source,/presentation === "twe"/);
  assert.match(source,/updateToast: \(id: string, item: Partial<FeedbackItem>\)/);
  assert.match(source,/current\.map\(toast => toast\.id === id/);
  assert.match(source,/const \[mounted, setMounted\] = useState\(false\)/);
  assert.match(source,/\{mounted\s*\? createPortal/);
});
test("TWE toast timers pause for hover/focus and persist loading/errors",()=>{
  assert.match(source,/hovered \|\| focused \|\| toast\.tone === "loading" \|\| toast\.tone === "error"/);
  assert.match(source,/remaining\.current - \(Date\.now\(\) - started\)/);
  assert.match(source,/window\.clearTimeout\(timer\)/);
  assert.match(source,/onBlurCapture/);
});

test("TWE popup expands above the capsule and respects safe areas and reduced motion", () => {
  const css = readFileSync(new URL("../src/twe-feedback.css", import.meta.url), "utf8");
  assert.match(css, /top: auto; left: auto/);
  assert.match(css, /bottom: calc\(16px \+ env\(safe-area-inset-bottom/);
  assert.match(css, /body:has\(\.floating-actions\)/);
  assert.match(css, /body:has\(\.twe-bottom-nav\)/);
  assert.match(css, /grid-template-rows: 0fr/);
  assert.match(css, /grid-template-rows: 1fr/);
  assert.match(css, /transform-origin: bottom right/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(source, /data-expanded=\{expanded && !closing/);
  assert.match(source, /data-closing=\{closing\}/);
});


test("reduced-motion dismissal removes the toast directly without an animation timer", () => {
  assert.match(source, /const dismiss = useCallback\(\(\) => \{\s*\/\/[^\n]+\n\s*if \(window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches\) \{\s*onDismiss\(toast\.id, toast\);\s*return;/);
});


test("the dismiss icon cannot intercept native button pointer events", () => {
  const css = readFileSync(new URL("../src/twe-feedback.css", import.meta.url), "utf8");
  assert.match(css, /\.ui-toast-viewport--twe \.ui-toast__dismiss svg,\s*\.ui-toast-viewport--twe \.ui-toast__dismiss svg \* \{ pointer-events: none; \}/);
});

test("a late timer removes only the toast it was started for, not its replacement", () => {
  assert.match(source, /window\.setTimeout\(\(\) => onDismiss\(toast\.id, toast\), reduced \? 0 : 360\)/);
  assert.match(source, /record \? toast !== record : toast\.id !== id/);
  assert.match(source, /setClosing\(false\);/);
});
