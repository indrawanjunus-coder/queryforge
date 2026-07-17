import React, { useState, useEffect } from 'react';
import { useRoute, Link } from 'wouter';
import { useGetReport, useRunReport, useListReportRuns } from '@workspace/api-client-react';
import { Play, ArrowLeft, Clock, AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, FileCode, RefreshCcw, Database } from 'lucide-react';
import { format } from 'date-fns';

export default function ReportViewer() {
  const [, params] = useRoute('/reports/:id/run');
  const reportId = Number(params?.id);

  const { data: report, isLoading: isReportLoading } = useGetReport(reportId, {
    query: { enabled: !!reportId }
  });
  
  const { data: runsHistory, refetch: refetchHistory } = useListReportRuns(reportId, {
    query: { enabled: !!reportId }
  });

  const runReport = useRunReport();
  const [results, setResults] = useState<any>(null);
  const [showSql, setShowSql] = useState(false);
  const [hasRunInitially, setHasRunInitially] = useState(false);

  const handleRun = () => {
    setResults(null);
    runReport.mutate({ id: reportId, data: { limit: 100 } }, {
      onSuccess: (data) => {
        setResults(data);
        refetchHistory();
      }
    });
  };

  useEffect(() => {
    if (reportId && !hasRunInitially && !runReport.isPending && !runReport.isIdle && report) {
      setHasRunInitially(true);
      handleRun();
    }
    // Only want this to trigger when report loads first time
    if (reportId && report && !hasRunInitially) {
      setHasRunInitially(true);
      handleRun();
    }
  }, [reportId, report, hasRunInitially]);

  if (isReportLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <RefreshCcw className="animate-spin text-primary w-8 h-8" />
      </div>
    );
  }

  if (!report) {
    return (
      <div className="p-8 flex flex-col items-center justify-center h-full">
        <AlertTriangle className="text-destructive w-12 h-12 mb-4" />
        <h2 className="text-xl font-bold">Report not found</h2>
        <Link href="/reports" className="mt-4 text-primary hover:underline">Back to Reports</Link>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-background overflow-hidden font-sans">
      <div className="flex-1 flex flex-col min-w-0 border-r border-border relative z-10">
        <header className="h-16 border-b border-border bg-card px-6 flex items-center justify-between shrink-0 shadow-sm z-20">
          <div className="flex items-center gap-4">
            <Link href="/reports" className="p-2 -ml-2 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors">
              <ArrowLeft size={20} />
            </Link>
            <div className="flex flex-col">
              <h1 className="font-bold text-lg text-foreground tracking-tight">
                {report.name}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <Link href={`/reports/${report.id}/edit`} className="text-sm font-semibold px-4 py-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors">
              Edit Query
            </Link>
            <button 
              onClick={handleRun}
              disabled={runReport.isPending}
              className="bg-primary text-primary-foreground px-5 py-2 flex items-center gap-2 rounded-lg font-bold hover:bg-primary/90 transition-all shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
              data-testid="button-run-report"
            >
              {runReport.isPending ? <RefreshCcw size={18} className="animate-spin" /> : <Play size={18} className="ml-0.5" />}
              {runReport.isPending ? 'Executing...' : 'Run Query'}
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-auto bg-muted/30 relative flex flex-col">
          {runReport.isPending && !results ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-background/80 backdrop-blur-sm z-50 animate-in fade-in duration-300">
              <div className="w-16 h-16 relative">
                <div className="absolute inset-0 border-4 border-primary/20 rounded-full"></div>
                <div className="absolute inset-0 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
              </div>
              <p className="text-xl font-bold text-foreground mt-6 tracking-tight">Executing Database Query</p>
              <p className="text-sm text-muted-foreground mt-2">Retrieving fresh results...</p>
            </div>
          ) : null}

          {results?.error ? (
            <div className="m-8 p-6 bg-destructive/5 border-l-4 border-destructive rounded-r-xl shadow-sm flex items-start gap-4">
              <AlertTriangle className="text-destructive shrink-0 mt-1 w-6 h-6" />
              <div className="flex-1 min-w-0">
                <h3 className="text-lg font-bold text-destructive tracking-tight mb-3">SQL Execution Failed</h3>
                <div className="p-4 bg-background/80 rounded-lg text-sm font-mono text-foreground whitespace-pre-wrap border border-destructive/20 overflow-x-auto shadow-inner">
                  {results.error}
                </div>
              </div>
            </div>
          ) : results ? (
            <div className="flex flex-col h-full animate-in fade-in slide-in-from-bottom-4 duration-700">
              <div className="px-6 py-3 border-b border-border bg-card flex flex-wrap items-center justify-between gap-4 text-sm shrink-0 shadow-sm z-10">
                <div className="flex items-center gap-6">
                  <div className="flex items-center gap-2 text-emerald-600 font-semibold bg-emerald-500/10 px-3 py-1 rounded-full">
                    <CheckCircle2 size={16} />
                    Query Success
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground font-medium">
                    <Database size={16} className="text-sidebar" />
                    {results.rowCount.toLocaleString()} rows returned
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground font-mono bg-muted px-2 py-1 rounded">
                    <Clock size={14} />
                    {results.executionMs}ms
                  </div>
                </div>
                {results.sql && (
                  <button 
                    onClick={() => setShowSql(!showSql)} 
                    className="flex items-center gap-1.5 text-primary font-bold hover:bg-primary/10 px-3 py-1.5 rounded-lg transition-colors"
                  >
                    {showSql ? 'Hide SQL' : 'Show SQL'}
                    {showSql ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  </button>
                )}
              </div>

              {showSql && results.sql && (
                <div className="p-5 bg-sidebar text-sidebar-foreground font-mono text-sm border-b border-border shrink-0 overflow-x-auto max-h-64 overflow-y-auto shadow-inner">
                  <pre className="text-primary-foreground/90">{results.sql}</pre>
                </div>
              )}

              <div className="flex-1 overflow-auto p-6">
                {results.columns.length === 0 ? (
                  <div className="text-center py-20 text-muted-foreground">
                    <Database size={48} className="mx-auto mb-4 opacity-20" />
                    No columns returned. Check your field configurations.
                  </div>
                ) : (
                  <div className="inline-block min-w-full align-middle border border-border rounded-xl overflow-hidden shadow-sm bg-card">
                    <table className="min-w-full divide-y divide-border">
                      <thead className="bg-muted">
                        <tr>
                          {results.columns.map((col: string, i: number) => (
                            <th key={col + i} className="px-5 py-3.5 text-left text-xs font-bold text-muted-foreground uppercase tracking-wider sticky top-0 bg-muted border-b border-border z-10 whitespace-nowrap shadow-sm">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="bg-card divide-y divide-border font-mono text-sm">
                        {results.rows.map((row: any, i: number) => (
                          <tr key={i} className="hover:bg-primary/5 transition-colors">
                            {results.columns.map((col: string, j: number) => {
                              const val = row[col];
                              return (
                                <td key={col + j} className="px-5 py-3 whitespace-nowrap text-foreground">
                                  {val === null ? <span className="text-muted-foreground/40 italic">null</span> : String(val)}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {results.rowCount === 0 && (
                      <div className="text-center py-16 text-muted-foreground bg-card">
                        <FileCode size={32} className="mx-auto mb-3 opacity-30" />
                        No data found matching this query.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col h-full items-center justify-center text-muted-foreground">
              <Database size={64} className="mb-4 opacity-10" />
              <p className="text-lg font-medium">Ready to execute query.</p>
            </div>
          )}
        </main>
      </div>

      <div className="w-80 bg-card flex flex-col shrink-0 border-l border-border z-0 shadow-[-4px_0_15px_-3px_rgba(0,0,0,0.05)]">
        <div className="p-5 font-bold border-b border-border text-foreground flex items-center gap-2 tracking-tight">
          <Clock size={18} className="text-primary" />
          Execution History
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-muted/10">
          {runsHistory?.length === 0 ? (
            <div className="text-sm text-muted-foreground text-center mt-10">
              No executions yet. Run the report to see history.
            </div>
          ) : (
            runsHistory?.map(run => (
              <div key={run.id} className="bg-card border border-border hover:border-primary/30 rounded-xl p-4 text-sm shadow-sm transition-colors group">
                <div className="flex items-center justify-between mb-2">
                  <div className={`flex items-center gap-1.5 font-bold ${run.success ? 'text-emerald-600' : 'text-destructive'}`}>
                    {run.success ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                    {run.success ? 'Success' : 'Failed'}
                  </div>
                  <span className="text-muted-foreground text-xs font-mono bg-muted px-1.5 py-0.5 rounded">{run.executionMs}ms</span>
                </div>
                <div className="text-muted-foreground text-xs mb-2 font-medium">
                  {format(new Date(run.executedAt), 'MMM d, yyyy • h:mm:ss a')}
                </div>
                {run.success ? (
                  <div className="text-foreground font-mono text-xs font-semibold">{run.rowCount.toLocaleString()} rows</div>
                ) : (
                  <div className="text-destructive/80 text-xs line-clamp-2 leading-relaxed" title={run.error || 'Error'}>
                    {run.error || 'Execution failed'}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
