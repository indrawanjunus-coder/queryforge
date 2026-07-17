import React, { useState, useEffect, useRef } from 'react';
import {
  Database, Plus, Trash2, ChevronDown, ChevronRight, Upload,
  Loader2, AlertTriangle, X, Table as TableIcon, GitBranch, RefreshCcw,
  FileSpreadsheet, Eye,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { SchemaERD } from '../components/SchemaERD';
import { ImportFileModal } from '../components/ImportFileModal';
import { TableDataViewer } from '../components/TableDataViewer';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const SYSTEM_TABLES = [
  'users','roles','reports','report_runs','report_assignments',
  'smtp_settings','activity_logs',
];
const PG_TYPES = ['text','integer','bigint','numeric','boolean','date','timestamp','jsonb'];

// Shape returned by GET /api/db/tables/:name/columns
interface Column  { columnName: string; dataType: string; isNullable: boolean; isPrimaryKey: boolean; isForeignKey: boolean; }
interface SchemaCol { name: string; type: string; nullable: boolean; isPk: boolean; }
interface SchemaTable { name: string; columns: SchemaCol[]; }
interface Relation { from_table: string; from_column: string; to_table: string; to_column: string; }
interface Schema   { tables: SchemaTable[]; relations: Relation[]; }

async function apiPost(path: string, body: any) {
  const r = await fetch(`${BASE}/api/db-admin${path}`, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) { const e = await r.json(); throw new Error(e.error || 'Error'); }
  return r.json();
}
async function apiDelete(path: string) {
  const r = await fetch(`${BASE}/api/db-admin${path}`, { method: 'DELETE', credentials: 'include' });
  if (!r.ok) { const e = await r.json(); throw new Error(e.error || 'Error'); }
  return r.json();
}

/* ─── type badge colours ─────────────────────────────────────────────────── */
const typeColor: Record<string, string> = {
  text: 'bg-blue-100 text-blue-700', 'character varying': 'bg-blue-100 text-blue-700',
  integer: 'bg-purple-100 text-purple-700', bigint: 'bg-purple-100 text-purple-700',
  numeric: 'bg-orange-100 text-orange-700', boolean: 'bg-green-100 text-green-700',
  date: 'bg-red-100 text-red-700', timestamp: 'bg-red-100 text-red-700',
  'timestamp without time zone': 'bg-red-100 text-red-700',
  jsonb: 'bg-gray-100 text-gray-700',
};
function tc(t: string) { return typeColor[t] ?? 'bg-gray-100 text-gray-700'; }

/* ════════════════════════════════════════════════════════════════════════════ */
export default function DbAdmin() {
  const { user } = useAuth();
  const [tables, setTables] = useState<{ tableName: string; rowCount: number | null }[]>([]);

  const loadTables = async () => {
    try {
      const r = await fetch(`${BASE}/api/db/tables`, { credentials: 'include' });
      if (r.ok) setTables(await r.json());
    } catch { /* ignore */ }
  };
  const refetchTables = () => { loadTables(); };

  const [showSystem, setShowSystem] = useState(false);
  const [tab, setTab]               = useState<'list'|'erd'>('list');
  const [schema, setSchema]       = useState<Schema | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);

  const [expanded, setExpanded]     = useState<Record<string, boolean>>({});
  const [tableColumns, setTableCols] = useState<Record<string, Column[]>>({});
  const [loadingCols, setLoadingCols] = useState<Record<string, boolean>>({});

  // Create Table
  const [showCreate, setShowCreate]     = useState(false);
  const [newTableName, setNewTableName] = useState('');
  const [newCols, setNewCols]           = useState([{ name: '', type: 'text', nullable: true }]);
  const [creating, setCreating]         = useState(false);

  // Add Column
  const [addColTable, setAddColTable]     = useState<string|null>(null);
  const [addColName, setAddColName]       = useState('');
  const [addColType, setAddColType]       = useState('text');
  const [addColNullable, setAddColNullable] = useState(true);
  const [addingCol, setAddingCol]         = useState(false);

  // CSV (import into existing table)
  const [importTable, setImportTable] = useState<string|null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting]     = useState(false);

  // Import file as new table
  const [showImportFile, setShowImportFile] = useState(false);

  // View table data
  const [viewDataTable, setViewDataTable] = useState<string | null>(null);

  /* ── load schema for ERD ─────────────────────────────────────────────── */
  const loadSchema = async () => {
    setSchemaLoading(true);
    try {
      const r = await fetch(`${BASE}/api/db-admin/schema`, { credentials: 'include' });
      if (!r.ok) throw new Error('Failed to load schema');
      setSchema(await r.json());
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSchemaLoading(false);
    }
  };

  useEffect(() => { loadTables(); }, []);
  useEffect(() => { if (tab === 'erd' && !schema) loadSchema(); }, [tab]);

  if (user?.role !== 'Admin') return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center">
        <AlertTriangle size={48} className="text-destructive mx-auto mb-4" />
        <h2 className="text-xl font-bold">Akses Ditolak</h2>
        <p className="text-muted-foreground mt-2">Halaman ini hanya untuk Admin.</p>
      </div>
    </div>
  );

  /* ── load columns for a table (shared by toggle + view data) ─────────── */
  const ensureColumns = async (tbl: string) => {
    if (tableColumns[tbl]) return;
    setLoadingCols(p => ({ ...p, [tbl]: true }));
    try {
      const r = await fetch(`${BASE}/api/db/tables/${tbl}/columns`, { credentials: 'include' });
      const data = await r.json();
      setTableCols(p => ({ ...p, [tbl]: data }));
    } finally { setLoadingCols(p => ({ ...p, [tbl]: false })); }
  };

  /* ── toggle table expand + load columns ──────────────────────────────── */
  const toggleTable = async (tbl: string) => {
    const next = !expanded[tbl];
    setExpanded(p => ({ ...p, [tbl]: next }));
    if (next) await ensureColumns(tbl);
  };

  /* ── open data viewer ────────────────────────────────────────────────── */
  const handleViewData = async (tbl: string) => {
    await ensureColumns(tbl);
    setViewDataTable(tbl);
  };

  /* ── create table ────────────────────────────────────────────────────── */
  const handleCreateTable = async () => {
    if (!newTableName.trim()) return;
    setCreating(true);
    try {
      await apiPost('/tables', { tableName: newTableName.trim(), columns: newCols.filter(c => c.name.trim()) });
      toast.success(`Tabel "${newTableName}" berhasil dibuat`);
      setShowCreate(false); setNewTableName(''); setNewCols([{ name: '', type: 'text', nullable: true }]);
      refetchTables(); setSchema(null);
    } catch (e: any) { toast.error(e.message); }
    finally { setCreating(false); }
  };

  /* ── drop table ──────────────────────────────────────────────────────── */
  const handleDropTable = async (tbl: string) => {
    if (!confirm(`Hapus tabel "${tbl}"? Semua data akan hilang permanen.`)) return;
    try {
      await apiDelete(`/tables/${tbl}`);
      toast.success(`Tabel "${tbl}" dihapus`);
      refetchTables(); setSchema(null);
    } catch (e: any) { toast.error(e.message); }
  };

  /* ── add column ──────────────────────────────────────────────────────── */
  const handleAddColumn = async () => {
    if (!addColTable || !addColName.trim()) return;
    setAddingCol(true);
    try {
      await apiPost(`/tables/${addColTable}/columns`, { name: addColName.trim(), type: addColType, nullable: addColNullable });
      toast.success(`Kolom "${addColName}" ditambahkan`);
      const r = await fetch(`${BASE}/api/db/tables/${addColTable}/columns`, { credentials: 'include' });
      const data2 = await r.json();
      setTableCols(p => ({ ...p, [addColTable!]: data2 }));
      setAddColTable(null); setAddColName(''); setAddColType('text');
      setSchema(null);
    } catch (e: any) { toast.error(e.message); }
    finally { setAddingCol(false); }
  };

  /* ── drop column ─────────────────────────────────────────────────────── */
  const handleDropColumn = async (tbl: string, col: string) => {
    if (!confirm(`Hapus kolom "${col}" dari tabel "${tbl}"?`)) return;
    try {
      await apiDelete(`/tables/${tbl}/columns/${col}`);
      toast.success(`Kolom "${col}" dihapus`);
      setTableCols(p => ({ ...p, [tbl]: p[tbl].filter(c => c.columnName !== col) }));
      setSchema(null);
    } catch (e: any) { toast.error(e.message); }
  };

  /* ── import CSV ──────────────────────────────────────────────────────── */
  const handleImportCSV = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !importTable) return;
    setImporting(true);
    try {
      const fd = new FormData(); fd.append('file', file);
      const r = await fetch(`${BASE}/api/db-admin/tables/${importTable}/import-csv`, {
        method: 'POST', credentials: 'include', body: fd,
      });
      if (!r.ok) { const err = await r.json(); throw new Error(err.error); }
      const { inserted } = await r.json();
      toast.success(`${inserted} baris berhasil diimport ke "${importTable}"`);
      setImportTable(null);
      if (fileRef.current) fileRef.current.value = '';
    } catch (e: any) { toast.error(e.message); }
    finally { setImporting(false); }
  };

  /* ════════════════════════════════════════════════════════════════════════ */
  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* ── Page header ───────────────────────────────────────────────── */}
      <div className="shrink-0 px-8 pt-8 pb-4 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-3">
            <Database className="text-primary" />Kelola Database
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Buat / hapus tabel & kolom, import CSV, dan lihat diagram relasi antar tabel
          </p>
        </div>
        {tab === 'list' && (
          <div className="flex items-center gap-2">
            <button onClick={() => setShowImportFile(true)}
              className="flex items-center gap-2 border border-border px-4 py-2 rounded-lg text-sm font-medium hover:bg-muted transition-colors">
              <FileSpreadsheet size={15} /> Import dari File
            </button>
            <button onClick={() => setShowCreate(true)}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-lg font-semibold text-sm shadow hover:bg-primary/90 transition-all">
              <Plus size={16} /> Buat Tabel
            </button>
          </div>
        )}
        {tab === 'erd' && (
          <button onClick={() => { setSchema(null); loadSchema(); }}
            className="flex items-center gap-2 border border-border px-4 py-2 rounded-lg text-sm font-medium hover:bg-muted transition-colors">
            <RefreshCcw size={14} /> Refresh
          </button>
        )}
      </div>

      {/* ── Tabs + system toggle ──────────────────────────────────────── */}
      <div className="shrink-0 px-8 flex items-center gap-1 border-b border-border mb-0">
        {([
          { key: 'list', label: 'Daftar Tabel', icon: TableIcon },
          { key: 'erd',  label: 'Diagram Relasi', icon: GitBranch },
        ] as const).map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-all -mb-px ${
              tab === t.key
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}>
            <t.icon size={15} />{t.label}
          </button>
        ))}

        {/* System table toggle — pushed to the right */}
        <label className="ml-auto flex items-center gap-2 cursor-pointer select-none pb-px">
          <div
            onClick={() => setShowSystem(p => !p)}
            className={`relative w-8 h-4 rounded-full transition-colors shrink-0 ${showSystem ? 'bg-amber-400' : 'bg-muted-foreground/30'}`}
          >
            <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-all ${showSystem ? 'left-4' : 'left-0.5'}`} />
          </div>
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            Tampilkan tabel sistem
          </span>
        </label>
      </div>

      {/* ══ ERD Tab ═══════════════════════════════════════════════════════ */}
      {tab === 'erd' && (
        <div className="flex-1 overflow-hidden">
          {schemaLoading ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground">
              <Loader2 className="animate-spin text-primary w-8 h-8" />
              <p className="text-sm font-medium">Memuat diagram...</p>
            </div>
          ) : schema ? (
            <SchemaERD schema={schema} showSystem={showSystem} />
          ) : (
            <div className="flex items-center justify-center h-full">
              <button onClick={loadSchema}
                className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-lg font-semibold shadow hover:bg-primary/90 transition-all">
                <GitBranch size={16} /> Muat Diagram
              </button>
            </div>
          )}
        </div>
      )}

      {/* ══ Table List Tab ════════════════════════════════════════════════ */}
      {tab === 'list' && (
        <div className="flex-1 overflow-y-auto px-8 py-4 space-y-3">
          {tables?.filter(t => showSystem || !SYSTEM_TABLES.includes(t.tableName)).map((tbl) => {
            const name     = tbl.tableName;
            const isSystem = SYSTEM_TABLES.includes(name);
            const open     = !!expanded[name];
            const cols: Column[] = tableColumns[name] || [];

            return (
              <div key={name} className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                {/* Table header */}
                <div className="flex items-center gap-3 px-5 py-4 cursor-pointer hover:bg-muted/30 transition-colors"
                  onClick={() => toggleTable(name)}>
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isSystem ? 'bg-amber-100 text-amber-700' : 'bg-primary/10 text-primary'}`}>
                    <TableIcon size={16} />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold font-mono text-sm text-foreground">{name}</span>
                      {isSystem && <span className="text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded font-medium">System</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {/* Lihat Data — always visible */}
                    <button onClick={e => { e.stopPropagation(); handleViewData(name); }}
                      className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-primary/40 text-primary rounded-lg hover:bg-primary/10 transition-colors">
                      <Eye size={12} /> Lihat Data
                    </button>
                    {!isSystem && (
                      <>
                        <button onClick={e => { e.stopPropagation(); setImportTable(name); setTimeout(() => fileRef.current?.click(), 50); }}
                          className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-border rounded-lg hover:bg-muted transition-colors">
                          <Upload size={12} /> Import CSV
                        </button>
                        <button onClick={e => { e.stopPropagation(); setAddColTable(name); }}
                          className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-border rounded-lg hover:bg-muted transition-colors">
                          <Plus size={12} /> Kolom
                        </button>
                        <button onClick={e => { e.stopPropagation(); handleDropTable(name); }}
                          className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-destructive/30 text-destructive rounded-lg hover:bg-destructive/10 transition-colors">
                          <Trash2 size={12} /> Hapus
                        </button>
                      </>
                    )}
                    {open ? <ChevronDown size={16} className="text-muted-foreground" /> : <ChevronRight size={16} className="text-muted-foreground" />}
                  </div>
                </div>

                {/* Columns */}
                {open && (
                  <div className="border-t border-border bg-muted/20">
                    {loadingCols[name] ? (
                      <div className="flex justify-center py-6"><Loader2 className="animate-spin text-primary" /></div>
                    ) : cols.length === 0 ? (
                      <div className="text-center py-6 text-muted-foreground text-sm">Tidak ada kolom</div>
                    ) : (
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-border">
                            <th className="text-left px-5 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Kolom</th>
                            <th className="text-left px-5 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Tipe</th>
                            <th className="text-left px-5 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Nullable</th>
                            {!isSystem && <th className="px-5 py-2.5" />}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {cols.map(col => (
                            <tr key={col.columnName} className="hover:bg-muted/30 transition-colors">
                              <td className="px-5 py-2.5 font-mono font-semibold text-foreground">
                                <span className="flex items-center gap-1">
                                  {col.isPrimaryKey && <span title="Primary Key" className="text-amber-500 text-[10px] font-black">PK</span>}
                                  {col.isForeignKey && <span title="Foreign Key" className="text-blue-500 text-[10px] font-black">FK</span>}
                                  {col.columnName}
                                </span>
                              </td>
                              <td className="px-5 py-2.5">
                                <span className={`text-xs px-2 py-0.5 rounded font-medium ${tc(col.dataType)}`}>
                                  {col.dataType}
                                </span>
                              </td>
                              <td className="px-5 py-2.5 text-muted-foreground text-xs">{col.isNullable ? 'Ya' : 'Tidak'}</td>
                              {!isSystem && (
                                <td className="px-5 py-2.5 text-right">
                                  <button onClick={() => handleDropColumn(name, col.columnName)}
                                    className="text-destructive/60 hover:text-destructive p-1 rounded hover:bg-destructive/10 transition-colors">
                                    <Trash2 size={13} />
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ─── Table Data Viewer ────────────────────────────────────────── */}
      {viewDataTable && (
        <TableDataViewer
          tableName={viewDataTable}
          schemaColumns={tableColumns[viewDataTable] || []}
          onClose={() => setViewDataTable(null)}
        />
      )}

      {/* ─── Import File as New Table Modal ──────────────────────────── */}
      {showImportFile && (
        <ImportFileModal
          onClose={() => setShowImportFile(false)}
          onSuccess={(tblName, rows) => {
            setShowImportFile(false);
            toast.success(`Tabel "${tblName}" dibuat dengan ${rows.toLocaleString()} baris`);
            refetchTables();
            setSchema(null);
          }}
        />
      )}

      {/* ─── hidden CSV input ─────────────────────────────────────────── */}
      <input ref={fileRef} type="file" accept=".csv,.txt,.tsv" className="hidden" onChange={handleImportCSV} />

      {/* ─── Create Table Modal ───────────────────────────────────────── */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={e => e.target === e.currentTarget && setShowCreate(false)}>
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b border-border sticky top-0 bg-card">
              <h2 className="font-bold text-lg">Buat Tabel Baru</h2>
              <button onClick={() => setShowCreate(false)}><X size={18} /></button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-sm font-semibold mb-1.5 block">Nama Tabel</label>
                <input value={newTableName} onChange={e => setNewTableName(e.target.value)}
                  placeholder="contoh: products"
                  className="w-full px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40" />
                <p className="text-xs text-muted-foreground mt-1">Kolom <code>id SERIAL PRIMARY KEY</code> ditambahkan otomatis</p>
              </div>
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-semibold">Kolom</label>
                  <button onClick={() => setNewCols(p => [...p, { name: '', type: 'text', nullable: true }])}
                    className="text-xs text-primary hover:underline flex items-center gap-1"><Plus size={12} />Tambah</button>
                </div>
                <div className="space-y-2">
                  {newCols.map((col, i) => (
                    <div key={i} className="flex gap-2 items-center">
                      <input value={col.name}
                        onChange={e => setNewCols(p => p.map((c, j) => j === i ? { ...c, name: e.target.value } : c))}
                        placeholder="nama_kolom"
                        className="flex-1 px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40" />
                      <select value={col.type}
                        onChange={e => setNewCols(p => p.map((c, j) => j === i ? { ...c, type: e.target.value } : c))}
                        className="px-3 py-2 border border-border rounded-lg text-sm focus:outline-none">
                        {PG_TYPES.map(t => <option key={t}>{t}</option>)}
                      </select>
                      <label className="flex items-center gap-1 text-xs text-muted-foreground whitespace-nowrap">
                        <input type="checkbox" checked={col.nullable}
                          onChange={e => setNewCols(p => p.map((c, j) => j === i ? { ...c, nullable: e.target.checked } : c))} />
                        Null?
                      </label>
                      <button onClick={() => setNewCols(p => p.filter((_, j) => j !== i))}
                        className="text-destructive hover:bg-destructive/10 p-1 rounded"><X size={14} /></button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 p-6 border-t border-border">
              <button onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-sm border border-border rounded-lg hover:bg-muted">Batal</button>
              <button onClick={handleCreateTable} disabled={creating || !newTableName.trim()}
                className="px-4 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-60 flex items-center gap-2">
                {creating ? <><Loader2 size={14} className="animate-spin" />Membuat...</> : 'Buat Tabel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Add Column Modal ─────────────────────────────────────────── */}
      {addColTable && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={e => e.target === e.currentTarget && setAddColTable(null)}>
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md">
            <div className="flex items-center justify-between p-6 border-b border-border">
              <h2 className="font-bold text-lg">
                Tambah Kolom ke <span className="text-primary font-mono">{addColTable}</span>
              </h2>
              <button onClick={() => setAddColTable(null)}><X size={18} /></button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-sm font-semibold mb-1.5 block">Nama Kolom</label>
                <input value={addColName} onChange={e => setAddColName(e.target.value)} placeholder="contoh: email"
                  className="w-full px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40" />
              </div>
              <div>
                <label className="text-sm font-semibold mb-1.5 block">Tipe Data</label>
                <select value={addColType} onChange={e => setAddColType(e.target.value)}
                  className="w-full px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40">
                  {PG_TYPES.map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={addColNullable}
                  onChange={e => setAddColNullable(e.target.checked)} className="w-4 h-4" />
                Boleh kosong (nullable)
              </label>
            </div>
            <div className="flex justify-end gap-2 p-6 border-t border-border">
              <button onClick={() => setAddColTable(null)}
                className="px-4 py-2 text-sm border border-border rounded-lg hover:bg-muted">Batal</button>
              <button onClick={handleAddColumn} disabled={addingCol || !addColName.trim()}
                className="px-4 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-60 flex items-center gap-2">
                {addingCol ? <><Loader2 size={14} className="animate-spin" />Menambah...</> : 'Tambah Kolom'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
