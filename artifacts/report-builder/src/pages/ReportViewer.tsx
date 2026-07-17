import React, { useState, useEffect } from 'react';
import { useRoute, Link } from 'wouter';
import { useGetReport, useRunReport, useListReportRuns } from '@workspace/api-client-react';
import { Play, ArrowLeft, Clock, AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, FileCode, RefreshCcw, Database, UserCheck, CalendarDays, X } from 'lucide-react';
import { format } from 'date-fns';
import { ExportButtons } from '../components/ExportButtons';
import { AssignReportModal } from '../components/AssignReportModal';
import { useAuth, canAssign } from '../context/AuthContext';
import LaporanPemasukanBahanBaku from './LaporanPemasukanBahanBaku';

const CUSTOM_LAPORAN_BB = '__laporan_pemasukan_bahan_baku';

const MONTHS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];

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

  // Date filter state
  const [showDateFilter, setShowDateFilter] = useState(false);
  const [dateFilterType, setDateFilterType] = useState<'range'|'month-year'>('range');
  const [dateFrom, setDateFrom]         = useState('');
  const [dateTo, setDateTo]             = useState('');
  const [dateMonth, setDateMonth]       = useState(new Date().getMonth() + 1);
  const [dateYear, setDateYear]         = useState(new Date().getFullYear());
  const [dateAlias, setDateAlias]       = useState('');
  const [dateColumn, setDateColumn]     = useState('');

  // Collect date columns from report fields
  const dateFields = report ? ((report.fields as any[]) || []).filter((f: any) =>
    ['date','timestamp','created_date','updated_date','tgl','tanggal'].some(k =>
      f.columnName?.toLowerCase().includes(k) || f.alias?.toLowerCase().includes('tgl') || f.alias?.toLowerCase().includes('date')
    )
  ) : [];

  const buildRunPayload = () => {
    const base: any = { limit: report?.limitRows ?? 1000 };
    if (showDateFilter && dateAlias && dateColumn) {
      base.dateFilterAlias  = dateAlias;
      base.dateFilterColumn = dateColumn;
      base.dateFilterType   = dateFilterType;
      if (dateFilterType === 'range') {
        if (dateFrom) base.dateFrom = dateFrom;
        if (dateTo)   base.dateTo   = dateTo;
      } else {
        base.dateMonth = dateMonth;
        base.dateYear  = dateYear;
      }
    }
    return base;
  };

  const handleRun = () => {
    setResults(null);
    runReport.mutate({ id: reportId, data: buildRunPayload() }, {
      onSuccess: (data) => { setResults(data); refetchHistory(); }
    });
  };

  useEffect(() => {
    if (reportId && report && !hasRunInitially) {
      // Skip auto-run for custom laporan types — they handle their own data fetching
      if ((report.tables as any[])?.[0]?.tableName === CUSTOM_LAPORAN_BB) return;
      setHasRunInitially(true);
      handleRun();
    }
  }, [reportId, report, hasRunInitially]);

  // Pre-select first date field if available
  useEffect(() => {
    if (dateFields.length > 0 && !dateAlias) {
      setDateAlias(dateFields[0].tableAlias || '');
      setDateColumn(dateFields[0].columnName || '');
    }
  }, [report]);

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

  // All date-type fields from the selected tables for the filter picker
  const allFields = ((report.fields as any[]) || []);

  return (
    <div className="flex h-screen bg-background overflow-hidden font-sans">
      <div className="flex-1 flex flex-col min-w-0 border-r border-border relative z-10">
        {/* Header */}
        <header className="h-auto min-h-16 border-b border-border bg-card px-6 py-3 flex flex-wrap items-center gap-3 shrink-0 shadow-sm z-20">
          <Link href="/reports" className="text-muted-foreground hover:text-foreground transition-colors mr-1">
            <ArrowLeft size={18} />
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="text-base font-bold text-foreground truncate">{report.name}</h1>
            {report.description && <p className="text-xs text-muted-foreground truncate">{report.description}</p>}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {/* Export buttons (only when results available) */}
            {results?.rows?.length > 0 && (
              <ExportButtons columns={results.columns} rows={results.rows} filename={report.name} />
            )}
            {/* Date filter toggle */}
            <button onClick={() => setShowDateFilter(v => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border rounded-lg transition-all ${showDateFilter ? 'bg-primary/10 border-primary/40 text-primary' : 'border-border text-muted-foreground hover:text-foreground hover:border-border'}`}>
              <CalendarDays size={13} /> Filter Tanggal
            </button>
            {/* Assign (admin/manager) */}
            {user && canAssign(user.role) && (
              <button onClick={() => setShowAssign(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-border rounded-lg hover:bg-muted transition-all text-muted-foreground hover:text-foreground">
                <UserCheck size={13} /> Assign
              </button>
            )}
            {/* Edit (admin/manager) */}
            {user && canAssign(user.role) && (
              <Link href={`/reports/${reportId}/edit`}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-border rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
                Edit Query
              </Link>
            )}
            <button onClick={handleRun} disabled={runReport.isPending}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm font-semibold hover:bg-primary/90 transition-all shadow-md disabled:opacity-60">
              {runReport.isPending ? <RefreshCcw size={15} className="animate-spin" /> : <Play size={15} className="ml-0.5" />}
              {runReport.isPending ? 'Menjalankan...' : 'Jalankan'}
            </button>
          </div>
        </header>

        {/* Date Filter Panel */}
        {showDateFilter && (
          <div className="border-b border-border bg-muted/30 px-6 py-4">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label className="text-xs font-semibold text-foreground mb-1 block">Kolom Tanggal</label>
                <select value={`${dateAlias}.${dateColumn}`}
                  onChange={e => { const [a, c] = e.target.value.split('.'); setDateAlias(a); setDateColumn(c); }}
                  className="px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 bg-background">
                  <option value=".">-- Pilih kolom --</option>
                  {allFields.map((f: any, i: number) => (
                    <option key={i} value={`${f.tableAlias}.${f.columnName}`}>{f.alias || f.columnName}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-foreground mb-1 block">Tipe Filter</label>
                <div className="flex rounded-lg border border-border overflow-hidden">
                  {(['range','month-year'] as const).map(t => (
                    <button key={t} onClick={() => setDateFilterType(t)}
                      className={`px-3 py-2 text-xs font-semibold transition-colors ${dateFilterType === t ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-muted'}`}>
                      {t === 'range' ? '📅 Range Tanggal' : '🗓 Bulan & Tahun'}
                    </button>
                  ))}
                </div>
              </div>
              {dateFilterType === 'range' ? (
                <>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1 block">Dari Tanggal</label>
                    <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
                      className="px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 bg-background" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1 block">Sampai Tanggal</label>
                    <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
                      className="px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 bg-background" />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1 block">Bulan</label>
                    <select value={dateMonth} onChange={e => setDateMonth(Number(e.target.value))}
                      className="px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 bg-background">
                      {MONTHS.map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1 block">Tahun</label>
                    <select value={dateYear} onChange={e => setDateYear(Number(e.target.value))}
                      className="px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 bg-background">
                      {Array.from({length: 10}, (_, i) => new Date().getFullYear() - i).map(y => <option key={y}>{y}</option>)}
                    </select>
                  </div>
                </>
              )}
              <button onClick={() => setShowDateFilter(false)}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-2 rounded-lg hover:bg-muted transition-colors">
                <X size={14} /> Reset
              </button>
            </div>
          </div>
        )}

        {/* Results */}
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
                <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                  <div className="overflow-auto max-h-[calc(100vh-320px)]">
                    <table className="w-full text-left text-xs whitespace-nowrap">
                      <thead className="bg-muted sticky top-0 z-10">
                        <tr>
                          {results.columns.map((col: string) => (
                            <th key={col} className="px-4 py-3 font-semibold text-muted-foreground border-b border-border">{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {results.rows.map((row: any, i: number) => (
                          <tr key={i} className={i % 2 === 0 ? 'bg-background' : 'bg-muted/20'}>
                            {results.columns.map((col: string) => (
                              <td key={col} className="px-4 py-2.5 text-foreground font-mono">
                                {row[col] === null || row[col] === undefined
                                  ? <span className="text-muted-foreground italic">null</span>
                                  : String(row[col])}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col h-full items-center justify-center text-muted-foreground">
              <Database size={64} className="mb-4 opacity-10" />
              <p className="text-lg font-medium">Siap menjalankan query.</p>
            </div>
          )}
        </main>
      </div>

      {/* Sidebar: Run History */}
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
