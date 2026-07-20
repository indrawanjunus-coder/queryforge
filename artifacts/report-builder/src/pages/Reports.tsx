import React, { useState } from 'react';
import { Link } from 'wouter';
import { useListReports, useDeleteReport, getListReportsQueryKey, getGetReportsSummaryQueryKey } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Search, Plus, Play, Edit2, Trash2, FileText, Database, LayoutDashboard } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth, canCreate } from '../context/AuthContext';
import { Pagination } from '../components/Pagination';

export default function Reports() {
  const { data: reports, isLoading } = useListReports();
  const deleteReport = useDeleteReport();
  const queryClient = useQueryClient();
  const [search, setSearch]   = useState('');
  const [page, setPage]       = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const { user } = useAuth();

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`Hapus report "${name}"? Tindakan ini tidak bisa dibatalkan.`)) return;
    deleteReport.mutate({ id }, {
      onSuccess: () => {
        toast.success('Report berhasil dihapus');
        queryClient.invalidateQueries({ queryKey: getListReportsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetReportsSummaryQueryKey() });
      },
      onError: () => toast.error('Gagal menghapus report'),
    });
  };

  const filteredReports = reports?.filter(r =>
    r.name.toLowerCase().includes(search.toLowerCase()) ||
    (r.description && r.description.toLowerCase().includes(search.toLowerCase()))
  );
  const pagedReports  = filteredReports?.slice((page - 1) * pageSize, page * pageSize);
  const totalPages    = Math.ceil((filteredReports?.length ?? 0) / pageSize);

  return (
    <div className="p-8 max-w-6xl mx-auto w-full flex flex-col h-[calc(100vh)]">
      <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 shrink-0 gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-3">
            <Database className="text-primary" />Semua Report
          </h1>
          <p className="text-muted-foreground mt-2 text-base">Kelola dan jalankan query database Anda.</p>
        </div>
        {user && canCreate(user.role) && (
          <Link href="/reports/new"
            className="bg-primary text-primary-foreground px-5 py-2.5 flex items-center justify-center gap-2 rounded-lg font-semibold hover:bg-primary/90 transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5">
            <Plus size={18} />Buat Report
          </Link>
        )}
      </div>

      <div className="flex items-center mb-6 shrink-0 relative group">
        <Search className="absolute left-4 text-muted-foreground group-focus-within:text-primary transition-colors" size={20} />
        <input
          type="text" placeholder="Cari report berdasarkan nama atau deskripsi..."
          value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
          className="w-full pl-12 pr-4 py-3 bg-card border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary shadow-sm text-base transition-all"
        />
      </div>

      <div className="bg-card border border-card-border rounded-xl shadow-sm overflow-hidden flex-1 flex flex-col min-h-0 relative">
        <div className="overflow-auto flex-1 relative">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-muted text-muted-foreground sticky top-0 z-10 shadow-sm border-b border-border">
              <tr>
                <th className="px-6 py-4 font-semibold tracking-wide uppercase text-xs">Nama</th>
                <th className="px-6 py-4 font-semibold tracking-wide uppercase text-xs hidden md:table-cell">Deskripsi</th>
                <th className="px-6 py-4 font-semibold tracking-wide uppercase text-xs">Dibuat</th>
                <th className="px-6 py-4 font-semibold tracking-wide uppercase text-xs text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                Array(5).fill(0).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="px-6 py-5"><div className="h-5 bg-muted rounded w-48" /></td>
                    <td className="px-6 py-5 hidden md:table-cell"><div className="h-5 bg-muted rounded w-72" /></td>
                    <td className="px-6 py-5"><div className="h-5 bg-muted rounded w-24" /></td>
                    <td className="px-6 py-5 text-right"><div className="h-9 w-24 bg-muted rounded ml-auto" /></td>
                  </tr>
                ))
              ) : filteredReports?.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-16 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center">
                      <div className="w-16 h-16 rounded-full bg-muted/50 flex items-center justify-center mb-4">
                        <Search size={28} className="text-muted-foreground/50" />
                      </div>
                      <h3 className="text-lg font-bold text-foreground mb-1">Tidak ada hasil</h3>
                      <p>Coba ubah kata kunci pencarian Anda.</p>
                    </div>
                  </td>
                </tr>
              ) : pagedReports?.map(report => (
                <tr key={report.id} className="hover:bg-primary/5 transition-colors group">
                  <td className="px-6 py-5 font-semibold text-foreground text-base">
                    <Link href={`/reports/${report.id}/run`} className="hover:text-primary transition-colors flex items-center gap-2">
                      {report.name}
                    </Link>
                  </td>
                  <td className="px-6 py-5 text-muted-foreground max-w-xs truncate hidden md:table-cell">
                    {report.description || <span className="italic opacity-50">Tidak ada deskripsi</span>}
                  </td>
                  <td className="px-6 py-5 text-muted-foreground font-mono text-xs">
                    {format(new Date(report.createdAt), 'dd MMM yyyy')}
                  </td>
                  <td className="px-6 py-5 text-right">
                    <div className="flex items-center justify-end gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <Link href={`/reports/${report.id}/run`}
                        className="p-2 text-sidebar bg-sidebar/10 hover:bg-sidebar/20 rounded-md transition-colors" title="Jalankan">
                        <Play size={16} className="ml-0.5" />
                      </Link>
                      {user && canCreate(user.role) && (
                        <>
                          <Link href={`/reports/${report.id}/layout`}
                            className="p-2 text-foreground/70 hover:text-foreground hover:bg-muted rounded-md transition-colors" title="Atur Layout">
                            <LayoutDashboard size={16} />
                          </Link>
                          <Link href={`/reports/${report.id}/edit`}
                            className="p-2 text-foreground/70 hover:text-foreground hover:bg-muted rounded-md transition-colors" title="Edit">
                            <Edit2 size={16} />
                          </Link>
                          <button
                            onClick={() => handleDelete(report.id, report.name)}
                            disabled={deleteReport.isPending}
                            className="p-2 text-destructive/70 hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors disabled:opacity-50"
                            title="Hapus">
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-4 shrink-0">
          <Pagination
            page={page} totalPages={totalPages} total={filteredReports?.length ?? 0}
            pageSize={pageSize} onPageChange={setPage}
            onPageSizeChange={s => { setPageSize(s); setPage(1); }}
          />
        </div>
      </div>
    </div>
  );
}
