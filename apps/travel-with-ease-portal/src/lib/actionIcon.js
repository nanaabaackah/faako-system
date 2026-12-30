// Button icon convention (UI standards: icons and button composition).
// Actions lead the label; forward navigation and disclosure trail it; back leads.
// A button that matches no rule shows no icon rather than a generic arrow.
const rules = [
  [/^(back|previous|earlier)\b/i, "back"],
  [/^(next|later|open|view|go to|resume|continue)\b/i, "arrow"],
  [/^move\b.*\bup\b/i, "move-up"],
  [/^move\b.*\bdown\b/i, "move-down"],
  [/^(create|add|record|new|provision)\b/i, "plus"],
  [/^save\b/i, "save"],
  [/^preview\b/i, "preview"],
  [/^hide\b/i, "hide"],
  [/^(edit|change|rename|update)\b/i, "edit"],
  [/^(duplicate|copy)\b/i, "copy"],
  [/^(remove|delete)\b/i, "remove"],
  [/^archive\b/i, "archive"],
  [/^(refresh|retry|reload|restore|reset|restart|regenerate|load|use default|check session|try again)\b/i, "refresh"],
  [/^(send|resend|publish|deliver|queue|share)\b/i, "send"],
  [/^sign out\b/i, "logout"],
  [/^(approve|confirm|mark|activate|accept|complete|verify)\b/i, "check"],
  [/^(upload|replace)\b/i, "upload"],
  [/^download\b/i, "download"],
  [/^(revoke|clear)\b/i, "close"],
  [/^rotate\b/i, "rotate"],
  [/^(filter|apply filters)\b/i, "filter"],
];

const trailing = new Set(["arrow", "up", "down"]);

export const labelText = children => (Array.isArray(children) ? children : [children])
  .filter(part => typeof part === "string" || typeof part === "number").join("").trim();

export function actionIconFor(children) {
  const label = labelText(children);
  return rules.find(([pattern]) => pattern.test(label))?.[1] || null;
}

// "end" only for forward navigation and disclosure carets.
export const iconPlacement = icon => (trailing.has(icon) ? "end" : "start");
