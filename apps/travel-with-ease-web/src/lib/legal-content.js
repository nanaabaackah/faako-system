import { inlineRuns, richTextBlocks } from "../../../travel-with-ease-api/src/content/rich-text.js";
import { moneySegments } from "./currency-display.js";

export const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

// Only reviewed policy URLs and public contact addresses become links.
function links(value) {
  return escapeHtml(value).replace(/https:\/\/developers\.google\.com\/terms\/api-services-user-data-policy|https:\/\/dpc\.gov\.gh|(?:info|notifications)@travelwitheasegh\.com/g, match =>
    '<a href="' + (match.includes("@") ? "mailto:" : "") + match + '">' + match + "</a>");
}
function money(value) {
  return moneySegments(value).map(segment => {
    if (!segment.minor) return links(segment.text);
    const label = escapeHtml(segment.displayText);
    return '<span class="twe-money" data-twe-money="' + segment.minor + '" data-ghs-label="' + label +
      '"><span data-money-value>' + label + '</span><small data-money-original hidden> (' + label + ')</small></span>';
  }).join("");
}
function inline(value) {
  return inlineRuns(value).map(run => {
    const text = money(run.text);
    return run.type === "bold" ? "<strong>" + text + "</strong>" :
      run.type === "italic" ? "<em>" + text + "</em>" : text;
  }).join("");
}
export function legalText(value, extraClass = "") {
  const blocks = richTextBlocks(value);
  const cls = 'class="twe-rich-text' + (extraClass ? " " + escapeHtml(extraClass) : "") + '"';
  if (blocks.length === 1 && blocks[0].type === "paragraph")
    return "<p " + cls + ">" + inline(blocks[0].text) + "</p>";
  return "<div " + cls + ">" + blocks.map(block => {
    if (block.type === "paragraph") return "<p>" + inline(block.text) + "</p>";
    const tag = block.type === "ordered" ? "ol" : "ul";
    const start = block.type === "ordered" ? ' start="' + block.start + '"' : "";
    return "<" + tag + start + ">" + block.items.map(item => "<li>" + inline(item) + "</li>").join("") + "</" + tag + ">";
  }).join("") + "</div>";
}
export function legalSections(content, terms = false) {
  const entries = content.entries || [];
  const section = (entry, index) => entry.section || (index < 4 ? "A" : "B");
  return entries.map((entry, index) => {
    const group = section(entry, index);
    const starts = terms && (index === 0 || group !== section(entries[index - 1], index - 1));
    const label = starts ? '<p class="published-content__terms-section">Section ' + escapeHtml(group) + "</p>" : "";
    const id = starts ? ' id="' + (group === "A" ? "planning-terms" : "package-terms") + '"' : "";
    return "<section>" + label + "<h2" + id + ">" + money(entry.heading) + "</h2>" + legalText(entry.text) +
      (entry.attribution ? "<p>" + escapeHtml(entry.attribution) + "</p>" : "") + "</section>";
  }).join("\n");
}
