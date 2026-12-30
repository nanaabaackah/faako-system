// Generated A4 travel pack: real text, embedded fonts, clickable contents and
// links. It reads the same client projection as the page, so it can never show
// anything the traveller cannot already see. Loaded only when requested.
import { jsPDF } from "jspdf";
import { flightDirectionLabels, flightDuration, flightSeatFact, flightsByDeparture } from "./flights.ts";
import { travelDate, travelDestinations, travelLocalDateTime, travelMoney, travelNights, travelPriceLevel, travelUpdatedDate, travelWeekdayDate } from "./format.ts";
import type { TravelChecklistGroup, TravelDocumentData, TravelDocumentFile, TravelEntry, TravelFlight, TravelPhoto, TravelSection, TravelStay } from "./types";

export type PdfFontName = "poiret" | "quicksand" | "quicksandBold" | "inter" | "interBold" | "outfit" | "outfitBold" | "cormorant" | "lato" | "latoBold" | "note" | "signature" | "fallback";
export const pdfFontFiles: Record<PdfFontName, string> = {
  poiret: "poiret-one-400", quicksand: "quicksand-500", quicksandBold: "quicksand-700", inter: "inter-500", interBold: "inter-700",
  outfit: "outfit-500", outfitBold: "outfit-700", cormorant: "cormorant-garamond-600", lato: "lato-400", latoBold: "lato-700",
  note: "cedarville-cursive-400", signature: "meow-script-400", fallback: "noto-sans-500",
};
export type PdfImage = { data: string; width: number; height: number };
export type TravelPackPdfInput = {
  document: TravelDocumentData;
  preparedFor?: string | null;
  documents?: TravelDocumentFile[];
  updatedAt?: string | null;
  // CSS font families in use on the page, e.g. the staff-selected brand fonts.
  headingFont?: string;
  bodyFont?: string;
  logo?: PdfImage | null;
  loadFont: (file: string) => Promise<string>; // base64 TrueType
  loadImage: (photo: TravelPhoto, ratio: number, width: number) => Promise<PdfImage | null>; // JPEG data URL
};

type RGB = [number, number, number];
type Theme = { page: RGB | null; ink: RGB; muted: RGB; label: RGB; heading: RGB; rule: RGB; tint: RGB };
const navy: RGB = [1, 12, 51], gold: RGB = [216, 181, 106];
const light: Theme = { page: null, ink: navy, muted: [88, 97, 114], label: [118, 85, 28], heading: navy, rule: [221, 225, 232], tint: [245, 246, 248] };
const dark: Theme = { page: navy, ink: [255, 255, 255], muted: [215, 219, 230], label: gold, heading: gold, rule: [52, 61, 92], tint: [22, 32, 68] };
type Style = { font: PdfFontName; size: number; leading?: number; color?: RGB; weight?: number };

const PAGE = { width: 595.28, height: 841.89, margin: 48, bottom: 56 };
const WIDTH = PAGE.width - PAGE.margin * 2;
const LIMIT = PAGE.height - PAGE.bottom;
const basisLabels: Record<string, string> = { per_person: "Per person", per_group: "Per group", per_room: "Per room" };
const clean = (value: string) => value.normalize("NFC").replace(/\t/g, " ").replace(/\r\n?/g, "\n").replace(/[\u200b-\u200f\u2028-\u202e\ufe0f\u00ad]/g, "");

function fontSet(input: TravelPackPdfInput) {
  if ((input.document.cover.layout || "editorial") === "classic") return { heading: "cormorant", body: "lato", bold: "latoBold" } as const;
  const pick = (value = "", fallback: "poiret" | "quicksand") => /poiret/i.test(value) ? "poiret" : /quicksand/i.test(value) ? "quicksand" : /inter/i.test(value) ? "inter" : /outfit/i.test(value) ? "outfit" : fallback;
  const heading = pick(input.headingFont, "poiret"), body = pick(input.bodyFont, "quicksand");
  const bold = (name: ReturnType<typeof pick>): PdfFontName => name === "poiret" ? "quicksandBold" : (name + "Bold") as PdfFontName;
  return { heading: heading === "poiret" ? "poiret" : bold(heading), body: body === "poiret" ? "quicksand" : body, bold: bold(body) } as const;
}

