// One Iconsax glyph per destination and per action (UI standards: icon mapping).
// Unknown names render nothing: a missing mapping must never fall back to an arrow.
export const navigationIcons = Object.freeze({
  // Destinations
  menu: "Menu", overview: "Home", enquiries: "Sms", forms: "Task", questionnaire: "MessageQuestion",
  "travel-plans": "Map", plans: "Note", packs: "Airplane", content: "DocumentText", appearance: "Brush", media: "Gallery",
  templates: "SmsEdit", feedback: "Star", staff: "People", settings: "Setting2", activity: "Activity", system: "ShieldTick",
  // Website pages
  home: "Home", packages: "Box", services: "Category2", "how-it-works": "Task", journal: "Book",
  "travel-tips": "LampCharge", about: "Note", faqs: "MessageQuestion", contact: "Call", "travel-footprint": "Global",
  privacy: "ShieldTick", terms: "Note", cookies: "Note", footer: "RowVertical", navigation: "Menu",
  // Directions: forward and disclosure trail the label, back leads.
  arrow: "ArrowRight4", back: "ArrowLeft4",
  // Actions lead the label.
  plus: "Add", add: "Add", save: "Save2", preview: "Eye", hide: "EyeSlash", edit: "Edit2", copy: "Copy",
  remove: "Trash", delete: "Trash", archive: "Archive", close: "CloseCircle", check: "TickCircle",
  refresh: "Refresh", rotate: "RotateRight", send: "Send2", logout: "Logout", filter: "Filter",
  upload: "DocumentUpload", download: "DocumentDownload", link: "Link2", calendar: "Calendar",
  "move-up": "ArrowUp", "move-down": "ArrowDown", grid: "Category2", list: "RowVertical",
});
