import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../src/components/ERPModal.tsx", import.meta.url),
  "utf8",
);

test("destructive confirmation requires explicit button activation", () => {
  assert.doesNotMatch(source, /event\.key\s*!==?\s*["']Enter["']/);
  assert.match(source, /role="alertdialog"/);
  assert.match(source, /data-dialog-initial-focus/);
  assert.match(source, /<ConfirmAction onClick=\{onConfirm\}/);
});

test("dialog foundation contains focus, locks scroll, and restores focus", () => {
  assert.match(source, /event\.key\s*!==?\s*["']Tab["']/);
  assert.match(source, /document\.body\.style\.overflow = "hidden"/);
  assert.match(source, /explicitReturnTarget\?\.isConnected \? explicitReturnTarget : previouslyFocused/);
  assert.match(source, /returnTarget\?\.isConnected/);
  assert.match(source, /returnFocusRef\?: \{ current: HTMLElement \| null \}/);
});

test("dialogs render in the document layer", () => {
  assert.match(source, /import \{ createPortal \} from "react-dom"/);
  assert.match(source, /createPortal\(content, document\.body\)/);
  assert.match(source, /return renderDialogLayer\([\s\S]*ui-erp-dialog-backdrop/);
});

test("pending confirmations cannot dismiss through the close button, Escape or backdrop", () => {
  assert.match(source, /closeDisabled=\{loading \|\| props\.closeDisabled\}/);
  assert.match(source, /closeOnEscape && !closeDisabled/);
  assert.match(source, /closeDisabled \|\| !closeOnBackdrop/);
  assert.match(source, /disabled=\{closeDisabled\} onClick=\{onClose\}/);
  assert.match(source, /getClientRects\(\)\.length > 0/);
  assert.doesNotMatch(source, /\bautoFocus\b/);
});

test("a dialog underneath leaves Escape and Tab to the dialog stacked on top", () => {
  assert.match(source, /const focusIsInAnotherDialog = /);
  assert.match(source, /if \(focusIsInAnotherDialog\(dialogRef\?\.current\)\) return;/);
  assert.match(source, /if \(focusIsInAnotherDialog\(dialog\)\) return;/);
});

test("dialog parts add no landmarks and use roles their elements allow", () => {
  assert.doesNotMatch(source, /<(aside|header|footer)\b/);
  assert.match(source, /<div className="ui-erp-dialog__header">/);
  assert.match(source, /<div className="ui-erp-dialog__footer">/);
});
