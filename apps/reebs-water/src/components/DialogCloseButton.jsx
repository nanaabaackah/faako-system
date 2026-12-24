import { AppIcon } from "./AppIcon.jsx";
import { faXmark } from "../icons/iconSet.js";

// One close control for every Water window: the same icon, place and name.
export default function DialogCloseButton({ onClick, disabled = false }) {
  return (
    <button type="button" className="admin-close ui-erp-dialog__close" onClick={onClick} aria-label="Close" title="Close" disabled={disabled}>
      <AppIcon icon={faXmark} />
    </button>
  );
}
