import { IconsaxIcon } from "@faako/ui";

// Reuse the native disclosure interaction with the portal's Faako iconography.
export default function HistoryDisclosure({ title, count, children, initiallyOpen = false, onToggle }) {
  return (
    <details className="twe-history-disclosure" open={initiallyOpen || undefined} onToggle={onToggle}>
      <summary className="twe-history-disclosure__summary">
        <span className="twe-history-disclosure__title">{title}</span>
        <span className="twe-history-disclosure__actions">
          {count != null && <span className="twe-history-disclosure__count" aria-label={`${count} entries`}>{count}</span>}
          <span className="twe-history-disclosure__chevron" aria-hidden="true">
            <IconsaxIcon name="ArrowRight4" />
          </span>
        </span>
      </summary>
      <div className="twe-history-disclosure__body">{children}</div>
    </details>
  );
}
