import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRoute, Link } from 'wouter';
import { useGetReport } from '@workspace/api-client-react';
import {
  ArrowLeft, Plus, Trash2, GripVertical, Type, Image, Minus,
  Save, Eye, Columns, Calendar, LayoutDashboard, ChevronDown,
  ChevronUp, RefreshCcw, ArrowUpDown,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth, canCreate } from '../context/AuthContext';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
type ElementType = 'column' | 'static-text' | 'logo' | 'divider' | 'spacer' | 'print-date';

interface BaseEl { id: string; type: ElementType; }

interface ColumnEl extends BaseEl {
  type: 'column'; columnKey: string; label?: string;
  align?: 'left' | 'center' | 'right'; format?: 'text' | 'number' | 'decimal2';
}
interface StaticTextEl extends BaseEl {
  type: 'static-text'; text: string;
  bold?: boolean; size?: 'sm' | 'base' | 'lg' | 'xl';
}
interface LogoEl extends BaseEl {
  type: 'logo'; dataUrl?: string;
  height?: number; align?: 'left' | 'center' | 'right';
}
interface DividerEl  extends BaseEl { type: 'divider'; }
interface SpacerEl   extends BaseEl { type: 'spacer'; height?: number; }
interface PrintDateEl extends BaseEl { type: 'print-date'; label?: string; }

type LayoutEl = ColumnEl | StaticTextEl | LogoEl | DividerEl | SpacerEl | PrintDateEl;

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
function genId() { return Math.random().toString(36).slice(2, 10); }

function getAvailableCols(report: any): { key: string; label: string }[] {
  if (!report) return [];
  const cols: { key: string; label: string }[] = [];
  for (const f of (report.fields as any[]) ?? []) {
    if (f.columnName && f.columnName !== '*') {
      const key = f.alias || f.columnName;
      if (!cols.some(c => c.key === key)) cols.push({ key, label: key });
    }
  }
  for (const formula of (report.formulas as any[]) ?? []) {
    const key = formula.alias || formula.name;
    if (key && !cols.some(c => c.key === key)) cols.push({ key, label: key });
  }
  return cols;
}

function makeDefault(type: ElementType, availCols: { key: string }[]): LayoutEl {
  const id = genId();
  switch (type) {
    case 'column':      return { id, type: 'column', columnKey: availCols[0]?.key ?? '', label: '', align: 'left', format: 'text' };
    case 'static-text': return { id, type: 'static-text', text: 'Judul Laporan', bold: true, size: 'lg' };
    case 'logo':        return { id, type: 'logo', height: 60, align: 'left' };
    case 'divider':     return { id, type: 'divider' };
    case 'spacer':      return { id, type: 'spacer', height: 16 };
    case 'print-date':  return { id, type: 'print-date', label: 'Dicetak pada:' };
  }
}

function elSummary(el: LayoutEl): string {
  switch (el.type) {
    case 'column':      return el.columnKey ? `Kolom: ${el.label || el.columnKey}` : '(pilih kolom)';
    case 'static-text': return el.text ? `"${el.text}"` : '(teks kosong)';
    case 'logo':        return el.dataUrl ? 'Gambar tersimpan ✓' : '(belum ada gambar)';
    case 'divider':     return '─────────────────────';
    case 'spacer':      return `Jarak ${el.height ?? 16}px`;
    case 'print-date':  return `${el.label || 'Dicetak pada:'} [tanggal]`;
  }
}

