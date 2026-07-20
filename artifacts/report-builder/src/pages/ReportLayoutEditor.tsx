/**
 * ReportLayoutEditor — WYSIWYG A4 layout editor
 *
 * Three panels:
 *  Left   (220px) — element palette + available columns
 *  Center (flex)  — A4 paper canvas with @dnd-kit drag-and-drop
 *  Right  (280px) — properties panel for selected element
 *
 * Two DnD zones inside the canvas:
 *  • Header zone (vertical)  — non-column elements (logo, text, divider, spacer, date)
 *  • Table zone  (horizontal) — column elements as draggable table headers
 *
 * Print: opens a new window with actual query data + layout applied, then window.print()
 */
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useRoute, Link } from 'wouter';
import { useGetReport } from '@workspace/api-client-react';
import {
  ArrowLeft, Type, Image as ImageIcon, Minus, Calendar, Columns,
  GripVertical, Trash2, Save, Printer, RefreshCcw, X, Plus,
  ArrowUpDown, Settings2, ChevronLeft, ChevronRight,
} from 'lucide-react';
import {
  DndContext, DragOverlay, closestCenter,
  PointerSensor, useSensor, useSensors,
  type DragEndEvent, type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext, verticalListSortingStrategy, horizontalListSortingStrategy,
  useSortable, arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { toast } from 'sonner';
import { useAuth, canCreate } from '../context/AuthContext';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
type ElementType = 'column' | 'static-text' | 'logo' | 'divider' | 'spacer' | 'print-date';

interface ColumnEl    { id: string; type: 'column'; columnKey: string; label?: string; align?: 'left'|'center'|'right'; format?: 'text'|'number'|'decimal2'; }
interface StaticTextEl{ id: string; type: 'static-text'; text: string; bold?: boolean; size?: 'sm'|'base'|'lg'|'xl'; align?: 'left'|'center'|'right'; }
interface LogoEl      { id: string; type: 'logo'; dataUrl?: string; height?: number; align?: 'left'|'center'|'right'; }
interface DividerEl   { id: string; type: 'divider'; }
interface SpacerEl    { id: string; type: 'spacer'; height?: number; }
interface PrintDateEl { id: string; type: 'print-date'; label?: string; align?: 'left'|'center'|'right'; }

type LayoutEl = ColumnEl | StaticTextEl | LogoEl | DividerEl | SpacerEl | PrintDateEl;

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
const genId = () => Math.random().toString(36).slice(2, 10);

function getAvailableCols(report: any): { key: string; label: string }[] {
  if (!report) return [];
  const cols: { key: string; label: string }[] = [];
  for (const f of (report.fields as any[]) ?? []) {
    if (f.columnName && f.columnName !== '*') {
      const key = f.alias || f.columnName;
      if (!cols.some(c => c.key === key)) cols.push({ key, label: key });
    }
  }
  for (const fm of (report.formulas as any[]) ?? []) {
    const key = fm.alias || fm.name;
    if (key && !cols.some(c => c.key === key)) cols.push({ key, label: key });
  }
  return cols;
}

function makeDefault(type: Exclude<ElementType, 'column'>): LayoutEl {
  const id = genId();
  switch (type) {
    case 'static-text': return { id, type, text: 'Judul Laporan', bold: true, size: 'xl', align: 'left' };
    case 'logo':        return { id, type, height: 56, align: 'left' };
    case 'divider':     return { id, type };
    case 'spacer':      return { id, type, height: 16 };
    case 'print-date':  return { id, type, label: 'Dicetak pada:', align: 'left' };
  }
}

function fmtV(value: any, format = 'text'): string {
  if (value == null) return '';
  if (format === 'number')   return isNaN(+value) ? String(value) : new Intl.NumberFormat('id-ID').format(+value);
  if (format === 'decimal2') return isNaN(+value) ? String(value) : new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(+value);
  return String(value);
}

const SAMPLE_VALUES: Record<string, string> = {
  text: '–', number: '1.234', decimal2: '1.234,56',
};

// ─────────────────────────────────────────────────────────────────────────────
// Print HTML builder
// ─────────────────────────────────────────────────────────────────────────────
function buildPrintHTML(elements: LayoutEl[], data: { columns: string[]; rows: any[] }, reportName: string): string {
  const headerEls = elements.filter(e => e.type !== 'column');
  const colEls = elements.filter(e => e.type === 'column') as ColumnEl[];
  const displayCols = colEls.length > 0
    ? colEls.filter(ce => data.columns.includes(ce.columnKey))
    : data.columns.map(c => ({ columnKey: c, label: c, align: 'left' as const, format: 'text' }));

  const headerHtml = headerEls.map(el => {
    switch (el.type) {
      case 'static-text': {
        const size = el.size === 'xl' ? '20pt' : el.size === 'lg' ? '15pt' : el.size === 'sm' ? '9pt' : '11pt';
        const align = el.align || 'left';
        return `<div style="font-size:${size};font-weight:${el.bold ? 'bold' : 'normal'};text-align:${align};margin-bottom:6px;line-height:1.3">${el.text || ''}</div>`;
      }
      case 'logo':
        return el.dataUrl ? `<div style="text-align:${el.align || 'left'};margin-bottom:8px"><img src="${el.dataUrl}" style="height:${el.height || 56}px;max-width:100%" /></div>` : '';
      case 'divider':
        return `<hr style="border:none;border-top:1px solid #bbb;margin:8px 0" />`;
      case 'spacer':
        return `<div style="height:${el.height || 16}px"></div>`;
      case 'print-date':
        return `<div style="font-size:9pt;color:#666;text-align:${el.align || 'left'};margin-bottom:6px">${el.label || 'Dicetak pada:'} ${new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}</div>`;
      default: return '';
    }
  }).join('');

  const tableHtml = displayCols.length > 0 ? `
    <table style="width:100%;border-collapse:collapse;margin-top:10px;font-size:10pt">
      <thead>
        <tr style="border-bottom:2px solid #333;background:#f5f5f5">
          ${displayCols.map(c => `<th style="padding:6px 8px;text-align:${c.align || 'left'};font-size:8.5pt;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;white-space:nowrap">${c.label || c.columnKey}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${data.rows.map((row, i) => `
          <tr style="${i % 2 === 1 ? 'background:#f9f9f9' : ''}">
            ${displayCols.map(c => {
              const v = row[c.columnKey];
              return `<td style="padding:5px 8px;border-bottom:1px solid #e8e8e8;text-align:${c.align || 'left'}">${v == null ? '' : fmtV(v, c.format)}</td>`;
            }).join('')}
          </tr>`).join('')}
      </tbody>
    </table>` : '';

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>${reportName}</title>
  <style>
    @page { size: A4; margin: 20mm 25mm; }
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; font-size: 11pt; color: #1a1a1a; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    img { max-width: 100%; }
  </style>
</head>
<body>${headerHtml}${tableHtml}</body>
</html>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// WYSIWYG element renderer (on the A4 canvas)
// ─────────────────────────────────────────────────────────────────────────────
function PageElView({ el }: { el: LayoutEl }) {
  switch (el.type) {
    case 'static-text': {
      const sz = el.size === 'xl' ? 'text-2xl' : el.size === 'lg' ? 'text-lg' : el.size === 'sm' ? 'text-xs' : 'text-sm';
      const al = el.align === 'center' ? 'text-center' : el.align === 'right' ? 'text-right' : 'text-left';
      return (
        <div className={`${sz} ${el.bold ? 'font-bold' : ''} ${al} text-gray-800 leading-snug`}>
          {el.text || <span className="text-gray-300 italic font-normal text-sm">Teks kosong</span>}
        </div>
      );
    }
    case 'logo': {
      const al = el.align === 'center' ? 'text-center' : el.align === 'right' ? 'text-right' : 'text-left';
      return (
        <div className={al}>
          {el.dataUrl
            ? <img src={el.dataUrl} style={{ height: el.height ?? 56, display: 'inline-block' }} alt="logo" />
            : <div className="inline-flex items-center gap-2 border border-dashed border-gray-300 rounded px-4 py-2 text-gray-400 text-xs bg-gray-50">
                <ImageIcon size={14} /> Upload logo di panel kanan
              </div>
          }
        </div>
      );
    }
    case 'divider': return <hr className="border-gray-300" />;
    case 'spacer':  return (
      <div style={{ height: Math.max(el.height ?? 16, 16) }} className="bg-sky-50/50 border border-dashed border-sky-200 rounded flex items-center justify-center">
        <span className="text-[9px] text-sky-300">spacer {el.height ?? 16}px</span>
      </div>
    );
    case 'print-date': {
      const al = el.align === 'center' ? 'text-center' : el.align === 'right' ? 'text-right' : 'text-left';
      return (
        <p className={`text-xs text-gray-500 ${al}`}>
          {el.label || 'Dicetak pada:'} {new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}
        </p>
      );
    }
    default: return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sortable header element (vertical zone)
// ─────────────────────────────────────────────────────────────────────────────
function SortableHeaderEl({
  el, selected, canEdit, onSelect, onDelete,
}: { el: LayoutEl; selected: boolean; canEdit: boolean; onSelect: () => void; onDelete: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: el.id });
  const style = { transform: CSS.Transform.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={onSelect}
      className={`relative group rounded cursor-pointer transition-all ${isDragging ? 'opacity-30' : ''} ${
        selected
          ? 'ring-2 ring-primary ring-offset-1 bg-primary/3'
          : 'hover:ring-1 hover:ring-primary/40 hover:bg-gray-50'
      }`}
    >
      {/* Drag handle — left gutter */}
      {canEdit && (
        <div
          {...attributes} {...listeners}
          className="absolute -left-7 top-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing opacity-0 group-hover:opacity-100 text-gray-400 hover:text-gray-600 transition-opacity p-1 rounded"
          onClick={e => e.stopPropagation()}
        >
          <GripVertical size={15} />
        </div>
      )}
      {/* Delete button — right gutter */}
      {canEdit && (
        <button
          onClick={e => { e.stopPropagation(); onDelete(); }}
          className="absolute -right-7 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 text-red-400 hover:text-red-600 transition-opacity p-1 rounded"
        >
          <Trash2 size={13} />
        </button>
      )}
      <div className="py-0.5">
        <PageElView el={el} />
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sortable column header (horizontal table zone)
// ─────────────────────────────────────────────────────────────────────────────
function SortableColHeader({
  col, selected, canEdit, onSelect, onDelete,
}: { col: ColumnEl; selected: boolean; canEdit: boolean; onSelect: () => void; onDelete: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: col.id });
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.3 : 1 };

  return (
    <th
      ref={setNodeRef}
      style={style}
      onClick={onSelect}
      className={`group relative border-b-2 border-gray-700 px-3 py-2 cursor-pointer transition-all select-none whitespace-nowrap ${
        col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
      } ${selected ? 'bg-primary/15 border-b-primary' : 'bg-gray-100 hover:bg-primary/5'}`}
    >
      <div className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-gray-700 ${
        col.align === 'right' ? 'justify-end' : col.align === 'center' ? 'justify-center' : 'justify-start'
      }`}>
        {canEdit && (
          <span
            {...attributes} {...listeners}
            className="cursor-grab active:cursor-grabbing text-gray-400 hover:text-gray-600 shrink-0"
            onClick={e => e.stopPropagation()}
          >
            <GripVertical size={11} />
          </span>
        )}
        <span>{col.label || col.columnKey || '—'}</span>
      </div>
      {/* Delete on hover */}
      {canEdit && (
        <button
          onClick={e => { e.stopPropagation(); onDelete(); }}
          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-100 text-red-500 hover:bg-red-500 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10"
        >
          <X size={9} />
        </button>
      )}
    </th>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Properties panel
// ─────────────────────────────────────────────────────────────────────────────
function PropertiesPanel({
  el, availCols, onUpdate, onDelete, onClose,
}: { el: LayoutEl; availCols: { key: string; label: string }[]; onUpdate: (p: any) => void; onDelete: () => void; onClose: () => void }) {
  const Label = ({ children }: { children: React.ReactNode }) => (
    <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">{children}</label>
  );
  const Input = (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} className={`w-full px-2.5 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 ${props.className ?? ''}`} />
  );
  const Select = (props: React.SelectHTMLAttributes<HTMLSelectElement>) => (
    <select {...props} className="w-full px-2.5 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/30" />
  );

  const AlignButtons = ({ value, onChange }: { value?: string; onChange: (v: string) => void }) => (
    <div className="flex gap-1">
      {(['left', 'center', 'right'] as const).map(a => (
        <button key={a} onClick={() => onChange(a)}
          className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
            (value ?? 'left') === a ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border hover:border-primary/50'
          }`}>
          {a === 'left' ? '⬅' : a === 'center' ? '↔' : '➡'} {a === 'left' ? 'Kiri' : a === 'center' ? 'Tengah' : 'Kanan'}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-muted/30 shrink-0">
        <div className="flex items-center gap-2">
          <Settings2 size={14} className="text-primary" />
          <span className="text-xs font-bold text-foreground uppercase tracking-wide">Properti</span>
        </div>
        <button onClick={onClose} className="p-1 text-muted-foreground hover:text-foreground rounded transition-colors">
          <X size={14} />
        </button>
      </div>

      {/* Fields */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {el.type === 'column' && (
          <>
            <div>
              <Label>Kolom Data</Label>
              <Select value={el.columnKey} onChange={e => onUpdate({ columnKey: e.target.value })}>
                <option value="">— pilih kolom —</option>
                {availCols.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
              </Select>
            </div>
            <div>
              <Label>Label Header</Label>
              <Input value={el.label ?? ''} onChange={e => onUpdate({ label: e.target.value })} placeholder={el.columnKey || 'nama kolom'} />
            </div>
            <div>
              <Label>Rata Teks</Label>
              <AlignButtons value={el.align} onChange={v => onUpdate({ align: v })} />
            </div>
            <div>
              <Label>Format Nilai</Label>
              <Select value={el.format ?? 'text'} onChange={e => onUpdate({ format: e.target.value })}>
                <option value="text">Teks (default)</option>
                <option value="number">Angka ribuan (1.234)</option>
                <option value="decimal2">Desimal 2 angka (1.234,56)</option>
              </Select>
            </div>
          </>
        )}

        {el.type === 'static-text' && (
          <>
            <div>
              <Label>Teks</Label>
              <Input value={el.text ?? ''} onChange={e => onUpdate({ text: e.target.value })} />
            </div>
            <div>
              <Label>Ukuran</Label>
              <Select value={el.size ?? 'base'} onChange={e => onUpdate({ size: e.target.value })}>
                <option value="sm">Kecil (9pt)</option>
                <option value="base">Normal (11pt)</option>
                <option value="lg">Besar (15pt)</option>
                <option value="xl">Sangat Besar (20pt)</option>
              </Select>
            </div>
            <div>
              <Label>Rata Teks</Label>
              <AlignButtons value={el.align} onChange={v => onUpdate({ align: v })} />
            </div>
            <div className="flex items-center justify-between">
              <Label>Tebal (Bold)</Label>
              <button onClick={() => onUpdate({ bold: !el.bold })}
                className={`w-10 h-6 rounded-full transition-colors relative shrink-0 ${el.bold ? 'bg-primary' : 'bg-muted border border-border'}`}>
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${el.bold ? 'translate-x-4' : ''}`} />
              </button>
            </div>
          </>
        )}

        {el.type === 'logo' && (
          <>
            <div>
              <Label>Gambar Logo</Label>
              <label className="flex flex-col items-center gap-2 border-2 border-dashed border-border rounded-xl p-4 cursor-pointer hover:border-primary/40 hover:bg-primary/5 transition-colors">
                {el.dataUrl
                  ? <img src={el.dataUrl} alt="logo" style={{ maxHeight: el.height ?? 56, maxWidth: '100%' }} className="rounded" />
                  : <><ImageIcon size={24} className="text-muted-foreground/40" /><span className="text-xs text-muted-foreground">Klik untuk upload</span></>
                }
                <input type="file" accept="image/*" className="hidden" onChange={e => {
                  const file = e.target.files?.[0]; if (!file) return;
                  new Promise<string>(res => { const r = new FileReader(); r.onload = ev => res(ev.target?.result as string); r.readAsDataURL(file); })
                    .then(dataUrl => onUpdate({ dataUrl }));
                }} />
              </label>
              {el.dataUrl && <button onClick={() => onUpdate({ dataUrl: undefined })} className="text-xs text-destructive hover:underline mt-1">Hapus gambar</button>}
            </div>
            <div>
              <Label>Tinggi (px)</Label>
              <Input type="number" min={20} max={300} value={el.height ?? 56} onChange={e => onUpdate({ height: parseInt(e.target.value) || 56 })} />
            </div>
            <div>
              <Label>Posisi</Label>
              <AlignButtons value={el.align} onChange={v => onUpdate({ align: v })} />
            </div>
          </>
        )}

        {el.type === 'divider' && (
          <p className="text-sm text-muted-foreground italic text-center py-4">Tidak ada pengaturan untuk garis pemisah.</p>
        )}

        {el.type === 'spacer' && (
          <div>
            <Label>Tinggi Jarak (px)</Label>
            <Input type="number" min={4} max={200} value={el.height ?? 16} onChange={e => onUpdate({ height: parseInt(e.target.value) || 16 })} />
          </div>
        )}

        {el.type === 'print-date' && (
          <>
            <div>
              <Label>Label Prefiks</Label>
              <Input value={el.label ?? ''} onChange={e => onUpdate({ label: e.target.value })} placeholder="Dicetak pada:" />
              <p className="text-[10px] text-muted-foreground mt-1">Contoh: "{el.label || 'Dicetak pada:'} 20 Juli 2026"</p>
            </div>
            <div>
              <Label>Posisi</Label>
              <AlignButtons value={el.align} onChange={v => onUpdate({ align: v })} />
            </div>
          </>
        )}
      </div>

      {/* Delete */}
      <div className="p-4 border-t border-border shrink-0">
        <button onClick={() => { onDelete(); onClose(); }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-destructive border border-destructive/30 rounded-lg hover:bg-destructive/10 transition-colors">
          <Trash2 size={13} /> Hapus Elemen
        </button>
      </div>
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

  // ── State ──
  const [elements, setElements]     = useState<LayoutEl[]>([]);
  const [loaded, setLoaded]         = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isSaving, setIsSaving]     = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [propsPanelOpen, setPropsPanelOpen] = useState(true);

  // Active drag id for DragOverlay
  const [activeHeaderId, setActiveHeaderId] = useState<string | null>(null);
  const [activeColId, setActiveColId]       = useState<string | null>(null);

  const canEdit = !!(user && canCreate(user.role));
  const availCols = useMemo(() => getAvailableCols(report), [report]);

  // Derived lists
  const headerEls = useMemo(() => elements.filter(e => e.type !== 'column'), [elements]);
  const columnEls = useMemo(() => elements.filter(e => e.type === 'column') as ColumnEl[], [elements]);
  const selectedEl = useMemo(() => elements.find(e => e.id === selectedId) ?? null, [elements, selectedId]);

  // ── DnD sensors ──
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  // ── Load layout ──
  useEffect(() => {
    if (!reportId || loaded) return;
    fetch(`${BASE}/api/reports/${reportId}/layout`, { credentials: 'include' })
      .then(r => r.json())
      .then(data => { if (Array.isArray(data.layoutConfig?.elements)) setElements(data.layoutConfig.elements); setLoaded(true); })
      .catch(() => setLoaded(true));
  }, [reportId, loaded]);

  // ── Helpers ──
  const addHeaderEl = useCallback((type: Exclude<ElementType, 'column'>) => {
    const el = makeDefault(type);
    setElements(prev => {
      const h = prev.filter(e => e.type !== 'column');
      const c = prev.filter(e => e.type === 'column');
      return [...h, el, ...c];
    });
    setSelectedId(el.id);
    setPropsPanelOpen(true);
  }, []);

  const addColumnEl = useCallback((columnKey: string) => {
    const el: ColumnEl = { id: genId(), type: 'column', columnKey, label: '', align: 'left', format: 'text' };
    setElements(prev => [...prev, el]);
    setSelectedId(el.id);
    setPropsPanelOpen(true);
  }, []);

  const removeEl = useCallback((id: string) => {
    setElements(prev => prev.filter(e => e.id !== id));
    setSelectedId(sel => sel === id ? null : sel);
  }, []);

  const updateEl = useCallback((id: string, patch: any) => {
    setElements(prev => prev.map(e => e.id === id ? { ...e, ...patch } as LayoutEl : e));
  }, []);

  // ── DnD handlers ──
  const onHeaderDragStart = (e: DragStartEvent) => setActiveHeaderId(String(e.active.id));
  const onHeaderDragEnd   = (e: DragEndEvent) => {
    setActiveHeaderId(null);
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = headerEls.findIndex(x => x.id === active.id);
    const to   = headerEls.findIndex(x => x.id === over.id);
    const newH = arrayMove(headerEls, from, to);
    setElements([...newH, ...columnEls]);
  };

  const onColDragStart = (e: DragStartEvent) => setActiveColId(String(e.active.id));
  const onColDragEnd   = (e: DragEndEvent) => {
    setActiveColId(null);
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = columnEls.findIndex(x => x.id === active.id);
    const to   = columnEls.findIndex(x => x.id === over.id);
    const newC = arrayMove(columnEls, from, to);
    setElements([...headerEls, ...newC]);
  };

  // ── Save ──
  const handleSave = async () => {
    setIsSaving(true);
    try {
      const r = await fetch(`${BASE}/api/reports/${reportId}/layout`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ layoutConfig: { elements } }),
      });
      if (!r.ok) throw new Error();
      toast.success('Layout berhasil disimpan');
    } catch { toast.error('Gagal menyimpan layout'); }
    finally { setIsSaving(false); }
  };

  // ── Print ──
  const handlePrint = async () => {
    setIsPrinting(true);
    try {
      const r = await fetch(`${BASE}/api/reports/${reportId}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({}),
      });
      const data = await r.json();
      if (data.error) { toast.error('Query error: ' + data.error); return; }
      const html = buildPrintHTML(elements, data, report?.name ?? 'Laporan');
      const win = window.open('', '_blank');
      if (!win) { toast.error('Popup diblokir browser — izinkan popup untuk halaman ini'); return; }
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.addEventListener('load', () => setTimeout(() => win.print(), 250));
    } catch { toast.error('Gagal membuka print'); }
    finally { setIsPrinting(false); }
  };

  // ── Loading states ──
  if (isReportLoading || !loaded) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <RefreshCcw className="animate-spin text-primary w-7 h-7" />
      </div>
    );
  }
  if (!report) return (
    <div className="flex items-center justify-center h-screen text-muted-foreground">Report tidak ditemukan.</div>
  );

  const activeHeaderEl = activeHeaderId ? headerEls.find(e => e.id === activeHeaderId) : null;
  const activeColEl    = activeColId    ? columnEls.find(e => e.id === activeColId)    : null;

  return (
    <div className="flex flex-col h-screen bg-background font-sans overflow-hidden">

      {/* ── Header bar ── */}
      <header className="h-14 border-b border-border bg-card px-5 flex items-center gap-4 shrink-0 shadow-sm z-20">
        <Link href="/reports" className="text-muted-foreground hover:text-foreground transition-colors shrink-0">
          <ArrowLeft size={18} />
        </Link>
        <div className="flex-1 min-w-0">
          <span className="text-[11px] text-muted-foreground font-medium tracking-wide">LAYOUT /</span>
          <span className="ml-2 font-bold text-foreground">{report.name}</span>
        </div>
        <span className="text-[10px] text-muted-foreground border border-dashed border-border rounded px-2 py-0.5 hidden sm:block">
          {elements.length} elemen · {columnEls.length} kolom · {headerEls.length} header
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={handlePrint} disabled={isPrinting}
            className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-60">
            {isPrinting ? <RefreshCcw size={14} className="animate-spin" /> : <Printer size={14} />}
            <span className="hidden sm:inline">Cetak PDF</span>
          </button>
          {canEdit && (
            <button onClick={handleSave} disabled={isSaving}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-bold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-all shadow-sm disabled:opacity-60">
              {isSaving ? <RefreshCcw size={14} className="animate-spin" /> : <Save size={14} />}
              Simpan
            </button>
          )}
        </div>
      </header>

      {/* ── Body ── */}
      <div className="flex-1 flex overflow-hidden">

        {/* ── Left palette ── */}
        <aside className="w-[200px] bg-card border-r border-border flex flex-col shrink-0 overflow-y-auto">
          {/* Non-column elements */}
          <div className="p-3 border-b border-border">
            <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-2">Header</p>
            <div className="space-y-0.5">
              {([
                { type: 'static-text' as const, label: 'Teks',       icon: <Type size={13}/> },
                { type: 'logo'        as const, label: 'Logo',       icon: <ImageIcon size={13}/> },
                { type: 'divider'     as const, label: 'Garis',      icon: <Minus size={13}/> },
                { type: 'spacer'      as const, label: 'Spacer',     icon: <ArrowUpDown size={13}/> },
                { type: 'print-date'  as const, label: 'Tgl. Cetak', icon: <Calendar size={13}/> },
              ]).map(({ type, label, icon }) => (
                <button key={type} onClick={() => addHeaderEl(type)} disabled={!canEdit}
                  className="flex items-center gap-2 w-full px-2.5 py-2 rounded-lg text-left text-xs font-medium hover:bg-primary/5 hover:text-primary border border-transparent hover:border-primary/20 transition-all disabled:opacity-40 text-foreground group">
                  <span className="text-muted-foreground group-hover:text-primary transition-colors shrink-0">{icon}</span>
                  {label}
                  <Plus size={10} className="ml-auto opacity-0 group-hover:opacity-70 shrink-0" />
                </button>
              ))}
            </div>
          </div>

          {/* Column list */}
          <div className="p-3 flex-1">
            <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-2">
              Kolom Data <span className="text-primary">({availCols.length})</span>
            </p>
            {availCols.length === 0
              ? <p className="text-[10px] text-muted-foreground italic leading-relaxed">Belum ada kolom. Tambahkan field spesifik di Query Builder.</p>
              : (
                <div className="space-y-0.5">
                  {availCols.map(col => (
                    <button key={col.key} onClick={() => addColumnEl(col.key)} disabled={!canEdit}
                      className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-primary/5 border border-border hover:border-primary/30 transition-all group disabled:opacity-40">
                      <Columns size={10} className="text-primary/50 group-hover:text-primary shrink-0 transition-colors" />
                      <span className="text-[11px] font-mono text-foreground truncate flex-1">{col.label}</span>
                      <Plus size={9} className="text-muted-foreground group-hover:text-primary shrink-0 opacity-0 group-hover:opacity-100 transition-all" />
                    </button>
                  ))}
                </div>
              )
            }
          </div>
        </aside>

        {/* ── Center: A4 canvas ── */}
        <main className="flex-1 overflow-auto bg-[#e8e8e8] flex flex-col items-center py-8 px-10">
          {/* Paper */}
          <div className="w-full max-w-[794px] bg-white shadow-2xl rounded-sm ring-1 ring-black/10"
               style={{ minHeight: 1123, padding: '72px 80px' }}>

            {/* === HEADER ZONE === */}
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={onHeaderDragStart}
              onDragEnd={onHeaderDragEnd}
            >
              <SortableContext items={headerEls.map(e => e.id)} strategy={verticalListSortingStrategy}>
                <div className="space-y-2 relative pl-7 pr-7">
                  {headerEls.length === 0 && (
                    <div className="border-2 border-dashed border-gray-200 rounded-lg py-6 text-center text-gray-300 text-xs select-none">
                      ↑ Tambahkan elemen header (logo, judul, tanggal) dari panel kiri
                    </div>
                  )}
                  {headerEls.map(el => (
                    <SortableHeaderEl
                      key={el.id} el={el}
                      selected={selectedId === el.id}
                      canEdit={canEdit}
                      onSelect={() => { setSelectedId(el.id); setPropsPanelOpen(true); }}
                      onDelete={() => removeEl(el.id)}
                    />
                  ))}
                </div>
              </SortableContext>
              <DragOverlay>
                {activeHeaderEl && (
                  <div className="bg-white ring-2 ring-primary rounded px-2 py-1 shadow-xl opacity-90">
                    <PageElView el={activeHeaderEl} />
                  </div>
                )}
              </DragOverlay>
            </DndContext>

            {/* Spacer between header and table */}
            {headerEls.length > 0 && columnEls.length > 0 && <div className="mt-5" />}

            {/* === TABLE ZONE === */}
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={onColDragStart}
              onDragEnd={onColDragEnd}
            >
              {columnEls.length === 0 ? (
                <div className="border-2 border-dashed border-gray-200 rounded-lg py-6 text-center text-gray-300 text-xs select-none mt-4">
                  ↑ Tambahkan kolom data dari panel kiri untuk membuat tabel
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <SortableContext items={columnEls.map(e => e.id)} strategy={horizontalListSortingStrategy}>
                      <thead>
                        <tr>
                          {columnEls.map(col => (
                            <SortableColHeader
                              key={col.id} col={col}
                              selected={selectedId === col.id}
                              canEdit={canEdit}
                              onSelect={() => { setSelectedId(col.id); setPropsPanelOpen(true); }}
                              onDelete={() => removeEl(col.id)}
                            />
                          ))}
                        </tr>
                      </thead>
                    </SortableContext>
                    <tbody>
                      {[0, 1, 2, 3].map(ri => (
                        <tr key={ri} className={ri % 2 === 1 ? 'bg-gray-50' : 'bg-white'}>
                          {columnEls.map(col => (
                            <td key={col.id}
                              className={`px-3 py-2 text-gray-400 text-xs border-b border-gray-100 ${
                                col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                              }`}>
                              {SAMPLE_VALUES[col.format ?? 'text']}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <DragOverlay>
                {activeColEl && (
                  <div className="bg-gray-100 border border-primary rounded px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-gray-700 shadow-xl">
                    {activeColEl.label || activeColEl.columnKey}
                  </div>
                )}
              </DragOverlay>
            </DndContext>

            {elements.length === 0 && (
              <div className="flex flex-col items-center justify-center py-32 text-gray-300 text-center select-none">
                <div className="text-5xl mb-4">📄</div>
                <p className="text-sm font-medium text-gray-400">Halaman Kosong</p>
                <p className="text-xs mt-1">Tambahkan elemen dari panel kiri untuk mulai mendesain layout</p>
              </div>
            )}
          </div>

          {/* Bottom hint */}
          <p className="text-[10px] text-gray-400 mt-4 text-center">
            Seret <GripVertical size={10} className="inline" /> untuk mengubah urutan · Klik elemen untuk edit properti · Tekan Cetak PDF untuk export
          </p>
        </main>

        {/* ── Right: Properties panel ── */}
        {propsPanelOpen && selectedEl ? (
          <aside className="w-[260px] bg-card border-l border-border flex flex-col shrink-0 overflow-hidden">
            <PropertiesPanel
              el={selectedEl}
              availCols={availCols}
              onUpdate={patch => updateEl(selectedEl.id, patch)}
              onDelete={() => removeEl(selectedEl.id)}
              onClose={() => { setSelectedId(null); setPropsPanelOpen(false); }}
            />
          </aside>
        ) : (
          <div className="w-10 bg-card border-l border-border flex flex-col items-center py-4 shrink-0">
            <button
              onClick={() => setPropsPanelOpen(true)}
              className="p-2 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
              title="Buka panel properti"
            >
              <ChevronLeft size={14} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
