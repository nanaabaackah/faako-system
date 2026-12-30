import { IconsaxIcon, IconsaxSearchIcon } from "@faako/ui";
import { navigationIcons } from "../lib/navigationIcons.js";

export default function NavigationIcon({ name }) {
  if (name === "search") return <IconsaxSearchIcon/>;
  // Disclosure carets reuse the Faako caret used by dropdowns.
  if (name === "up" || name === "down") return <IconsaxIcon name="ArrowRight4" style={{ transform: name === "up" ? "rotate(-90deg)" : "rotate(90deg)" }} />;
  const icon = navigationIcons[name];
  return icon ? <IconsaxIcon name={icon} /> : null;
}
