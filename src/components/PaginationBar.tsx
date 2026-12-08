import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  itemLabel?: string;
  onPageChange: (nextPage: number) => void;
  pageSizeOptions?: number[];
  onPageSizeChange?: (nextPageSize: number) => void;
}

export function PaginationBar({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  itemLabel = 'items',
  onPageChange,
  pageSizeOptions,
  onPageSizeChange,
}: PaginationBarProps) {
  if (totalItems === 0 || (totalPages <= 1 && !onPageSizeChange)) return null;

  const start = (currentPage - 1) * pageSize + 1;
  const end = Math.min(totalItems, currentPage * pageSize);

  return (
    <nav
      aria-label={`${itemLabel} pagination`}
      className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-cream-border bg-cream-surface px-4 py-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="font-semibold text-cream-text2 tabular-nums">
          Showing <span className="font-bold text-cream-text">{start}–{end}</span> of{' '}
          <span className="font-bold text-cream-text">{totalItems}</span> {itemLabel}
        </div>

        {onPageSizeChange && pageSizeOptions && pageSizeOptions.length > 0 && (
          <label className="inline-flex items-center gap-2 font-semibold text-cream-text2">
            <span>Rows:</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label={`${itemLabel} rows per page`}
              className="brand-input px-2 py-1 text-xs font-semibold text-cream-text"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            disabled={currentPage <= 1}
            aria-label="Previous page"
            className="brand-btn-secondary inline-flex items-center gap-1 whitespace-nowrap px-3 py-1.5 text-xs disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Previous</span>
          </button>

          <span className="px-2 font-mono text-xs font-bold text-cream-text tabular-nums">
            Page {currentPage} / {totalPages}
          </span>

          <button
            type="button"
            onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage >= totalPages}
            aria-label="Next page"
            className="brand-btn-secondary inline-flex items-center gap-1 whitespace-nowrap px-3 py-1.5 text-xs disabled:opacity-40"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </nav>
  );
}
