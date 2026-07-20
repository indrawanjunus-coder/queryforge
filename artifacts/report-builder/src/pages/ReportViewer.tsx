import React, { useState, useEffect } from 'react';
import { useRoute, Link } from 'wouter';
import { useGetReport, useRunReport, useListReportRuns } from '@workspace/api-client-react';
import {
  Play, ArrowLeft, Clock, AlertTriangle, CheckCircle2, ChevronDown, ChevronRight,
  FileCode, RefreshCcw, Database, UserCheck, CalendarDays, CalendarRange,
  SlidersHorizontal, X, AlignLeft, LayoutDashboard,
} from 'lucide-react';
import { format } from 'date-fns';
import { ExportButtons } from '../components/ExportButtons';
import { AssignReportModal } from '../components/AssignReportModal';
import { useAuth, canAssign, canCreate } from '../context/AuthContext';
import LaporanPemasukanBahanBaku from './LaporanPemasukanBahanBaku';

const CUSTOM_LAPORAN_BB = '__laporan_pemasukan_bahan_baku';
const MONTHS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];

/** Shape of a runtime filter definition saved on the report */
interface RuntimeFilterDef {
  id: string;
  label: string;
  tableAlias: string;
  columnName: string;
  filterKind: 'field' | 'date-range' | 'month-year';
  operator?: string;
  required?: boolean;
}

/** Shape of user-filled values for a runtime filter */
interface RuntimeFilterValue {
  id: string;
  tableAlias: string;
  columnName: string;
  filterKind: 'field' | 'date-range' | 'month-year';
  operator?: string;
  value?: string;
  dateFrom?: string;
  dateTo?: string;
  dateMonth?: number;
  dateYear?: number;
}

