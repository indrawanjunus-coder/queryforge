import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  FolderOpen, FolderPlus, Upload, Trash2, RefreshCcw, Loader2,
  ChevronDown, ChevronRight, FileSpreadsheet, FileText, Settings2,
  CheckCircle, AlertTriangle, Play, X, Clock, Database, CalendarClock,
  FolderSearch, FolderCheck, FolderX, ArrowRight, Plus, Cloud,
} from 'lucide-react';
import { toast } from 'sonner';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/* ── Types ───────────────────────────────────────────────────────────────── */
interface ColMapping { fileCol: string; tableCol: string; formula?: string; staticValue?: string; }

interface FolderConfig {
  id: number;
  table_name: string;
  enabled: boolean;
  sync_mode: 'replace' | 'append';
  auto_sync_on_upload: boolean;
  cron_enabled: boolean;
  cron_interval_minutes: number;
  next_sync_at: string | null;
  last_synced_at: string | null;
  last_file: string | null;
  last_row_count: number | null;
  created_at: string;
  fileCount: number;
  notify_on_sync: boolean;
  folder_path: string | null;
  column_mapping: ColMapping[] | null;
  source_type: 'local' | 'gdrive';
  gdrive_folder_id: string | null;
  auto_erase_file: boolean;
}

interface FolderFile { name: string; size: number; mtime: string; }

