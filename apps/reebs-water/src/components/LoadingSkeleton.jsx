import { ContentSkeleton } from "@faako/ui";

// Page and section loads show the shared skeleton; the label is for screen readers.
export default function LoadingSkeleton({ label, layout = "list", count }) {
  return (
    <div className="water-loading-skeleton" role="status" aria-live="polite" aria-busy="true">
      <span className="water-module-visually-hidden">{label}</span>
      <ContentSkeleton layout={layout} count={count} />
    </div>
  );
}
