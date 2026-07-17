import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  X, ChevronLeft, ChevronRight, RefreshCcw, AlertTriangle,
  Database, Filter, Search, Trash2, Plus, Check,
} from 'lucide-react';
import { toast } from 'sonner';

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
  fetched: number;
}

interface Props {
  tableName: string;
  schemaColumns: Column[];
  onClose: () => void;
}

// ── constants ────────────────────────────────────────────────────────────────
const FETCH_OPTIONS  = [
  { label: '100',   value: 100 },
  { label: '500',   value: 500 },
  { label: '1.000', value: 1000 },
  { label: '5.000', value: 5000 },
  { label: 'Semua', value: 0 },
];
const PAGE_OPTIONS   = [50, 200, 500];
const DATE_TYPES     = new Set(['date', 'timestamp', 'timestamp without time zone',
                                'timestamp with time zone', 'timestamptz']);
const NUMBER_TYPES   = new Set(['integer', 'bigint', 'smallint', 'numeric', 'float',
                                'float4', 'float8', 'real', 'double precision', 'serial']);
const NUM_OPS        = ['=', '!=', '>', '<', '>=', '<='];
const TEXT_OPS       = ['=', '!=', 'LIKE'];

function isDateType(dt: string)   { return [...DATE_TYPES].some(t => dt.startsWith(t.split(' ')[0])); }
function isNumberType(dt: string) { return NUMBER_TYPES.has(dt.split('(')[0]); }

