import React, { useState, useEffect, useCallback } from 'react';
import {
  X, ChevronLeft, ChevronRight, RefreshCcw, AlertTriangle,
  CalendarDays, Rows3, Database,
} from 'lucide-react';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

interface Column {
  columnName: string;
  dataType: string;
  isNullable: boolean;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
}

interface DataResult {
  columns: string[];
  rows: Record<string, any>[];
  total: number;
  limit: number;
  offset: number;
}

interface Props {
  tableName: string;
  schemaColumns: Column[];   // already-loaded schema (to detect date cols)
  onClose: () => void;
}

const LIMIT_OPTIONS = [100, 500, 1000, 5000];
const DATE_TYPES = ['date', 'timestamp', 'timestamp without time zone', 'timestamp with time zone'];

export function TableDataViewer({ tableName, schemaColumns, onClose }: Props) {
  const [limit, setLimit]       = useState(1000);
  const [offset, setOffset]     = useState(0);
  const [dateCol, setDateCol]   = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo]     = useState('');

  const [data, setData]         = useState<DataResult | null>(null);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');

  /* date-capable columns for the filter dropdown */
  const dateCols = schemaColumns.filter(c => DATE_TYPES.some(t => c.dataType.startsWith(t.split(' ')[0])));

  /* fetch ─────────────────────────────────────────── */
  const fetchData = useCallback(async (lim: number, off: number, dc: string, df: string, dt: string) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('limit',  String(lim));
      params.set('offset', String(off));
      if (dc && df) params.set('date_col',  dc);
      if (dc && df) params.set('date_from', df);
      if (dc && dt) { params.set('date_col', dc); params.set('date_to', dt); }
      const res = await fetch(`${BASE}/api/db-admin/tables/${encodeURIComponent(tableName)}/data?${params}`, {
        credentials: 'include',
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || 'Gagal memuat data'); }
      setData(await res.json());
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [tableName]);

  /* load on mount */
  useEffect(() => { fetchData(limit, 0, dateCol, dateFrom, dateTo); }, []);

  const handleApply = () => {
    setOffset(0);
    fetchData(limit, 0, dateCol, dateFrom, dateTo);
  };

  const handlePrev = () => {
    const newOff = Math.max(offset - limit, 0);
    setOffset(newOff);
    fetchData(limit, newOff, dateCol, dateFrom, dateTo);
  };
  const handleNext = () => {
    const newOff = offset + limit;
    setOffset(newOff);
    fetchData(limit, newOff, dateCol, dateFrom, dateTo);
  };

  const total     = data?.total ?? 0;
  const showing   = data?.rows.length ?? 0;
  const pageStart = offset + 1;
  const pageEnd   = offset + showing;
  const hasPrev   = offset > 0;
  const hasNext   = data ? offset + data.rows.length < data.total : false;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-card border border-border rounded-2xl shadow-2xl flex flex-col"
        style={{ width: 'min(96vw, 1400px)', height: 'min(92vh, 900px)' }}>

        {/* ── Header ─────────────────────────────────────────────────── */}
        <div className="flex items-center gap-3 px-6 py-4 border-b border-border shrink-0">
          <Database size={18} className="text-primary" />
          <span className="font-bold text-base font-mono">{tableName}</span>
          {data && (
            <span className="text-xs bg-muted px-2 py-0.5 rounded text-muted-foreground font-mono">
              {total.toLocaleString()} baris total
            </span>
          )}
          <div className="flex-1" />
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted transition-colors">
            <X size={18} />
          </button>
        </div>

        {/* ── Controls ───────────────────────────────────────────────── */}
        <div className="flex flex-wrap items-end gap-3 px-6 py-3 border-b border-border bg-muted/20 shrink-0">
          {/* Row limit */}
          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
              <Rows3 size={11} /> Tampilkan
            </label>
            <div className="flex rounded-lg border border-border overflow-hidden">
              {LIMIT_OPTIONS.map(l => (
                <button key={l}
                  onClick={() => setLimit(l)}
                  className={`px-3 py-1.5 text-xs font-semibold transition-colors ${limit === l ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted'}`}>
                  {l.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          {/* Date column + date range — only if table has date columns */}
          {dateCols.length > 0 && (
            <>
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                  <CalendarDays size={11} /> Kolom Tanggal
                </label>
                <select value={dateCol} onChange={e => setDateCol(e.target.value)}
                  className="px-3 py-1.5 border border-border rounded-lg text-xs bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 min-w-[160px]">
                  <option value="">— Tanpa filter —</option>
                  {dateCols.map(c => (
                    <option key={c.columnName} value={c.columnName}>{c.columnName}</option>
                  ))}
                </select>
              </div>

              {dateCol && (
                <>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted-foreground">Dari</label>
                    <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
                      className="px-3 py-1.5 border border-border rounded-lg text-xs bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted-foreground">s/d</label>
                    <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
                      className="px-3 py-1.5 border border-border rounded-lg text-xs bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
                  </div>
                </>
              )}
            </>
          )}

          <button onClick={handleApply} disabled={loading}
            className="flex items-center gap-1.5 px-4 py-1.5 bg-primary text-primary-foreground rounded-lg text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-60 self-end">
            {loading ? <RefreshCcw size={12} className="animate-spin" /> : <RefreshCcw size={12} />}
            Terapkan
          </button>

          {/* reset date filter */}
          {(dateFrom || dateTo) && (
            <button onClick={() => { setDateFrom(''); setDateTo(''); }}
              className="text-xs text-muted-foreground hover:text-foreground underline self-end pb-1.5">
              Reset tanggal
            </button>
          )}
        </div>

        {/* ── Table area ─────────────────────────────────────────────── */}
        <div className="flex-1 overflow-auto relative">
          {loading && (
            <div className="absolute inset-0 bg-background/70 flex items-center justify-center z-10">
              <RefreshCcw className="animate-spin text-primary w-7 h-7" />
            </div>
          )}

          {error && (
            <div className="flex flex-col items-center justify-center h-full gap-2 text-destructive">
              <AlertTriangle size={28} />
              <p className="text-sm font-medium">{error}</p>
              <button onClick={() => fetchData(limit, offset, dateCol, dateFrom, dateTo)}
                className="text-xs underline">Coba lagi</button>
            </div>
          )}

          {!error && data && data.rows.length === 0 && !loading && (
            <div className="flex flex-col items-center justify-center h-full gap-2 text-muted-foreground">
              <Database size={40} className="opacity-20" />
              <p className="text-sm font-medium">Tidak ada data</p>
              {(dateFrom || dateTo) && <p className="text-xs">Coba ubah atau hapus filter tanggal</p>}
            </div>
          )}

          {!error && data && data.rows.length > 0 && (
            <table className="w-full text-xs whitespace-nowrap">
              <thead className="sticky top-0 z-10 bg-muted border-b border-border">
                <tr>
                  <th className="px-3 py-2.5 text-muted-foreground font-semibold text-right select-none w-10">#</th>
                  {data.columns.map(col => (
                    <th key={col} className="px-3 py-2.5 text-left font-semibold text-muted-foreground whitespace-nowrap">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.rows.map((row, i) => (
                  <tr key={i} className={i % 2 === 0 ? 'bg-background' : 'bg-muted/20'}>
                    <td className="px-3 py-1.5 text-muted-foreground font-mono text-right select-none">
                      {(offset + i + 1).toLocaleString()}
                    </td>
                    {data.columns.map(col => {
                      const v = row[col];
                      const isNull = v === null || v === undefined;
                      return (
                        <td key={col} className="px-3 py-1.5 font-mono max-w-xs truncate" title={isNull ? 'NULL' : String(v)}>
                          {isNull
                            ? <span className="italic text-muted-foreground/50">null</span>
                            : String(v)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* ── Pagination footer ──────────────────────────────────────── */}
        {data && data.rows.length > 0 && (
          <div className="flex items-center justify-between px-6 py-3 border-t border-border shrink-0 bg-muted/10">
            <span className="text-xs text-muted-foreground">
              Menampilkan baris <span className="font-semibold text-foreground">{pageStart.toLocaleString()}–{pageEnd.toLocaleString()}</span> dari{' '}
              <span className="font-semibold text-foreground">{total.toLocaleString()}</span> baris
              {(dateFrom || dateTo) && <span className="ml-1 text-primary">(difilter)</span>}
            </span>
            <div className="flex items-center gap-1">
              <button onClick={handlePrev} disabled={!hasPrev || loading}
                className="flex items-center gap-1 px-3 py-1.5 border border-border rounded-lg text-xs font-medium hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                <ChevronLeft size={13} /> Sebelumnya
              </button>
              <button onClick={handleNext} disabled={!hasNext || loading}
                className="flex items-center gap-1 px-3 py-1.5 border border-border rounded-lg text-xs font-medium hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                Berikutnya <ChevronRight size={13} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