export default function ReportViewer() {
  const [, params] = useRoute('/reports/:id/run');
  const reportId = Number(params?.id);
  const { user } = useAuth();

  const { data: report, isLoading: isReportLoading } = useGetReport(reportId, {
    query: { enabled: !!reportId }
  });
  const { data: runsHistory, refetch: refetchHistory } = useListReportRuns(reportId, {
    query: { enabled: !!reportId }
  });
  const runReport = useRunReport();

  const [results, setResults]           = useState<any>(null);
  const [showSql, setShowSql]           = useState(false);
  const [hasRunInitially, setHasRunInitially] = useState(false);
  const [showAssign, setShowAssign]     = useState(false);

  // Runtime filter values — keyed by filter id
  const [filterValues, setFilterValues] = useState<Record<string, Partial<RuntimeFilterValue>>>({});

  const configuredFilters: RuntimeFilterDef[] = ((report as any)?.runtimeFilters ?? []);

  // Update a single field in one filter's values
  const setFilterField = (id: string, patch: Partial<RuntimeFilterValue>) => {
    setFilterValues(prev => ({ ...prev, [id]: { ...(prev[id] ?? {}), ...patch } }));
  };

  // Build the runtimeFilterValues array for the run payload
  const buildRuntimeFilterValues = (): RuntimeFilterValue[] => {
    return configuredFilters
      .map(rf => ({
        id: rf.id,
        tableAlias: rf.tableAlias,
        columnName: rf.columnName,
        filterKind: rf.filterKind,
        operator: rf.operator,
        ...(filterValues[rf.id] ?? {}),
      }))
      .filter(rfv => {
        if (rfv.filterKind === 'field')      return !!rfv.value;
        if (rfv.filterKind === 'date-range') return !!(rfv.dateFrom || rfv.dateTo);
        if (rfv.filterKind === 'month-year') return !!(rfv.dateMonth || rfv.dateYear);
        return false;
      });
  };

  // Check required filters are filled
  const missingRequired = configuredFilters.filter(rf => {
    if (!rf.required) return false;
    const v = filterValues[rf.id] ?? {};
    if (rf.filterKind === 'field')      return !v.value;
    if (rf.filterKind === 'date-range') return !(v as any).dateFrom && !(v as any).dateTo;
    if (rf.filterKind === 'month-year') return !(v as any).dateMonth && !(v as any).dateYear;
    return false;
  });

  const handleRun = () => {
    if (missingRequired.length) return;
    setResults(null);
    const payload: any = { limit: report?.limitRows ?? 1000 };
    const rfvs = buildRuntimeFilterValues();
    if (rfvs.length) payload.runtimeFilterValues = rfvs;
    runReport.mutate({ id: reportId, data: payload }, {
      onSuccess: (data) => { setResults(data); refetchHistory(); }
    });
  };

  // Auto-run on load (unless custom laporan or has required unfilled filters)
  useEffect(() => {
    if (!reportId || !report || hasRunInitially) return;
    if ((report.tables as any[])?.[0]?.tableName === CUSTOM_LAPORAN_BB) return;
    const hasRequired = ((report as any).runtimeFilters ?? []).some((rf: any) => rf.required);
    if (hasRequired) return; // wait for user to fill required filters
    setHasRunInitially(true);
    const payload: any = { limit: report?.limitRows ?? 1000 };
    runReport.mutate({ id: reportId, data: payload }, {
      onSuccess: (data) => { setResults(data); refetchHistory(); }
    });
  }, [reportId, report, hasRunInitially]);

  if (isReportLoading) return (
    <div className="flex h-screen items-center justify-center bg-background">
      <RefreshCcw className="animate-spin text-primary w-8 h-8" />
    </div>
  );

  if (!report) return (
    <div className="p-8 flex flex-col items-center justify-center h-full">
      <AlertTriangle className="text-destructive w-12 h-12 mb-4" />
      <h2 className="text-xl font-bold">Report tidak ditemukan</h2>
      <Link href="/reports" className="mt-4 text-primary hover:underline">Kembali ke Reports</Link>
    </div>
  );

  // Custom laporan: delegate entirely to the dedicated component
  if ((report.tables as any[])?.[0]?.tableName === CUSTOM_LAPORAN_BB) {
    return <LaporanPemasukanBahanBaku />;
  }

  const hasConfiguredFilters = configuredFilters.length > 0;

  return (
    <div className="flex h-screen bg-background overflow-hidden font-sans">
      <div className="flex-1 flex flex-col min-w-0 border-r border-border relative z-10">

        {/* ── Header ──────────────────────────────────────────────────── */}
        <header className="h-auto min-h-16 border-b border-border bg-card px-6 py-3 flex flex-wrap items-center gap-3 shrink-0 shadow-sm z-20">
          <Link href="/reports" className="text-muted-foreground hover:text-foreground transition-colors mr-1">
            <ArrowLeft size={18} />
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold text-foreground truncate">{report.name}</h1>
            {report.description && <p className="text-xs text-muted-foreground truncate">{report.description}</p>}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {results?.rows?.length > 0 && (
              <ExportButtons columns={results.columns} rows={results.rows} filename={report.name} />
            )}
            {user && canAssign(user.role) && (
              <button onClick={() => setShowAssign(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-border rounded-lg hover:bg-muted transition-all text-muted-foreground hover:text-foreground">
                <UserCheck size={13} /> Assign
              </button>
            )}
            {user && canCreate(user.role) && (
              <Link href={`/reports/${reportId}/layout`}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-border rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
                <LayoutDashboard size={13} /> Layout
              </Link>
            )}
            {user && canAssign(user.role) && (
              <Link href={`/reports/${reportId}/edit`}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-border rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
                Edit Query
              </Link>
            )}
            <button
              onClick={handleRun}
              disabled={runReport.isPending || missingRequired.length > 0}
              title={missingRequired.length > 0 ? `Lengkapi filter wajib: ${missingRequired.map(r => r.label).join(', ')}` : ''}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-semibold hover:bg-primary/90 transition-all shadow-md disabled:opacity-60 disabled:cursor-not-allowed">
              {runReport.isPending ? <RefreshCcw size={15} className="animate-spin" /> : <Play size={15} className="ml-0.5" />}
              {runReport.isPending ? 'Menjalankan...' : 'Jalankan'}
            </button>
          </div>
        </header>

        {/* ── Runtime Filters Panel ────────────────────────────────────── */}
        {hasConfiguredFilters && (
          <div className="border-b border-border bg-gradient-to-r from-primary/5 to-transparent px-6 py-4 shrink-0">
            <div className="flex items-center gap-2 mb-3">
              <SlidersHorizontal size={14} className="text-primary" />
              <span className="text-xs font-bold text-foreground uppercase tracking-wider">Filter</span>
              {missingRequired.length > 0 && (
                <span className="text-xs bg-amber-100 text-amber-700 border border-amber-300 px-2 py-0.5 rounded-full font-semibold">
                  {missingRequired.length} filter wajib belum diisi
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-end gap-4">
              {configuredFilters.map(rf => (
                <RuntimeFilterControl
                  key={rf.id}
                  def={rf}
                  value={filterValues[rf.id] ?? {}}
                  onChange={patch => setFilterField(rf.id, patch)}
                />
              ))}
              {/* Reset button */}
              {Object.values(filterValues).some(v => Object.values(v).some(Boolean)) && (
                <button
                  onClick={() => setFilterValues({})}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-2 rounded-lg hover:bg-muted transition-colors self-end mb-0.5"
                >
                  <X size={13} /> Reset semua
                </button>
              )}
            </div>
          </div>
        )}

        {/* ── Results ─────────────────────────────────────────────────── */}
        <main className="flex-1 overflow-auto p-4">
          {runReport.isPending ? (
            <div className="flex flex-col h-full items-center justify-center gap-4 text-muted-foreground">
              <RefreshCcw size={40} className="animate-spin text-primary opacity-60" />
              <p className="text-sm font-medium animate-pulse">Menjalankan query...</p>
            </div>
          ) : results ? (
            <div className="space-y-4">
              {/* Meta bar */}
              <div className="flex items-center flex-wrap gap-3">
                <div className={`flex items-center gap-1.5 text-sm font-semibold ${results.error ? 'text-destructive' : 'text-emerald-600'}`}>
                  {results.error ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
                  {results.error ? 'Gagal' : `${results.rowCount?.toLocaleString()} baris`}
                </div>
                <span className="text-xs font-mono bg-muted px-2 py-0.5 rounded text-muted-foreground">{results.executionMs}ms</span>
                <button onClick={() => setShowSql(v => !v)}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-1 border border-border rounded transition-colors">
                  <FileCode size={12} />{showSql ? 'Sembunyikan' : 'Lihat'} SQL
                </button>
              </div>

              {showSql && (
                <pre className="bg-muted/60 border border-border rounded-xl p-4 text-xs font-mono text-foreground overflow-x-auto whitespace-pre-wrap">
                  {results.sql}
                </pre>
              )}

              {results.error ? (
                <div className="bg-destructive/10 border border-destructive/20 rounded-xl p-5 text-destructive text-sm">
                  <strong>Error:</strong> {results.error}
                </div>
              ) : (
                <LayoutTable results={results} layoutConfig={(report as any).layoutConfig} />
              )}
            </div>
          ) : (
            <div className="flex flex-col h-full items-center justify-center text-muted-foreground">
              {missingRequired.length > 0 ? (
                <>
                  <SlidersHorizontal size={48} className="mb-4 opacity-20" />
                  <p className="text-lg font-medium">Lengkapi filter terlebih dahulu</p>
                  <p className="text-sm mt-1">
                    Filter wajib: <strong>{missingRequired.map(r => r.label).join(', ')}</strong>
                  </p>
                </>
              ) : (
                <>
                  <Database size={64} className="mb-4 opacity-10" />
                  <p className="text-lg font-medium">Siap menjalankan query.</p>
                  {hasConfiguredFilters && <p className="text-sm mt-1 opacity-70">Atur filter di atas lalu tekan Jalankan.</p>}
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {/* ── Sidebar: Run History ─────────────────────────────────────── */}
      <div className="w-72 bg-card flex flex-col shrink-0 border-l border-border z-0 shadow-[-4px_0_15px_-3px_rgba(0,0,0,0.05)]">
        <div className="p-5 font-bold border-b border-border text-foreground flex items-center gap-2 tracking-tight">
          <Clock size={18} className="text-primary" />Riwayat Eksekusi
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-muted/10">
          {!runsHistory?.length ? (
            <div className="text-sm text-muted-foreground text-center mt-10">Belum ada eksekusi.</div>
          ) : runsHistory?.map(run => (
            <div key={run.id} className="bg-card border border-border hover:border-primary/30 rounded-xl p-4 text-sm shadow-sm transition-colors">
              <div className="flex items-center justify-between mb-2">
                <div className={`flex items-center gap-1.5 font-bold ${run.success ? 'text-emerald-600' : 'text-destructive'}`}>
                  {run.success ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                  {run.success ? 'Berhasil' : 'Gagal'}
                </div>
                <span className="text-muted-foreground text-xs font-mono bg-muted px-1.5 py-0.5 rounded">{run.executionMs}ms</span>
              </div>
              <div className="text-muted-foreground text-xs mb-2 font-medium">
                {format(new Date(run.executedAt), 'dd MMM yyyy • HH:mm:ss')}
              </div>
              {run.success
                ? <div className="text-foreground font-mono text-xs font-semibold">{run.rowCount?.toLocaleString()} baris</div>
                : <div className="text-destructive/80 text-xs line-clamp-2">{run.error}</div>}
            </div>
          ))}
        </div>
      </div>

      {/* Assign Modal */}
      {showAssign && (
        <AssignReportModal reportId={reportId} reportName={report.name} onClose={() => setShowAssign(false)} />
      )}
    </div>
  );
}

// ── LayoutTable — renders results respecting layout_config ────────────────
function fmtCell(value: any, format = 'text'): string {
  if (value === null || value === undefined) return '';
  if (format === 'number')   return isNaN(+value) ? String(value) : new Intl.NumberFormat('id-ID').format(+value);
  if (format === 'decimal2') return isNaN(+value) ? String(value) : new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(+value);
  return String(value);
}

function LayoutHeaderEl({ el }: { el: any }) {
  switch (el.type) {
    case 'static-text':
      return (
        <div className={`${
          el.size === 'sm' ? 'text-sm' : el.size === 'lg' ? 'text-xl' : el.size === 'xl' ? 'text-2xl' : 'text-base'
        } ${el.bold ? 'font-bold' : 'font-medium'} text-foreground`}>
          {el.text}
        </div>
      );
    case 'logo':
      return (
        <div className={el.align === 'center' ? 'text-center' : el.align === 'right' ? 'text-right' : 'text-left'}>
          {el.dataUrl
            ? <img src={el.dataUrl} alt="logo" style={{ height: el.height ?? 60, display: 'inline-block' }} className="rounded" />
            : null
          }
        </div>
      );
    case 'divider': return <hr className="border-border" />;
    case 'spacer':  return <div style={{ height: el.height ?? 16 }} />;
    case 'print-date':
      return (
        <p className="text-sm text-muted-foreground">
          {el.label || 'Dicetak pada:'} {new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}
        </p>
      );
    default: return null;
  }
}

function LayoutTable({ results, layoutConfig }: { results: any; layoutConfig: any }) {
  const elements: any[] = layoutConfig?.elements ?? [];
  const columnEls = elements.filter(e => e.type === 'column');
  const headerEls = elements.filter(e => e.type !== 'column');

  // Determine display columns. If layout has column elements, use them filtered to keys that
  // exist in results. If the filter yields zero matches (stale config), fall back to all
  // result columns so the table is never silently blank.
  const matchedLayoutCols = columnEls.length > 0
    ? columnEls
        .filter((ce: any) => results.columns.includes(ce.columnKey))
        .map((ce: any) => ({
          key: ce.columnKey,
          label: ce.label || ce.columnKey,
          align: ce.align || 'left',
          format: ce.format || 'text',
          fromLayout: true,
        }))
    : [];
  const displayCols = matchedLayoutCols.length > 0
    ? matchedLayoutCols
    : results.columns.map((col: string) => ({ key: col, label: col, align: 'left', format: 'text', fromLayout: false }));
  const layoutActive = matchedLayoutCols.length > 0;
  const staleLayout = columnEls.length > 0 && matchedLayoutCols.length === 0;

  return (
    <div className="space-y-3">
      {/* Non-column elements above table */}
      {headerEls.length > 0 && (
        <div className="space-y-2 bg-card border border-border rounded-xl p-4 shadow-sm">
          {headerEls.map((el: any, i: number) => <LayoutHeaderEl key={i} el={el} />)}
        </div>
      )}

      {/* Data table */}
      <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-auto max-h-[calc(100vh-320px)]">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-muted sticky top-0 z-10">
              <tr>
                {displayCols.map((col: any) => (
                  <th key={col.key}
                    className={`px-4 py-3 font-semibold text-muted-foreground border-b border-border ${
                      col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left'
                    }`}>
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {results.rows.map((row: any, i: number) => (
                <tr key={i} className={i % 2 === 0 ? 'bg-background' : 'bg-muted/20'}>
                  {displayCols.map((col: any) => (
                    <td key={col.key}
                      className={`px-4 py-2.5 text-foreground font-mono ${
                        col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left'
                      }`}>
                      {row[col.key] === null || row[col.key] === undefined
                        ? <span className="text-muted-foreground italic">null</span>
                        : fmtCell(row[col.key], col.format)
                      }
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {staleLayout && (
          <div className="px-4 py-2 bg-amber-50 border-t border-amber-200 text-[11px] text-amber-700 flex items-center gap-1.5">
            ⚠️ Konfigurasi kolom di layout tidak cocok dengan hasil query. Menampilkan semua kolom. Perbarui layout di halaman Atur Layout.
          </div>
        )}
        {layoutActive && (
          <div className="px-4 py-1.5 bg-muted/20 border-t border-border text-[10px] text-muted-foreground">
            Layout aktif · {displayCols.length} kolom ditampilkan
          </div>
        )}
      </div>
    </div>
  );
}

// ── RuntimeFilterControl ──────────────────────────────────────────────────
function RuntimeFilterControl({
  def, value, onChange,
}: {
  def: RuntimeFilterDef;
  value: Partial<RuntimeFilterValue>;
  onChange: (patch: Partial<RuntimeFilterValue>) => void;
}) {
  const isRequired = def.required;
  const labelEl = (
    <label className="text-xs font-semibold text-foreground mb-1 block flex items-center gap-1">
      {def.filterKind === 'field'      && <AlignLeft size={11} className="text-primary" />}
      {def.filterKind === 'date-range' && <CalendarRange size={11} className="text-primary" />}
      {def.filterKind === 'month-year' && <CalendarDays size={11} className="text-primary" />}
      {def.label || def.columnName}
      {isRequired && <span className="text-destructive text-xs">*</span>}
    </label>
  );

  const inputClass = "px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 bg-background min-w-[140px]";

  if (def.filterKind === 'field') {
    return (
      <div className="flex flex-col gap-1">
        {labelEl}
        <div className="flex items-center gap-1">
          <span className="text-xs font-mono text-primary bg-primary/10 px-2 py-2 rounded-lg border border-primary/20">
            {def.operator || '='}
          </span>
          <input
            type="text"
            value={(value as any).value ?? ''}
            onChange={e => onChange({ value: e.target.value })}
            placeholder={`Nilai ${def.label || def.columnName}`}
            className={inputClass}
          />
        </div>
      </div>
    );
  }

  if (def.filterKind === 'date-range') {
    return (
      <div className="flex flex-col gap-1">
        {labelEl}
        <div className="flex items-center gap-2">
          <input type="date" value={(value as any).dateFrom ?? ''}
            onChange={e => onChange({ dateFrom: e.target.value })}
            className={inputClass} />
          <span className="text-xs text-muted-foreground font-semibold">s/d</span>
          <input type="date" value={(value as any).dateTo ?? ''}
            onChange={e => onChange({ dateTo: e.target.value })}
            className={inputClass} />
        </div>
      </div>
    );
  }

  if (def.filterKind === 'month-year') {
    return (
      <div className="flex flex-col gap-1">
        {labelEl}
        <div className="flex items-center gap-2">
          <select
            value={(value as any).dateMonth ?? ''}
            onChange={e => onChange({ dateMonth: Number(e.target.value) || undefined })}
            className={inputClass + ' min-w-[120px]'}
          >
            <option value="">Semua bulan</option>
            {MONTHS.map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
          </select>
          <select
            value={(value as any).dateYear ?? ''}
            onChange={e => onChange({ dateYear: Number(e.target.value) || undefined })}
            className={inputClass + ' min-w-[90px]'}
          >
            <option value="">Semua tahun</option>
            {Array.from({ length: 10 }, (_, i) => new Date().getFullYear() - i).map(y => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
      </div>
    );
  }

  return null;
}