async function apiFetch(method: string, path: string, body?: any) {
  const r = await fetch(`${BASE}/api${path}`, {
    method, credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? 'Terjadi kesalahan');
  return d;
}

// ── AddRowModal ──────────────────────────────────────────────────────────────
function AddRowModal({ tableName, columns, onClose, onSuccess }: {
  tableName: string;
  columns: Column[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const editableCols = columns.filter(c => !c.isPrimaryKey);
  const [values, setValues] = useState<Record<string, string>>(
    () => Object.fromEntries(editableCols.map(c => [c.columnName, '']))
  );
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiFetch('POST', `/db-admin/tables/${encodeURIComponent(tableName)}/rows`, { values });
      toast.success('Baris berhasil ditambahkan');
      onSuccess();
      onClose();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  const inputClass = "w-full px-2.5 py-1.5 border border-border rounded-lg text-xs font-mono bg-background focus:outline-none focus:ring-2 focus:ring-primary/40";

  return (
    <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4"
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg flex flex-col max-h-[80vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border shrink-0">
          <h2 className="font-bold text-sm flex items-center gap-2">
            <Plus size={15} className="text-primary" /> Tambah Baris — <span className="font-mono text-primary">{tableName}</span>
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-3">
          {editableCols.length === 0 && (
            <p className="text-xs text-muted-foreground italic">Semua kolom adalah primary key — tidak ada yang bisa diisi.</p>
          )}
          {editableCols.map(col => {
            const isDate   = isDateType(col.dataType);
            const isNum    = isNumberType(col.dataType);
            const isBool   = col.dataType === 'boolean';
            return (
              <div key={col.columnName} className="space-y-1">
                <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                  <span className="font-mono">{col.columnName}</span>
                  <span className="text-[10px] font-normal bg-muted px-1 rounded">{col.dataType}</span>
                  {col.isNullable && <span className="text-[10px] font-normal text-muted-foreground/60">nullable</span>}
                </label>
                {isBool ? (
                  <select value={values[col.columnName]} onChange={e => setValues(v => ({ ...v, [col.columnName]: e.target.value }))}
                    className={inputClass}>
                    <option value="">— null —</option>
                    <option value="true">true</option>
                    <option value="false">false</option>
                  </select>
                ) : (
                  <input
                    type={isDate ? 'date' : isNum ? 'number' : 'text'}
                    value={values[col.columnName]}
                    onChange={e => setValues(v => ({ ...v, [col.columnName]: e.target.value }))}
                    placeholder={col.isNullable ? 'kosong = NULL' : ''}
                    className={inputClass}
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-border shrink-0">
          <button onClick={onClose} className="px-4 py-2 text-xs border border-border rounded-lg hover:bg-muted">Batal</button>
          <button onClick={handleSave} disabled={saving || editableCols.length === 0}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-60">
            {saving ? <RefreshCcw size={11} className="animate-spin" /> : <Check size={11} />}
            Simpan Baris
          </button>
        </div>
      </div>
    </div>
  );
}

// ── component ────────────────────────────────────────────────────────────────
export function TableDataViewer({ tableName, schemaColumns, onClose }: Props) {
  // fetch config
  const [fetchLimit, setFetchLimit] = useState(1000);
  const [pageSize,   setPageSize]   = useState(200);
  const [page,       setPage]       = useState(0);

  // filter state
  const [filterCol,  setFilterCol]  = useState('');
  const [filterOp,   setFilterOp]   = useState('=');
  const [filterVal,  setFilterVal]  = useState('');
  const [dateFrom,   setDateFrom]   = useState('');
  const [dateTo,     setDateTo]     = useState('');

  // data state
  const [data,    setData]    = useState<DataResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');

  // row actions
  const [confirmDeletePk, setConfirmDeletePk] = useState<string | null>(null);
  const [deletingPk,      setDeletingPk]      = useState<string | null>(null);
  const [addRowOpen,      setAddRowOpen]       = useState(false);

  // derived: PK column for delete
  const pkCol = schemaColumns.find(c => c.isPrimaryKey)?.columnName ?? null;

  // derived: what kind of filter control to show for selected column
  const selectedCol   = schemaColumns.find(c => c.columnName === filterCol);
  const colIsDate     = selectedCol ? isDateType(selectedCol.dataType)   : false;
  const colIsNumber   = selectedCol ? isNumberType(selectedCol.dataType) : false;
  const opOptions     = colIsNumber ? NUM_OPS : TEXT_OPS;
  const showDateRange = filterCol && colIsDate;
  const showValueInput = filterCol && !colIsDate;

  // client-side page slice of fetched rows
  const allRows     = data?.rows ?? [];
  const totalFetched = allRows.length;
  const totalPages  = Math.max(1, Math.ceil(totalFetched / pageSize));
  const safePage    = Math.min(page, totalPages - 1);
  const pageRows    = useMemo(
    () => allRows.slice(safePage * pageSize, (safePage + 1) * pageSize),
    [allRows, safePage, pageSize]
  );
  const pageStart   = safePage * pageSize + 1;
  const pageEnd     = safePage * pageSize + pageRows.length;

  // ── fetch ─────────────────────────────────────────────────────────────────
  const fetchData = useCallback(async (
    lim: number, fc: string, op: string, fv: string, df: string, dt: string
  ) => {
    setLoading(true);
    setError('');
    try {
      const p = new URLSearchParams();
      p.set('limit', String(lim));
      if (fc) {
        p.set('filter_col', fc);
        if (colIsDate || isDateType(schemaColumns.find(c => c.columnName === fc)?.dataType ?? '')) {
          p.set('filter_op', 'date-range');
          if (df) p.set('date_from', df);
          if (dt) p.set('date_to',   dt);
        } else if (fv !== '') {
          p.set('filter_op',  op);
          p.set('filter_val', fv);
        }
      }
      const res = await fetch(
        `${BASE}/api/db-admin/tables/${encodeURIComponent(tableName)}/data?${p}`,
        { credentials: 'include' }
      );
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || 'Gagal memuat data'); }
      const json: DataResult = await res.json();
      setData(json);
      setPage(0);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [tableName, schemaColumns, colIsDate]);

  const refresh = useCallback(() => {
    fetchData(fetchLimit, filterCol, filterOp, filterVal, dateFrom, dateTo);
  }, [fetchData, fetchLimit, filterCol, filterOp, filterVal, dateFrom, dateTo]);

  const handleApply = () => {
    fetchData(fetchLimit, filterCol, filterOp, filterVal, dateFrom, dateTo);
  };
  const handleReset = () => {
    setFilterCol(''); setFilterOp('='); setFilterVal('');
    setDateFrom(''); setDateTo('');
    fetchData(fetchLimit, '', '=', '', '', '');
  };

  const handleColChange = (col: string) => {
    setFilterCol(col);
    setFilterOp('=');
    setFilterVal('');
    setDateFrom('');
    setDateTo('');
  };

  // ── delete row ────────────────────────────────────────────────────────────
  const handleDeleteRow = async (pkVal: string) => {
    if (!pkCol) return;
    setDeletingPk(pkVal);
    try {
      await apiFetch('DELETE',
        `/db-admin/tables/${encodeURIComponent(tableName)}/rows/${encodeURIComponent(pkVal)}?pk_col=${encodeURIComponent(pkCol)}`
      );
      toast.success('Baris berhasil dihapus');
      setConfirmDeletePk(null);
      refresh();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setDeletingPk(null);
    }
  };

  const hasFilter = !!(filterCol && (filterVal || dateFrom || dateTo));

  const inputClass = "px-2.5 py-1.5 border border-border rounded-lg text-xs bg-background focus:outline-none focus:ring-2 focus:ring-primary/40";

  return (
    <>
    <div
      className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-3"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="bg-card border border-border rounded-2xl shadow-2xl flex flex-col"
        style={{ width: 'min(97vw, 1440px)', height: 'min(93vh, 920px)' }}
      >
        {/* ── Header ────────────────────────────────────────────────────── */}
        <div className="flex items-center gap-3 px-5 py-3.5 border-b border-border shrink-0">
          <Database size={16} className="text-primary shrink-0" />
          <span className="font-bold text-sm font-mono">{tableName}</span>
          {data && (
            <span className="text-xs bg-muted px-2 py-0.5 rounded text-muted-foreground font-mono">
              {data.total.toLocaleString()} baris total
              {hasFilter && data.fetched < data.total && (
                <span className="ml-1 text-primary">(difilter: {data.fetched.toLocaleString()})</span>
              )}
            </span>
          )}
          <div className="flex-1" />
          {/* Add row button */}
          <button
            onClick={() => setAddRowOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
          >
            <Plus size={12} /> Tambah Baris
          </button>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted transition-colors">
            <X size={16} />
          </button>
        </div>

        {/* ── Controls bar ──────────────────────────────────────────────── */}
        <div className="shrink-0 border-b border-border bg-muted/20 px-5 py-3 space-y-2.5">

          {/* Row 1: Fetch limit + Page size */}
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">Ambil data:</span>
              <div className="flex rounded-lg border border-border overflow-hidden">
                {FETCH_OPTIONS.map(opt => (
                  <button key={opt.value}
                    onClick={() => setFetchLimit(opt.value)}
                    className={`px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap
                      ${fetchLimit === opt.value ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted'}`}>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">Per halaman:</span>
              <div className="flex rounded-lg border border-border overflow-hidden">
                {PAGE_OPTIONS.map(ps => (
                  <button key={ps}
                    onClick={() => { setPageSize(ps); setPage(0); }}
                    className={`px-2.5 py-1.5 text-xs font-semibold transition-colors
                      ${pageSize === ps ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted'}`}>
                    {ps}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Row 2: Column filter */}
          <div className="flex flex-wrap items-end gap-2">
            <Filter size={13} className="text-muted-foreground self-center mb-0.5 shrink-0" />

            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-muted-foreground">Filter kolom</label>
              <select value={filterCol} onChange={e => handleColChange(e.target.value)}
                className={inputClass + ' min-w-[180px]'}>
                <option value="">— Tanpa filter —</option>
                {schemaColumns.map(c => (
                  <option key={c.columnName} value={c.columnName}>
                    {c.columnName} ({c.dataType})
                  </option>
                ))}
              </select>
            </div>

            {showDateRange && (
              <>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-muted-foreground">Dari</label>
                  <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
                    className={inputClass} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-muted-foreground">s/d</label>
                  <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
                    className={inputClass} />
                </div>
              </>
            )}

            {showValueInput && (
              <>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-muted-foreground">Operator</label>
                  <select value={filterOp} onChange={e => setFilterOp(e.target.value)}
                    className={inputClass + ' font-mono'}>
                    {opOptions.map(op => <option key={op} value={op}>{op}</option>)}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-muted-foreground">Nilai</label>
                  <input
                    type={colIsNumber ? 'number' : 'text'}
                    value={filterVal}
                    onChange={e => setFilterVal(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleApply()}
                    placeholder={filterOp === 'LIKE' ? 'ketik untuk cari...' : 'nilai filter'}
                    className={inputClass + ' min-w-[160px]'}
                  />
                </div>
              </>
            )}

            <button onClick={handleApply} disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-60 self-end">
              {loading ? <RefreshCcw size={12} className="animate-spin" /> : <Search size={12} />}
              Terapkan
            </button>

            {(filterCol || filterVal || dateFrom || dateTo) && (
              <button onClick={handleReset}
                className="text-xs text-muted-foreground hover:text-foreground underline self-end pb-1">
                Reset filter
              </button>
            )}
          </div>
        </div>

        {/* ── Table area ────────────────────────────────────────────────── */}
        <div className="flex-1 overflow-auto relative">
          {loading && (
            <div className="absolute inset-0 bg-background/70 flex items-center justify-center z-10">
              <RefreshCcw className="animate-spin text-primary w-7 h-7" />
            </div>
          )}

          {error && (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-destructive px-8 text-center">
              <AlertTriangle size={32} />
              <p className="text-sm font-medium">{error}</p>
              <button onClick={handleApply} className="text-xs underline">Coba lagi</button>
            </div>
          )}

          {!error && !data && !loading && (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground select-none">
              <Database size={48} className="opacity-15" />
              <p className="text-sm font-semibold">Atur konfigurasi lalu tekan <span className="text-primary">Terapkan</span></p>
              <p className="text-xs opacity-70">Pilih jumlah baris dan filter (opsional), kemudian muat data.</p>
            </div>
          )}

          {!error && data && pageRows.length === 0 && !loading && (
            <div className="flex flex-col items-center justify-center h-full gap-2 text-muted-foreground">
              <Database size={40} className="opacity-20" />
              <p className="text-sm font-medium">Tidak ada data</p>
              {hasFilter && <p className="text-xs">Coba ubah atau hapus filter</p>}
            </div>
          )}

          {!error && data && pageRows.length > 0 && (
            <table className="w-full text-xs whitespace-nowrap">
              <thead className="sticky top-0 z-10 bg-muted border-b border-border">
                <tr>
                  <th className="px-3 py-2.5 text-muted-foreground font-semibold text-right select-none w-12">#</th>
                  {data.columns.map(col => (
                    <th key={col} className="px-3 py-2.5 text-left font-semibold text-muted-foreground whitespace-nowrap">
                      {col}
                    </th>
                  ))}
                  {pkCol && <th className="px-3 py-2.5 w-20 text-center text-muted-foreground font-semibold">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pageRows.map((row, i) => {
                  const pkVal  = pkCol ? String(row[pkCol] ?? '') : '';
                  const isConfirming = confirmDeletePk === pkVal;
                  const isDeleting   = deletingPk === pkVal;
                  return (
                    <tr key={i} className={`${i % 2 === 0 ? 'bg-background' : 'bg-muted/20'} ${isConfirming ? 'bg-red-50' : ''}`}>
                      <td className="px-3 py-1.5 text-muted-foreground font-mono text-right select-none">
                        {(pageStart + i).toLocaleString()}
                      </td>
                      {data.columns.map(col => {
                        const v = row[col];
                        const isNull = v === null || v === undefined;
                        return (
                          <td key={col}
                            className="px-3 py-1.5 font-mono max-w-xs truncate"
                            title={isNull ? 'NULL' : String(v)}>
                            {isNull
                              ? <span className="italic text-muted-foreground/50">null</span>
                              : String(v)}
                          </td>
                        );
                      })}
                      {pkCol && (
                        <td className="px-2 py-1 text-center">
                          {isConfirming ? (
                            <div className="flex items-center justify-center gap-1">
                              <button
                                onClick={() => handleDeleteRow(pkVal)}
                                disabled={isDeleting}
                                className="px-2 py-0.5 text-[10px] font-bold bg-destructive text-destructive-foreground rounded hover:bg-destructive/90 disabled:opacity-60 flex items-center gap-0.5"
                              >
                                {isDeleting
                                  ? <RefreshCcw size={9} className="animate-spin" />
                                  : <Check size={9} />}
                                Hapus
                              </button>
                              <button
                                onClick={() => setConfirmDeletePk(null)}
                                className="px-2 py-0.5 text-[10px] border border-border rounded hover:bg-muted"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setConfirmDeletePk(pkVal)}
                              className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-red-50 transition-colors"
                              title="Hapus baris ini"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* ── Pagination footer ─────────────────────────────────────────── */}
        {data && totalFetched > 0 && (
          <div className="flex items-center justify-between px-5 py-3 border-t border-border shrink-0 bg-muted/10">
            <div className="text-xs text-muted-foreground space-x-3">
              <span>
                Baris <span className="font-semibold text-foreground">{pageStart.toLocaleString()}–{pageEnd.toLocaleString()}</span>
                {' '}dari <span className="font-semibold text-foreground">{totalFetched.toLocaleString()}</span> yang diambil
              </span>
              {data.total > totalFetched && (
                <span className="text-amber-600 font-medium">
                  (tabel punya {data.total.toLocaleString()} baris — naikkan "Ambil data" untuk lihat lebih)
                </span>
              )}
              {hasFilter && <span className="text-primary font-medium">• filter aktif</span>}
            </div>
            <div className="flex items-center gap-1">
              <span className="text-xs text-muted-foreground mr-2">
                Hal. {safePage + 1}/{totalPages}
              </span>
              <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={safePage === 0}
                className="flex items-center gap-1 px-3 py-1.5 border border-border rounded-lg text-xs font-medium hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                <ChevronLeft size={13} /> Sebelumnya
              </button>
              <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={safePage >= totalPages - 1}
                className="flex items-center gap-1 px-3 py-1.5 border border-border rounded-lg text-xs font-medium hover:bg-muted transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                Berikutnya <ChevronRight size={13} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>

    {/* Add Row Modal — rendered outside viewer so it stacks on top */}
    {addRowOpen && (
      <AddRowModal
        tableName={tableName}
        columns={schemaColumns}
        onClose={() => setAddRowOpen(false)}
        onSuccess={refresh}
      />
    )}
    </>
  );
}