class Sheet {
  y = PAGE.margin;
  theme: Theme = light;
  measuring = 0;
  darkPages = new Set<number>();
  doc: jsPDF;
  constructor(doc: jsPDF) { this.doc = doc; }
  get page() { return this.doc.getNumberOfPages(); }
  private paint() {
    if (!this.theme.page) return;
    this.darkPages.add(this.page);
    this.doc.setFillColor(...this.theme.page);
    this.doc.rect(0, 0, PAGE.width, PAGE.height, "F");
  }
  newPage() {
    if (!this.measuring) { this.doc.addPage(); this.paint(); }
    this.y = PAGE.margin;
  }
  // A dark layout fills whole pages, so switching starts a new one.
  use(theme: Theme) { if (theme !== this.theme) { this.theme = theme; this.newPage(); } }
  // Set while writing into finished pages, which must never add another.
  fixed = false;
  room(height: number) { if (!this.measuring && !this.fixed && this.y + height > LIMIT && this.y > PAGE.margin) this.newPage(); }
  gap(height: number) { this.y += height; }
  height(draw: () => void) {
    const start = this.y;
    this.measuring += 1;
    try { this.y = 0; draw(); return this.y; } finally { this.measuring -= 1; this.y = start; }
  }
  // Keep a block on one page whenever it can fit on one.
  keep(draw: () => void) {
    if (!this.measuring) { const height = this.height(draw); if (height <= LIMIT - PAGE.margin) this.room(height); }
    draw();
  }
  private has(font: PdfFontName, char: string) {
    this.doc.setFont(font, "normal");
    const metadata = (this.doc as unknown as { internal: { getFont: () => { metadata: { characterToGlyph?: (code: number) => number } } } }).internal.getFont().metadata;
    return char.length === 1 && Boolean(metadata.characterToGlyph?.(char.charCodeAt(0)));
  }
  private glyphs = new Map<string, PdfFontName | null>();
  private fontFor(font: PdfFontName, char: string) {
    const key = font + char;
    if (!this.glyphs.has(key)) this.glyphs.set(key, this.has(font, char) ? font : this.has("fallback", char) ? "fallback" : null);
    return this.glyphs.get(key) ?? null;
  }
  private runs(text: string, font: PdfFontName) {
    const runs: { font: PdfFontName; text: string }[] = [];
    for (const raw of text) {
      let char = raw, target = this.fontFor(font, char);
      // Letters outside the embedded fonts show a mark; pictographs are dropped.
      if (!target) { if (!/\p{L}|\p{N}/u.test(raw)) continue; char = "?"; target = font; }
      const last = runs.at(-1);
      if (last?.font === target) last.text += char; else runs.push({ font: target, text: char });
    }
    return runs;
  }
  width(text: string, style: Style) {
    return this.runs(text, style.font).reduce((total, run) => { this.doc.setFont(run.font, "normal"); return total + this.doc.getStringUnitWidth(run.text) * style.size; }, 0);
  }
  lines(value: string, style: Style, width: number) {
    const lines: string[] = [];
    for (const paragraph of clean(value).split("\n")) {
      let line = "";
      for (const word of paragraph.split(/ +/)) {
        const joined = line ? line + " " + word : word;
        if (this.width(joined, style) <= width) { line = joined; continue; }
        if (line) lines.push(line);
        line = "";
        for (const char of word) { if (line && this.width(line + char, style) > width) { lines.push(line); line = ""; } line += char; }
      }
      lines.push(line);
    }
    return lines;
  }
  text(value: string | undefined | null, style: Style, options: { x?: number; width?: number; link?: string } = {}) {
    if (!value) return;
    const { x = PAGE.margin, width = WIDTH } = options, leading = style.leading ?? style.size * 1.5;
    for (const line of this.lines(value, style, width)) {
      this.room(leading);
      if (!this.measuring) {
        const color = style.color ?? this.theme.ink;
        this.doc.setTextColor(...color); this.doc.setDrawColor(...color); this.doc.setFontSize(style.size);
        let left = x;
        const baseline = this.y + leading / 2 + style.size * .34;
        for (const run of this.runs(line, style.font)) {
          this.doc.setFont(run.font, "normal");
          if (style.weight) this.doc.setLineWidth(style.weight);
          this.doc.text(run.text, left, baseline, style.weight ? { renderingMode: "fillThenStroke" } : undefined);
          left += this.doc.getStringUnitWidth(run.text) * style.size;
        }
        if (options.link) { this.doc.setLineWidth(.5); this.doc.line(x, baseline + 2, left, baseline + 2); this.doc.link(x, this.y, left - x, leading, { url: options.link }); }
      }
      this.y += leading;
    }
  }
  rule(color = this.theme.rule, x = PAGE.margin, width = WIDTH) {
    if (this.measuring) return;
    this.doc.setDrawColor(...color); this.doc.setLineWidth(.75); this.doc.line(x, this.y, x + width, this.y);
  }
  fill(height: number, color: RGB, radius = 8, x = PAGE.margin, width = WIDTH) {
    if (this.measuring) return;
    this.doc.setFillColor(...color); this.doc.roundedRect(x, this.y, width, height, radius, radius, "F");
  }
  // Equal-width cells in rows; each row is as tall as its tallest cell.
  grid(cells: ((x: number, width: number) => void)[], columns: number, gap = 16, x = PAGE.margin, width = WIDTH) {
    const cell = (width - gap * (columns - 1)) / columns;
    for (let index = 0; index < cells.length; index += columns) {
      const row = cells.slice(index, index + columns).map((draw, column) => () => draw(x + column * (cell + gap), cell));
      const height = Math.max(...row.map(draw => this.height(draw)));
      this.room(height);
      const top = this.y;
      for (const draw of row) { this.y = top; draw(); }
      this.y = top + height;
      if (index + columns < cells.length) this.gap(8);
    }
  }
  image(image: PdfImage, x: number, width: number, height: number) {
    if (!this.measuring) this.doc.addImage(image.data, "JPEG", x, this.y, width, height, undefined, "FAST");
    this.y += height;
  }
}

