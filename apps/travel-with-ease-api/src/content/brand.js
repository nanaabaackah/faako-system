// Public website brand settings. Shared by the API (validation), the CMS
// (editor and checks) and the website (CSS variables) so they always agree.
// The defaults are the approved TWE identity; an unset value means default.

export const brandColorDefaults = Object.freeze({
  primary: "#010c33",
  accent: "#d8b56a",
  background: "#f4ede3",
  text: "#091331",
});
export const brandColorLabels = Object.freeze({
  primary: "Primary",
  accent: "Accent",
  background: "Background",
  text: "Text",
});
// The website's existing variables each colour drives.
const colorVariables = Object.freeze({ primary: "--brand-navy", accent: "--brand-gold", background: "--brand-cream", text: "--text" });
// Darker accent used for small accent text on light backgrounds.
const defaultAccentText = "#77551b";

export const buttonShapes = Object.freeze({ rounded: 6, pill: 999, square: 2 });
export const buttonShapeLabels = Object.freeze({ rounded: "Rounded", pill: "Pill", square: "Square" });
export const buttonRadiusRange = Object.freeze({ min: 0, max: 24 });

export const isHexColor = value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

function channels(hex) {
  return [1, 3, 5].map(index => Number.parseInt(hex.slice(index, index + 2), 16));
}
function luminance(hex) {
  const [red, green, blue] = channels(hex).map(value => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
/** WCAG 2 contrast ratio between two #rrggbb colours, rounded to 2 places. */
export function contrastRatio(first, second) {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}
const hex = values => "#" + values.map(value => Math.round(value).toString(16).padStart(2, "0")).join("");

export function brandColors(branding = {}) {
  return Object.fromEntries(Object.entries(brandColorDefaults).map(([key, fallback]) => {
    const value = branding.colors?.[key];
    return [key, isHexColor(value) ? value.toLowerCase() : fallback];
  }));
}

// The approved dark gold for the default accent; otherwise the accent is
// darkened just enough to read as small text on the background.
export function accentText(colors) {
  if (colors.accent === brandColorDefaults.accent && colors.background === brandColorDefaults.background) return defaultAccentText;
  const base = channels(colors.accent);
  for (let step = 0; step <= 20; step += 1) {
    const candidate = hex(base.map(value => value * (1 - step / 20)));
    if (contrastRatio(candidate, colors.background) >= 4.5) return candidate;
  }
  return "#000000";
}

// Pairs the website actually uses. Text pairs need 4.5:1 (WCAG AA); the
// accent is used for large headings and lines on the primary colour, 3:1.
export function brandContrastChecks(branding = {}) {
  const colors = brandColors(branding);
  return [
    { key: "text", label: "Text on background", ratio: contrastRatio(colors.text, colors.background), minimum: 4.5 },
    { key: "button", label: "White button text on primary", ratio: contrastRatio("#ffffff", colors.primary), minimum: 4.5 },
    { key: "primary", label: "Primary on background", ratio: contrastRatio(colors.primary, colors.background), minimum: 4.5 },
    { key: "accent", label: "Accent on primary", ratio: contrastRatio(colors.accent, colors.primary), minimum: 3 },
  ].map(check => ({ ...check, passes: check.ratio >= check.minimum }));
}

export function buttonRadius(branding = {}) {
  const custom = branding.buttonRadius;
  if (Number.isInteger(custom) && custom >= buttonRadiusRange.min && custom <= buttonRadiusRange.max) return custom;
  return buttonShapes[branding.buttonShape] ?? buttonShapes.rounded;
}

/** CSS custom properties for every setting that differs from the default. */
export function brandCssVariables(branding = {}) {
  const colors = brandColors(branding);
  const declarations = Object.entries(colorVariables)
    .filter(([key]) => colors[key] !== brandColorDefaults[key])
    .map(([key, variable]) => `${variable}: ${colors[key]};`);
  const deep = accentText(colors);
  if (deep !== defaultAccentText) declarations.push(`--brand-gold-deep: ${deep};`);
  const radius = buttonRadius(branding);
  if (radius !== buttonShapes.rounded) declarations.push(`--twe-radius-button: ${radius}px;`);
  return declarations.join(" ");
}
