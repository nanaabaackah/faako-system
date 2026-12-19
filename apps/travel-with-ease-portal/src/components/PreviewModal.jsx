import { ERPModal } from "@faako/ui";
import Button from "./ActionButton.jsx";

export default function PreviewModal({ open, title, description, onClose, children, className = "", returnFocusRef }) {
  return <ERPModal
    open={open}
    title={title}
    description={description}
    onClose={onClose}
    closeOnBackdrop
    size="xl"
    className={`twe-preview-modal ${className}`.trim()}
    returnFocusRef={returnFocusRef}
    footer={<Button type="button" variant="primary" onClick={onClose}>Close preview</Button>}
  >
    <div className="twe-preview-modal__content">{children}</div>
  </ERPModal>;
}
