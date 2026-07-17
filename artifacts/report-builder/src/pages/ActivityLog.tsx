import React, { useState, useEffect, useCallback } from "react";
import {
  Activity, Search, Filter, RefreshCcw, ChevronLeft, ChevronRight,
  LogIn, LogOut, FileText, Users, ShieldCheck, Database,
  Settings, AlertCircle, Loader2, Download, X,
} from "lucide-react";
import { toast } from "sonner";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

interface LogEntry {
  id: number; user_id: number | null; user_name: string | null;
  action: string; category: string; entity_type: string | null;
  entity_id: string | null; entity_name: string | null;
  details: Record<string, unknown> | null;
  ip_address: string | null; created_at: string;
}
interface LogsResponse {
  logs: LogEntry[]; total: number; page: number; limit: number; totalPages: number;
}
interface LogUser { user_id: number; user_name: string; }

async function api(path: string) {
  const r = await fetch(`${BASE}/api${path}`, { credentials: "include" });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "Error");
  return d;
}

/* ── Category config ──────────────────────────────────────────────────────── */
const CATEGORIES = [
  { key: "",         label: "Semua",    icon: Activity,    color: "bg-gray-100 text-gray-700"    },
  { key: "auth",     label: "Auth",     icon: LogIn,       color: "bg-blue-100 text-blue-700"    },
  { key: "report",   label: "Report",   icon: FileText,    color: "bg-violet-100 text-violet-700" },
  { key: "user",     label: "User",     icon: Users,       color: "bg-amber-100 text-amber-700"  },
  { key: "role",     label: "Role",     icon: ShieldCheck, color: "bg-pink-100 text-pink-700"    },
  { key: "database", label: "Database", icon: Database,    color: "bg-emerald-100 text-emerald-700" },
  { key: "settings", label: "Setting",  icon: Settings,    color: "bg-orange-100 text-orange-700" },
];

const ACTION_LABELS: Record<string, string> = {
  LOGIN: "Login", LOGIN_FAILED: "Login Gagal", LOGOUT: "Logout",
  CREATE_REPORT: "Buat Report", UPDATE_REPORT: "Ubah Report", DELETE_REPORT: "Hapus Report",
  RUN_REPORT: "Jalankan Report", ASSIGN_REPORT: "Assign Report",
  CREATE_USER: "Buat User", UPDATE_USER: "Ubah User", DELETE_USER: "Hapus User",
  RESET_PASSWORD: "Reset Password", UPDATE_USER_REPORTS: "Ubah Akses Report",
  CREATE_ROLE: "Buat Role", UPDATE_ROLE: "Ubah Role", DELETE_ROLE: "Hapus Role",
  CREATE_TABLE: "Buat Tabel", DROP_TABLE: "Hapus Tabel",
  ADD_COLUMN: "Tambah Kolom", DROP_COLUMN: "Hapus Kolom", IMPORT_CSV: "Import CSV",
  UPDATE_SMTP_SETTINGS: "Ubah SMTP", TEST_SMTP: "Test SMTP",
};

const ACTION_COLOR: Record<string, string> = {
  LOGIN: "bg-blue-100 text-blue-700",
  LOGIN_FAILED: "bg-red-100 text-red-700",
  LOGOUT: "bg-gray-100 text-gray-600",
  CREATE_REPORT: "bg-violet-100 text-violet-700",
  UPDATE_REPORT: "bg-violet-100 text-violet-700",
  DELETE_REPORT: "bg-red-100 text-red-700",
  RUN_REPORT: "bg-indigo-100 text-indigo-700",
  ASSIGN_REPORT: "bg-purple-100 text-purple-700",
  CREATE_USER: "bg-amber-100 text-amber-700",
  UPDATE_USER: "bg-amber-100 text-amber-700",
  DELETE_USER: "bg-red-100 text-red-700",
  RESET_PASSWORD: "bg-orange-100 text-orange-700",
  CREATE_TABLE: "bg-emerald-100 text-emerald-700",
  DROP_TABLE: "bg-red-100 text-red-700",
  ADD_COLUMN: "bg-teal-100 text-teal-700",
  DROP_COLUMN: "bg-red-100 text-red-700",
  IMPORT_CSV: "bg-cyan-100 text-cyan-700",
  UPDATE_SMTP_SETTINGS: "bg-orange-100 text-orange-700",
  TEST_SMTP: "bg-yellow-100 text-yellow-700",
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
}