function fmtValue(value: any, format = 'text'): string {
  if (value === null || value === undefined) return '';
  if (format === 'number')   return isNaN(+value) ? String(value) : new Intl.NumberFormat('id-ID').format(+value);
  if (format === 'decimal2') return isNaN(+value) ? String(value) : new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(+value);
  return String(value);
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────
const TOOLBAR_TYPES: { type: ElementType; label: string; desc: string; icon: React.ReactNode }[] = [
  { type: 'static-text', label: 'Teks Statis',   desc: 'Judul atau label tetap',       icon: <Type size={15}/> },
  { type: 'logo',        label: 'Logo',           desc: 'Gambar/logo perusahaan',       icon: <Image size={15}/> },
  { type: 'divider',     label: 'Garis Pemisah',  desc: 'Garis horizontal antar bagian',icon: <Minus size={15}/> },
  { type: 'spacer',      label: 'Spacer',         desc: 'Baris kosong / jarak vertikal',icon: <ArrowUpDown size={15}/> },
  { type: 'print-date',  label: 'Tanggal Cetak',  desc: 'Tanggal otomatis saat cetak',  icon: <Calendar size={15}/> },
];

const TYPE_META: Record<ElementType, { label: string; bg: string; icon: React.ReactNode }> = {
  'column':      { label: 'Kolom',       bg: 'bg-primary/10 text-primary',       icon: <Columns size={13}/> },
  'static-text': { label: 'Teks',        bg: 'bg-violet-100 text-violet-700',    icon: <Type size={13}/> },
  'logo':        { label: 'Logo',        bg: 'bg-emerald-100 text-emerald-700',  icon: <Image size={13}/> },
  'divider':     { label: 'Garis',       bg: 'bg-muted text-muted-foreground',   icon: <Minus size={13}/> },
  'spacer':      { label: 'Spacer',      bg: 'bg-sky-100 text-sky-700',          icon: <ArrowUpDown size={13}/> },
  'print-date':  { label: 'Tgl. Cetak', bg: 'bg-amber-100 text-amber-700',      icon: <Calendar size={13}/> },
};

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

/** Renders a header element in preview (non-column) */
function HeaderRenderer({ el }: { el: LayoutEl }) {
  switch (el.type) {
    case 'static-text':
      return (
        <div className={`${
          el.size === 'sm' ? 'text-sm' : el.size === 'lg' ? 'text-xl' : el.size === 'xl' ? 'text-2xl' : 'text-base'
        } ${el.bold ? 'font-bold' : 'font-medium'} text-foreground`}>
          {el.text || <span className="italic text-muted-foreground">(teks kosong)</span>}
        </div>
      );
    case 'logo':
      return (
        <div className={el.align === 'center' ? 'text-center' : el.align === 'right' ? 'text-right' : 'text-left'}>
          {el.dataUrl
            ? <img src={el.dataUrl} alt="logo" style={{ height: el.height ?? 60, display: 'inline-block' }} className="rounded" />
            : <div className="w-20 h-10 bg-muted rounded border border-dashed border-border inline-flex items-center justify-center text-xs text-muted-foreground">Logo</div>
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

/** Inline edit form per element type */
function EditForm({ el, onUpdate, availCols }: { el: LayoutEl; onUpdate: (p: any) => void; availCols: { key: string; label: string }[] }) {
  if (el.type === 'column') return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Kolom Data</label>
        <select value={el.columnKey} onChange={e => onUpdate({ columnKey: e.target.value })}
          className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 font-mono">
          <option value="">— pilih kolom —</option>
          {availCols.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </div>
      <div>
        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Label Header Kolom</label>
        <input value={el.label ?? ''} onChange={e => onUpdate({ label: e.target.value })}
          placeholder={el.columnKey || 'sama dengan nama kolom'}
          className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
      </div>
      <div>
        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Rata Teks</label>
        <div className="flex gap-1">
          {(['left', 'center', 'right'] as const).map(a => (
            <button key={a} onClick={() => onUpdate({ align: a })}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                (el.align ?? 'left') === a ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border hover:border-primary/50'
              }`}>
              {a === 'left' ? '⬅ Kiri' : a === 'center' ? '↔ Tengah' : '➡ Kanan'}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Format Nilai</label>
        <select value={el.format ?? 'text'} onChange={e => onUpdate({ format: e.target.value })}
          className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40">
          <option value="text">Teks (default)</option>
          <option value="number">Angka ribuan (1.234)</option>
          <option value="decimal2">Desimal 2 angka (1.234,56)</option>
        </select>
      </div>
    </div>
  );

  if (el.type === 'static-text') return (
    <div className="space-y-3">
      <div>
        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Teks</label>
        <input value={el.text ?? ''} onChange={e => onUpdate({ text: e.target.value })}
          className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
      </div>
      <div className="flex flex-wrap gap-4 items-center">
        <div>
          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Ukuran</label>
          <select value={el.size ?? 'base'} onChange={e => onUpdate({ size: e.target.value })}
            className="px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40">
            <option value="sm">Kecil</option>
            <option value="base">Normal</option>
            <option value="lg">Besar</option>
            <option value="xl">Sangat Besar</option>
          </select>
        </div>
        <div className="flex items-center gap-2 self-end pb-0.5">
          <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Tebal</span>
          <button onClick={() => onUpdate({ bold: !el.bold })}
            className={`w-10 h-6 rounded-full transition-colors relative shrink-0 ${el.bold ? 'bg-primary' : 'bg-muted border border-border'}`}>
            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${el.bold ? 'translate-x-4' : ''}`} />
          </button>
        </div>
      </div>
    </div>
  );

  if (el.type === 'logo') return (
    <div className="space-y-3">
      <div>
        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">Upload Gambar</label>
        <input type="file" accept="image/*" onChange={e => {
          const file = e.target.files?.[0]; if (!file) return;
          const reader = new FileReader();
          reader.onload = ev => onUpdate({ dataUrl: ev.target?.result as string });
          reader.readAsDataURL(file);
        }} className="text-sm text-muted-foreground file:mr-3 file:px-3 file:py-1 file:text-xs file:font-semibold file:bg-primary/10 file:text-primary file:border file:border-primary/20 file:rounded-md file:cursor-pointer" />
        {el.dataUrl && (
          <div className="mt-2 flex items-center gap-3">
            <img src={el.dataUrl} alt="logo preview" style={{ maxHeight: el.height ?? 60, maxWidth: 200 }} className="rounded border border-border" />
            <button onClick={() => onUpdate({ dataUrl: undefined })} className="text-xs text-destructive hover:underline">Hapus</button>
          </div>
        )}
      </div>
      <div className="flex gap-4">
        <div>
          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Tinggi (px)</label>
          <input type="number" min={20} max={300} value={el.height ?? 60}
            onChange={e => onUpdate({ height: parseInt(e.target.value) || 60 })}
            className="w-24 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
        </div>
        <div>
          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Posisi</label>
          <select value={el.align ?? 'left'} onChange={e => onUpdate({ align: e.target.value })}
            className="px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40">
            <option value="left">Kiri</option>
            <option value="center">Tengah</option>
            <option value="right">Kanan</option>
          </select>
        </div>
      </div>
    </div>
  );

  if (el.type === 'divider') return (
    <p className="text-sm text-muted-foreground italic">Tidak ada pengaturan untuk garis pemisah.</p>
  );

  if (el.type === 'spacer') return (
    <div>
      <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Tinggi Jarak (px)</label>
      <input type="number" min={4} max={200} value={el.height ?? 16}
        onChange={e => onUpdate({ height: parseInt(e.target.value) || 16 })}
        className="w-28 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
    </div>
  );

  if (el.type === 'print-date') return (
    <div>
      <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">Label Prefiks</label>
      <input value={el.label ?? ''} onChange={e => onUpdate({ label: e.target.value })}
        placeholder="Dicetak pada:"
        className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
      <p className="text-xs text-muted-foreground mt-1.5 italic">
        Tampil sebagai: "{el.label || 'Dicetak pada:'} 20 Juli 2026"
      </p>
    </div>
  );

  return null;
}

/** One draggable card in the canvas */
function ElementCard({
  el, idx, isEditing, isDragOver, canEdit, availCols,
  onToggleEdit, onUpdate, onDelete, onMoveUp, onMoveDown,
  onDragStart, onDragOver, onDrop, onDragEnd,
  isFirst, isLast,
}: {
  el: LayoutEl; idx: number; isEditing: boolean; isDragOver: boolean;
  canEdit: boolean; availCols: { key: string; label: string }[];
  onToggleEdit: () => void; onUpdate: (p: any) => void; onDelete: () => void;
  onMoveUp: () => void; onMoveDown: () => void;
  onDragStart: () => void; onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void; onDragEnd: () => void;
  isFirst: boolean; isLast: boolean;
}) {
  const meta = TYPE_META[el.type];

  return (
    <div
      draggable={canEdit}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`border rounded-xl transition-all bg-card select-none ${
        isDragOver ? 'border-primary shadow-lg shadow-primary/10 scale-[1.015]' : 'border-border hover:border-primary/30'
      } ${isEditing ? 'border-primary/60 shadow-md shadow-primary/5' : ''}`}
    >
      {/* Header row */}
      <div className="flex items-center gap-2.5 px-4 py-3">
        {canEdit && (
          <GripVertical size={15} className="text-muted-foreground/50 cursor-grab active:cursor-grabbing shrink-0" />
        )}
        <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${meta.bg}`}>
          {meta.icon} {meta.label}
        </div>
        <p className="flex-1 text-xs text-muted-foreground truncate">{elSummary(el)}</p>
        {canEdit && (
          <div className="flex items-center gap-0.5 shrink-0">
            <button onClick={onMoveUp} disabled={isFirst} title="Naik"
              className="p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors rounded">
              <ChevronUp size={14} />
            </button>
            <button onClick={onMoveDown} disabled={isLast} title="Turun"
              className="p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors rounded">
              <ChevronDown size={14} />
            </button>
            <button onClick={onToggleEdit} title={isEditing ? 'Tutup' : 'Edit'}
              className={`p-1.5 rounded-md transition-colors ${isEditing ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-muted'}`}>
              {isEditing ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
            <button onClick={onDelete} title="Hapus"
              className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors">
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </div>

      {/* Edit form */}
      {isEditing && canEdit && (
        <div className="border-t border-border px-5 py-4 bg-muted/20 rounded-b-xl">
          <EditForm el={el} onUpdate={onUpdate} availCols={availCols} />
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────────────────────────────────────
export default function ReportLayoutEditor() {
  const [, params] = useRoute('/reports/:id/layout');
  const reportId = Number(params?.id);
  const { user } = useAuth();

  const { data: report, isLoading: isReportLoading } = useGetReport(reportId, {
    query: { enabled: !!reportId, queryKey: ['getReport', reportId] }
  });

  const [elements, setElements] = useState<LayoutEl[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'editor' | 'preview'>('editor');
  const [previewData, setPreviewData] = useState<{ columns: string[]; rows: any[]; error?: string } | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const dragIdxRef = useRef<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const availCols = useMemo(() => getAvailableCols(report), [report]);
  const canEdit = !!(user && canCreate(user.role));

  // Load existing layout config
  useEffect(() => {
    if (!reportId || loaded) return;
    fetch(`${BASE}/api/reports/${reportId}/layout`, { credentials: 'include' })
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data.layoutConfig?.elements)) setElements(data.layoutConfig.elements);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, [reportId, loaded]);

  const addElement = (type: ElementType, columnKey?: string) => {
    const el = columnKey
      ? { id: genId(), type: 'column' as const, columnKey, label: '', align: 'left' as const, format: 'text' as const }
      : makeDefault(type, availCols);
    setElements(prev => [...prev, el]);
    setEditingId(el.id);
  };

  const removeElement = (id: string) => {
    setElements(prev => prev.filter(e => e.id !== id));
    if (editingId === id) setEditingId(null);
  };

  const updateElement = (id: string, patch: Partial<LayoutEl>) => {
    setElements(prev => prev.map(e => e.id === id ? { ...e, ...patch } as LayoutEl : e));
  };

  const moveElement = (idx: number, dir: -1 | 1) => {
    const ni = idx + dir;
    if (ni < 0 || ni >= elements.length) return;
    const arr = [...elements];
    [arr[idx], arr[ni]] = [arr[ni], arr[idx]];
    setElements(arr);
  };

  // Drag handlers
  const handleDragStart = (idx: number) => { dragIdxRef.current = idx; };
  const handleDragOver = (e: React.DragEvent, idx: number) => { e.preventDefault(); setDragOverIdx(idx); };
  const handleDrop = (idx: number) => {
    const from = dragIdxRef.current;
    if (from === null || from === idx) { setDragOverIdx(null); return; }
    const arr = [...elements];
    const [item] = arr.splice(from, 1);
    arr.splice(idx, 0, item);
    setElements(arr);
    dragIdxRef.current = null;
    setDragOverIdx(null);
  };
  const handleDragEnd = () => { dragIdxRef.current = null; setDragOverIdx(null); };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const r = await fetch(`${BASE}/api/reports/${reportId}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ layoutConfig: { elements } }),
      });
      if (!r.ok) throw new Error('Save failed');
      toast.success('Layout berhasil disimpan');
    } catch {
      toast.error('Gagal menyimpan layout');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePreview = async () => {
    setIsPreviewing(true);
    setActiveTab('preview');
    setPreviewData(null);
    try {
      const r = await fetch(`${BASE}/api/reports/${reportId}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ limit: 10 }),
      });
      const data = await r.json();
      setPreviewData(data);
    } catch {
      toast.error('Gagal memuat preview');
    } finally {
      setIsPreviewing(false);
    }
  };

  if (isReportLoading || !loaded) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <RefreshCcw className="animate-spin text-primary w-8 h-8" />
      </div>
    );
  }

  if (!report) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <p className="text-muted-foreground">Report tidak ditemukan.</p>
      </div>
    );
  }

  // Derived for preview rendering
  const columnEls = elements.filter(e => e.type === 'column') as ColumnEl[];
  const headerEls = elements.filter(e => e.type !== 'column');

  // Build display columns: if layout has column elements, use them — filtered to keys that
  // actually exist in results. If the filter yields zero matches, fall back to all result
  // columns so the table is never blank due to stale config.
  const previewCols = previewData
    ? (() => {
        if (columnEls.length === 0) {
          return previewData.columns.map(c => ({ type: 'column' as const, id: '', columnKey: c, label: c, align: 'left' as const, format: 'text' as const }));
        }
        const matched = columnEls.filter(ce => previewData.columns.includes(ce.columnKey));
        if (matched.length > 0) return matched;
        // No layout keys matched — show all result columns with a stale-config indicator
        return previewData.columns.map(c => ({ type: 'column' as const, id: '', columnKey: c, label: c, align: 'left' as const, format: 'text' as const }));
      })()
    : [];

  return (
    <div className="flex flex-col h-screen bg-background font-sans overflow-hidden">
      {/* ── Header bar ── */}
      <header className="h-14 border-b border-border bg-card px-5 flex items-center gap-4 shrink-0 shadow-sm z-20">
        <Link href="/reports" className="text-muted-foreground hover:text-foreground transition-colors shrink-0">
          <ArrowLeft size={18} />
        </Link>
        <div className="flex-1 min-w-0">
          <span className="text-xs text-muted-foreground font-medium">Layout /</span>
          <span className="ml-1.5 font-bold text-foreground truncate">{report.name}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={handlePreview} disabled={isPreviewing}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-60">
            {isPreviewing ? <RefreshCcw size={14} className="animate-spin" /> : <Eye size={14} />} Preview
          </button>
          {canEdit && (
            <button onClick={handleSave} disabled={isSaving}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-bold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-all shadow-sm disabled:opacity-60">
              {isSaving ? <RefreshCcw size={14} className="animate-spin" /> : <Save size={14} />} Simpan
            </button>
          )}
        </div>
      </header>

      {/* ── Body ── */}
      <div className="flex-1 flex overflow-hidden">
        {/* ── Left Toolbar ── */}
        <aside className="w-60 bg-card border-r border-border flex flex-col shrink-0 overflow-y-auto">
          {/* Element type buttons */}
          <div className="p-4 border-b border-border">
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-3">Tambah Elemen</p>
            <div className="space-y-1">
              {TOOLBAR_TYPES.map(({ type, label, desc, icon }) => (
                <button key={type} onClick={() => addElement(type)} disabled={!canEdit}
                  className="flex items-start gap-2.5 w-full text-left px-3 py-2 rounded-lg hover:bg-primary/5 hover:border-primary/20 border border-transparent transition-all group disabled:opacity-50 disabled:cursor-not-allowed">
                  <span className="text-primary/60 group-hover:text-primary transition-colors mt-0.5 shrink-0">{icon}</span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground group-hover:text-primary leading-tight">{label}</p>
                    <p className="text-[10px] text-muted-foreground leading-tight mt-0.5">{desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Available columns section */}
          <div className="p-4 flex-1">
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2">
              Kolom Tersedia <span className="text-primary">({availCols.length})</span>
            </p>
            {availCols.length === 0 ? (
              <p className="text-xs text-muted-foreground italic leading-relaxed">
                Belum ada kolom spesifik. Kembali ke builder dan tambahkan field (bukan *).
              </p>
            ) : (
              <div className="space-y-1">
                {availCols.map(col => (
                  <button key={col.key} onClick={() => addElement('column', col.key)} disabled={!canEdit}
                    className="flex items-center gap-2 w-full text-left px-3 py-1.5 rounded-lg hover:bg-primary/5 border border-border hover:border-primary/30 transition-all group disabled:opacity-50 disabled:cursor-not-allowed">
                    <Columns size={11} className="text-primary/50 group-hover:text-primary shrink-0 transition-colors" />
                    <span className="text-xs font-mono text-foreground truncate flex-1">{col.label}</span>
                    <Plus size={11} className="text-muted-foreground group-hover:text-primary shrink-0 opacity-0 group-hover:opacity-100 transition-all" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* ── Right: Canvas / Preview ── */}
        <main className="flex-1 flex flex-col overflow-hidden">
          {/* Tab bar */}
          <div className="border-b border-border bg-muted/30 px-5 flex items-center shrink-0">
            {(['editor', 'preview'] as const).map(tab => (
              <button key={tab} onClick={() => setActiveTab(tab)}
                className={`px-5 py-3 text-sm font-semibold border-b-2 transition-colors mr-1 ${
                  activeTab === tab
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}>
                {tab === 'editor' ? '✏️ Editor' : '👁 Preview'}
              </button>
            ))}
            {elements.length > 0 && activeTab === 'editor' && (
              <span className="ml-auto text-xs text-muted-foreground">
                {elements.length} elemen · {columnEls.length} kolom · {headerEls.length} dekorator
              </span>
            )}
          </div>

          {/* ── Editor tab ── */}
          {activeTab === 'editor' && (
            <div className="flex-1 overflow-auto p-6">
              {elements.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center text-muted-foreground py-20">
                  <LayoutDashboard size={56} className="mb-5 opacity-10" />
                  <h3 className="text-lg font-bold text-foreground mb-1">Canvas Kosong</h3>
                  <p className="text-sm max-w-xs leading-relaxed">
                    Tambahkan elemen dari toolbar kiri. Seret kartu untuk mengubah urutan.<br/>
                    <span className="text-xs mt-1 block opacity-70">Jika tidak dikonfigurasi, laporan tetap berjalan dengan tampilan default.</span>
                  </p>
                </div>
              ) : (
                <div className="max-w-2xl mx-auto space-y-2">
                  {elements.map((el, idx) => (
                    <ElementCard
                      key={el.id}
                      el={el} idx={idx}
                      isEditing={editingId === el.id}
                      isDragOver={dragOverIdx === idx}
                      canEdit={canEdit}
                      availCols={availCols}
                      onToggleEdit={() => setEditingId(editingId === el.id ? null : el.id)}
                      onUpdate={patch => updateElement(el.id, patch)}
                      onDelete={() => removeElement(el.id)}
                      onMoveUp={() => moveElement(idx, -1)}
                      onMoveDown={() => moveElement(idx, 1)}
                      onDragStart={() => handleDragStart(idx)}
                      onDragOver={e => handleDragOver(e, idx)}
                      onDrop={() => handleDrop(idx)}
                      onDragEnd={handleDragEnd}
                      isFirst={idx === 0}
                      isLast={idx === elements.length - 1}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Preview tab ── */}
          {activeTab === 'preview' && (
            <div className="flex-1 overflow-auto p-6">
              {isPreviewing ? (
                <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground">
                  <RefreshCcw size={36} className="animate-spin text-primary opacity-50" />
                  <p className="text-sm font-medium">Memuat data preview...</p>
                </div>
              ) : !previewData ? (
                <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                  <Eye size={48} className="mb-4 opacity-10" />
                  <p className="text-base font-medium">Klik Preview untuk memuat data sampel.</p>
                  <p className="text-sm mt-1 opacity-60">Akan mengambil 10 baris pertama dari query.</p>
                </div>
              ) : previewData.error ? (
                <div className="bg-destructive/10 border border-destructive/20 rounded-xl p-5 text-destructive text-sm max-w-2xl mx-auto">
                  <strong>Error menjalankan query:</strong> {previewData.error}
                </div>
              ) : (
                <div className="max-w-5xl mx-auto space-y-4">
                  {/* Header elements */}
                  {headerEls.map(el => <HeaderRenderer key={el.id} el={el} />)}

                  {/* Data table */}
                  {previewCols.length === 0 && columnEls.length === 0 ? (
                    // No column config: show default all-columns table
                    <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                      <div className="px-4 py-2 bg-muted/50 text-xs text-muted-foreground border-b border-border">
                        Tampilan default — semua kolom (belum ada kolom dikonfigurasi di layout)
                      </div>
                      <div className="overflow-auto">
                        <table className="w-full text-left text-xs whitespace-nowrap">
                          <thead className="bg-muted border-b border-border">
                            <tr>
                              {previewData.columns.map(col => (
                                <th key={col} className="px-4 py-3 font-semibold text-muted-foreground">{col}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {previewData.rows.map((row: any, ri: number) => (
                              <tr key={ri} className={ri % 2 === 0 ? 'bg-background' : 'bg-muted/20'}>
                                {previewData.columns.map(col => (
                                  <td key={col} className="px-4 py-2 font-mono text-foreground">
                                    {row[col] == null ? <span className="italic text-muted-foreground">null</span> : String(row[col])}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : previewCols.length > 0 ? (
                    <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
                      <div className="overflow-auto">
                        <table className="w-full text-left text-xs whitespace-nowrap">
                          <thead className="bg-muted border-b border-border">
                            <tr>
                              {previewCols.map(col => (
                                <th key={col.columnKey}
                                  className={`px-4 py-3 font-semibold text-muted-foreground uppercase tracking-wide text-[11px] ${
                                    col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left'
                                  }`}>
                                  {col.label || col.columnKey}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {previewData.rows.map((row: any, ri: number) => (
                              <tr key={ri} className={ri % 2 === 0 ? 'bg-background' : 'bg-muted/20'}>
                                {previewCols.map(col => (
                                  <td key={col.columnKey}
                                    className={`px-4 py-2.5 font-mono ${
                                      col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left'
                                    }`}>
                                    {row[col.columnKey] == null
                                      ? <span className="italic text-muted-foreground">null</span>
                                      : fmtValue(row[col.columnKey], col.format)}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="px-4 py-2 bg-muted/20 border-t border-border text-xs text-muted-foreground">
                        Preview: {previewData.rows.length} baris pertama ·{' '}
                        {columnEls.length} kolom dikonfigurasi
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground italic">
                      Kolom yang dipilih tidak ditemukan dalam hasil query. Periksa konfigurasi kolom.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
