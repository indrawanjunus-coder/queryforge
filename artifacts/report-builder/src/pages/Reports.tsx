import React, { useState } from 'react';
import { Link } from 'wouter';
import { useListReports, useDeleteReport, getListReportsQueryKey, getGetReportsSummaryQueryKey } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Search, Plus, Play, Edit2, Trash2, FileText, Database } from 'lucide-react';
import { toast } from 'sonner';

export default function Reports() {
  const { data: reports, isLoading } = useListReports();
  const deleteReport = useDeleteReport();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');

  const handleDelete = async (id: number, name: string) => {
    if (!confirm(`Are you sure you want to delete report "${name}"?`)) return;
    
    deleteReport.mutate({ id }, {
      onSuccess: () => {
        toast.success('Report deleted successfully');
        queryClient.invalidateQueries({ queryKey: getListReportsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetReportsSummaryQueryKey() });
      },
      onError: () => {
        toast.error('Failed to delete report');
      }
    });
  };

  const filteredReports = reports?.filter(r => 
    r.name.toLowerCase().includes(search.toLowerCase()) || 
    (r.description && r.description.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="p-8 max-w-6xl mx-auto w-full flex flex-col h-[calc(100vh)]">
      <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 shrink-0 gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-3">
            <Database className="text-primary" />
            All Reports
          </h1>
          <p className="text-muted-foreground mt-2 text-base">Manage, edit, and execute your saved database queries.</p>
        </div>
        <Link href="/reports/new" className="bg-primary text-primary-foreground px-5 py-2.5 flex items-center justify-center gap-2 rounded-lg font-semibold hover:bg-primary/90 transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5" data-testid="button-new-report">
          <Plus size={18} />
          Create Report
        </Link>
      </div>

      <div className="flex items-center mb-6 shrink-0 relative group">
        <Search className="absolute left-4 text-muted-foreground group-focus-within:text-primary transition-colors" size={20} />
        <input 
          type="text" 
          placeholder="Search reports by name or description..." 
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="w-full pl-12 pr-4 py-3 bg-card border border-input rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary shadow-sm text-base transition-all"
        />
      </div>

      <div className="bg-card border border-card-border rounded-xl shadow-sm overflow-hidden flex-1 flex flex-col min-h-0 relative">
        <div className="overflow-auto flex-1 h-full relative">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead className="bg-muted text-muted-foreground sticky top-0 z-10 shadow-sm border-b border-border">
              <tr>
                <th className="px-6 py-4 font-semibold tracking-wide uppercase text-xs">Name</th>
                <th className="px-6 py-4 font-semibold tracking-wide uppercase text-xs hidden md:table-cell">Description</th>
                <th className="px-6 py-4 font-semibold tracking-wide uppercase text-xs">Created</th>
                <th className="px-6 py-4 font-semibold tracking-wide uppercase text-xs text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                Array(5).fill(0).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="px-6 py-5"><div className="h-5 bg-muted rounded w-48"></div></td>
                    <td className="px-6 py-5 hidden md:table-cell"><div className="h-5 bg-muted rounded w-72"></div></td>
                    <td className="px-6 py-5"><div className="h-5 bg-muted rounded w-24"></div></td>
                    <td className="px-6 py-5 text-right"><div className="h-9 w-24 bg-muted rounded ml-auto"></div></td>
                  </tr>
                ))
              ) : filteredReports?.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-16 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center">
                      <div className="w-16 h-16 rounded-full bg-muted/50 flex items-center justify-center mb-4">
                        <Search size={28} className="text-muted-foreground/50" />
                      </div>
                      <h3 className="text-lg font-bold text-foreground mb-1">No matches found</h3>
                      <p>Adjust your search to find what you're looking for.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredReports?.map(report => (
                  <tr key={report.id} className="hover:bg-primary/5 transition-colors group">
                    <td className="px-6 py-5 font-semibold text-foreground text-base">
                      <Link href={`/reports/${report.id}/run`} className="hover:text-primary transition-colors flex items-center gap-2">
                        {report.name}
                      </Link>
                    </td>
                    <td className="px-6 py-5 text-muted-foreground max-w-xs truncate hidden md:table-cell">
                      {report.description || <span className="italic opacity-50">No description</span>}
                    </td>
                    <td className="px-6 py-5 text-muted-foreground font-mono text-xs">
                      {format(new Date(report.createdAt), 'MMM dd, yyyy')}
                    </td>
                    <td className="px-6 py-5 text-right">
                      <div className="flex items-center justify-end gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        <Link href={`/reports/${report.id}/run`} className="p-2 text-sidebar bg-sidebar/10 hover:bg-sidebar/20 rounded-md transition-colors" title="Run Report" data-testid={`run-report-${report.id}`}>
                          <Play size={16} className="ml-0.5" />
                        </Link>
                        <Link href={`/reports/${report.id}/edit`} className="p-2 text-foreground/70 hover:text-foreground hover:bg-muted rounded-md transition-colors" title="Edit" data-testid={`edit-report-${report.id}`}>
                          <Edit2 size={16} />
                        </Link>
                        <button 
                          onClick={() => handleDelete(report.id, report.name)}
                          disabled={deleteReport.isPending}
                          className="p-2 text-destructive/70 hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors disabled:opacity-50"
                          title="Delete"
                          data-testid={`delete-report-${report.id}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
