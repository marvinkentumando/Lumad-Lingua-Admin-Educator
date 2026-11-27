export function KpiCardSkeleton({ count = 4, columnsClass }: { count?: number; columnsClass?: string }) {
  const gridClass =
    columnsClass ?? 'grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4';
  return (
    <div className={gridClass} aria-busy="true" aria-label="Loading metrics">
      {Array.from({ length: count }, (_, idx) => (
        <div key={idx} className="brand-card p-4 sm:p-5 animate-pulse">
          <div className="h-3.5 w-28 rounded-md bg-cream-tint" />
          <div className="mt-3 flex items-baseline justify-between gap-3">
            <div className="h-8 w-20 rounded-lg bg-cream-tint" />
            <div className="h-3.5 w-28 rounded-md bg-cream-tint/80" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ChartCardSkeleton({ heightClass = 'h-64' }: { heightClass?: string }) {
  return (
    <div className="brand-card flex flex-col p-4 sm:p-5 animate-pulse" aria-busy="true">
      <div className="border-b border-cream-border/70 pb-3.5 space-y-2">
        <div className="h-5 w-44 rounded-md bg-cream-tint" />
        <div className="h-3 w-64 rounded-md bg-cream-tint/80" />
      </div>
      <div className={`mt-4 w-full rounded-[14px] bg-cream-tint/55 ${heightClass}`} />
    </div>
  );
}

export function TableRowsSkeleton({
  rows = 5,
  cols = 5,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <>
      {Array.from({ length: rows }, (_, rowIdx) => (
        <tr key={rowIdx} className="animate-pulse">
          {Array.from({ length: cols }, (_, colIdx) => (
            <td key={colIdx} className="px-4 py-3.5">
              <div
                className={`h-3.5 rounded-md bg-cream-tint ${
                  colIdx === 0 ? 'w-36' : colIdx === cols - 1 ? 'ml-auto w-16' : 'w-24'
                }`}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function FeedCardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-4" aria-busy="true" aria-label="Loading posts">
      {Array.from({ length: count }, (_, idx) => (
        <div
          key={idx}
          className="rounded-[18px] border border-cream-border bg-cream-surface p-5 space-y-3 animate-pulse"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-full bg-cream-tint" />
              <div className="space-y-1.5">
                <div className="h-3.5 w-32 rounded-md bg-cream-tint" />
                <div className="h-2.5 w-24 rounded-md bg-cream-tint/80" />
              </div>
            </div>
            <div className="h-7 w-24 rounded-[10px] bg-cream-tint" />
          </div>
          <div className="space-y-2 pt-1">
            <div className="h-3.5 w-full rounded-md bg-cream-tint/80" />
            <div className="h-3.5 w-5/6 rounded-md bg-cream-tint/70" />
          </div>
        </div>
      ))}
    </div>
  );
}
