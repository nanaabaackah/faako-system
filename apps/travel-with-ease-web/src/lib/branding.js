import { logoPlacementWidth } from "../../../travel-with-ease-api/src/content/placement-catalogue.js";
// CMS-driven branding is deliberately constrained to approved hosted font
// families and media produced by the private R2 publication pipeline.
const headingFonts = Object.freeze({
  "poiret-one": '"Poiret One", "Trebuchet MS", Arial, sans-serif',
  "quicksand": '"Quicksand", "Trebuchet MS", Arial, sans-serif',
  "inter": '"Inter", Arial, sans-serif',
  "outfit": '"Outfit", Arial, sans-serif',
});
const bodyFonts = Object.freeze({
  "quicksand": '"Quicksand", "Trebuchet MS", Arial, sans-serif',
  "inter": '"Inter", Arial, sans-serif',
  "outfit": '"Outfit", Arial, sans-serif',
});
const localAssetPattern = /^\/media\/[a-f0-9-]{36}\.webp$/;
export function siteBranding(appearance) {
  const branding = appearance?.branding || {};
  const headingKey = Object.hasOwn(headingFonts, branding.headingFont) ? branding.headingFont : "poiret-one";
  const bodyKey = Object.hasOwn(bodyFonts, branding.bodyFont) ? branding.bodyFont : "quicksand";
  const headingFont = headingFonts[headingKey];
  const bodyFont = bodyFonts[bodyKey];
  const socialImagePattern = /^\/media\/[a-f0-9-]{36}-social\.jpg$/;
  const logo = (key, fallback) =>
    typeof branding[key]?.src === "string" && localAssetPattern.test(branding[key].src)
      ? branding[key].src : fallback;
  const width = (slot,device) => logoPlacementWidth(branding,slot,device);
  const logoVariables = `--twe-header-logo-desktop: ${width("headerLogoId","desktop")}px; --twe-header-logo-mobile: ${width("headerLogoId","mobile")}px; --twe-scrolled-logo-desktop: ${width("scrolledLogoId","desktop")}px; --twe-scrolled-logo-mobile: ${width("scrolledLogoId","mobile")}px;`;
  return {
    footerLogoVariables: `--twe-footer-logo-desktop: ${width("footerLogoId","desktop")}px; --twe-footer-logo-mobile: ${width("footerLogoId","mobile")}px;`,
    cssVariables: `--font-display: ${headingFont}; --font-body: ${bodyFont}; --font-display-weight: ${headingKey === "poiret-one" ? 400 : 700}; --font-display-stroke: ${headingKey === "poiret-one" ? "0.024em" : "0"}; --font-hero-stroke: ${headingKey === "poiret-one" ? "0.03em" : "0"}; ${logoVariables}`,
    headerLogo: logo("headerLogo", "/brand/Primary gold.webp"),
    scrolledLogo: logo("scrolledLogo", "/brand/dark mode symbol.webp"),
    footerLogo: logo("footerLogo", "/brand/midnight primary.webp"),
    favicon: logo("favicon", null),
    socialImage: typeof branding.socialImage?.src === "string" && socialImagePattern.test(branding.socialImage.src) ? branding.socialImage : null,
    fonts: { heading: headingKey, body: bodyKey },
  };
}
