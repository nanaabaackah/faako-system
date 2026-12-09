// Application-owned, framework-neutral placement metadata. No credentials or IO.
export const sharedMockupSlots = [
  "headphones",
  "tablet",
  "laptop",
  "phone",
  "camera",
];
export function placementSlots(page) {
  if (page === "footer")
    return [{ id: "footer-background", label: "Footer background image", shape: "Tall portrait on mobile; wide landscape on desktop", minWidth: 1920 }];
  if (page === "site-appearance")
    return [
      {
        id: "footer-background",
        label: "Legacy enquiry and footer background",
        shape: "Tall portrait on mobile; one continuous background",
        minWidth: 1920,
      },
      ...sharedMockupSlots.map((name) => ({
        id: `cta-${name}`,
        label: `CTA ${name}`,
        shape: "Transparent mockup; original composition retained",
        minWidth: 960,
      })),
    ];
  if (page === "home")
    return [
      {
        id: "hero",
        label: "Homepage hero",
        shape: "Wide landscape",
        minWidth: 1920,
      },
      { id: "services-feature", label: "Homepage services supporting image", shape: "Portrait or landscape", minWidth: 1280 },
    ];
  if (page === "about")
    return [
      {
        id: "header",
        label: "Page header",
        shape: "Landscape",
        minWidth: 1280,
      },
      {
        id: "story",
        label: "About story image",
        shape: "Portrait or landscape",
        minWidth: 1280,
        split: true,
      },
    ];
  if (page === "how-it-works")
    return [
      {
        id: "feature",
        label: "How It Works image",
        shape: "Portrait",
        minWidth: 1280,
        split: true,
      },
    ];
  return [
    { id: "header", label: "Page header", shape: "Landscape", minWidth: 1280 },
  ];
}

// Logo widths are bounded by the approved layout, preserving navbar height
// and the surrounding navigation. Height follows the image aspect ratio.
export const logoPlacementWidths = Object.freeze({
  headerLogoId: { desktop:160, mobile:116, min:60 },
  scrolledLogoId: { desktop:48, mobile:44, min:24 },
  footerLogoId: { desktop:190, mobile:190, min:60 },
});
export function logoPlacementWidth(branding, slot, device) {
  const limits = logoPlacementWidths[slot];
  const value = branding?.logoWidths?.[slot]?.[device];
  return Number.isInteger(value) && value >= limits.min && value <= limits[device] ? value : limits[device];
}
