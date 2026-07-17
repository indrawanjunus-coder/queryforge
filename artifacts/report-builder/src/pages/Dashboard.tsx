import React from 'react';
import { Link } from 'wouter';
import { useGetReportsSummary } from '@workspace/api-client-react';
import { FileText, Play, Clock, Plus, ArrowRight, Zap, Database } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { useAuth, canCreate } from '../context/AuthContext';

export default function Dashboard() {
  const { data: summary, isLoading, error } = useGetReportsSummary();
  const { user } = useAuth();

  return (
    <div className="p-8 max-w-6xl mx-auto w-full overflow-y-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-10">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight">Analytics Workbench</h1>
          <p className="text-muted-foreground mt-2 text-base">
            Halo, <span className="font-semibold text-foreground">{user?.name}</span> 👋 — pusat kendali database dan laporan Anda.
          </p>
        </div>
        {user && canCreate(user.role) && (
          <Link href="/reports/new"
            className="bg-primary text-primary-foreground px-5 py-2.5 flex items-center justify-center gap-2 rounded-lg font-semibold hover:bg-primary/90 transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5 shrink-0">
            <Plus size={18} />Buat Report
          </Link>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-8 animate-pulse">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="h-32 bg-muted rounded-2xl" />
            <div className="h-32 bg-muted rounded-2xl" />
          </div>
          <div className="h-64 bg-muted rounded-2xl" />
        </div>
      ) : error ? (
        <div className="p-6 bg-destructive/10 text-destructive border border-destructive/20 rounded-xl flex items-center gap-3">
          <Zap className="text-destructive shrink-0" />
          <span className="font-medium">Gagal memuat data dashboard. Periksa koneksi Anda.</span>
        </div>
      ) : (
        <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-700">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-card border border-card-border rounded-2xl p-6 shadow-sm flex items-center gap-6 relative overflow-hidden group">
              <div className="absolute -right-6 -top-6 text-primary/5 group-hover:text-primary/10 transition-colors duration-500 pointer-events-none">
                <Database size={120} />
              </div>
              <div className="w-16 h-16 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0 relative z-10">
                <FileText size={32} />
              </div>
              <div className="relative z-10">
                <div className="text-5xl font-extrabold text-foreground tracking-tight">{summary?.totalReports || 0}</div>
                <div className="text-sm font-semibold text-muted-foreground uppercase tracking-widest mt-1">Total Report</div>
              </div>
            </div>
            <div className="bg-card border border-card-border rounded-2xl p-6 shadow-sm flex items-center gap-6 relative overflow-hidden group">
              <div className="absolute -right-6 -top-6 text-sidebar/5 group-hover:text-sidebar/10 transition-colors duration-500 pointer-events-none">
                <Play size={120} />
              </div>
              <div className="w-16 h-16 rounded-xl bg-sidebar text-sidebar-foreground flex items-center justify-center shrink-0 relative z-10 shadow-inner">
                <Play size={32} className="ml-1" />
              </div>
              <div className="relative z-10">
                <div className="text-5xl font-extrabold text-foreground tracking-tight">{summary?.totalRuns || 0}</div>
                <div className="text-sm font-semibold text-muted-foreground uppercase tracking-widest mt-1">Total Eksekusi</div>
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold text-foreground tracking-tight flex items-center gap-2">
                <Clock className="text-primary" size={20} />Aktivitas Terbaru
              </h2>
              <Link href="/reports" className="text-sm text-primary hover:text-primary/80 flex items-center gap-1 font-semibold transition-colors bg-primary/5 px-3 py-1.5 rounded-full">
                Lihat semua <ArrowRight size={14} />
              </Link>
            </div>

            {summary?.recentReports && summary.recentReports.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {summary.recentReports.map(report => (
                  <Link key={report.id} href={`/reports/${report.id}/run`} className="group block h-full">
                    <div className="bg-card border border-card-border rounded-xl p-6 shadow-sm hover:shadow-md hover:border-primary/40 transition-all duration-200 h-full flex flex-col relative overflow-hidden">
                      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary/0 via-primary/0 to-primary/0 group-hover:from-primary/50 group-hover:via-primary group-hover:to-primary/50 transition-all duration-500" />
                      <h3 className="font-bold text-lg text-foreground group-hover:text-primary transition-colors tracking-tight line-clamp-1">{report.name}</h3>
                      <p className="text-muted-foreground text-sm mt-3 flex-1 line-clamp-2 leading-relaxed">
                        {report.description || 'Tidak ada deskripsi.'}
                      </p>
                      <div className="flex items-center gap-2 mt-5 text-xs text-muted-foreground font-mono bg-muted/50 w-fit px-2.5 py-1 rounded">
                        <Clock size={12} className="text-primary/70" />
                        {formatDistanceToNow(new Date(report.updatedAt), { addSuffix: true })}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="text-center p-16 bg-card border border-card-border border-dashed rounded-2xl flex flex-col items-center shadow-sm">
                <div className="w-20 h-20 rounded-full bg-muted flex items-center justify-center mb-6">
                  <FileText size={40} className="text-muted-foreground/50" />
                </div>
                <h3 className="text-xl font-bold text-foreground mb-2">Belum ada report</h3>
                <p className="text-muted-foreground mb-6 max-w-md">
                  {user && canCreate(user.role)
                    ? 'Mulai dengan membuat report baru.'
                    : 'Belum ada report yang di-assign untuk Anda.'}
                </p>
                {user && canCreate(user.role) && (
                  <Link href="/reports/new"
                    className="bg-primary text-primary-foreground px-6 py-2.5 rounded-lg font-semibold shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all">
                    Buat Report Pertama
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
