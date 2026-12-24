import { ArrowLeft2, ArrowRight2 } from "iconsax-react";

export default function TablePagination({
  total,
  pageIndex,
  pageSize,
  pageCount,
  onPrevious,
  onNext,
  className = "",
}) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const safePageSize = Math.max(1, Number(pageSize) || 1);
  const safePageCount = Math.max(1, Number(pageCount) || Math.ceil(safeTotal / safePageSize) || 1);
  const safePageIndex = Math.min(Math.max(0, Number(pageIndex) || 0), safePageCount - 1);
  const start = safeTotal === 0 ? 0 : safePageIndex * safePageSize + 1;
  const end = Math.min(safeTotal, (safePageIndex + 1) * safePageSize);
  const displayPage = safeTotal === 0 ? 0 : safePageIndex + 1;
  const displayCount = safeTotal === 0 ? 0 : safePageCount;
  // One pager, under the table, and only when there is another page to show.
  if (safePageCount <= 1) return null;
  const classes = ["table-pagination", "inventory-register-pagination", className].filter(Boolean).join(" ");

  return (
    <div className={classes}>
      <div className="inventory-register-pagination-copy">
        <strong className="inventory-register-pagination-range">Showing {start}-{end} of {safeTotal}</strong>
      </div>
      <div className="inventory-register-pagination-meta">
        <div className="table-pagination-controls inventory-register-pagination-controls">
          <button type="button" aria-label="Previous" onClick={onPrevious} disabled={safePageIndex === 0}>
            <ArrowLeft2 size={18} color="currentColor" aria-hidden="true" /><span>Previous</span>
          </button>
          <span className="inventory-register-pagination-page">Page {displayPage} of {displayCount}</span>
          <button type="button" aria-label="Next" onClick={onNext} disabled={safePageIndex >= safePageCount - 1}>
            <span>Next</span><ArrowRight2 size={18} color="currentColor" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