/* ══════════════════════════════════════════════════════════════════════════ */
export default function ActivityLog() {
  const [data, setData]     = useState<LogsResponse | null>(null);
  const [users, setUsers]   = useState<LogUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<number | null>(null);

  // Filters
  const [category, setCategory] = useState("");
  const [userId, setUserId]     = useState("");
  const [search, setSearch]     = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo]     = useState("");
  const [page, setPage]         = useState(1);
  const [showFilters, setShowFilters] = useState(false);

  const buildQS = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), limit: "50" });
    if (category) p.set("category", category);
    if (userId)   p.set("userId", userId);
    if (search)   p.set("search", search);
    if (dateFrom) p.set("dateFrom", dateFrom);
    if (dateTo)   p.set("dateTo", dateTo);
    return p.toString();
  }, [category, userId, search, dateFrom, dateTo, page]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [d, u] = await Promise.all([
        api(`/logs?${buildQS()}`),
        users.length ? Promise.resolve(users) : api("/logs/users"),
      ]);
      setData(d);
      if (!users.length) setUsers(u);
    } catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  }, [buildQS]);

  useEffect(() => { load(); }, [load]);

  const resetFilters = () => {
    setCategory(""); setUserId(""); setSearch(""); setDateFrom(""); setDateTo(""); setPage(1);
  };

  const hasFilters = category || userId || search || dateFrom || dateTo;

  // Export CSV
  const exportCSV = () => {
    if (!data?.logs.length) return;
    const rows = [
      ["Waktu", "User", "Aksi", "Kategori", "Entitas", "IP"],
      ...data.logs.map(l => [
        formatDate(l.created_at), l.user_name ?? "-", ACTION_LABELS[l.action] ?? l.action,
        l.category, l.entity_name ?? l.entity_id ?? "-", l.ip_address ?? "-",
      ]),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a"); a.href = url;
    a.download = `activity-log-${new Date().toISOString().slice(0,10)}.csv`;
    a.click(); URL.revokeObjectURL(url);
  };

  /* ════════════════════════════════════════════════════════════════════════ */
  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="shrink-0 px-8 pt-8 pb-4 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-3">
            <Activity className="text-primary" /> Log Aktivitas
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Riwayat semua aktivitas yang terjadi di sistem
            {data && <span className="ml-2 font-semibold text-foreground">{data.total.toLocaleString("id-ID")} entri</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={exportCSV} disabled={!data?.logs.length}
            className="flex items-center gap-1.5 text-sm px-3 py-2 border border-border rounded-lg hover:bg-muted disabled:opacity-50 transition-colors">
            <Download size={14} /> Export CSV
          </button>
          <button onClick={load}
            className="flex items-center gap-1.5 text-sm px-3 py-2 border border-border rounded-lg hover:bg-muted transition-colors">
            <RefreshCcw size={14} /> Refresh
          </button>
        </div>
      </div>

      {/* Category chips */}
      <div className="shrink-0 px-8 pb-3 flex gap-2 overflow-x-auto">
        {CATEGORIES.map(c => (
          <button key={c.key} onClick={() => { setCategory(c.key); setPage(1); }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all border ${
              category === c.key
                ? `${c.color} border-transparent shadow-sm`
                : "border-border text-muted-foreground hover:bg-muted"
            }`}>
            <c.icon size={12} />{c.label}
          </button>
        ))}
      </div>

      {/* Search + filter bar */}
      <div className="shrink-0 px-8 pb-4 flex gap-2 items-center">
        <div className="relative flex-1 max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
            placeholder="Cari nama entitas…"
            className="w-full pl-9 pr-3 py-2 border border-border rounded-lg text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
        </div>
        <button onClick={() => setShowFilters(p => !p)}
          className={`flex items-center gap-1.5 text-sm px-3 py-2 border rounded-lg transition-colors ${showFilters || hasFilters ? "border-primary text-primary bg-primary/5" : "border-border hover:bg-muted"}`}>
          <Filter size={14} /> Filter {hasFilters && <span className="w-4 h-4 rounded-full bg-primary text-primary-foreground text-[10px] flex items-center justify-center">!</span>}
        </button>
        {hasFilters && (
          <button onClick={resetFilters} className="flex items-center gap-1 text-xs text-destructive hover:underline">
            <X size={12} /> Reset
          </button>
        )}
      </div>

      {/* Expanded filters */}
      {showFilters && (
        <div className="shrink-0 px-8 pb-4">
          <div className="bg-muted/40 border border-border rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1 block">User</label>
              <select value={userId} onChange={e => { setUserId(e.target.value); setPage(1); }}
                className="w-full px-2 py-1.5 border border-border rounded-lg text-sm bg-background focus:outline-none">
                <option value="">Semua User</option>
                {users.map(u => <option key={u.user_id} value={u.user_id}>{u.user_name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1 block">Dari Tanggal</label>
              <input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setPage(1); }}
                className="w-full px-2 py-1.5 border border-border rounded-lg text-sm bg-background focus:outline-none" />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1 block">Sampai Tanggal</label>
              <input type="date" value={dateTo} onChange={e => { setDateTo(e.target.value); setPage(1); }}
                className="w-full px-2 py-1.5 border border-border rounded-lg text-sm bg-background focus:outline-none" />
            </div>
          </div>
        </div>
      )}

      {/* Log Table */}
      <div className="flex-1 overflow-y-auto px-8 pb-6">
        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
        ) : !data?.logs.length ? (
          <div className="flex flex-col items-center py-20 gap-3 text-muted-foreground">
            <AlertCircle size={40} className="opacity-30" />
            <p className="text-sm">Tidak ada log ditemukan</p>
          </div>
        ) : (
          <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide w-44">Waktu</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">User</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Aksi</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Entitas</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide w-28">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.logs.map(log => (
                  <React.Fragment key={log.id}>
                    <tr
                      className={`hover:bg-muted/20 transition-colors cursor-pointer ${expanded === log.id ? "bg-muted/20" : ""}`}
                      onClick={() => setExpanded(p => p === log.id ? null : log.id)}
                    >
                      <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap font-mono">
                        {formatDate(log.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        {log.user_name ? (
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-[10px] shrink-0">
                              {log.user_name.charAt(0)}
                            </div>
                            <span className="font-medium text-foreground text-xs">{log.user_name}</span>
                          </div>
                        ) : <span className="text-muted-foreground text-xs italic">sistem</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${ACTION_COLOR[log.action] ?? "bg-gray-100 text-gray-700"}`}>
                          {ACTION_LABELS[log.action] ?? log.action}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {log.entity_name ?? log.entity_id ?? <span className="opacity-40">—</span>}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground font-mono">
                        {log.ip_address ?? <span className="opacity-40">—</span>}
                      </td>
                    </tr>
                    {expanded === log.id && log.details && (
                      <tr className="bg-muted/30">
                        <td colSpan={5} className="px-6 py-3">
                          <div className="text-xs font-mono text-muted-foreground bg-card rounded-lg p-3 border border-border overflow-x-auto">
                            <span className="font-semibold text-foreground block mb-1">Detail:</span>
                            {JSON.stringify(log.details, null, 2)}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {data && data.totalPages > 1 && (
          <div className="flex items-center justify-between mt-4">
            <p className="text-sm text-muted-foreground">
              Halaman {data.page} dari {data.totalPages} ({data.total.toLocaleString("id-ID")} entri)
            </p>
            <div className="flex gap-2">
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1}
                className="flex items-center gap-1 px-3 py-1.5 border border-border rounded-lg text-sm hover:bg-muted disabled:opacity-40 transition-colors">
                <ChevronLeft size={14} /> Sebelumnya
              </button>
              <button onClick={() => setPage(p => Math.min(data.totalPages, p + 1))} disabled={page >= data.totalPages}
                className="flex items-center gap-1 px-3 py-1.5 border border-border rounded-lg text-sm hover:bg-muted disabled:opacity-40 transition-colors">
                Berikutnya <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
