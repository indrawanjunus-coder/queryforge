/**
 * ReportLayoutEditor — True Drag-and-Drop WYSIWYG report layout editor
 *
 * Architecture:
 *  - ONE DndContext encompasses palette items + canvas elements
 *  - Left palette: useDraggable per item → drag onto canvas to add
 *  - Canvas: two SortableContexts (header zone vertical, table zone horizontal)
 *  - Dropping palette item over canvas element → insert before it
 *  - Dropping palette item on empty zone → append to zone
 *  - Orientation toggle: Portrait A4 (default) / Landscape A4
 *  - Print: generates proper print HTML + window.print()
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useRoute, Link } from 'wouter';
import { useGetReport } from '@workspace/api-client-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ArrowLeft, Type, Image as ImageIcon, Minus, Calendar, Columns,
  GripVertical, Trash2, Save, Printer, RefreshCcw, X,
  ArrowUpDown, Settings2, ZoomIn, ZoomOut,
} from 'lucide-react';
import {
  DndContext, DragOverlay, closestCenter,
  PointerSensor, useSensor, useSensors,
  useDroppable, useDraggable,
  type DragStartEvent, type DragEndEvent, type DragOverEvent,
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
type Orientation = 'portrait' | 'landscape';
type ElType = 'column' | 'static-text' | 'logo' | 'divider' | 'spacer' | 'print-date';
type Align = 'left' | 'center' | 'right';
type TextSize = 'sm' | 'base' | 'lg' | 'xl';
type NumFmt = 'text' | 'number' | 'decimal2';

interface ColumnEl    { id: string; type: 'column'; columnKey: string; label?: string; align?: Align; format?: NumFmt; width?: number; }
interface StaticTextEl{ id: string; type: 'static-text'; text: string; bold?: boolean; size?: TextSize; align?: Align; }
interface LogoEl      { id: string; type: 'logo'; dataUrl?: string; height?: number; align?: Align; }
interface DividerEl   { id: string; type: 'divider'; }
interface SpacerEl    { id: string; type: 'spacer'; height?: number; }
interface PrintDateEl { id: string; type: 'print-date'; label?: string; align?: Align; }
type LayoutEl = ColumnEl | StaticTextEl | LogoEl | DividerEl | SpacerEl | PrintDateEl;

// ─────────────────────────────────────────────────────────────────────────────
// Page dimensions (px at 96dpi)
// ─────────────────────────────────────────────────────────────────────────────
const A4: Record<Orientation, { w: number; h: number; px: string; py: string }> = {
  portrait:  { w: 794,  h: 1123, px: '80px', py: '72px' },
  landscape: { w: 1123, h: 794,  px: '72px', py: '60px' },
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
const genId = () => Math.random().toString(36).slice(2, 10);

function availCols(report: any): { key: string; label: string }[] {
  if (!report) return [];
  const out: { key: string; label: string }[] = [];
  for (const f of (report.fields as any[]) ?? []) {
    if (f.columnName && f.columnName !== '*') {
      const k = f.alias || f.columnName;
      if (!out.some(c => c.key === k)) out.push({ key: k, label: k });
    }
  }
  for (const f of (report.formulas as any[]) ?? []) {
    const k = f.alias || f.name;
    if (k && !out.some(c => c.key === k)) out.push({ key: k, label: k });
  }
  return out;
}

function makeDefault(type: Exclude<ElType, 'column'>): LayoutEl {
  const id = genId();
  switch (type) {
    case 'static-text': return { id, type, text: 'Judul Laporan', bold: true, size: 'xl', align: 'left' };
    case 'logo':        return { id, type, height: 56, align: 'left' };
    case 'divider':     return { id, type };
    case 'spacer':      return { id, type, height: 12 };
    case 'print-date':  return { id, type, label: 'Dicetak pada:', align: 'left' };
  }
}

function fmtV(v: any, fmt = 'text'): string {
  if (v == null) return '';
  if (fmt === 'number')   return isNaN(+v) ? String(v) : new Intl.NumberFormat('id-ID').format(+v);
  if (fmt === 'decimal2') return isNaN(+v) ? String(v) : new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(+v);
  return String(v);
}

function sampleVal(fmt?: NumFmt) {
  if (fmt === 'number')   return '1.234';
  if (fmt === 'decimal2') return '1.234,56';
  return '—';
}

// ─────────────────────────────────────────────────────────────────────────────
// Print HTML builder
// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// WYSIWYG element renderer (on the A4 canvas)
// ─────────────────────────────────────────────────────────────────────────────
function ElView({ el }: { el: LayoutEl }) {
  switch (el.type) {
    case 'static-text': {
      const sz = el.size === 'xl' ? 'text-[22px]' : el.size === 'lg' ? 'text-[17px]' : el.size === 'sm' ? 'text-[11px]' : 'text-[13px]';
      const al = el.align === 'center' ? 'text-center' : el.align === 'right' ? 'text-right' : 'text-left';
      return <div className={`${sz} ${el.bold ? 'font-bold' : ''} ${al} text-gray-800 leading-tight`}>{el.text || <span className="text-gray-300 italic font-normal text-sm">Teks kosong</span>}</div>;
    }
    case 'logo': {
      const al = el.align === 'center' ? 'text-center' : el.align === 'right' ? 'text-right' : 'text-left';
      return (
        <div className={al}>
          {el.dataUrl
            ? <img src={el.dataUrl} style={{ height: el.height ?? 56, display: 'inline-block' }} alt="" />
            : <div className="inline-flex items-center gap-2 border border-dashed border-gray-300 rounded px-3 py-2 text-gray-400 text-xs bg-gray-50"><ImageIcon size={14}/>Upload logo di panel kanan</div>
          }
        </div>
      );
    }
    case 'divider': return <hr className="border-gray-300 my-0" />;
    case 'spacer':  return <div style={{ height: Math.max(el.height ?? 12, 12) }} className="relative"><span className="absolute inset-0 flex items-center justify-center text-[9px] text-blue-300 border border-dashed border-blue-100 rounded">jarak {el.height ?? 12}px</span></div>;
    case 'print-date': {
      const al = el.align === 'center' ? 'text-center' : el.align === 'right' ? 'text-right' : 'text-left';
      return <p className={`text-xs text-gray-500 ${al}`}>{el.label || 'Dicetak pada:'} {new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}</p>;
    }
    default: return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Parse palette drag-id → element type + columnKey
// IDs: pal-static-text | pal-logo | pal-divider | pal-spacer | pal-print-date | pal-col-{key}
// ─────────────────────────────────────────────────────────────────────────────
const PAL_LABELS: Record<string, string> = {
  'static-text': 'Teks Statis', logo: 'Logo', divider: 'Garis',
  spacer: 'Spacer', 'print-date': 'Tgl. Cetak',
};
function parsePalId(id: string): { elType: ElType; columnKey?: string; label: string } | null {
  if (!id.startsWith('pal-')) return null;
  const rest = id.slice(4);
  if (rest.startsWith('col-')) {
    const columnKey = rest.slice(4);
    return { elType: 'column', columnKey, label: columnKey };
  }
  return { elType: rest as ElType, label: PAL_LABELS[rest] ?? rest };
}

// ─────────────────────────────────────────────────────────────────────────────
// Draggable palette item (LEFT PANEL)
// ─────────────────────────────────────────────────────────────────────────────
function PaletteItem({
  dragId, label, icon, sub, color,
}: { dragId: string; label: string; icon: React.ReactNode; sub?: string; color?: string; }) {
  const parsed = parsePalId(dragId);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: dragId,
    data: parsed ?? {},   // pass elType + columnKey so handleDragEnd can read them
  });
  return (
    <div
      ref={setNodeRef} {...attributes} {...listeners}
      title={sub}
      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border border-transparent cursor-grab active:cursor-grabbing select-none transition-all
        ${isDragging ? 'opacity-30 scale-95' : 'hover:bg-primary/5 hover:border-primary/20 hover:text-primary group'}`}
    >
      <span className={`${color ?? 'text-muted-foreground group-hover:text-primary'} shrink-0 transition-colors`}>{icon}</span>
      <div className="min-w-0">
        <p className="text-xs font-semibold text-foreground group-hover:text-primary leading-tight">{label}</p>
        {sub && <p className="text-[10px] text-muted-foreground leading-tight">{sub}</p>}
      </div>
      <GripVertical size={11} className="ml-auto text-muted-foreground/40 shrink-0 group-hover:text-primary/40" />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sortable header element (vertical)
// ─────────────────────────────────────────────────────────────────────────────
function SortableHeaderEl({
  el, selected, canEdit, isInsertTarget,
  onSelect, onDelete,
}: {
  el: LayoutEl; selected: boolean; canEdit: boolean; isInsertTarget: boolean;
  onSelect: () => void; onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: el.id, data: { zone: 'header' },
  });

  return (
    <>
      {/* Blue insert indicator line ABOVE this element */}
      {isInsertTarget && <div className="h-0.5 bg-primary rounded mx-1 pointer-events-none" />}

      <div
        ref={setNodeRef}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        onClick={onSelect}
        className={`relative group rounded cursor-pointer transition-all ${isDragging ? 'opacity-20' : ''}
          ${selected ? 'ring-2 ring-primary ring-offset-1 bg-primary/[0.03]' : 'hover:ring-1 hover:ring-primary/30 hover:bg-gray-50/80'}`}
      >
        {/* Left drag handle */}
        {canEdit && (
          <div {...attributes} {...listeners} onClick={e => e.stopPropagation()}
            className="absolute -left-7 top-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded">
            <GripVertical size={14} />
          </div>
        )}
        {/* Right delete button */}
        {canEdit && (
          <button onClick={e => { e.stopPropagation(); onDelete(); }}
            className="absolute -right-7 top-1/2 -translate-y-1/2 text-red-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded">
            <Trash2 size={12} />
          </button>
        )}
        <div className="py-0.5 px-0.5">
          <ElView el={el} />
        </div>
      </div>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Column resize handle — draggable right border of a <th>
