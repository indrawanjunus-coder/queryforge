import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface Props {
  page:              number;
  totalPages:        number;
  total:             number;
  pageSize:          number;
  pageSizes?:        number[];
  onPageChange:      (page: number) => void;
  onPageSizeChange:  (size: number) => void;
}

/** Returns an array of page numbers + '…' gaps to show around current page */
function pageNumbers(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | '…')[] = [];
  const add = (n: number | '…') => { if (pages[pages.length - 1] !== n) pages.push(n); };

  add(1);
  if (current > 3) add('…');
  for (let i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) add(i);
  if (current < total - 2) add('…');
  add(total);
  return pages;
}

export function Pagination({ page, totalPages, total, pageSize, pageSizes = [25, 50, 100], onPageChange, onPageSizeChange }: Props) {
  if (total === 0) return null;

  const from = Math.min((page - 1) * pageSize + 1, total);
  const to   = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-1 py-3 border-t border-border mt-0 shrink-0">
      {/* Left: info + page size */}
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span>
          Menampilkan <span className="font-semibold text-foreground">{from}–{to}</span> dari{' '}
          <span className="font-semibold text-foreground">{total.toLocaleString('id-ID')}</span> entri
        </span>
        <div className="flex items-center gap-1.5">
          <span className="text-xs">Tampilkan</span>
          <select
            value={pageSize}
            onChange={e => { onPageSizeChange(Number(e.target.value)); onPageChange(1); }}
            className="text-xs px-2 py-1 border border-border rounded-md bg-card focus:outline-none focus:ring-1 focus:ring-primary/40 cursor-pointer"
          >
            {pageSizes.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <span className="text-xs">per halaman</span>
        </div>
      </div>

      {/* Right: page buttons */}
      {totalPages > 1 && (
        <div className="flex items-center gap-1">
          <button
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            className="p-1.5 rounded-md border border-border hover:bg-muted disabled:opacity-30 transition-colors"
          >
            <ChevronLeft size={14} />
          </button>

          {pageNumbers(page, totalPages).map((n, i) =>
            n === '…' ? (
              <span key={`ellipsis-${i}`} className="px-1.5 text-muted-foreground text-sm select-none">…</span>
            ) : (
              <button
                key={`page-${n}`}
                onClick={() => onPageChange(n as number)}
                className={`min-w-[30px] h-[30px] px-1 text-sm rounded-md border transition-colors ${
                  n === page
                    ? 'bg-primary text-primary-foreground border-primary font-semibold'
                    : 'border-border hover:bg-muted text-foreground'
                }`}
              >
                {n}
              </button>
            )
          )}

          <button
            onClick={() => onPageChange(page + 1)}
            disabled={page >= totalPages}
            className="p-1.5 rounded-md border border-border hover:bg-muted disabled:opacity-30 transition-colors"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