interface ScheduledSyncEntry {
  id: number;
  ok: boolean;
  inserted: number | null;
  file: string | null;
  error: string | null;
  created_at: string;
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
async function api(method: string, path: string, body?: any) {
  const r = await fetch(`${BASE}/api${path}`, {
    method, credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? 'Terjadi kesalahan');
  return d;
}

function fmtBytes(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function fileIcon(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['xlsx', 'xls', 'ods'].includes(ext)) return FileSpreadsheet;
  return FileText;
}

/* ── FolderBrowserModal ──────────────────────────────────────────────────── */
interface BrowseEntry { name: string; path: string; }
interface BrowseResult { current: string; parent: string | null; dirs: BrowseEntry[]; fileCount: number; }

function FolderBrowserModal({ initial, onSelect, onClose }: {
  initial: string;
  onSelect: (p: string) => void;
  onClose: () => void;
}) {
  const [result, setResult] = useState<BrowseResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError]   = useState<string | null>(null);

  const browse = useCallback(async (p: string) => {
    setLoading(true); setError(null);
    try {
      const d = await api('GET', `/folders/browse?path=${encodeURIComponent(p)}`);
      setResult(d);
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { browse(initial || '/'); }, [browse, initial]);

  // Breadcrumbs from path
  const crumbs = result ? (() => {
    const parts = result.current.split('/').filter(Boolean);
    return [
      { label: '/', path: '/' },
      ...parts.map((p, i) => ({ label: p, path: '/' + parts.slice(0, i + 1).join('/') })),
    ];
  })() : [];

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg flex flex-col" style={{ maxHeight: '80vh' }}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border shrink-0">
          <h2 className="font-bold text-sm flex items-center gap-2">
            <FolderSearch size={16} className="text-primary" /> Pilih Folder
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>

        {/* Breadcrumbs */}
        <div className="px-5 py-2 border-b border-border bg-muted/30 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-0.5 text-xs whitespace-nowrap min-w-0">
            {crumbs.map((c, i) => (
              <React.Fragment key={c.path}>
                {i > 0 && <ChevronRight size={11} className="text-muted-foreground shrink-0" />}
                <button
                  onClick={() => browse(c.path)}
                  className={`px-1 py-0.5 rounded hover:bg-muted font-mono transition-colors ${
                    i === crumbs.length - 1 ? 'text-foreground font-semibold' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {c.label}
                </button>
              </React.Fragment>
            ))}
          </div>
        </div>

        {/* Directory list */}
        <div className="overflow-y-auto flex-1 py-1">
          {loading && (
            <div className="flex justify-center py-8">
              <Loader2 size={20} className="animate-spin text-muted-foreground" />
            </div>
          )}
          {error && !loading && (
            <div className="px-5 py-4 text-xs text-destructive">{error}</div>
          )}
          {!loading && !error && result && (
            <>
              {result.parent !== null && (
                <button
                  onClick={() => browse(result.parent!)}
                  className="w-full flex items-center gap-2.5 px-5 py-2 text-xs text-muted-foreground hover:bg-muted transition-colors text-left"
                >
                  <FolderOpen size={14} className="shrink-0 text-amber-400" />
                  <span className="font-mono">..</span>
                  <span className="ml-auto text-[10px]">naik satu level</span>
                </button>
              )}
              {result.dirs.length === 0 && (
                <p className="px-5 py-4 text-xs text-muted-foreground italic">Tidak ada subfolder</p>
              )}
              {result.dirs.map(d => (
                <button
                  key={d.path}
                  onClick={() => browse(d.path)}
                  className="w-full flex items-center gap-2.5 px-5 py-2 text-xs hover:bg-muted transition-colors text-left"
                >
                  <FolderOpen size={14} className="shrink-0 text-amber-400" />
                  <span className="font-mono flex-1 min-w-0 truncate">{d.name}</span>
                  <ChevronRight size={12} className="text-muted-foreground shrink-0" />
                </button>
              ))}
            </>
          )}
        </div>

        {/* Footer: current selection + action */}
        {result && (
          <div className="border-t border-border px-5 py-3 shrink-0 space-y-2">
            <p className="text-[10px] text-muted-foreground font-mono truncate">
              Pilihan: <span className="text-foreground">{result.current}</span>
              {' '}
              <span className="text-muted-foreground">
                ({result.dirs.length} folder, {result.fileCount} file)
              </span>
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={onClose} className="px-3 py-1.5 text-xs border border-border rounded-lg hover:bg-muted">
                Batal
              </button>
              <button
                onClick={() => { onSelect(result.current); onClose(); }}
                className="px-3 py-1.5 text-xs font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 flex items-center gap-1.5"
              >
                <FolderCheck size={12} /> Pilih Folder Ini
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── GDriveFolderBrowserModal ────────────────────────────────────────────── */
interface GDriveEntry { id: string; name: string; }
interface GDriveBrowseResult {
  current: { id: string; name: string } | null;
  parent: null;
  folders: GDriveEntry[];
  fileCount: number;
}

function GDriveFolderBrowserModal({ initial, onSelect, onClose }: {
  initial: string;
  onSelect: (id: string, name: string) => void;
  onClose: () => void;
}) {
  const [result, setResult] = useState<GDriveBrowseResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError]   = useState<string | null>(null);
  const [history, setHistory] = useState<{ id: string; name: string }[]>([]);

  const browse = useCallback(async (folderId: string) => {
    setLoading(true); setError(null);
    try {
      const url = folderId ? `/folders/gdrive/browse?folderId=${encodeURIComponent(folderId)}` : '/folders/gdrive/browse';
      const d = await api('GET', url);
      setResult(d);
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { browse(initial || ''); }, [browse, initial]);

  const goBack = () => {
    const newHistory = [...history];
    const prev = newHistory.pop();
    setHistory(newHistory);
    browse(prev?.id ?? '');
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg flex flex-col" style={{ maxHeight: '80vh' }}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border shrink-0">
          <h2 className="font-bold text-sm flex items-center gap-2">
            <Cloud size={16} className="text-blue-500" /> Pilih Folder Google Drive
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>

        {/* Breadcrumb navigation */}
        <div className="px-5 py-2 border-b border-border bg-muted/30 shrink-0 flex items-center gap-2">
          {history.length > 0 && (
            <button onClick={goBack} className="p-1 rounded hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
              <ChevronRight size={14} className="rotate-180" />
            </button>
          )}
          <span className="text-xs text-muted-foreground truncate">
            {history.map((h, i) => (
              <span key={h.id}>
                <button className="hover:text-foreground transition-colors" onClick={() => {
                  const newH = history.slice(0, i);
                  setHistory(newH);
                  browse(h.id);
                }}>{h.name}</button>
                <span className="mx-1">/</span>
              </span>
            ))}
            <span className="font-semibold text-foreground">{result?.current?.name ?? '…'}</span>
          </span>
        </div>

        {/* Folder list */}
        <div className="overflow-y-auto flex-1 py-1">
          {loading && <div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>}
          {error && !loading && <div className="px-5 py-4 text-xs text-destructive">{error}</div>}
          {!loading && !error && result && (
            <>
              {result.folders.length === 0 && (
                <p className="px-5 py-4 text-xs text-muted-foreground italic">Tidak ada subfolder</p>
              )}
              {result.folders.map(f => (
                <button key={f.id}
                  onClick={() => {
                    if (result.current) setHistory(h => [...h, result.current!]);
                    browse(f.id);
                  }}
                  className="w-full flex items-center gap-2.5 px-5 py-2 text-xs hover:bg-muted transition-colors text-left"
                >
                  <FolderOpen size={14} className="shrink-0 text-blue-400" />
                  <span className="flex-1 min-w-0 truncate">{f.name}</span>
                  <ChevronRight size={12} className="text-muted-foreground shrink-0" />
                </button>
              ))}
            </>
          )}
        </div>

        {/* Footer */}
        {result?.current && (
          <div className="border-t border-border px-5 py-3 shrink-0 space-y-2">
            <p className="text-[10px] text-muted-foreground">
              Dipilih: <span className="font-semibold text-foreground">{result.current.name}</span>
              {'  '}<span className="font-mono text-muted-foreground">{result.current.id}</span>
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={onClose} className="px-3 py-1.5 text-xs border border-border rounded-lg hover:bg-muted">Batal</button>
              <button
                onClick={() => { onSelect(result.current!.id, result.current!.name); onClose(); }}
                className="px-3 py-1.5 text-xs font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 flex items-center gap-1.5"
              >
                <FolderCheck size={12} /> Pilih Folder Ini
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── EnableFolderModal ───────────────────────────────────────────────────── */
function EnableFolderModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [tables, setTables] = useState<string[]>([]);
  const [selected, setSelected] = useState('');
  const [sourceType, setSourceType] = useState<'local' | 'gdrive'>('local');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api('GET', '/folders/available-tables')
      .then(setTables).catch(e => toast.error(e.message))
      .finally(() => setLoading(false));
  }, []);

  const handleEnable = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await api('POST', '/folders', { tableName: selected, sourceType });
      toast.success(`Folder untuk "${selected}" berhasil diaktifkan`);
      onSuccess();
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="font-bold text-base flex items-center gap-2">
            <FolderPlus size={18} className="text-primary" /> Aktifkan Folder untuk Tabel
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <div className="p-6 space-y-4">
          <p className="text-sm text-muted-foreground">
            Pilih tabel dan jenis sumber file. Setelah aktif, data di tabel tersebut bisa disync secara otomatis.
          </p>
          {/* Source type selector */}
          <div>
            <p className="text-xs font-semibold mb-2 text-muted-foreground uppercase tracking-wide">Sumber File</p>
            <div className="flex gap-2">
              {([
                { value: 'local' as const, icon: '🖥', label: 'Lokal', desc: 'Upload file dari browser' },
                { value: 'gdrive' as const, icon: '☁️', label: 'Google Drive', desc: 'Sync dari folder GDrive' },
              ]).map(({ value, icon, label, desc }) => (
                <button key={value} onClick={() => setSourceType(value)}
                  className={`flex-1 text-left p-3 rounded-xl border-2 transition-all ${
                    sourceType === value
                      ? value === 'local' ? 'border-amber-400 bg-amber-50' : 'border-blue-400 bg-blue-50'
                      : 'border-border hover:border-primary/40'
                  }`}
                >
                  <p className="text-sm font-semibold">{icon} {label}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">{desc}</p>
                </button>
              ))}
            </div>
          </div>
          {loading ? (
            <div className="flex justify-center py-4"><Loader2 className="animate-spin text-primary" /></div>
          ) : tables.length === 0 ? (
            <p className="text-sm text-muted-foreground italic text-center py-4">
              Semua tabel sudah memiliki folder aktif
            </p>
          ) : (
            <div>
              <p className="text-xs font-semibold mb-2 text-muted-foreground uppercase tracking-wide">Tabel</p>
              <select value={selected} onChange={e => setSelected(e.target.value)}
                className="w-full px-3 py-2 border border-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/40 bg-card">
                <option value="">— Pilih tabel —</option>
                {tables.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 px-6 py-4 border-t border-border">
          <button onClick={onClose} className="px-4 py-2 text-sm border border-border rounded-lg hover:bg-muted">Batal</button>
          <button onClick={handleEnable} disabled={!selected || saving || tables.length === 0}
            className="px-4 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-60 flex items-center gap-2">
            {saving ? <><Loader2 size={13} className="animate-spin" />Mengaktifkan…</> : <><FolderPlus size={13} />Aktifkan Folder</>}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── FolderCard ──────────────────────────────────────────────────────────── */
interface FolderCardProps {
  folder: FolderConfig;
  onRefresh: () => void;
}

function FolderCard({ folder, onRefresh }: FolderCardProps) {
  const [expanded, setExpanded]     = useState(false);
  const [files, setFiles]           = useState<FolderFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [syncing, setSyncing]       = useState(false);
  const [uploading, setUploading]   = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [cfg, setCfg] = useState({
    enabled:               folder.enabled,
    sync_mode:             folder.sync_mode,
    auto_sync_on_upload:   folder.auto_sync_on_upload,
    cron_enabled:          folder.cron_enabled,
    cron_interval_minutes: folder.cron_interval_minutes,
    notify_on_sync:        folder.notify_on_sync,
    folder_path:           folder.folder_path ?? '',
    column_mapping:        folder.column_mapping ?? [] as ColMapping[],
    source_type:           (folder.source_type ?? 'local') as 'local' | 'gdrive',
    gdrive_folder_id:      folder.gdrive_folder_id ?? '',
    auto_erase_file:       folder.auto_erase_file ?? false,
  });
  const [pathCheck, setPathCheck] = useState<{ resolved: string; exists: boolean; fileCount: number } | null>(null);
  const [checkingPath, setCheckingPath] = useState(false);
  const [browsingFolder, setBrowsingFolder] = useState(false);
  const [browsingGDrive, setBrowsingGDrive] = useState(false);
  const [gdriveFolderName, setGdriveFolderName] = useState<string | null>(null);
  const [fileHeaders, setFileHeaders] = useState<string[] | null>(null);
  const [loadingHeaders, setLoadingHeaders] = useState(false);
  const [tableCols, setTableCols] = useState<string[]>([]);
  const [savingCfg, setSavingCfg] = useState(false);
  const [lastScheduledSync, setLastScheduledSync] = useState<ScheduledSyncEntry | null | undefined>(undefined);
  const [syncHistoryError, setSyncHistoryError] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Load the most-recent scheduled sync entry on mount and after mutations
  const loadLastScheduledSync = useCallback(async () => {
    setSyncHistoryError(false);
    try {
      const rows: ScheduledSyncEntry[] = await api('GET', `/folders/${folder.table_name}/sync-history?limit=1`);
      setLastScheduledSync(rows[0] ?? null);
    } catch {
      setSyncHistoryError(true);
    }
  }, [folder.table_name]);

  useEffect(() => { loadLastScheduledSync(); }, [loadLastScheduledSync]);

  const loadFiles = useCallback(async () => {
    setFilesLoading(true);
    try {
      setFiles(await api('GET', `/folders/${folder.table_name}/files`));
    } catch (e: any) { toast.error(e.message); }
    finally { setFilesLoading(false); }
  }, [folder.table_name]);

  useEffect(() => {
    if (expanded) loadFiles();
  }, [expanded, loadFiles]);

  const handleUpload = async (f: File) => {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['csv', 'xlsx', 'xls', 'ods', 'tsv', 'txt'].includes(ext)) {
      toast.error('Format tidak didukung. Gunakan CSV atau Excel.'); return;
    }
    setUploading(true);
    try {
      const fd = new FormData(); fd.append('file', f);
      const r = await fetch(`${BASE}/api/folders/${folder.table_name}/upload`, {
        method: 'POST', credentials: 'include', body: fd,
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? 'Upload gagal');

      toast.success(`File "${f.name}" berhasil diupload`);
      if (d.autoSync?.ok) {
        toast.success(`Auto-sync: ${d.autoSync.inserted.toLocaleString()} baris diperbarui`, { duration: 4000 });
      } else if (d.autoSync && !d.autoSync.ok) {
        toast.warning(`Upload berhasil, auto-sync gagal: ${d.autoSync.error}`);
      }
      loadFiles(); onRefresh();
    } catch (e: any) { toast.error(e.message); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const handleDelete = async (filename: string) => {
    if (!confirm(`Hapus file "${filename}"?`)) return;
    try {
      await api('DELETE', `/folders/${folder.table_name}/${encodeURIComponent(filename)}`);
      toast.success('File dihapus');
      loadFiles(); onRefresh();
    } catch (e: any) { toast.error(e.message); }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const r = await api('POST', `/folders/${folder.table_name}/sync`);
      if (r.ok) {
        toast.success(`Sync berhasil — ${r.inserted.toLocaleString()} baris dari "${r.file}"`);
        onRefresh();
        loadLastScheduledSync();
      } else {
        toast.error(`Sync gagal: ${r.error}`);
      }
    } catch (e: any) { toast.error(e.message); }
    finally { setSyncing(false); }
  };

  const handleSaveCfg = async () => {
    setSavingCfg(true);
    try {
      await api('PUT', `/folders/${folder.table_name}/config`, cfg);
      toast.success('Konfigurasi disimpan');
      setConfigOpen(false); setPathCheck(null); onRefresh();
      loadLastScheduledSync();
    } catch (e: any) { toast.error(e.message); }
    finally { setSavingCfg(false); }
  };

  const handleCheckPath = async () => {
    const p = cfg.folder_path.trim();
    if (!p) { setPathCheck(null); return; }
    setCheckingPath(true);
    try {
      const r = await api('POST', '/folders/check-path', { folderPath: p });
      setPathCheck(r);
    } catch (e: any) { toast.error(e.message); setPathCheck(null); }
    finally { setCheckingPath(false); }
  };

  const handleLoadFileHeaders = async () => {
    setLoadingHeaders(true);
    try {
      const res = await api('GET', `/folders/${folder.table_name}/file-headers`);
      setFileHeaders(res.headers ?? []);
      setTableCols(res.tableCols ?? []);
      // Auto-seed: add mappings for file headers not already in the mapping list
      const existing = new Set(cfg.column_mapping.map((m: ColMapping) => m.fileCol));
      const newRows: ColMapping[] = (res.headers ?? [])
        .filter((h: string) => !existing.has(h))
        .map((h: string) => ({ fileCol: h, tableCol: '' }));
      if (newRows.length) setCfg(p => ({ ...p, column_mapping: [...p.column_mapping, ...newRows] }));
    } catch (e: any) { toast.error(e.message); }
    finally { setLoadingHeaders(false); }
  };

  const updateMapping = (i: number, patch: Partial<ColMapping>) => {
    setCfg(p => {
      const arr = [...p.column_mapping];
      arr[i] = { ...arr[i], ...patch };
      return { ...p, column_mapping: arr };
    });
  };
  const removeMapping = (i: number) => setCfg(p => ({ ...p, column_mapping: p.column_mapping.filter((_, idx) => idx !== i) }));
  const addMappingRow  = () => setCfg(p => ({ ...p, column_mapping: [...p.column_mapping, { fileCol: '', tableCol: '' }] }));

  const handleDeactivate = async () => {
    if (!confirm(`Nonaktifkan folder untuk tabel "${folder.table_name}"? File yang sudah ada tidak akan dihapus.`)) return;
    try {
      await api('DELETE', `/folders/${folder.table_name}`);
      toast.success('Folder dinonaktifkan');
      onRefresh();
    } catch (e: any) { toast.error(e.message); }
  };

  const syncModeColor = folder.sync_mode === 'replace'
    ? 'bg-orange-100 text-orange-700'
    : 'bg-blue-100 text-blue-700';

  return (
    <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden">
      {/* ── Card header ── */}
      <div className="flex items-center gap-3 px-5 py-4">
        <button onClick={() => setExpanded(p => !p)}
          className="flex items-center gap-3 flex-1 min-w-0 text-left group">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
            folder.enabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
          }`}>
            <FolderOpen size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm font-mono text-foreground">{folder.table_name}</span>
              {folder.source_type === 'gdrive' && (
                <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded font-semibold flex items-center gap-0.5">
                  <Cloud size={9} /> GDrive
                </span>
              )}
              {!folder.enabled && (
                <span className="text-[10px] bg-muted text-muted-foreground px-1.5 py-0.5 rounded font-medium">Nonaktif</span>
              )}
              <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold uppercase ${syncModeColor}`}>
                {folder.sync_mode}
              </span>
              {folder.auto_sync_on_upload && folder.enabled && (
                <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-semibold">
                  Auto-sync
                </span>
              )}
              {folder.cron_enabled && folder.enabled && (
                <span className="text-[10px] bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded font-semibold flex items-center gap-0.5">
                  <CalendarClock size={9} />
                  Terjadwal
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-3 flex-wrap">
              <span className="flex items-center gap-1">
                <FileText size={11} /> {folder.fileCount} file
              </span>
              {folder.folder_path && (
                <span className="flex items-center gap-1 font-mono text-amber-600" title={folder.folder_path}>
                  <FolderSearch size={11} />
                  {folder.folder_path.length > 40 ? '…' + folder.folder_path.slice(-38) : folder.folder_path}
                </span>
              )}
              {folder.last_synced_at && (
                <span className="flex items-center gap-1">
                  <Clock size={11} />
                  Sync terakhir: {fmtDate(folder.last_synced_at)}
                  {folder.last_row_count != null && ` · ${folder.last_row_count.toLocaleString()} baris`}
                </span>
              )}
              {!folder.last_synced_at && (
                <span className="text-amber-600 flex items-center gap-1"><AlertTriangle size={11} /> Belum pernah sync</span>
              )}
              {folder.cron_enabled && folder.next_sync_at && (
                <span className="flex items-center gap-1 text-violet-600 font-medium">
                  <CalendarClock size={11} />
                  Sync berikutnya: {fmtDate(folder.next_sync_at)}
                </span>
              )}
            </div>
            {/* ── Last scheduled sync badge ── */}
            {folder.cron_enabled && (() => {
              if (syncHistoryError) {
                return (
                  <div className="mt-1.5">
                    <span className="inline-flex items-center gap-1 text-[10px] bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full font-medium">
                      <AlertTriangle size={9} />
                      Gagal memuat riwayat sync terjadwal
                    </span>
                  </div>
                );
              }
              if (lastScheduledSync === undefined) return null;
              if (lastScheduledSync === null) {
                return (
                  <div className="mt-1.5">
                    <span className="inline-flex items-center gap-1 text-[10px] bg-muted text-muted-foreground px-2 py-0.5 rounded-full font-medium">
                      <CalendarClock size={9} />
                      Belum ada riwayat sync terjadwal
                    </span>
                  </div>
                );
              }
              // lastScheduledSync is now narrowed to ScheduledSyncEntry
              const entry = lastScheduledSync;
              return (
                <div className="mt-1.5">
                  {entry.ok ? (
                    <span
                      className="inline-flex items-center gap-1 text-[10px] bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-semibold"
                      title={entry.file ?? undefined}
                    >
                      <CheckCircle size={9} />
                      Terjadwal: berhasil
                      {entry.inserted != null && ` · ${entry.inserted.toLocaleString()} baris`}
                      {' · '}{fmtDate(entry.created_at)}
                    </span>
                  ) : (
                    <span
                      className="inline-flex items-center gap-1 text-[10px] bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-semibold"
                      title={entry.error ?? undefined}
                    >
                      <AlertTriangle size={9} />
                      Terjadwal: gagal
                      {entry.error ? ` · ${entry.error.slice(0, 60)}` : ''}
                      {' · '}{fmtDate(entry.created_at)}
                    </span>
                  )}
                </div>
              );
            })()}
          </div>
          {expanded ? <ChevronDown size={16} className="text-muted-foreground shrink-0" /> : <ChevronRight size={16} className="text-muted-foreground shrink-0" />}
        </button>

        {/* Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button onClick={handleSync} disabled={syncing || !folder.enabled}
            title="Sync Sekarang"
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-50 transition-colors font-semibold shadow-sm">
            {syncing ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
            Sync
          </button>
          <button onClick={() => { setConfigOpen(p => !p); setExpanded(true); }}
            title="Konfigurasi"
            className={`p-2 rounded-lg border transition-colors ${configOpen ? 'bg-primary/10 border-primary/30 text-primary' : 'border-border hover:bg-muted text-muted-foreground'}`}>
            <Settings2 size={15} />
          </button>
        </div>
      </div>

      {/* ── Config panel ── */}
      {configOpen && (
        <div className="border-t border-border bg-muted/20 px-5 py-4 space-y-4">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Konfigurasi Sinkronisasi</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Enabled toggle */}
            <div className="flex items-center justify-between gap-3 p-3 bg-card rounded-lg border border-border">
              <div>
                <p className="text-sm font-semibold">Folder Aktif</p>
                <p className="text-xs text-muted-foreground">Aktifkan/nonaktifkan folder ini</p>
              </div>
              <button onClick={() => setCfg(p => ({ ...p, enabled: !p.enabled }))}
                className={`w-10 h-5 rounded-full transition-colors relative shrink-0 ${cfg.enabled ? 'bg-primary' : 'bg-muted-foreground/30'}`}>
                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${cfg.enabled ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>

            {/* Sync mode */}
            <div className="p-3 bg-card rounded-lg border border-border">
              <p className="text-sm font-semibold mb-2">Mode Sync</p>
              <div className="flex gap-2">
                {(['replace', 'append'] as const).map(m => (
                  <button key={m} onClick={() => setCfg(p => ({ ...p, sync_mode: m }))}
                    className={`flex-1 text-xs py-1.5 rounded-md border font-semibold transition-colors capitalize ${
                      cfg.sync_mode === m
                        ? m === 'replace' ? 'bg-orange-100 border-orange-300 text-orange-700' : 'bg-blue-100 border-blue-300 text-blue-700'
                        : 'border-border text-muted-foreground hover:bg-muted'
                    }`}>
                    {m === 'replace' ? '🔄 Replace' : '➕ Append'}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-muted-foreground mt-1.5">
                {cfg.sync_mode === 'replace' ? 'Hapus semua data lama lalu insert dari file terbaru' : 'Tambahkan baris dari file terbaru ke data yang ada'}
              </p>
            </div>

            {/* Auto-sync toggle */}
            <div className="flex items-center justify-between gap-3 p-3 bg-card rounded-lg border border-border">
              <div>
                <p className="text-sm font-semibold">Auto-Sync saat Upload</p>
                <p className="text-xs text-muted-foreground">Langsung sync setelah file diupload</p>
              </div>
              <button onClick={() => setCfg(p => ({ ...p, auto_sync_on_upload: !p.auto_sync_on_upload }))}
                className={`w-10 h-5 rounded-full transition-colors relative shrink-0 ${cfg.auto_sync_on_upload ? 'bg-emerald-500' : 'bg-muted-foreground/30'}`}>
                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${cfg.auto_sync_on_upload ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>

            {/* Email notification toggle */}
            <div className="flex items-center justify-between gap-3 p-3 bg-card rounded-lg border border-border">
              <div>
                <p className="text-sm font-semibold">Notifikasi Email</p>
                <p className="text-xs text-muted-foreground">Kirim email ke admin setelah setiap sync</p>
              </div>
              <button onClick={() => setCfg(p => ({ ...p, notify_on_sync: !p.notify_on_sync }))}
                className={`w-10 h-5 rounded-full transition-colors relative shrink-0 ${cfg.notify_on_sync ? 'bg-sky-500' : 'bg-muted-foreground/30'}`}>
                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${cfg.notify_on_sync ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>

            {/* Auto Erase File toggle */}
            <div className={`flex items-center justify-between gap-3 p-3 rounded-lg border transition-colors ${cfg.auto_erase_file ? 'bg-red-50 border-red-200' : 'bg-card border-border'}`}>
              <div>
                <p className="text-sm font-semibold flex items-center gap-1.5">
                  🗑 Auto Hapus File
                </p>
                <p className="text-xs text-muted-foreground">
                  {cfg.auto_erase_file
                    ? 'File akan dihapus permanen setelah DB berhasil diperbarui'
                    : 'File tetap tersimpan setelah sync'}
                </p>
              </div>
              <button onClick={() => setCfg(p => ({ ...p, auto_erase_file: !p.auto_erase_file }))}
                className={`w-10 h-5 rounded-full transition-colors relative shrink-0 ${cfg.auto_erase_file ? 'bg-red-500' : 'bg-muted-foreground/30'}`}>
                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${cfg.auto_erase_file ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>
          </div>

          {/* ── Sumber & Lokasi Folder ── */}
          <div className="border border-border rounded-lg overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-3 bg-card">
              {cfg.source_type === 'gdrive'
                ? <Cloud size={16} className="text-blue-500 shrink-0" />
                : <FolderSearch size={16} className="text-amber-600 shrink-0" />}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">Sumber & Lokasi Folder</p>
                <p className="text-xs text-muted-foreground">Pilih jenis penyimpanan dan lokasi file untuk sync.</p>
              </div>
            </div>
            {/* Source type toggle */}
            <div className="px-4 pt-3 pb-2 border-t border-border bg-muted/10 flex gap-2">
              {([
                { value: 'local' as const, label: '🖥 Lokal' },
                { value: 'gdrive' as const, label: '☁️ Google Drive' },
              ]).map(({ value, label }) => (
                <button key={value}
                  onClick={() => setCfg(p => ({ ...p, source_type: value }))}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                    cfg.source_type === value
                      ? value === 'local'
                        ? 'bg-amber-100 border-amber-300 text-amber-700'
                        : 'bg-blue-100 border-blue-300 text-blue-700'
                      : 'border-border text-muted-foreground hover:bg-muted'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Local path section */}
            {cfg.source_type === 'local' && (
              <div className="px-4 py-3 border-t border-border bg-amber-50/20 space-y-2">
                <div className="flex gap-2">
                  <input type="text" value={cfg.folder_path}
                    onChange={e => { setCfg(p => ({ ...p, folder_path: e.target.value })); setPathCheck(null); }}
                    placeholder={`default: uploads/${folder.table_name}`}
                    className="flex-1 px-3 py-1.5 text-xs font-mono border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 min-w-0"
                  />
                  <button onClick={() => setBrowsingFolder(true)} title="Browse folder di server"
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-border rounded-lg hover:bg-muted transition-colors whitespace-nowrap">
                    <FolderOpen size={11} /> Browse
                  </button>
                  <button onClick={handleCheckPath} disabled={checkingPath || !cfg.folder_path.trim()}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-50 whitespace-nowrap">
                    {checkingPath ? <Loader2 size={11} className="animate-spin" /> : <FolderSearch size={11} />} Cek
                  </button>
                </div>
                {browsingFolder && (
                  <FolderBrowserModal
                    initial={cfg.folder_path.trim() || '/'}
                    onSelect={p => { setCfg(prev => ({ ...prev, folder_path: p })); setPathCheck(null); }}
                    onClose={() => setBrowsingFolder(false)}
                  />
                )}
                {pathCheck && (
                  <div className={`flex items-start gap-2 text-xs px-3 py-2 rounded-lg border ${
                    pathCheck.exists ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-amber-50 border-amber-200 text-amber-700'
                  }`}>
                    {pathCheck.exists ? <FolderCheck size={13} className="shrink-0 mt-0.5" /> : <FolderX size={13} className="shrink-0 mt-0.5" />}
                    <div>
                      <span className="font-mono break-all">{pathCheck.resolved}</span>
                      <span className="ml-2 font-semibold">
                        {pathCheck.exists ? `— folder ada · ${pathCheck.fileCount} file` : '— folder belum ada, akan dibuat saat Simpan'}
                      </span>
                    </div>
                  </div>
                )}
                {!cfg.folder_path.trim() && (
                  <p className="text-[10px] text-muted-foreground font-mono">
                    Lokasi aktif: <span className="text-foreground">uploads/{folder.table_name}</span>
                  </p>
                )}
              </div>
            )}

            {/* Google Drive section */}
            {cfg.source_type === 'gdrive' && (
              <div className="px-4 py-3 border-t border-border bg-blue-50/20 space-y-2">
                <p className="text-xs font-semibold text-blue-700 flex items-center gap-1">
                  <Cloud size={11} /> Folder Google Drive
                </p>
                {cfg.gdrive_folder_id ? (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-blue-50 border border-blue-200">
                    <FolderOpen size={14} className="text-blue-600 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-blue-800 truncate">{gdriveFolderName ?? cfg.gdrive_folder_id}</p>
                      {gdriveFolderName && <p className="text-[10px] text-blue-500 font-mono truncate">{cfg.gdrive_folder_id}</p>}
                    </div>
                    <button onClick={() => setBrowsingGDrive(true)}
                      className="shrink-0 px-2 py-1 text-[10px] font-semibold border border-blue-300 text-blue-700 rounded hover:bg-blue-100 transition-colors">
                      Ganti
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">
                      Belum ada folder dipilih. Klik Browse atau biarkan kosong untuk membuat folder otomatis dengan nama "{folder.table_name}".
                    </p>
                    <button onClick={() => setBrowsingGDrive(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-blue-300 text-blue-700 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors">
                      <Cloud size={11} /> Browse Google Drive
                    </button>
                  </div>
                )}
                {browsingGDrive && (
                  <GDriveFolderBrowserModal
                    initial={cfg.gdrive_folder_id}
                    onSelect={(id, name) => { setCfg(p => ({ ...p, gdrive_folder_id: id })); setGdriveFolderName(name); }}
                    onClose={() => setBrowsingGDrive(false)}
                  />
                )}
              </div>
            )}
          </div>

          {/* ── Pemetaan Kolom ── */}
          <div className="border border-border rounded-lg overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-card">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <ArrowRight size={16} className="text-indigo-600 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">Pemetaan Kolom</p>
                  <p className="text-xs text-muted-foreground">Sesuaikan nama kolom file dengan kolom tabel jika berbeda</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {cfg.column_mapping.length > 0 && (
                  <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded font-semibold">
                    {cfg.column_mapping.filter(m => m.tableCol).length} dipetakan
                  </span>
                )}
                <button
                  onClick={handleLoadFileHeaders}
                  disabled={loadingHeaders}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  {loadingHeaders ? <Loader2 size={11} className="animate-spin" /> : <FileText size={11} />}
                  Muat dari file
                </button>
              </div>
            </div>

            {cfg.column_mapping.length > 0 && (
              <div className="border-t border-border bg-indigo-50/20 px-4 py-3 space-y-2">
                {/* Header row */}
                <div className="grid grid-cols-[1fr_auto_1fr_auto] gap-2 items-center text-[10px] font-semibold text-muted-foreground uppercase tracking-wide px-1">
                  <span>Kolom di File</span><span /><span>Kolom Tabel Target</span><span />
                </div>
                {cfg.column_mapping.map((m, i) => {
                  const isFormula = m.formula !== undefined;
                  const isStatic  = m.staticValue !== undefined;
                  // Cycle: direct → formula → static → direct
                  const cycleMode = () => {
                    if (isStatic)  return updateMapping(i, { staticValue: undefined, formula: undefined, fileCol: '' });
                    if (isFormula) return updateMapping(i, { formula: undefined, staticValue: '', fileCol: '' });
                    return updateMapping(i, { formula: '', staticValue: undefined, fileCol: '' });
                  };
                  const modeLabel = isStatic ? '=' : isFormula ? 'fx' : 'A';
                  const modeTitle = isStatic
                    ? 'Nilai statis — klik untuk beralih ke kolom langsung'
                    : isFormula
                    ? 'Rumus — klik untuk beralih ke nilai statis'
                    : 'Kolom file — klik untuk beralih ke rumus (fx)';
                  const modeCls = isStatic
                    ? 'bg-emerald-100 text-emerald-700 border-emerald-300 hover:bg-emerald-200'
                    : isFormula
                    ? 'bg-indigo-100 text-indigo-700 border-indigo-300 hover:bg-indigo-200'
                    : 'text-muted-foreground border-border hover:bg-muted';
                  return (
                    <div key={i} className="grid grid-cols-[1fr_auto_1fr_auto] gap-2 items-center">
                      {/* Source: file column / formula / static value */}
                      <div className="flex items-center gap-1 min-w-0">
                        {isStatic ? (
                          <input
                            value={m.staticValue}
                            onChange={e => updateMapping(i, { staticValue: e.target.value, fileCol: '', formula: undefined })}
                            placeholder="nilai tetap, contoh: BC 2.0"
                            title="Nilai statis yang disisipkan sama untuk setiap baris"
                            className="px-2 py-1.5 text-xs font-mono border border-emerald-300 rounded-md bg-emerald-50/40 focus:outline-none focus:ring-1 focus:ring-emerald-400 min-w-0 flex-1 w-0"
                          />
                        ) : isFormula ? (
                          <input
                            value={m.formula}
                            onChange={e => updateMapping(i, { formula: e.target.value, fileCol: '', staticValue: undefined })}
                            placeholder="contoh: InQty - OutQty"
                            title="Rumus aritmatika menggunakan nama kolom di file"
                            className="px-2 py-1.5 text-xs font-mono border border-indigo-300 rounded-md bg-indigo-50/40 focus:outline-none focus:ring-1 focus:ring-indigo-400 min-w-0 flex-1 w-0"
                          />
                        ) : (
                          <input
                            value={m.fileCol}
                            onChange={e => updateMapping(i, { fileCol: e.target.value, staticValue: undefined, formula: undefined })}
                            placeholder="Kolom file"
                            className="px-2 py-1.5 text-xs font-mono border border-border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-primary/40 min-w-0 flex-1 w-0"
                          />
                        )}
                        <button
                          onClick={cycleMode}
                          title={modeTitle}
                          className={`shrink-0 px-1.5 py-1 text-[10px] font-bold rounded transition-colors border ${modeCls}`}
                        >
                          {modeLabel}
                        </button>
                      </div>
                      <ArrowRight size={12} className="text-muted-foreground shrink-0" />
                      <select
                        value={m.tableCol}
                        onChange={e => updateMapping(i, { tableCol: e.target.value })}
                        className="px-2 py-1.5 text-xs font-mono border border-border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-primary/40 min-w-0"
                      >
                        <option value="">— pilih kolom —</option>
                        {(tableCols.length > 0 ? tableCols : (folder.column_mapping ?? []).map(c => c.tableCol).filter(Boolean)).map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <button onClick={() => removeMapping(i)} className="p-1 text-muted-foreground hover:text-destructive rounded transition-colors">
                        <X size={13} />
                      </button>
                    </div>
                  );
                })}
                <button
                  onClick={addMappingRow}
                  className="flex items-center gap-1.5 text-xs text-indigo-600 hover:text-indigo-800 font-semibold mt-1 transition-colors"
                >
                  <Plus size={12} /> Tambah baris mapping
                </button>
                {cfg.column_mapping.some(m => !m.tableCol) && (
                  <p className="text-[10px] text-amber-600 flex items-center gap-1">
                    <AlertTriangle size={10} /> Baris tanpa kolom tabel akan diabaikan saat sync
                  </p>
                )}
              </div>
            )}

            {cfg.column_mapping.length === 0 && (
              <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground italic">
                Klik "Muat dari file" untuk mendeteksi kolom dari file terbaru, atau tambah mapping manual.
                {' '}<button onClick={addMappingRow} className="text-indigo-600 hover:underline font-medium not-italic">Tambah baris</button>
              </div>
            )}
          </div>

          {/* ── Scheduled sync section ── */}
          <div className="border border-border rounded-lg overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-card">
              <div className="flex items-center gap-2">
                <CalendarClock size={16} className="text-violet-600 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">Jadwal Otomatis</p>
                  <p className="text-xs text-muted-foreground">Jalankan sync secara berkala sesuai interval waktu</p>
                </div>
              </div>
              <button onClick={() => setCfg(p => ({ ...p, cron_enabled: !p.cron_enabled }))}
                className={`w-10 h-5 rounded-full transition-colors relative shrink-0 ${cfg.cron_enabled ? 'bg-violet-500' : 'bg-muted-foreground/30'}`}>
                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${cfg.cron_enabled ? 'left-5' : 'left-0.5'}`} />
              </button>
            </div>
            {cfg.cron_enabled && (
              <div className="px-4 py-3 border-t border-border bg-violet-50/30">
                <p className="text-xs font-semibold text-muted-foreground mb-2">Interval Sync</p>
                <div className="flex gap-2 flex-wrap">
                  {([
                    { value: 15,   label: '15 Menit' },
                    { value: 60,   label: '1 Jam' },
                    { value: 360,  label: '6 Jam' },
                    { value: 1440, label: '1 Hari' },
                  ] as const).map(({ value, label }) => (
                    <button
                      key={value}
                      onClick={() => setCfg(p => ({ ...p, cron_interval_minutes: value }))}
                      className={`px-3 py-1.5 text-xs rounded-md border font-semibold transition-colors ${
                        cfg.cron_interval_minutes === value
                          ? 'bg-violet-100 border-violet-300 text-violet-700'
                          : 'border-border text-muted-foreground hover:bg-muted'
                      }`}>
                      {label}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-muted-foreground mt-2">
                  Sync dijadwalkan setiap {
                    cfg.cron_interval_minutes < 60
                      ? `${cfg.cron_interval_minutes} menit`
                      : cfg.cron_interval_minutes === 60
                        ? '1 jam'
                        : cfg.cron_interval_minutes === 360
                          ? '6 jam'
                          : '1 hari'
                  }. Perubahan berlaku setelah disimpan.
                </p>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-1">
            <button onClick={handleDeactivate}
              className="text-xs text-destructive hover:underline">
              Nonaktifkan & hapus konfigurasi
            </button>
            <div className="flex gap-2">
              <button onClick={() => setConfigOpen(false)}
                className="px-3 py-1.5 text-xs border border-border rounded-lg hover:bg-muted">Batal</button>
              <button onClick={handleSaveCfg} disabled={savingCfg}
                className="px-3 py-1.5 text-xs font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-60 flex items-center gap-1.5">
                {savingCfg ? <><Loader2 size={11} className="animate-spin" />Menyimpan…</> : <><CheckCircle size={11} />Simpan</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── File list ── */}
      {expanded && (
        <div className="border-t border-border">
          {/* Upload bar */}
          <div className="px-5 py-3 flex items-center justify-between gap-3 bg-muted/10">
            <div className="flex items-center gap-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                File di Folder ({files.length})
              </p>
              {folder.source_type === 'gdrive' && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 border border-blue-200">
                  Google Drive
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={loadFiles} disabled={filesLoading} title="Refresh"
                className="p-1.5 rounded-md border border-border hover:bg-muted transition-colors text-muted-foreground">
                <RefreshCcw size={13} className={filesLoading ? 'animate-spin' : ''} />
              </button>
              {folder.source_type !== 'gdrive' && (
                <>
                  <button
                    onClick={() => fileRef.current?.click()}
                    disabled={uploading || !folder.enabled}
                    className="flex items-center gap-1.5 text-xs px-3 py-1.5 border border-primary/40 text-primary bg-primary/5 rounded-lg hover:bg-primary/10 disabled:opacity-50 transition-colors font-semibold">
                    {uploading ? <><Loader2 size={12} className="animate-spin" />Mengupload…</> : <><Upload size={12} />Upload File</>}
                  </button>
                  <input ref={fileRef} type="file"
                    accept=".csv,.xlsx,.xls,.ods,.tsv,.txt"
                    className="hidden"
                    onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(f); e.target.value = ''; }} />
                </>
              )}
            </div>
          </div>

          {filesLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>
          ) : files.length === 0 ? (
            <div className="text-center py-10 text-muted-foreground">
              <FolderOpen size={32} className="mx-auto mb-2 opacity-30" />
              {folder.source_type === 'gdrive' ? (
                <>
                  <p className="text-sm">Tidak ada file di folder Google Drive</p>
                  <p className="text-xs mt-1">Upload file CSV atau Excel langsung ke folder Drive yang dikonfigurasi</p>
                </>
              ) : (
                <>
                  <p className="text-sm">Folder masih kosong</p>
                  <p className="text-xs mt-1">Upload file CSV atau Excel untuk mulai</p>
                </>
              )}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {files.map((f, i) => {
                const Icon = fileIcon(f.name);
                const isLatest = i === 0;
                return (
                  <div key={f.name}
                    className={`flex items-center gap-3 px-5 py-3 hover:bg-muted/20 transition-colors group ${isLatest ? 'bg-emerald-50/40' : ''}`}>
                    <Icon size={16} className={isLatest ? 'text-emerald-600' : 'text-muted-foreground'} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-foreground truncate max-w-[300px]" title={f.name}>{f.name}</span>
                        {isLatest && (
                          <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-semibold shrink-0">
                            Terbaru
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {fmtBytes(f.size)} · {fmtDate(f.mtime)}
                      </p>
                    </div>
                    {folder.source_type !== 'gdrive' && (
                      <button onClick={() => handleDelete(f.name)}
                        title="Hapus file"
                        className="p-1.5 text-destructive/50 hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors opacity-0 group-hover:opacity-100">
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════════ */
export default function FolderManager() {
  const [folders, setFolders]       = useState<FolderConfig[]>([]);
  const [loading, setLoading]       = useState(true);
  const [showEnable, setShowEnable] = useState(false);
  const [search, setSearch]         = useState('');

  const loadFolders = useCallback(async () => {
    setLoading(true);
    try { setFolders(await api('GET', '/folders')); }
    catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadFolders(); }, [loadFolders]);

  const filtered = folders.filter(f =>
    f.table_name.toLowerCase().includes(search.toLowerCase())
  );

  const totalFiles = folders.reduce((s, f) => s + f.fileCount, 0);
  const synced     = folders.filter(f => f.last_synced_at).length;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="shrink-0 px-8 pt-8 pb-4 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-3">
            <FolderOpen className="text-primary" /> Folder Manager
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Kelola folder upload per tabel dan konfigurasi auto-update data
          </p>
        </div>
        <button onClick={() => setShowEnable(true)}
          className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-lg font-semibold text-sm shadow hover:bg-primary/90 transition-all">
          <FolderPlus size={16} /> Aktifkan Folder Baru
        </button>
      </div>

      {/* Stats row */}
      {!loading && folders.length > 0 && (
        <div className="shrink-0 px-8 pb-4 grid grid-cols-3 gap-3">
          {[
            { label: 'Total Folder', value: folders.length, icon: FolderOpen, color: 'text-primary bg-primary/10' },
            { label: 'Total File', value: totalFiles, icon: FileText, color: 'text-blue-600 bg-blue-50' },
            { label: 'Sudah Pernah Sync', value: `${synced} / ${folders.length}`, icon: CheckCircle, color: 'text-emerald-600 bg-emerald-50' },
          ].map(({ label, value, icon: Icon, color }) => (
            <div key={label} className="bg-card border border-border rounded-xl p-4 flex items-center gap-3">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${color}`}>
                <Icon size={18} />
              </div>
              <div>
                <p className="text-xl font-bold text-foreground">{value}</p>
                <p className="text-xs text-muted-foreground">{label}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Search */}
      {folders.length > 5 && (
        <div className="shrink-0 px-8 pb-3">
          <div className="relative max-w-sm">
            <Database size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Cari nama tabel…"
              className="w-full pl-9 pr-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40" />
          </div>
        </div>
      )}

      {/* Folder list */}
      <div className="flex-1 overflow-y-auto px-8 pb-8">
        {loading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="animate-spin text-primary w-8 h-8" />
          </div>
        ) : folders.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center gap-4">
            <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center">
              <FolderOpen size={28} className="text-muted-foreground" />
            </div>
            <div>
              <p className="text-lg font-bold text-foreground">Belum ada folder aktif</p>
              <p className="text-sm text-muted-foreground mt-1">
                Klik "Aktifkan Folder Baru" untuk mulai, atau import tabel baru dari Kelola Database.
              </p>
            </div>
            <button onClick={() => setShowEnable(true)}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-lg font-semibold text-sm shadow hover:bg-primary/90">
              <FolderPlus size={16} /> Aktifkan Folder Baru
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="text-center text-muted-foreground py-10">Tidak ada folder dengan nama "{search}"</p>
        ) : (
          <div className="space-y-3">
            {filtered.map(folder => (
              <FolderCard key={folder.table_name} folder={folder} onRefresh={loadFolders} />
            ))}
          </div>
        )}
      </div>

      {/* Enable modal */}
      {showEnable && (
        <EnableFolderModal
          onClose={() => setShowEnable(false)}
          onSuccess={() => { setShowEnable(false); loadFolders(); }}
        />
      )}
    </div>
  );
}