type Row = [string, string | undefined | null | false, string?];

// Compact rows keep a standard pack's contents on one page; longer lists use
// two balanced columns, and only exceptionally long ones run onto another page.
export function contentsLayout(total: number, hasSummaries: boolean) {
  const contentsTop = PAGE.margin + 40, rowHeight = hasSummaries ? 34 : 26;
  const rowsPerColumn = Math.floor((LIMIT - contentsTop) / rowHeight);
  const columns = total > rowsPerColumn ? 2 : 1, perPage = rowsPerColumn * columns;
  return { contentsTop, rowHeight, columns, perPage, pages: Math.max(1, Math.ceil(total / perPage)) };
}

export async function createTravelPackPdf(input: TravelPackPdfInput): Promise<{ blob: Blob; pages: number; missingPhotos: number }> {
  const { document: pack, preparedFor, documents = [] } = input;
  const layout = pack.cover.layout || "editorial", details = pack.packDetails, trip = pack.trip;
  const fonts = fontSet(input);
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true, putOnlyUsedFonts: true });
  const needed = new Set<PdfFontName>([fonts.heading, fonts.body, fonts.bold, "note", "signature", "fallback", "cormorant"]);
  await Promise.all([...needed].map(async name => {
    const file = pdfFontFiles[name] + ".ttf";
    doc.addFileToVFS(file, await input.loadFont(file));
    doc.addFont(file, name, "normal");
  }));
  doc.setProperties({ title: trip.title, subject: "Travel pack", creator: "Travel With Ease" });
  doc.setLanguage("en-GB");

  // Photos are prepared first, a few at a time, so layout itself is immediate.
  const coverRatio = layout === "classic" ? .72 : layout === "immersive" ? 4 / 3 : 16 / 8;
  const wanted = new Map<string, { photo: TravelPhoto; ratio: number; width: number }>();
  const key = (photo: TravelPhoto, ratio: number) => photo.ref + "@" + ratio.toFixed(3);
  const want = (photo: TravelPhoto | undefined, ratio: number, width: number) => { if (photo) wanted.set(key(photo, ratio), { photo, ratio, width: Math.max(width, wanted.get(key(photo, ratio))?.width ?? 0) }); };
  const wantAll = (photos?: TravelPhoto[]) => photos?.forEach(photo => want(photo, 16 / 9, photos.length === 1 ? 1200 : 700));
  want(pack.cover.photo, coverRatio, layout === "classic" ? 800 : 1400);
  want(pack.closing?.photo, 16 / 9, 1200);
  for (const section of pack.sections) {
    if (section.type === "itinerary") for (const day of section.content.days) { wantAll(day.photos); for (const entry of day.experiences) wantAll(entry.photos); }
    if (section.type === "accommodation" || section.type === "dining" || section.type === "transportation" || section.type === "recommendations") for (const item of section.content.items) wantAll(item.photos);
  }
  const images = new Map<string, PdfImage>();
  let missingPhotos = 0;
  const queue = [...wanted];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const image = await input.loadImage(next[1].photo, next[1].ratio, next[1].width).catch(() => null);
      if (image) images.set(next[0], image); else missingPhotos += 1;
    }
  }));

  const sheet = new Sheet(doc);
  const S = {
    display: { font: fonts.heading, size: layout === "classic" ? 44 : 48, leading: 50, weight: fonts.heading === "poiret" ? .9 : undefined },
    h2: { font: fonts.heading, size: 25, leading: 32, weight: fonts.heading === "poiret" ? .5 : undefined },
    h3: { font: fonts.bold, size: 13, leading: 19 },
    h4: { font: fonts.bold, size: 10.5, leading: 16 },
    body: { font: fonts.body, size: 10.5, leading: 16 },
    small: { font: fonts.body, size: 9, leading: 13.5 },
    label: { font: fonts.bold, size: 7.5, leading: 12 },
    note: { font: "note", size: 14, leading: 24 },
  } satisfies Record<string, Style>;
  const text = (value: string | undefined | null, style: Style, options?: { x?: number; width?: number; link?: string }) => sheet.text(value, style, options);
  const muted = (style: Style): Style => ({ ...style, color: sheet.theme.muted });
  const label = (value: string, options?: { x?: number; width?: number }) => text(value.toUpperCase(), { ...S.label, color: sheet.theme.label }, options);
  const entries: { title: string; summary?: string; page: number; y: number }[] = [];

  const facts = (rows: Row[], columns = 3) => {
    const shown = rows.filter(([, value]) => value);
    if (!shown.length) return;
    sheet.gap(4);
    sheet.grid(shown.map(([name, value, link]) => (x: number, width: number) => { label(name, { x, width }); text(value as string, { ...S.body, font: fonts.bold }, { x, width, link }); }), columns);
    sheet.gap(8);
  };
  const bullets = (items?: string[], numbered = false) => items?.forEach((item, index) => {
    const mark = numbered ? index + 1 + "." : "•";
    sheet.room(16);
    const top = sheet.y, page = sheet.page;
    text(mark, { ...S.body, font: numbered ? fonts.bold : fonts.body }, { width: 20 });
    if (sheet.page === page || sheet.measuring) sheet.y = top;
    text(item, S.body, { x: PAGE.margin + 20, width: WIDTH - 20 });
    sheet.gap(2);
  });
  const tinted = (draw: (x: number, width: number) => void) => {
    const inner = () => draw(PAGE.margin + 16, WIDTH - 32);
    const height = sheet.height(inner) + 24;
    if (height <= LIMIT - PAGE.margin) { sheet.room(height); sheet.fill(height, sheet.theme.tint); sheet.gap(12); inner(); sheet.gap(12); } else inner();
    sheet.gap(8);
  };
  const note = (value?: string) => { if (value) { sheet.gap(4); tinted((x, width) => text(value, S.body, { x, width })); } };
  const photos = (items?: TravelPhoto[]) => {
    const ready = (items || []).flatMap(photo => { const image = images.get(key(photo, 16 / 9)); return image ? [{ photo, image }] : []; });
    if (!ready.length) return;
    sheet.gap(6);
    const columns = ready.length === 1 ? 1 : 2;
    sheet.grid(ready.map(({ photo, image }) => (x: number, width: number) => { sheet.image(image, x, width, width * 9 / 16); if (photo.caption) { sheet.gap(4); text(photo.caption, muted(S.small), { x, width }); } }), columns);
    sheet.gap(8);
  };
  const signature = () => {
    if (!details?.signature) return;
    sheet.keep(() => { sheet.gap(8); text(details.signOff, { ...S.note, size: 13 }); text(details.signature, { font: "signature", size: 32, leading: 42, color: sheet.theme === dark ? gold : [154, 115, 48] }); });
  };
  const section = (title: string, draw: () => void, options: { summary?: string; layout?: string; lead?: number } = {}) => {
    sheet.use(options.layout === "immersive" ? dark : light);
    if (sheet.y > PAGE.margin) {
      sheet.gap(20);
      // Never leave a heading alone at the foot of a page.
      sheet.room(options.lead ?? 120);
      if (sheet.y > PAGE.margin) { sheet.rule(); sheet.gap(24); }
    }
    entries.push({ title, summary: options.summary, page: sheet.page, y: sheet.y });
    // Editorial numbers match "What's inside"; Classic sets a short gold rule.
    if (layout === "editorial") label(String(entries.length).padStart(2, "0"));
    text(title, { ...S.h2, color: sheet.theme.heading, ...(options.layout === "classic" ? { font: "cormorant", weight: undefined } : {}) });
    if (layout === "classic") { sheet.gap(6); sheet.rule(gold, PAGE.margin, 40); sheet.gap(6); }
    text(options.summary, muted(S.body));
    sheet.gap(8);
    draw();
  };
  const textEntry = (item: TravelEntry) => {
    sheet.keep(() => {
      if (item.time) text(item.time, { ...S.small, font: fonts.bold, color: sheet.theme.label });
      text(item.heading, S.h3);
      const level = item.priceLevel ? travelPriceLevel(item.priceLevel, trip.currency) : "";
      text([item.cuisine, level].filter(Boolean).join(" · "), muted(S.small));
      if ((item.text || "").length < 900) text(item.text, S.body);
    });
    if ((item.text || "").length >= 900) text(item.text, S.body);
    facts([["Get there", item.pickup], ["Estimated cost", item.estimatedCost]], 2);
    photos(item.photos);
    note(item.clientNotes);
    sheet.gap(10);
  };
  const checklist = (groups: TravelChecklistGroup[]) => groups.filter(group => group.items.length).forEach(group => {
    sheet.room(44);
    text(group.title, S.h3);
    sheet.gap(2);
    for (const item of group.items) sheet.keep(() => {
      if (!sheet.measuring) { doc.setDrawColor(...sheet.theme.muted); doc.setLineWidth(.75); doc.roundedRect(PAGE.margin, sheet.y + 3.5, 9, 9, 1.5, 1.5, "S"); }
      text(item.label + (item.required ? " (required)" : ""), S.body, { x: PAGE.margin + 20, width: WIDTH - 20 });
      sheet.gap(4);
    });
    sheet.gap(10);
  });
  const ticket = (flight: TravelFlight) => {
    const inner = PAGE.margin + 20, width = WIDTH - 40, white: RGB = [255, 255, 255], pale: RGB = [224, 228, 237];
    const place = (name: string, value: TravelFlight["departure"]) => (x: number, cell: number) => {
      text(name.toUpperCase(), { ...S.label, color: gold }, { x, width: cell });
      if (value.code) text(value.code, { font: fonts.bold, size: 24, leading: 30, color: white }, { x, width: cell });
      text(value.location, { ...S.h3, color: white }, { x, width: cell });
      text(travelLocalDateTime(value.dateTime, value.timeZone), { ...S.small, color: pale }, { x, width: cell });
      if (value.terminal) text("Terminal " + value.terminal, { ...S.small, color: pale }, { x, width: cell });
    };
    const draw = () => {
      text((flight.direction ? flightDirectionLabels[flight.direction] : "Flight details").toUpperCase(), { ...S.label, color: gold }, { x: inner, width });
      text(flight.carrier + (flight.flightNumber ? " · " + flight.flightNumber : ""), { font: fonts.bold, size: 15, leading: 22, color: white }, { x: inner, width });
      sheet.gap(8); sheet.rule([64, 73, 104], inner, width); sheet.gap(10);
      sheet.grid([place("Departure", flight.departure), place("Arrival", flight.arrival)], 2, 24, inner, width);
      const summary = [flight.cabin && "Class · " + flight.cabin, flightDuration(flight)].filter(Boolean).join(" · ");
      if (summary) { sheet.gap(8); text(summary, { ...S.small, color: white }, { x: inner, width }); }
    };
    const height = sheet.height(draw) + 32;
    sheet.room(height); sheet.fill(height, sheet.theme === dark ? [22, 32, 68] : navy, 12); sheet.gap(16); draw(); sheet.gap(16);
    sheet.gap(4);
    facts([["Booking reference", flight.bookingReference], ["Stops", flight.stops], flightSeatFact(flight), ["Check-in", flight.checkIn], ["Cabin baggage", flight.cabinBaggage], ["Checked baggage", flight.holdBaggage]]);
    if (flight.policies?.length) { sheet.room(40); text("Before you fly", S.h4); bullets(flight.policies); }
    note(flight.clientNotes);
    sheet.gap(14);
  };
  const stay = (item: TravelStay) => {
    const nights = travelNights(item.checkIn, item.checkOut);
    sheet.keep(() => {
      text(item.name, S.h3); text(item.location, S.body);
      text(travelDate(item.checkIn) + " – " + travelDate(item.checkOut) + (nights ? " · " + nights + (nights === 1 ? " night" : " nights") : ""), S.body);
      text(item.room, S.body);
    });
    photos(item.photos);
    facts([["Confirmation", item.bookingReference], ["Check-in", item.checkInTime && "From " + item.checkInTime], ["Check-out", item.checkOutTime && "By " + item.checkOutTime],
      ["Phone", item.phone, item.phone && "tel:" + item.phone.replace(/[^+\d]/g, "")], ["Email", item.email, item.email && "mailto:" + item.email]]);
    if (item.directionsUrl) { label("Directions"); text(item.directionsUrl, S.body, { link: item.directionsUrl }); sheet.gap(6); }
    if (item.inclusions?.length) { sheet.room(40); text("Included in your stay", S.h4); bullets(item.inclusions); }
    if (item.arrivalTransfer) { sheet.gap(4); text("Getting there from the airport", S.h4); text(item.arrivalTransfer, S.body); }
    note(item.clientNotes);
    sheet.gap(14);
  };
  const table = (head: string[], rows: string[][], widths: number[], foot: string[]) => {
    const row = (cells: string[], style: Style, fill?: RGB) => {
      const draws = cells.map((value, index) => () => text(value, style, { x: PAGE.margin + 8 + widths.slice(0, index).reduce((a, b) => a + b, 0), width: widths[index] - 16 }));
      const height = Math.max(...draws.map(draw => sheet.height(draw))) + 12;
      const page = sheet.page; sheet.room(height);
      if (page !== sheet.page && !fill) header();
      if (fill) sheet.fill(height, fill, 0);
      const top = sheet.y;
      for (const draw of draws) { sheet.y = top + 6; draw(); }
      sheet.y = top + height; if (!fill) sheet.rule();
    };
    const header = () => row(head, { ...S.small, font: fonts.bold, color: [255, 255, 255] }, sheet.theme === dark ? sheet.theme.tint : navy);
    sheet.room(70); header();
    for (const cells of rows) row(cells, S.body);
    row(foot, { ...S.body, font: fonts.bold });
    sheet.gap(8);
  };
  const body = (item: TravelSection) => {
    switch (item.type) {
      case "overview": text(item.content.summary, S.body); sheet.gap(6); bullets(item.content.highlights); break;
      case "itinerary": for (const day of item.content.days) {
        sheet.keep(() => {
          label(["Day " + day.day, day.date && travelWeekdayDate(day.date), day.city].filter(Boolean).join(" · "));
          text(day.title, { ...S.h3, size: 15, leading: 22 });
          if ((day.summary || "").length < 900) text(day.summary, S.body);
        });
        if ((day.summary || "").length >= 900) text(day.summary, S.body);
        photos(day.photos); sheet.gap(8);
        day.experiences.forEach(textEntry); note(day.clientNotes); sheet.gap(10);
      } break;
      case "flights": flightsByDeparture(item.content.items).forEach(ticket); break;
      case "accommodation": item.content.items.forEach(stay); break;
      case "dining": case "transportation": case "recommendations": item.content.items.forEach(textEntry); break;
      case "budget": text(basisLabels[item.content.basis], S.body); for (const option of item.content.options) {
        sheet.gap(8); sheet.room(60);
        text(option.name + (option.recommended ? " · Recommended" : ""), S.h3); text(option.description, S.body);
        table(["Item", "Amount"], option.lines.map(line => [line.label + " × " + line.quantity, travelMoney(line.amountMinor * line.quantity, item.content.currency)]), [WIDTH * .7, WIDTH * .3], ["Total", travelMoney(option.totalMinor, item.content.currency)]);
      } break;
      case "inclusions": for (const [title, list] of [["Included", item.content.included], ["Not included", item.content.excluded]] as const) if (list.length) { sheet.room(40); text(title, S.h3); bullets(list); sheet.gap(8); } break;
      case "requirements": case "packing": checklist(item.content.groups); break;
      case "safety":
        facts(item.content.emergency.map(contact => [contact.label, contact.value] as Row), 2);
        bullets(item.content.guidance, true); sheet.gap(6);
        for (const [title, list] of [["Do", item.content.dos], ["Don't", item.content.donts]] as const) if (list?.length) { sheet.room(40); text(title, S.h3); bullets(list); sheet.gap(6); }
        break;
      case "essentials": facts(item.content.items.map(fact => [fact.label, fact.value] as Row)); break;
      case "spending": {
        const { currency, items } = item.content, actual = items.some(entry => entry.actualMinor !== undefined);
        const sum = (pick: (entry: typeof items[number]) => number) => travelMoney(items.reduce((total, entry) => total + pick(entry), 0), currency);
        const columns = (cells: [string, string, string, string]) => actual ? cells : [cells[0], cells[1], cells[3]];
        table(columns(["Category", "Estimated", "Actual", "Notes"]), items.map(entry => columns([entry.category, travelMoney(entry.estimatedMinor, currency), entry.actualMinor === undefined ? "" : travelMoney(entry.actualMinor, currency), entry.notes || ""])),
          actual ? [.28, .22, .22, .28].map(part => part * WIDTH) : [.35, .25, .4].map(part => part * WIDTH), columns(["Total", sum(entry => entry.estimatedMinor), sum(entry => entry.actualMinor ?? 0), ""]));
        break;
      }
    }
  };

  // Opening page: straight on the paper, with no panel behind it. Immersive
  // opens on a full navy page.
  if (layout === "immersive") {
    doc.setFillColor(...navy); doc.rect(0, 0, PAGE.width, PAGE.height, "F");
    sheet.darkPages.add(1); sheet.theme = dark;
  }
  if (input.logo) {
    doc.setFillColor(...navy); doc.rect(0, 0, PAGE.width, 72, "F");
    const scale = Math.min(150 / input.logo.width, 44 / input.logo.height), w = input.logo.width * scale, h = input.logo.height * scale;
    doc.addImage(input.logo.data, "PNG", (PAGE.width - w) / 2, (72 - h) / 2, w, h);
    sheet.y = 100;
  }
  const cover = pack.cover.photo && images.get(key(pack.cover.photo, coverRatio));
  const nights = travelNights(trip.startDate, trip.endDate);
  const opening = (x: number, width: number, columns: number) => {
    text(pack.cover.headline, { ...S.display, color: sheet.theme === dark ? gold : undefined }, { x, width });
    sheet.gap(16);
    if (preparedFor) { text("Prepared for", muted(S.small), { x, width }); text(preparedFor, { ...S.h3, size: 15, leading: 22 }, { x, width }); sheet.gap(10); }
    if (pack.cover.subheading) { text(pack.cover.subheading, { ...S.body, size: 12, leading: 19 }, { x, width }); sheet.gap(14); }
    sheet.rule(undefined, x, width); sheet.gap(14);
    const rows: [string, string][] = [["Destination", trip.destination], ["Travel dates", travelDate(trip.startDate) + " – " + travelDate(trip.endDate)], ["Trip duration", nights + 1 + (nights ? " calendar days" : " calendar day")]];
    if (trip.travellerCount) rows.push(["Travellers", String(trip.travellerCount)]);
    sheet.grid(rows.map(([name, value]) => (left: number, cell: number) => { label(name, { x: left, width: cell }); text(value, { ...S.body, font: fonts.bold }, { x: left, width: cell }); }), columns, 16, x, width);
  };
  if (cover && layout === "classic") {
    const photoWidth = WIDTH * .42, height = photoWidth / coverRatio, top = sheet.y, copy = WIDTH - photoWidth - 28;
    const drawCopy = () => opening(PAGE.margin, copy, 1), copyHeight = sheet.height(drawCopy);
    sheet.image(cover, PAGE.margin + copy + 28, photoWidth, height);
    sheet.y = top + Math.max(0, (height - copyHeight) / 2);
    drawCopy();
  } else {
    if (cover) { sheet.image(cover, PAGE.margin, WIDTH, WIDTH / coverRatio); sheet.gap(28); } else sheet.gap(60);
    opening(PAGE.margin, WIDTH, trip.travellerCount ? 4 : 3);
  }

  // Contents pages are reserved now and filled in once page numbers are known.
  const quick = pack.sections.some(s => ((s.type === "flights" || s.type === "accommodation" || s.type === "transportation") && s.content.items.length > 0) || (s.type === "safety" && s.content.emergency.length > 0)) || Boolean(details?.onArrival?.length);
  const glance = Boolean(trip.destinations?.length || details?.purpose || details?.practicalInfo || details?.facts?.length || details?.plannerNote || trip.travellerCount);
  const days = pack.sections.flatMap(s => s.type === "itinerary" ? s.content.days : []);
  const total = [details?.welcome, glance, quick, days.length, details?.insurance, documents.length, pack.closing].filter(Boolean).length + pack.sections.length;
  const { contentsTop, rowHeight, columns, perPage, pages: contentsPages } = contentsLayout(total, pack.sections.some(s => s.summary));
  const contentsPage = sheet.page + 1;
  sheet.theme = light;
  for (let index = 0; index < contentsPages; index += 1) sheet.newPage();
  sheet.newPage();

  if (details?.welcome) section("Welcome" + (preparedFor ? ", " + preparedFor : ""), () => { text(details.welcome, S.note); signature(); });
  if (glance) section("Your trip at a glance", () => {
    facts([travelDestinations(trip), ["Dates", travelDate(trip.startDate) + " – " + travelDate(trip.endDate)], ["Nights", String(nights)], ["Travellers", trip.travellerCount ? String(trip.travellerCount) : ""], ["Trip purpose", details?.purpose], ...(details?.facts || []).map(fact => [fact.label, fact.value] as Row)]);
    text(details?.practicalInfo, S.body);
    if (details?.plannerNote) { sheet.gap(8); tinted((x, width) => { text("A note from your planner", S.h3, { x, width }); text(details.plannerNote, S.body, { x, width }); }); }
  });
  if (quick) section("Quick-access details", () => {
    const flights = flightsByDeparture(pack.sections.flatMap(s => s.type === "flights" ? s.content.items : []));
    const stays = pack.sections.flatMap(s => s.type === "accommodation" ? s.content.items : []);
    const transfers = pack.sections.flatMap(s => s.type === "transportation" ? s.content.items : []);
    const contacts = pack.sections.flatMap(s => s.type === "safety" ? s.content.emergency : []);
    // The same cards as the page, drawn as static tiles two to a row.
    const tiles: [string, ((x: number, width: number) => void)[]][] = [
      ["Your flights", flights.map(flight => (x: number, width: number) => {
        text((flight.departure.code || flight.departure.location) + " – " + (flight.arrival.code || flight.arrival.location), S.h4, { x, width });
        text([flight.carrier, flight.flightNumber].filter(Boolean).join(" ") + " · " + travelLocalDateTime(flight.departure.dateTime, flight.departure.timeZone), S.small, { x, width });
        if (flight.bookingReference) text("Booking reference " + flight.bookingReference, S.small, { x, width });
      })],
      ["Your accommodation", stays.map(item => (x: number, width: number) => { text(item.name, S.h4, { x, width }); text(item.location, S.small, { x, width }); text(travelDate(item.checkIn) + " – " + travelDate(item.checkOut), S.small, { x, width }); })],
      ["When you land", (details?.onArrival || []).map(item => (x: number, width: number) => text("• " + item, S.small, { x, width }))],
      ["Getting around", transfers.map(item => (x: number, width: number) => text(item.heading, S.h4, { x, width }))],
      ["Emergency contacts", contacts.map(contact => (x: number, width: number) => { text(contact.label, S.small, { x, width }); text(contact.value, S.h4, { x, width, link: /^\+?[\d\s().-]{6,24}$/.test(contact.value.trim()) ? "tel:" + contact.value.replace(/[^+\d]/g, "") : undefined }); })],
    ];
    const shown = tiles.filter(([, items]) => items.length);
    const pad = 12, gapX = 12, cell = (WIDTH - gapX) / 2;
    const drawTile = ([title, items]: (typeof shown)[number], x: number) => {
      label(title, { x: x + pad, width: cell - pad * 2 }); sheet.gap(2);
      items.forEach((draw, index) => { if (index) sheet.gap(6); draw(x + pad, cell - pad * 2); });
    };
    for (let index = 0; index < shown.length; index += 2) {
      const row = shown.slice(index, index + 2);
      const height = Math.max(...row.map(tile => sheet.height(() => drawTile(tile, PAGE.margin)))) + pad * 2;
      if (height > LIMIT - PAGE.margin) { row.forEach(tile => { drawTile(tile, PAGE.margin - pad); sheet.gap(12); }); continue; }
      sheet.room(height);
      const top = sheet.y;
      row.forEach((tile, column) => { const x = PAGE.margin + column * (cell + gapX); sheet.y = top; sheet.fill(height, sheet.theme.tint, 8, x, cell); sheet.y = top + pad; drawTile(tile, x); });
      sheet.y = top + height + 12;
    }
    const first = stays[0];
    if (first && (first.arrivalTransfer || first.checkInTime)) {
      tinted((x, width) => {
        text("Your first night · show your driver", S.h3, { x, width }); text(first.name, S.h4, { x, width }); text(first.location, S.body, { x, width });
        text([first.checkInTime && "Check-in " + travelDate(first.checkIn) + " from " + first.checkInTime, first.bookingReference && "Confirmation " + first.bookingReference, first.phone].filter(Boolean).join(" · "), S.body, { x, width });
        text(first.arrivalTransfer, S.body, { x, width });
      });
    }
  });
  if (days.length) section("Your days at a glance", () => {
    for (const day of days) sheet.keep(() => {
      const top = sheet.y;
      text("Day " + day.day, S.h4, { width: 100 }); text(day.date && travelDate(day.date), muted(S.small), { width: 100 });
      const left = sheet.y; sheet.y = top;
      text(day.title + (day.city ? " · " + day.city : ""), S.body, { x: PAGE.margin + 116, width: WIDTH - 116 });
      sheet.y = Math.max(left, sheet.y) + 6; sheet.rule(); sheet.gap(8);
    });
  });
  for (const item of pack.sections) section(item.title, () => { body(item); note(item.clientNotes); }, { summary: item.summary, layout: item.layout, lead: item.type === "flights" ? 260 : item.type === "accommodation" ? 240 : item.type === "itinerary" && item.content.days[0]?.photos?.length ? 420 : undefined });
  if (details?.insurance) section("Travel insurance", () => text(details.insurance, S.body));
  if (documents.length) section("Documents", () => documents.forEach(file => sheet.keep(() => { text(file.label, S.h4); text(file.description, S.body); sheet.gap(8); })));
  if (pack.closing) {
    const closing = pack.closing;
    sheet.use(dark);
    entries.push({ title: "Personal note", page: sheet.page, y: sheet.y });
    text(closing.heading, { font: "signature", size: 40, leading: 52, color: gold }); sheet.gap(12);
    text(closing.message, S.note); signature();
    const photo = closing.photo && images.get(key(closing.photo, 16 / 9));
    if (photo) { sheet.gap(16); sheet.room(WIDTH * 9 / 16); sheet.image(photo, PAGE.margin, WIDTH, WIDTH * 9 / 16); }
  }

  const pages = doc.getNumberOfPages();
  sheet.theme = light;
  sheet.fixed = true;
  const columnGap = 24, columnWidth = (WIDTH - columnGap * (columns - 1)) / columns;
  entries.forEach((entry, index) => {
    const pageIndex = Math.floor(index / perPage), slot = index % perPage;
    const onPage = Math.min(perPage, entries.length - pageIndex * perPage), rows = Math.ceil(onPage / columns);
    const column = Math.floor(slot / rows), row = slot % rows;
    if (!slot) { doc.setPage(contentsPage + pageIndex); sheet.y = PAGE.margin; if (!index) text("What's inside", S.h2); }
    const top = contentsTop + row * rowHeight, left = PAGE.margin + column * (columnWidth + columnGap);
    const titleStyle = { ...S.body, font: fonts.bold }, textWidth = columnWidth - 72;
    const oneLine = (value: string, style: Style) => { const [line, ...rest] = sheet.lines(value, style, textWidth); return rest.length ? line.replace(/[\s,.;:]+$/, "") + "…" : line; };
    const pad = (rowHeight - (entry.summary ? 30 : 16)) / 2;
    sheet.y = top + pad;
    text(oneLine(entry.title, titleStyle), titleStyle, { x: left + 32, width: textWidth });
    if (entry.summary) text(oneLine(entry.summary, S.small), muted(S.small), { x: left + 32, width: textWidth });
    const middle = top + (rowHeight - 16) / 2;
    sheet.y = middle; text(String(index + 1).padStart(2, "0"), { ...titleStyle, color: light.label }, { x: left, width: 28 });
    const number = String(entry.page), style = { ...S.body, color: light.muted };
    sheet.y = middle; text(number, style, { x: left + columnWidth - sheet.width(number, style), width: 40 });
    sheet.y = top + rowHeight - 1; sheet.rule(undefined, left, columnWidth);
    doc.link(left, top, columnWidth, rowHeight - 1, { pageNumber: entry.page, magFactor: "XYZ", top: Math.max(0, entry.y - 24), zoom: 0 });
    doc.outline.add(null, entry.title, { pageNumber: entry.page });
  });
  const updated = input.updatedAt ? "Updated " + travelUpdatedDate(input.updatedAt) : "";
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    const color = sheet.darkPages.has(page) ? dark.muted : light.muted, style = { ...S.small, size: 8, color };
    const place = page + " / " + pages, [left] = sheet.lines(["Travel With Ease", trip.title, updated].filter(Boolean).join(" · "), style, WIDTH - 60);
    sheet.y = PAGE.height - 38; text(left, style, { width: WIDTH - 50 });
    sheet.y = PAGE.height - 38; text(place, style, { x: PAGE.margin + WIDTH - sheet.width(place, style), width: 60 });
  }
  return { blob: doc.output("blob"), pages, missingPhotos };
}

export function travelPackFileName(title: string) {
  const name = clean(title).replace(/[\\/:*?"<>|\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  return (!name ? "Travel pack" : /travel pack$/i.test(name) ? name : name + " travel pack") + ".pdf";
}