// ─────────────────────────────────────────────────────────────────────────────
function ColResizeHandle({
  colId, width, zoomRef, onUpdate,
}: { colId: string; width: number; zoomRef: React.MutableRefObject<number>; onUpdate: (id: string, patch: any) => void; }) {
  const startX = useRef<number | null>(null);
  const startW = useRef(width);

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    startX.current = e.clientX;
    startW.current = width;

    const onMove = (ev: MouseEvent) => {
      if (startX.current === null) return;
      const delta = (ev.clientX - startX.current) / (zoomRef.current / 100);
      onUpdate(colId, { width: Math.max(60, Math.round(startW.current + delta)) });
    };
    const onUp = () => {
      startX.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      className="absolute right-0 inset-y-0 w-3 cursor-col-resize z-20 group/rz"
      onMouseDown={onMouseDown}
      onClick={e => e.stopPropagation()}
      title="Seret untuk ubah lebar kolom"
    >
      {/* Visible resize indicator line */}
      <div className="absolute right-0 inset-y-0 w-0.5 bg-gray-300 opacity-0 group-hover/rz:opacity-100 group-active/rz:opacity-100 group-active/rz:bg-primary transition-all" />
      {/* Wide invisible hit area */}
      <div className="absolute inset-0" />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sortable column header (horizontal in table)
// ─────────────────────────────────────────────────────────────────────────────
function SortableColTh({
  col, selected, canEdit, isInsertTarget,
  onSelect, onDelete, onUpdate, zoomRef,
}: {
  col: ColumnEl; selected: boolean; canEdit: boolean; isInsertTarget: boolean;
  onSelect: () => void; onDelete: () => void;
  onUpdate: (id: string, patch: any) => void;
  zoomRef: React.MutableRefObject<number>;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: col.id, data: { zone: 'table' },
  });
  const colW = col.width ?? 140;

  return (
    <>
      {/* Vertical insert indicator */}
      {isInsertTarget && <td className="p-0 bg-primary pointer-events-none" style={{ width: 2, minWidth: 2 }} />}
      <th
        ref={setNodeRef}
        style={{
          transform: CSS.Transform.toString(transform),
          transition,
          opacity: isDragging ? 0.2 : 1,
          width: colW,
          minWidth: colW,
          position: 'relative',
        }}
        onClick={onSelect}
        className={`group/col border-b-2 border-gray-700 px-3 py-2.5 cursor-pointer select-none overflow-visible transition-all
          ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'}
          ${selected ? 'bg-primary/15 !border-b-primary' : 'bg-gray-100 hover:bg-primary/5'}`}
      >
        <div className={`flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-gray-700 truncate
          ${col.align === 'right' ? 'justify-end' : col.align === 'center' ? 'justify-center' : 'justify-start'}`}>
          {canEdit && (
            <span {...attributes} {...listeners} onClick={e => e.stopPropagation()}
              className="cursor-grab active:cursor-grabbing text-gray-400 hover:text-gray-600 shrink-0">
              <GripVertical size={10} />
            </span>
          )}
          <span className="truncate">{col.label || col.columnKey || '—'}</span>
        </div>

        {/* Delete ✕ */}
        {canEdit && (
          <button onClick={e => { e.stopPropagation(); onDelete(); }}
            className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-100 text-red-500 hover:bg-red-500 hover:text-white flex items-center justify-center opacity-0 group-hover/col:opacity-100 transition-opacity z-30">
            <X size={8} />
          </button>
        )}

        {/* Resize handle on right edge */}
        {canEdit && <ColResizeHandle colId={col.id} width={colW} zoomRef={zoomRef} onUpdate={onUpdate} />}
      </th>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Properties panel (right)
// ─────────────────────────────────────────────────────────────────────────────
function PropertiesPanel({
  el, cols, onUpdate, onDelete, onClose,
}: { el: LayoutEl; cols: { key: string; label: string }[]; onUpdate: (p: any) => void; onDelete: () => void; onClose: () => void; }) {
  const L = ({ c }: { c: string }) => <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block mb-1">{c}</label>;
  const Inp = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={`w-full px-2.5 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 ${p.className ?? ''}`} />;
  const Sel = (p: React.SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className="w-full px-2.5 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-primary/30" />;
  const AlignBtns = ({ v, onChange }: { v?: string; onChange: (x: string) => void }) => (
    <div className="flex gap-1">
      {(['left','center','right'] as const).map(a => (
        <button key={a} onClick={() => onChange(a)}
          className={`flex-1 py-1.5 text-[10px] font-bold rounded-lg border transition-colors ${(v??'left')===a?'bg-primary text-primary-foreground border-primary':'bg-background border-border hover:border-primary/50'}`}>
          {a === 'left' ? '⬅ Kiri' : a === 'center' ? '↔ Tengah' : '➡ Kanan'}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-border bg-muted/30 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2"><Settings2 size={13} className="text-primary" /><span className="text-[10px] font-bold uppercase tracking-wider">Properti</span></div>
        <button onClick={onClose} className="p-1 text-muted-foreground hover:text-foreground rounded"><X size={13} /></button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">
        {el.type === 'column' && <>
          <div><L c="Kolom Data" />
            <Sel value={el.columnKey} onChange={e => onUpdate({ columnKey: e.target.value })}>
              <option value="">— pilih kolom —</option>
              {cols.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
            </Sel>
          </div>
          <div><L c="Label Header" /><Inp value={el.label??''} onChange={e => onUpdate({label:e.target.value})} placeholder={el.columnKey||'nama kolom'} /></div>
          <div><L c="Rata Teks" /><AlignBtns v={el.align} onChange={v => onUpdate({align:v})} /></div>
          <div><L c="Format Nilai" />
            <Sel value={el.format??'text'} onChange={e => onUpdate({format:e.target.value})}>
              <option value="text">Teks (default)</option>
              <option value="number">Angka ribuan (1.234)</option>
              <option value="decimal2">Desimal 2 angka (1.234,56)</option>
            </Sel>
          </div>
          <div>
            <L c="Lebar Kolom" />
            <div className="flex gap-2 items-center">
              <Inp
                type="number" min={60} max={800} step={10}
                value={el.width ?? 140}
                onChange={e => onUpdate({ width: Math.max(60, parseInt(e.target.value) || 140) })}
                className="flex-1"
              />
              <span className="text-xs text-muted-foreground shrink-0">px</span>
              <button
                onClick={() => onUpdate({ width: undefined })}
                className="text-[11px] text-muted-foreground border border-border rounded-lg px-2 py-1.5 hover:bg-muted transition-colors shrink-0"
                title="Reset ke lebar otomatis"
              >Auto</button>
            </div>
            <p className="text-[10px] text-muted-foreground mt-1">Atau seret tepi kanan kolom di tabel</p>
          </div>
        </>}

        {el.type === 'static-text' && <>
          <div><L c="Teks" /><Inp value={el.text??''} onChange={e => onUpdate({text:e.target.value})} /></div>
          <div><L c="Ukuran" />
            <Sel value={el.size??'base'} onChange={e => onUpdate({size:e.target.value})}>
              <option value="sm">Kecil (9pt)</option>
              <option value="base">Normal (11pt)</option>
              <option value="lg">Besar (15pt)</option>
              <option value="xl">Sangat Besar (20pt)</option>
            </Sel>
          </div>
          <div><L c="Rata Teks" /><AlignBtns v={el.align} onChange={v => onUpdate({align:v})} /></div>
          <div className="flex items-center justify-between">
            <L c="Tebal (Bold)" />
            <button onClick={() => onUpdate({bold:!el.bold})}
              className={`w-10 h-6 rounded-full transition-colors relative ${el.bold?'bg-primary':'bg-muted border border-border'}`}>
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${el.bold?'translate-x-4':''}`} />
            </button>
          </div>
        </>}

        {el.type === 'logo' && <>
          <div><L c="Gambar Logo" />
            <label className="flex flex-col items-center gap-2 border-2 border-dashed border-border rounded-xl p-4 cursor-pointer hover:border-primary/40 hover:bg-primary/5 transition-colors">
              {el.dataUrl
                ? <img src={el.dataUrl} style={{maxHeight:el.height??56,maxWidth:'100%'}} className="rounded" alt="" />
                : <><ImageIcon size={22} className="text-muted-foreground/40" /><span className="text-xs text-muted-foreground">Klik untuk upload</span></>
              }
              <input type="file" accept="image/*" className="hidden" onChange={e => {
                const f = e.target.files?.[0]; if (!f) return;
                const r = new FileReader(); r.onload = ev => onUpdate({dataUrl: ev.target?.result}); r.readAsDataURL(f);
              }} />
            </label>
            {el.dataUrl && <button onClick={() => onUpdate({dataUrl:undefined})} className="text-[11px] text-destructive hover:underline mt-1">Hapus gambar</button>}
          </div>
          <div><L c="Tinggi (px)" /><Inp type="number" min={20} max={300} value={el.height??56} onChange={e => onUpdate({height:parseInt(e.target.value)||56})} /></div>
          <div><L c="Posisi" /><AlignBtns v={el.align} onChange={v => onUpdate({align:v})} /></div>
        </>}

        {el.type === 'divider' && <p className="text-muted-foreground italic text-center py-4 text-xs">Tidak ada pengaturan untuk garis pemisah.</p>}

        {el.type === 'spacer' && <div><L c="Tinggi (px)" /><Inp type="number" min={4} max={200} value={el.height??12} onChange={e => onUpdate({height:parseInt(e.target.value)||12})} /></div>}

        {el.type === 'print-date' && <>
          <div><L c="Label Prefiks" /><Inp value={el.label??''} onChange={e => onUpdate({label:e.target.value})} placeholder="Dicetak pada:" /></div>
          <div><L c="Posisi" /><AlignBtns v={el.align} onChange={v => onUpdate({align:v})} /></div>
          <p className="text-[10px] text-muted-foreground">Contoh: "{el.label||'Dicetak pada:'} 20 Juli 2026"</p>
        </>}
      </div>

      <div className="p-4 border-t border-border shrink-0">
        <button onClick={() => { onDelete(); onClose(); }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-destructive border border-destructive/30 rounded-lg hover:bg-destructive/10 transition-colors">
          <Trash2 size={12} /> Hapus Elemen
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Empty droppable zone
// ─────────────────────────────────────────────────────────────────────────────
function DroppableZone({ id, label }: { id: string; label: string }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef}
      className={`border-2 border-dashed rounded-lg py-6 text-center text-xs select-none transition-colors ${
        isOver ? 'border-primary bg-primary/5 text-primary' : 'border-gray-200 text-gray-300'
      }`}>
      {isOver ? '⬇ Lepaskan di sini' : label}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────────────────────
export default function ReportLayoutEditor() {
  const [, params] = useRoute('/reports/:id/layout');
  const reportId = Number(params?.id);
  const { user } = useAuth();

  const { data: report, isLoading } = useGetReport(reportId, {
    query: { enabled: !!reportId, queryKey: ['getReport', reportId] },
  });

  // ── State ──
  const [elements, setElements]       = useState<LayoutEl[]>([]);
  const [loaded, setLoaded]           = useState(false);
  const [selectedId, setSelectedId]   = useState<string | null>(null);
  const [orientation, setOrientation] = useState<Orientation>('portrait');
  const [zoom, setZoom]               = useState(80); // percent
  const zoomRef = useRef(80);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  const [isSaving, setIsSaving]       = useState(false);
  const [isPrinting, setIsPrinting]   = useState(false);

  // Active drag info for overlay + insert indicator
  // Use ref for activeDrag so handleDragOver always sees latest value without stale closure
  const activeDragRef = useRef<{ id: string; isPalette: boolean; label?: string } | null>(null);
  const [activeDrag, setActiveDrag] = useState<{ id: string; isPalette: boolean; label?: string } | null>(null);
  const [insertTargetId, setInsertTargetId] = useState<string | null>(null);

  const canEdit   = !!(user && canCreate(user.role));
  const cols      = useMemo(() => availCols(report), [report]);
  const headerEls = useMemo(() => elements.filter(e => e.type !== 'column'), [elements]);
  const columnEls = useMemo(() => elements.filter(e => e.type === 'column') as ColumnEl[], [elements]);
  const selectedEl = useMemo(() => elements.find(e => e.id === selectedId) ?? null, [elements, selectedId]);
  const page = A4[orientation];

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  // ── Load layout ──
  useEffect(() => {
    if (!reportId || loaded) return;
    fetch(`${BASE}/api/reports/${reportId}/layout`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        const cfg = d.layoutConfig;
        if (Array.isArray(cfg?.elements)) setElements(cfg.elements);
        if (cfg?.orientation === 'landscape' || cfg?.orientation === 'portrait') setOrientation(cfg.orientation);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, [reportId, loaded]);

  // ── Element helpers ──
  const removeEl = useCallback((id: string) => {
    setElements(p => p.filter(e => e.id !== id));
    setSelectedId(s => s === id ? null : s);
  }, []);

  const updateEl = useCallback((id: string, patch: any) => {
    setElements(p => p.map(e => e.id === id ? { ...e, ...patch } as LayoutEl : e));
  }, []);

  // Insert element before a given id (null = end of corresponding zone)
  const insertEl = useCallback((el: LayoutEl, beforeId: string | null, zone: 'header' | 'table' | 'end') => {
    setElements(prev => {
      // If beforeId is a real element, insert before it (regardless of zone)
      if (beforeId && prev.some(e => e.id === beforeId)) {
        const idx = prev.findIndex(e => e.id === beforeId);
        return [...prev.slice(0, idx), el, ...prev.slice(idx)];
      }
      // Otherwise: columns go to end, non-columns go before first column
      if (el.type === 'column') return [...prev, el];
      const firstColIdx = prev.findIndex(e => e.type === 'column');
      if (firstColIdx < 0) return [...prev, el];
      return [...prev.slice(0, firstColIdx), el, ...prev.slice(firstColIdx)];
    });
  }, []);

  // ── DnD handlers ──
  const handleDragStart = useCallback((e: DragStartEvent) => {
    const id = String(e.active.id);
    const isPalette = id.startsWith('pal-');
    const parsed = isPalette ? parsePalId(id) : null;
    const info = { id, isPalette, label: parsed?.label };
    activeDragRef.current = info;
    setActiveDrag(info);
    setInsertTargetId(null);
  }, []);

  // Use ref so this callback never has stale closure on activeDrag
  const handleDragOver = useCallback((e: DragOverEvent) => {
    if (!activeDragRef.current?.isPalette) return;
    const overId = e.over?.id ? String(e.over.id) : null;
    // Show insert line for any real element id (not zone placeholders)
    setInsertTargetId(overId && !['header-zone', 'table-zone'].includes(overId) ? overId : null);
  }, []);

  const handleDragEnd = useCallback((e: DragEndEvent) => {
    const { active, over } = e;
    activeDragRef.current = null;
    setActiveDrag(null);
    setInsertTargetId(null);

    if (!over) return;
    const activeId = String(active.id);
    const overId   = String(over.id);

    // ── From palette → add element ──
    if (activeId.startsWith('pal-')) {
      // Parse from id (most reliable) and confirm with data as fallback
      const parsed = parsePalId(activeId);
      if (!parsed) return;

      const newEl: LayoutEl = parsed.columnKey
        ? { id: genId(), type: 'column', columnKey: parsed.columnKey, label: '', align: 'left', format: 'text' }
        : makeDefault(parsed.elType as Exclude<ElType, 'column'>);

      // Determine where to insert:
      //   If dropped over a real element → insert before it
      //   If dropped on 'table-zone'     → append to column list (insertEl handles)
      //   Otherwise                      → append to appropriate zone (insertEl handles)
      const overEl = elements.find(el => el.id === overId);
      const zone: 'header' | 'table' | 'end' =
        overId === 'table-zone' ? 'table' :
        overId === 'header-zone' ? 'header' : 'end';
      insertEl(newEl, overEl ? overId : null, zone);
      setSelectedId(newEl.id);
      return;
    }

    // ── Canvas reorder (header ↕  or column ↔) ──
    if (activeId !== overId) {
      setElements(prev => {
        const from = prev.findIndex(el => el.id === activeId);
        const to   = prev.findIndex(el => el.id === overId);
        if (from < 0 || to < 0) return prev;
        return arrayMove(prev, from, to);
      });
    }
  }, [elements, insertEl]);

  // ── Save ──
  const handleSave = async () => {
    setIsSaving(true);
    try {
      const r = await fetch(`${BASE}/api/reports/${reportId}/layout`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ layoutConfig: { elements, orientation } }),
      });
      if (!r.ok) throw new Error();
      toast.success('Layout berhasil disimpan');
    } catch { toast.error('Gagal menyimpan'); }
    finally { setIsSaving(false); }
  };

  // ── Generate & download PDF directly (no preview window) ──
  const handlePrint = async () => {
    setIsPrinting(true);
    try {
      const r = await fetch(`${BASE}/api/reports/${reportId}/run`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'include', body: JSON.stringify({}),
      });
      const data = await r.json();
      if (data.error) { toast.error('Query error: ' + data.error); return; }

      const isLand = orientation === 'landscape';
      const doc = new jsPDF({ orientation: isLand ? 'l' : 'p', unit: 'mm', format: 'a4' });
      const pageW  = doc.internal.pageSize.getWidth();
      const marginX = 22;
      const contentW = pageW - marginX * 2;
      let y = marginX;

      // ── Header elements ──
      for (const el of headerEls) {
        if (el.type === 'static-text') {
          const fs = el.size === 'xl' ? 18 : el.size === 'lg' ? 14 : el.size === 'sm' ? 8 : 11;
          doc.setFontSize(fs);
          doc.setFont('helvetica', el.bold ? 'bold' : 'normal');
          doc.setTextColor(26, 26, 26);
          const ax = el.align === 'right' ? pageW - marginX : el.align === 'center' ? pageW / 2 : marginX;
          const jAlign = (el.align === 'center' ? 'center' : el.align === 'right' ? 'right' : 'left') as any;
          doc.text(el.text || '', ax, y, { align: jAlign, maxWidth: contentW });
          y += fs * 0.38 + 3;

        } else if (el.type === 'logo' && el.dataUrl) {
          const hMM = Math.min((el.height ?? 56) * 0.2646, 28);
          const wMM = hMM * 3;
          const ix = el.align === 'right' ? pageW - marginX - wMM : el.align === 'center' ? (pageW - wMM) / 2 : marginX;
          const fmt = el.dataUrl.includes('image/jpeg') ? 'JPEG' : 'PNG';
          try { doc.addImage(el.dataUrl, fmt, ix, y, wMM, hMM); } catch { /* skip bad image */ }
          y += hMM + 3;

        } else if (el.type === 'divider') {
          doc.setDrawColor(180, 180, 180);
          doc.setLineWidth(0.3);
          doc.line(marginX, y, pageW - marginX, y);
          y += 5;

        } else if (el.type === 'spacer') {
          y += Math.max((el.height ?? 12) * 0.2646, 2);

        } else if (el.type === 'print-date') {
          doc.setFontSize(8);
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(100, 100, 100);
          const ds = `${el.label || 'Dicetak pada:'} ${new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}`;
          const ax = el.align === 'right' ? pageW - marginX : el.align === 'center' ? pageW / 2 : marginX;
          const jAlign = (el.align === 'center' ? 'center' : el.align === 'right' ? 'right' : 'left') as any;
          doc.text(ds, ax, y, { align: jAlign });
          doc.setTextColor(0, 0, 0);
          y += 7;
        }
      }

      // ── Table ──
      if (columnEls.length > 0) {
        const rows = (data.rows ?? []) as Record<string, any>[];
        const head = [columnEls.map(c => c.label || c.columnKey || '')];
        const body = rows.map(row =>
          columnEls.map(c => {
            const v = row[c.columnKey];
            if (v == null) return '';
            if (c.format === 'number')   return Number(v).toLocaleString('id-ID', { maximumFractionDigits: 0 });
            if (c.format === 'decimal2') return Number(v).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return String(v);
          })
        );

        // Scale column widths proportionally to fit content area
        const totalPx = columnEls.reduce((s, c) => s + (c.width ?? 140), 0);
        const colStyles: Record<number, any> = {};
        columnEls.forEach((c, i) => {
          colStyles[i] = {
            halign: c.align === 'right' ? 'right' : c.align === 'center' ? 'center' : 'left',
            cellWidth: contentW * ((c.width ?? 140) / totalPx),
          };
        });

        autoTable(doc, {
          startY: y + 2,
          head,
          body,
          columnStyles: colStyles,
          tableWidth: contentW,
          margin: { left: marginX, right: marginX },
          styles: { fontSize: 8, cellPadding: 1.8, overflow: 'ellipsize' },
          headStyles: { fillColor: [240, 240, 240], textColor: [30, 30, 30], fontStyle: 'bold', lineColor: [200, 200, 200], lineWidth: 0.2 },
          bodyStyles: { textColor: [40, 40, 40] },
          alternateRowStyles: { fillColor: [249, 249, 249] },
        });
      }

      const safeName = (report?.name ?? 'laporan').replace(/[^\w\-]/g, '_');
      doc.save(`${safeName}.pdf`);
      toast.success('PDF berhasil diunduh');
    } catch (err) {
      console.error(err);
      toast.error('Gagal membuat PDF');
    } finally {
      setIsPrinting(false);
    }
  };

  // ── Loading ──
  if (isLoading || !loaded) return <div className="flex items-center justify-center h-screen bg-background"><RefreshCcw className="animate-spin text-primary w-7 h-7" /></div>;
  if (!report) return <div className="flex items-center justify-center h-screen text-muted-foreground">Report tidak ditemukan.</div>;

  // DragOverlay content
  const overlayEl = activeDrag && !activeDrag.isPalette ? elements.find(e => e.id === activeDrag.id) : null;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter}
      onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd}>

      <div className="flex flex-col h-screen bg-background font-sans overflow-hidden">

        {/* ── Header bar ── */}
        <header className="h-14 border-b border-border bg-card px-5 flex items-center gap-3 shrink-0 shadow-sm z-20">
          <Link href="/reports" className="text-muted-foreground hover:text-foreground transition-colors shrink-0">
            <ArrowLeft size={18} />
          </Link>
          <div className="flex-1 min-w-0">
            <span className="text-[10px] text-muted-foreground font-medium tracking-wide">LAYOUT /</span>
            <span className="ml-2 font-bold text-foreground truncate">{report.name}</span>
          </div>

          {/* Orientation toggle */}
          <div className="flex items-center gap-1 bg-muted rounded-lg p-1 shrink-0">
            <button onClick={() => setOrientation('portrait')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${orientation === 'portrait' ? 'bg-white shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              <span className="inline-block w-3 h-4 border border-current rounded-sm" /> Vertikal
            </button>
            <button onClick={() => setOrientation('landscape')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-all ${orientation === 'landscape' ? 'bg-white shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              <span className="inline-block w-4 h-3 border border-current rounded-sm" /> Horizontal
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button onClick={handlePrint} disabled={isPrinting}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-60">
              {isPrinting ? <RefreshCcw size={13} className="animate-spin" /> : <Printer size={13} />}
              <span className="hidden sm:inline">Cetak PDF</span>
            </button>
            {canEdit && (
              <button onClick={handleSave} disabled={isSaving}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-all shadow-sm disabled:opacity-60">
                {isSaving ? <RefreshCcw size={13} className="animate-spin" /> : <Save size={13} />} Simpan
              </button>
            )}
          </div>
        </header>

        {/* ── Body ── */}
        <div className="flex-1 flex overflow-hidden">

          {/* ── Left palette ── */}
          <aside className="w-[196px] bg-card border-r border-border flex flex-col shrink-0 overflow-y-auto">
            {/* Header elements */}
            <div className="p-3 border-b border-border">
              <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-2 px-1">Elemen Header</p>
              <div className="space-y-0.5">
                {[
                  { type: 'static-text' as const, label: 'Teks Statis',  sub: 'Judul / keterangan',   icon: <Type size={13}/> },
                  { type: 'logo'        as const, label: 'Logo',         sub: 'Gambar perusahaan',     icon: <ImageIcon size={13}/> },
                  { type: 'divider'     as const, label: 'Garis',        sub: 'Pemisah horizontal',    icon: <Minus size={13}/> },
                  { type: 'spacer'      as const, label: 'Spacer',       sub: 'Jarak kosong vertikal', icon: <ArrowUpDown size={13}/> },
                  { type: 'print-date'  as const, label: 'Tgl. Cetak',   sub: 'Tanggal otomatis',      icon: <Calendar size={13}/> },
                ].map(({ type, label, sub, icon }) => (
                  canEdit
                    ? <PaletteItem key={type} dragId={`pal-${type}`} label={label} sub={sub} icon={icon}
                        // pass data via id parsing in handleDragEnd
                      />
                    : <div key={type} className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground opacity-50">{icon} {label}</div>
                ))}
              </div>
            </div>

            {/* Column items */}
            <div className="p-3 flex-1">
              <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-2 px-1">
                Kolom Data <span className="text-primary">({cols.length})</span>
              </p>
              <p className="text-[9px] text-muted-foreground px-1 mb-2">Seret ke area tabel ↓</p>
              {cols.length === 0
                ? <p className="text-[10px] text-muted-foreground italic px-1 leading-relaxed">Belum ada kolom. Tambahkan field di Query Builder.</p>
                : cols.map(col => (
                    canEdit
                      ? <PaletteItem key={col.key} dragId={`pal-col-${col.key}`} label={col.label} icon={<Columns size={12}/>} color="text-primary/60" />
                      : <div key={col.key} className="flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground opacity-50"><Columns size={11}/>{col.label}</div>
                  ))
              }
            </div>
          </aside>

          {/* ── Center: A4 canvas ── */}
          <main className="flex-1 overflow-auto bg-[#e0e0e0] flex flex-col items-center py-6 px-10 gap-4">

            {/* Toolbar: hint + zoom controls */}
            <div className="flex items-center gap-3 text-[10px] text-gray-500 bg-white/80 rounded-full px-4 py-1.5 shadow-sm backdrop-blur-sm flex-wrap justify-center sticky top-0 z-10">
              <span>📐 A4 {orientation === 'portrait' ? '210×297mm' : '297×210mm'}</span>
              <span className="text-gray-300">|</span>
              <span><GripVertical size={10} className="inline"/> Seret dari kiri · Seret tepi kolom untuk resize</span>
              <span className="text-gray-300">|</span>
              {/* Zoom controls */}
              <div className="flex items-center gap-0.5 bg-gray-100 rounded-full px-1.5 py-0.5">
                <button
                  onClick={() => setZoom(z => Math.max(30, z - 10))}
                  className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-white hover:shadow-sm transition-all text-gray-600"
                  title="Zoom out (−10%)">
                  <ZoomOut size={12} />
                </button>
                <button
                  onClick={() => setZoom(100)}
                  className="text-[11px] font-bold text-gray-700 hover:text-primary transition-colors w-11 text-center tabular-nums"
                  title="Klik untuk reset ke 100%">
                  {zoom}%
                </button>
                <button
                  onClick={() => setZoom(z => Math.min(200, z + 10))}
                  className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-white hover:shadow-sm transition-all text-gray-600"
                  title="Zoom in (+10%)">
                  <ZoomIn size={12} />
                </button>
              </div>
            </div>

            {/* Paper wrapper — sized to the zoomed dimensions so scroll works correctly */}
            <div style={{ width: page.w * zoom / 100, minHeight: page.h * zoom / 100, flexShrink: 0, overflow: 'visible' }}>
              <div
                className="bg-white shadow-2xl rounded-sm ring-1 ring-black/10"
                style={{
                  width: page.w,
                  minHeight: page.h,
                  padding: `${page.py} ${page.px}`,
                  transform: `scale(${zoom / 100})`,
                  transformOrigin: 'top left',
                }}
              >
              {/* ══ HEADER ZONE ══ */}
              <SortableContext items={headerEls.map(e => e.id)} strategy={verticalListSortingStrategy}>
                <div className="relative pl-8 pr-8 space-y-2">
                  {headerEls.length === 0
                    ? <DroppableZone id="header-zone" label="⬆ Seret elemen header ke sini (logo, judul, tanggal...)" />
                    : headerEls.map(el => (
                        <SortableHeaderEl
                          key={el.id} el={el}
                          selected={selectedId === el.id}
                          canEdit={canEdit}
                          isInsertTarget={insertTargetId === el.id}
                          onSelect={() => setSelectedId(el.id)}
                          onDelete={() => removeEl(el.id)}
                        />
                      ))
                  }
                </div>
              </SortableContext>

              {/* Divider between header and table */}
              {headerEls.length > 0 && columnEls.length > 0 && <div className="mt-5 mb-0" />}

              {/* ══ TABLE ZONE ══ */}
              {columnEls.length === 0 ? (
                <div className="mt-4">
                  <DroppableZone id="table-zone" label="⬇ Seret kolom data ke sini untuk membuat tabel" />
                </div>
              ) : (
                <SortableContext items={columnEls.map(e => e.id)} strategy={horizontalListSortingStrategy}>
                  <div className="overflow-x-auto mt-4">
                    <table
                      className="border-collapse text-sm"
                      style={{ tableLayout: 'fixed', width: columnEls.reduce((s, c) => s + (c.width ?? 140), 0) }}
                    >
                      <colgroup>
                        {columnEls.map(c => <col key={c.id} style={{ width: c.width ?? 140 }} />)}
                      </colgroup>
                      <thead>
                        <tr>
                          {columnEls.map(col => (
                            <SortableColTh
                              key={col.id} col={col}
                              selected={selectedId === col.id}
                              canEdit={canEdit}
                              isInsertTarget={insertTargetId === col.id}
                              onSelect={() => setSelectedId(col.id)}
                              onDelete={() => removeEl(col.id)}
                              onUpdate={updateEl}
                              zoomRef={zoomRef}
                            />
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[0,1,2,3].map(ri => (
                          <tr key={ri} className={ri%2===1?'bg-gray-50':'bg-white'}>
                            {columnEls.map(col => (
                              <td key={col.id}
                                style={{ width: col.width ?? 140, maxWidth: col.width ?? 140 }}
                                className={`px-3 py-2 text-gray-400 text-xs border-b border-gray-100 overflow-hidden text-ellipsis whitespace-nowrap ${col.align==='right'?'text-right':col.align==='center'?'text-center':'text-left'}`}>
                                {sampleVal(col.format)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </SortableContext>
              )}

              {elements.length === 0 && (
                <div className="flex flex-col items-center justify-center py-32 text-gray-300 text-center select-none">
                  <div className="text-5xl mb-3">📄</div>
                  <p className="text-sm font-medium text-gray-400">Halaman Kosong</p>
                  <p className="text-[11px] mt-1">Seret elemen dari panel kiri ke halaman ini</p>
                </div>
              )}
            </div>{/* end inner paper */}
            </div>{/* end zoom wrapper */}
          </main>

          {/* ── Right: Properties ── */}
          {selectedEl ? (
            <aside className="w-[255px] bg-card border-l border-border flex flex-col shrink-0 overflow-hidden">
              <PropertiesPanel
                el={selectedEl} cols={cols}
                onUpdate={patch => updateEl(selectedEl.id, patch)}
                onDelete={() => removeEl(selectedEl.id)}
                onClose={() => setSelectedId(null)}
              />
            </aside>
          ) : (
            <div className="w-10 bg-card border-l border-border flex items-start justify-center pt-4 shrink-0">
              <div className="text-[9px] text-muted-foreground/40 writing-mode-vertical select-none" style={{ writingMode: 'vertical-rl' }}>
                Klik elemen untuk edit
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Drag Overlay ── */}
      <DragOverlay dropAnimation={{ duration: 150, easing: 'ease' }}>
        {activeDrag && (
          activeDrag.isPalette ? (
            <div className="bg-primary/10 border-2 border-primary rounded-lg px-4 py-2.5 text-primary text-xs font-bold shadow-xl backdrop-blur-sm whitespace-nowrap">
              ＋ {activeDrag.label ?? 'Elemen baru'}
            </div>
          ) : overlayEl ? (
            <div className="bg-white ring-2 ring-primary rounded-lg px-4 py-2 shadow-2xl min-w-[120px]">
              <ElView el={overlayEl} />
            </div>
          ) : null
        )}
      </DragOverlay>
    </DndContext>
  );
}
