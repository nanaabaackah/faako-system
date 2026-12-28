import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { sectionsForPage } from "../src/lib/pagePresentation.js";
import { contentForPage } from "../../travel-with-ease-api/src/content/schema.js";

const source = file => readFile(new URL(file, import.meta.url), "utf8");

test("About lists Accreditations after Our story, with its editable heading", () => {
  const sections = sectionsForPage("about");
  assert.deepEqual(sections.map(section => section.id), ["introduction", "story", "accreditations"]);
  assert.deepEqual(sections[2].fieldKeys, ["accreditationsHeading"]);
});

test("the editor adds a name, a library logo and an optional secure link, within the API limit", async () => {
  const editor = await source("../src/components/AccreditationsEditor.jsx");
  const MAX_ACCREDITATIONS = Number(editor.match(/export const MAX_ACCREDITATIONS = (\d+);/)[1]);
  assert.match(editor, /<TextField label="Name" value=\{item\.name\} maxLength=\{120\} required/);
  assert.match(editor, /<MediaLibrary key=\{picker\} api=\{api\} session=\{session\} assetKind="brand" logoMode/);
  assert.match(editor, /label="Link \(optional\)" type="url"[^>]*pattern="https:\/\/\.\+"/);
  assert.match(editor, /Move up[\s\S]*Move down[\s\S]*Remove accreditation/);
  assert.doesNotMatch(editor, /TextareaField|description/i, "No text line");
  assert.doesNotMatch(editor, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u, "No emojis");
  const id = index => `61000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
  const base = { heading: "About", body: "", seoTitle: "About", seoDescription: "About us" };
  const items = Array.from({ length: MAX_ACCREDITATIONS }, (_, index) => ({ id: id(index), name: "Body " + index, logoId: id(100 + index), url: "" }));
  assert.equal(contentForPage("about", { ...base, accreditations: items }).accreditations.length, MAX_ACCREDITATIONS);
  assert.throws(() => contentForPage("about", { ...base, accreditations: [...items, { ...items[0], id: id(99) }] }));
  const sections = await source("../src/components/PageSectionEditors.jsx");
  assert.match(sections, /page === "about" && section\.collection === "accreditations" && <AccreditationsEditor /);
});
