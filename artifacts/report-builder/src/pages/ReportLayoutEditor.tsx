/**
 * ReportLayoutEditor — Free-form WYSIWYG report layout editor
 *
 * - Every element has x, y, w and can be placed freely anywhere on the A4 canvas
 * - Palette items drag via @dnd-kit; drop position = exact cursor position on paper
 * - Canvas elements move via custom pointer drag — no snap, no magnetic
 * - Table is a single moveable block; columns resize via right-edge drag
 * - PDF: jspdf + jspdf-autotable direct download (no preview window)
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useRoute, Link } from 'wouter';
import { useGetReport } from '@workspace/api-client-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ArrowLeft, Type, Image as ImageIcon, Minus, Calendar, Columns,
  GripVertical, Trash2, Save, Printer, RefreshCcw, X,
  ArrowUpDown, Settings2, ZoomIn, ZoomOut, Table2,
} from 'lucide-react';
import {
  DndContext, DragOverlay,
  PointerSensor, useSensor, useSensors,
  useDraggable,
  type DragStartEvent, type DragEndEvent,
} from '@dnd-kit/core';
import { toast } from 'sonner';
import { useAuth, canCreate } from '../context/AuthContext';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
type Orientation = 'portrait' | 'landscape';
type ElType = 'column' | 'static-text' | 'logo' | 'divider' | 'spacer' | 'print-date' | 'table' | 'table-static';
type Align = 'left' | 'center' | 'right';
type TextSize = 'sm' | 'base' | 'lg' | 'xl';
type NumFmt = 'text' | 'number' | 'decimal2';

/** All non-column elements carry a free position on the A4 canvas */
interface Pos { x: number; y: number; w: number; }

interface ColumnEl      { id: string; type: 'column'; columnKey: string; label?: string; align?: Align; format?: NumFmt; width?: number; }
interface StaticTextEl  extends Pos { id: string; type: 'static-text'; text: string; bold?: boolean; size?: TextSize; align?: Align; }
interface LogoEl        extends Pos { id: string; type: 'logo'; dataUrl?: string; height?: number; align?: Align; }
interface DividerEl     extends Pos { id: string; type: 'divider'; }
interface SpacerEl      extends Pos { id: string; type: 'spacer'; height?: number; }
interface PrintDateEl   extends Pos { id: string; type: 'print-date'; label?: string; align?: Align; }
interface StaticTableEl extends Pos {
  id: string; type: 'table-static';
  rows: number; cols: number;
  headers: string[];
  cells: Record<string, string>; // key = `${rowIdx}-${colIdx}`
  showHeader: boolean;
}
type FreeEl = StaticTextEl | LogoEl | DividerEl | SpacerEl | PrintDateEl | StaticTableEl;
type LayoutEl = ColumnEl | FreeEl;

// ─────────────────────────────────────────────────────────────────────────────
// Page dimensions (px at 96 dpi)
// ─────────────────────────────────────────────────────────────────────────────
const A4: Record<Orientation, { w: number; h: number; mx: number; my: number }> = {
  portrait:  { w: 794,  h: 1123, mx: 80, my: 72 },
  landscape: { w: 1123, h: 794,  mx: 72, my: 60 },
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

function defaultElW(type: ElType, page: typeof A4.portrait): number {
  if (type === 'logo') return 160;
  return page.w - 2 * page.mx;
}

function makeDefault(type: Exclude<ElType, 'column'>, x: number, y: number, page: typeof A4.portrait): FreeEl {
  const id = genId();
  const w = defaultElW(type, page);
  switch (type) {
    case 'static-text':  return { id, type, text: 'Judul Laporan', bold: true, size: 'xl', align: 'left', x, y, w };
    case 'logo':         return { id, type, height: 56, align: 'left', x, y, w: 160 };
    case 'divider':      return { id, type, x, y, w };
    case 'spacer':       return { id, type, height: 20, x, y, w };
    case 'print-date':   return { id, type, label: 'Dicetak pada:', align: 'left', x, y, w };
    case 'table-static': return { id, type, rows: 3, cols: 3, headers: ['Kolom 1', 'Kolom 2', 'Kolom 3'], cells: {}, showHeader: true, x, y, w };
    default: return { id, type: 'static-text', text: '', bold: false, size: 'base', align: 'left', x, y, w };
  }
}

/** Migrate old layouts (no x/y) to positioned free elements */
function migrateEls(raw: any[], page: typeof A4.portrait): LayoutEl[] {
  let nextY = page.my;
  return raw.map((el: any) => {
    if (el.type === 'column') return el as ColumnEl;
    if (typeof el.x === 'number') return el as FreeEl;
    const w = defaultElW(el.type, page);
    const out = { ...el, x: page.mx, y: nextY, w };
    const elH = el.type === 'logo' ? (el.height ?? 56)
              : el.type === 'spacer' ? (el.height ?? 20)
              : el.type === 'divider' ? 4 : 28;
    nextY += elH + 12;
    return out as FreeEl;
  });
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
  if (rest === 'table')        return { elType: 'table',        label: 'Tabel Data' };
  if (rest === 'table-static') return { elType: 'table-static', label: 'Tabel Statis' };
  const elType = rest as Exclude<ElType, 'column' | 'table' | 'table-static'>;
  return { elType, label: PAL_LABELS[elType] ?? elType };
}

// ─────────────────────────────────────────────────────────────────────────────
// ElView — renders the element content (position-agnostic)
// ─────────────────────────────────────────────────────────────────────────────
function ElView({ el }: { el: FreeEl }) {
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
            ? <img src={el.dataUrl} style={{ height: el.height ?? 56, display: 'inline-block', maxWidth: '100%' }} alt="" />
            : <div className="inline-flex items-center gap-2 border border-dashed border-gray-300 rounded px-3 py-2 text-gray-400 text-xs bg-gray-50"><ImageIcon size={14}/>Upload logo →</div>
          }
        </div>
      );
    }
    case 'divider': return <hr className="border-gray-300 my-0" />;
    case 'spacer':  return (
      <div style={{ height: Math.max(el.height ?? 20, 8) }} className="relative">
        <span className="absolute inset-0 flex items-center justify-center text-[9px] text-blue-200 border border-dashed border-blue-100 rounded">jarak {el.height ?? 20}px</span>
      </div>
    );
    case 'print-date': {
      const al = el.align === 'center' ? 'text-center' : el.align === 'right' ? 'text-right' : 'text-left';
      return <p className={`text-xs text-gray-500 ${al}`}>{el.label || 'Dicetak pada:'} {new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}</p>;
    }
    case 'table-static': {
      const { rows, cols, headers, cells, showHeader } = el;
      return (
        <table className="border-collapse w-full" style={{ tableLayout: 'fixed', fontSize: 11 }}>
          {showHeader && (
            <thead>
              <tr>
                {Array.from({ length: cols }, (_, ci) => (
                  <th key={ci} className="border border-gray-300 bg-gray-100 px-2 py-1 text-left font-semibold text-gray-700 text-[10px] truncate">
                    {headers[ci] || `Kolom ${ci + 1}`}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {Array.from({ length: rows }, (_, ri) => (
              <tr key={ri} className={ri % 2 ? 'bg-gray-50' : 'bg-white'}>
                {Array.from({ length: cols }, (_, ci) => (
                  <td key={ci} className="border border-gray-200 px-2 py-1 text-gray-700 text-[10px] truncate">
                    {cells[`${ri}-${ci}`] || ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    default: return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Element right-edge width resize handle
// ─────────────────────────────────────────────────────────────────────────────
function ElResizeW({ w, zoomRef, onResize }: {
  w: number; zoomRef: React.MutableRefObject<number>; onResize: (w: number) => void;
}) {
  const startX = useRef<number | null>(null);
  const startW = useRef(w);
  return (
    <div
      className="absolute right-0 inset-y-0 w-3 cursor-e-resize z-20 group/wr flex items-center justify-end"
      onMouseDown={e => {
        e.preventDefault(); e.stopPropagation();
        startX.current = e.clientX; startW.current = w;
        const onMove = (ev: MouseEvent) => {
          if (startX.current === null) return;
          const dx = (ev.clientX - startX.current) / (zoomRef.current / 100);
          onResize(Math.max(40, Math.round(startW.current + dx)));
        };
        const onUp = () => { startX.current = null; window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
        window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
      }}
      onClick={e => e.stopPropagation()}
    >
      <div className="w-0.5 h-5 rounded bg-primary/40 opacity-0 group-hover/wr:opacity-100 transition-opacity" />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Column width resize handle (right edge of <th>)
// ─────────────────────────────────────────────────────────────────────────────
function ColResizeW({ colId, width, zoomRef, onUpdate }: {
  colId: string; width: number; zoomRef: React.MutableRefObject<number>;
  onUpdate: (id: string, patch: any) => void;
}) {
  const startX = useRef<number | null>(null);
  const startW = useRef(width);
  return (
    <div
      className="absolute right-0 inset-y-0 w-3 cursor-col-resize z-20 group/rz"
      onMouseDown={e => {
        e.preventDefault(); e.stopPropagation();
        startX.current = e.clientX; startW.current = width;
        const onMove = (ev: MouseEvent) => {
          if (startX.current === null) return;
          onUpdate(colId, { width: Math.max(60, Math.round(startW.current + (ev.clientX - startX.current) / (zoomRef.current / 100))) });
        };
        const onUp = () => { startX.current = null; window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
        window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
      }}
      onClick={e => e.stopPropagation()}
    >
      <div className="absolute right-0 inset-y-0 w-0.5 bg-primary/40 opacity-0 group-hover/rz:opacity-100 transition-all" />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CanvasEl — freely positioned element, pointer-drag to move
// ─────────────────────────────────────────────────────────────────────────────
function CanvasElBox({ el, selected, canEdit, zoomRef, onSelect, onDelete, onUpdate }: {
  el: FreeEl; selected: boolean; canEdit: boolean;
  zoomRef: React.MutableRefObject<number>;
  onSelect: () => void; onDelete: () => void;
  onUpdate: (patch: Partial<FreeEl & Pos>) => void;
}) {
  const onMouseDown = (e: React.MouseEvent) => {
    if (!canEdit) { onSelect(); return; }
    if ((e.target as HTMLElement).closest('[data-nodrag]')) return;
    e.preventDefault(); e.stopPropagation();
    onSelect();
    const sx = e.clientX, sy = e.clientY, ox = el.x, oy = el.y;
    const onMove = (ev: MouseEvent) => {
      const s = zoomRef.current / 100;
      onUpdate({ x: Math.max(0, ox + (ev.clientX - sx) / s), y: Math.max(0, oy + (ev.clientY - sy) / s) });
    };
    const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      style={{ position: 'absolute', left: Math.round(el.x), top: Math.round(el.y), width: el.w }}
      className={`group/el rounded transition-shadow ${canEdit ? 'cursor-move' : ''}
        ${selected
          ? 'ring-2 ring-primary ring-offset-1 shadow-[0_0_0_4px_rgba(20,184,166,0.08)]'
          : canEdit ? 'hover:ring-1 hover:ring-primary/40' : ''}`}
      onMouseDown={onMouseDown}
      onClick={e => { e.stopPropagation(); onSelect(); }}
    >
      <div className="px-0.5 py-0.5 pointer-events-none select-none overflow-hidden">
        <ElView el={el} />
      </div>

      {canEdit && (
        <button
          data-nodrag=""
          className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover/el:opacity-100 transition-opacity z-30 shadow-md"
          onMouseDown={e => e.stopPropagation()}
          onClick={e => { e.stopPropagation(); onDelete(); }}
        >
          <X size={10} />
        </button>
      )}

      {canEdit && (
        <div data-nodrag="">
          <ElResizeW w={el.w} zoomRef={zoomRef} onResize={w => onUpdate({ w })} />
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Column header cell (no sortable — part of TableBlock)
// ─────────────────────────────────────────────────────────────────────────────
function ColTh({ col, canEdit, onSelect, onDelete, onUpdate, zoomRef }: {
  col: ColumnEl; canEdit: boolean;
  onSelect: () => void; onDelete: () => void;
  onUpdate: (id: string, patch: any) => void;
  zoomRef: React.MutableRefObject<number>;
}) {
  const colW = col.width ?? 140;
  return (
    <th
      style={{ width: colW, minWidth: colW, position: 'relative' }}
      className={`group/col border-b-2 border-gray-700 px-3 py-2 select-none overflow-visible bg-gray-100 cursor-pointer
        ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'}`}
      onClick={e => { e.stopPropagation(); onSelect(); }}
    >
      <span className="text-[10px] font-bold uppercase tracking-wide text-gray-700 truncate block">
        {col.label || col.columnKey || '—'}
      </span>
      {canEdit && (
        <button
          className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-100 text-red-500 hover:bg-red-500 hover:text-white flex items-center justify-center opacity-0 group-hover/col:opacity-100 transition-opacity z-30"
          onMouseDown={e => e.stopPropagation()}
          onClick={e => { e.stopPropagation(); onDelete(); }}
        >
          <X size={8} />
        </button>
      )}
      {canEdit && <ColResizeW colId={col.id} width={colW} zoomRef={zoomRef} onUpdate={onUpdate} />}
    </th>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// TableBlock — moveable table with columns; pointer-drag to reposition
// ─────────────────────────────────────────────────────────────────────────────
function TableBlock({ columns, tx, ty, selected, canEdit, showHeader, zoomRef, onSelect, onSelectCol, onMove, onUpdateCol, onDeleteCol }: {
  columns: ColumnEl[]; tx: number; ty: number; selected: boolean; canEdit: boolean; showHeader: boolean;
  zoomRef: React.MutableRefObject<number>;
  onSelect: () => void; onSelectCol: (id: string) => void;
  onMove: (x: number, y: number) => void;
  onUpdateCol: (id: string, patch: any) => void; onDeleteCol: (id: string) => void;
}) {
  const totalW = Math.max(columns.reduce((s, c) => s + (c.width ?? 140), 0), 80);

  const onDragStart = (e: React.MouseEvent) => {
    if (!canEdit) return;
    e.preventDefault(); e.stopPropagation();
    onSelect();
    const sx = e.clientX, sy = e.clientY, stx = tx, sty = ty;
    const onM = (ev: MouseEvent) => {
      const s = zoomRef.current / 100;
      onMove(Math.max(0, stx + (ev.clientX - sx) / s), Math.max(0, sty + (ev.clientY - sy) / s));
    };
    const onU = () => { window.removeEventListener('mousemove', onM); window.removeEventListener('mouseup', onU); };
    window.addEventListener('mousemove', onM); window.addEventListener('mouseup', onU);
  };

  return (
    <div
      style={{ position: 'absolute', left: Math.round(tx), top: Math.round(ty), width: totalW }}
      className={`rounded transition-shadow ${selected ? 'ring-2 ring-primary shadow-[0_0_0_4px_rgba(20,184,166,0.08)]' : canEdit ? 'hover:ring-1 hover:ring-primary/40' : ''}`}
      onClick={e => { e.stopPropagation(); onSelect(); }}
    >
      {/* Drag handle bar */}
      {canEdit && (
        <div
          className="h-5 flex items-center justify-center gap-1 rounded-t cursor-move bg-gray-50 hover:bg-primary/5 text-gray-400 hover:text-primary transition-colors select-none border border-b-0 border-dashed border-gray-200"
          onMouseDown={onDragStart}
        >
          <GripVertical size={11} />
          <span className="text-[9px] font-semibold uppercase tracking-widest">Seret tabel · {columns.length} kolom</span>
        </div>
      )}

      <table className="border-collapse text-sm" style={{ tableLayout: 'fixed', width: totalW }}>
        <colgroup>{columns.map(c => <col key={c.id} style={{ width: c.width ?? 140 }} />)}</colgroup>
        {showHeader && (
          <thead>
            <tr>
              {columns.map(col => (
                <ColTh key={col.id} col={col} canEdit={canEdit}
                  onSelect={() => onSelectCol(col.id)}
                  onDelete={() => onDeleteCol(col.id)}
                  onUpdate={onUpdateCol}
                  zoomRef={zoomRef}
                />
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {[0,1,2,3].map(ri => (
            <tr key={ri} className={ri % 2 === 1 ? 'bg-gray-50' : 'bg-white'}>
              {columns.map(col => (
                <td key={col.id}
                  style={{ width: col.width ?? 140, maxWidth: col.width ?? 140 }}
                  className={`px-3 py-2 text-gray-400 text-xs border-b border-gray-100 overflow-hidden text-ellipsis whitespace-nowrap
                    ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'}`}>
                  {sampleVal(col.format)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Palette item (draggable from sidebar)
// ─────────────────────────────────────────────────────────────────────────────
function PaletteItem({ dragId, label, sub, icon, color = 'text-foreground' }: {
  dragId: string; label: string; sub?: string; icon: React.ReactNode; color?: string;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: dragId, data: parsePalId(dragId) ?? {},
  });
  return (
    <div ref={setNodeRef} {...attributes} {...listeners}
      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-grab active:cursor-grabbing select-none transition-all hover:bg-muted ${isDragging ? 'opacity-30' : ''} ${color}`}
    >
      <span className="shrink-0 text-muted-foreground">{icon}</span>
      <div className="min-w-0">
        <p className="text-xs font-medium leading-tight truncate">{label}</p>
        {sub && <p className="text-[10px] text-muted-foreground/60 truncate">{sub}</p>}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Properties panel (right column)
// ─────────────────────────────────────────────────────────────────────────────
function PropertiesPanel({ el, isTable, cols, tableX, tableY, showTableHeader, onUpdate, onUpdateTable, onToggleTableHeader, onDelete, onClose }: {
  el: LayoutEl | null; isTable: boolean;
  cols: { key: string; label: string }[];
  tableX: number; tableY: number; showTableHeader: boolean;
  onUpdate: (p: any) => void;
  onUpdateTable: (x: number, y: number) => void;
  onToggleTableHeader: () => void;
  onDelete: () => void; onClose: () => void;
}) {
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

  const title = isTable ? 'Tabel Data' : el?.type === 'static-text' ? 'Teks' : el?.type === 'logo' ? 'Logo'
    : el?.type === 'divider' ? 'Garis' : el?.type === 'spacer' ? 'Spacer'
    : el?.type === 'print-date' ? 'Tgl. Cetak' : el?.type === 'column' ? 'Kolom'
    : el?.type === 'table-static' ? 'Tabel Statis' : 'Elemen';

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 border-b border-border bg-muted/30 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <Settings2 size={13} className="text-primary" />
          <span className="text-[10px] font-bold uppercase tracking-wider">{title}</span>
        </div>
        <button onClick={onClose} className="p-1 text-muted-foreground hover:text-foreground rounded"><X size={13} /></button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-sm">

        {/* ── Data table position + header toggle ── */}
        {isTable && <>
          <div className="text-[10px] font-semibold text-muted-foreground">Posisi pada kanvas (px)</div>
          <div className="grid grid-cols-2 gap-2">
            <div><L c="X" /><Inp type="number" min={0} value={Math.round(tableX)} onChange={e => onUpdateTable(parseInt(e.target.value)||0, tableY)} /></div>
            <div><L c="Y" /><Inp type="number" min={0} value={Math.round(tableY)} onChange={e => onUpdateTable(tableX, parseInt(e.target.value)||0)} /></div>
          </div>
          <div className="flex items-center justify-between">
            <L c="Tampilkan Header" />
            <button onClick={onToggleTableHeader} className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${showTableHeader ? 'bg-primary' : 'bg-gray-200'}`}>
              <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${showTableHeader ? 'translate-x-[18px]' : 'translate-x-[2px]'}`} />
            </button>
          </div>
        </>}

        {/* ── Column element ── */}
        {el?.type === 'column' && <>
          <div><L c="Kolom Data" />
            <Sel value={el.columnKey} onChange={e => onUpdate({ columnKey: e.target.value })}>
              <option value="">— pilih —</option>
              {cols.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
            </Sel>
          </div>
          <div><L c="Label Header" /><Inp value={el.label??''} onChange={e => onUpdate({label:e.target.value})} placeholder={el.columnKey||'nama kolom'} /></div>
          <div><L c="Rata Teks" /><AlignBtns v={el.align} onChange={v => onUpdate({align:v})} /></div>
          <div><L c="Format" />
            <Sel value={el.format??'text'} onChange={e => onUpdate({format:e.target.value})}>
              <option value="text">Teks</option>
              <option value="number">Angka (1.234)</option>
              <option value="decimal2">Desimal (1.234,56)</option>
            </Sel>
          </div>
          <div>
            <L c="Lebar Kolom" />
            <div className="flex gap-2 items-center">
              <Inp type="number" min={60} max={800} step={10} value={el.width ?? 140}
                onChange={e => onUpdate({ width: Math.max(60, parseInt(e.target.value) || 140) })} className="flex-1" />
              <span className="text-xs text-muted-foreground">px</span>
              <button onClick={() => onUpdate({ width: undefined })} className="text-[11px] border border-border rounded-lg px-2 py-1.5 hover:bg-muted shrink-0">Auto</button>
            </div>
            <p className="text-[10px] text-muted-foreground mt-1">Atau seret tepi kanan kolom</p>
          </div>
        </>}

        {/* ── Free element: position ── */}
        {el && el.type !== 'column' && <>
          <div className="text-[10px] font-semibold text-muted-foreground">Posisi & Ukuran (px)</div>
          <div className="grid grid-cols-2 gap-2">
            <div><L c="X" /><Inp type="number" min={0} value={Math.round((el as FreeEl).x)} onChange={e => onUpdate({ x: parseInt(e.target.value)||0 })} /></div>
            <div><L c="Y" /><Inp type="number" min={0} value={Math.round((el as FreeEl).y)} onChange={e => onUpdate({ y: parseInt(e.target.value)||0 })} /></div>
          </div>
          <div><L c="Lebar" /><Inp type="number" min={40} max={1200} step={10} value={(el as FreeEl).w} onChange={e => onUpdate({ w: Math.max(40, parseInt(e.target.value)||100) })} /></div>
          <hr className="border-border" />
        </>}

        {/* ── Static text ── */}
        {el?.type === 'static-text' && <>
          <div><L c="Teks" /><Inp value={el.text??''} onChange={e => onUpdate({text:e.target.value})} /></div>
          <div><L c="Ukuran" />
            <Sel value={el.size??'base'} onChange={e => onUpdate({size:e.target.value})}>
              <option value="sm">Kecil (9pt)</option>
              <option value="base">Normal (11pt)</option>
              <option value="lg">Besar (15pt)</option>
              <option value="xl">Sangat Besar (20pt)</option>
            </Sel>
          </div>
          <div><L c="Rata" /><AlignBtns v={el.align} onChange={v => onUpdate({align:v})} /></div>
          <div className="flex items-center justify-between">
            <L c="Tebal (Bold)" />
            <button onClick={() => onUpdate({bold:!el.bold})} className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${el.bold?'bg-primary':'bg-gray-200'}`}>
              <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${el.bold?'translate-x-[18px]':'translate-x-[2px]'}`} />
            </button>
          </div>
        </>}

        {/* ── Logo ── */}
        {el?.type === 'logo' && <>
          <div>
            <L c="Upload Logo" />
            <label className="flex flex-col items-center justify-center w-full h-20 border-2 border-dashed border-border rounded-lg cursor-pointer hover:bg-muted/50 transition-colors overflow-hidden">
              {el.dataUrl
                ? <img src={el.dataUrl} className="h-full object-contain p-1" alt="" />
                : <><ImageIcon size={20} className="text-muted-foreground mb-1" /><span className="text-xs text-muted-foreground">Klik untuk pilih gambar</span></>
              }
              <input type="file" accept="image/*" className="hidden" onChange={e => {
                const file = e.target.files?.[0]; if (!file) return;
                const reader = new FileReader();
                reader.onload = ev => onUpdate({ dataUrl: ev.target?.result as string });
                reader.readAsDataURL(file);
              }} />
            </label>
          </div>
          <div><L c="Tinggi (px)" /><Inp type="number" min={20} max={300} value={el.height??56} onChange={e => onUpdate({height:parseInt(e.target.value)||56})} /></div>
          <div><L c="Rata" /><AlignBtns v={el.align} onChange={v => onUpdate({align:v})} /></div>
          {el.dataUrl && <button onClick={() => onUpdate({dataUrl:undefined})} className="text-xs text-red-500 hover:underline">Hapus logo</button>}
        </>}

        {el?.type === 'spacer' && <>
          <div><L c="Tinggi (px)" /><Inp type="number" min={8} max={300} value={el.height??20} onChange={e => onUpdate({height:parseInt(e.target.value)||20})} /></div>
        </>}

        {el?.type === 'print-date' && <>
          <div><L c="Label Prefix" /><Inp value={el.label??'Dicetak pada:'} onChange={e => onUpdate({label:e.target.value})} /></div>
          <div><L c="Rata" /><AlignBtns v={el.align} onChange={v => onUpdate({align:v})} /></div>
        </>}

        {/* ── Static table ── */}
        {el?.type === 'table-static' && (() => {
          const tbl = el as StaticTableEl;
          return <>
            <div className="grid grid-cols-2 gap-2">
              <div><L c="Baris" /><Inp type="number" min={1} max={30} value={tbl.rows} onChange={e => {
                const rows = Math.max(1, parseInt(e.target.value)||1);
                onUpdate({ rows });
              }} /></div>
              <div><L c="Kolom" /><Inp type="number" min={1} max={10} value={tbl.cols} onChange={e => {
                const cols = Math.max(1, parseInt(e.target.value)||1);
                const headers = Array.from({ length: cols }, (_, i) => tbl.headers[i] ?? `Kolom ${i+1}`);
                onUpdate({ cols, headers });
              }} /></div>
            </div>
            <div className="flex items-center justify-between">
              <L c="Tampilkan Header" />
              <button onClick={() => onUpdate({ showHeader: !tbl.showHeader })}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${tbl.showHeader ? 'bg-primary' : 'bg-gray-200'}`}>
                <span className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${tbl.showHeader ? 'translate-x-[18px]' : 'translate-x-[2px]'}`} />
              </button>
            </div>
            {tbl.showHeader && <>
              <hr className="border-border" />
              <div className="text-[10px] font-semibold text-muted-foreground">Teks Header Kolom</div>
              {Array.from({ length: tbl.cols }, (_, ci) => (
                <div key={ci}><L c={`Header ${ci+1}`} /><Inp value={tbl.headers[ci]??''} onChange={e => {
                  const headers = [...tbl.headers]; headers[ci] = e.target.value; onUpdate({ headers });
                }} /></div>
              ))}
            </>}
            <hr className="border-border" />
            <div className="text-[10px] font-semibold text-muted-foreground">Isi Sel</div>
            <div className="space-y-2">
              {Array.from({ length: tbl.rows }, (_, ri) => (
                <div key={ri} className="space-y-1">
                  <p className="text-[9px] text-muted-foreground font-semibold">Baris {ri+1}</p>
                  {Array.from({ length: tbl.cols }, (_, ci) => (
                    <Inp key={ci} placeholder={`Baris ${ri+1}, Kolom ${ci+1}`}
                      value={tbl.cells[`${ri}-${ci}`]??''}
                      onChange={e => { const cells = { ...tbl.cells }; cells[`${ri}-${ci}`] = e.target.value; onUpdate({ cells }); }} />
                  ))}
                </div>
              ))}
            </div>
          </>;
        })()}

        {/* Delete */}
        {(el || isTable) && (
          <div className="pt-2 border-t border-border">
            <button onClick={onDelete}
              className="w-full flex items-center justify-center gap-2 py-2 text-xs font-semibold text-red-500 border border-red-200 rounded-lg hover:bg-red-50 transition-colors">
              <Trash2 size={12} /> Hapus {isTable ? 'Tabel' : title}
            </button>
          </div>
        )}
      </div>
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
  const [tableX, setTableX]           = useState(80);
  const [tableY, setTableY]           = useState(400);
  const [showTable, setShowTable]         = useState(false);
  const [showTableHeader, setShowTableHeader] = useState(true);
  const [zoom, setZoom]               = useState(80);
  const zoomRef = useRef(80);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  const [isSaving, setIsSaving]       = useState(false);
  const [isPrinting, setIsPrinting]   = useState(false);

  // Palette drag state (for DragOverlay)
  const [activeDrag, setActiveDrag] = useState<{ id: string; label?: string } | null>(null);

  const paperRef = useRef<HTMLDivElement>(null);

  const canEdit   = !!(user && canCreate(user.role));
  const cols      = useMemo(() => availCols(report), [report]);
  const freeEls   = useMemo(() => elements.filter(e => e.type !== 'column') as FreeEl[], [elements]);
  const columnEls = useMemo(() => elements.filter(e => e.type === 'column') as ColumnEl[], [elements]);
  const page      = A4[orientation];
  const selectedEl = useMemo(() => elements.find(e => e.id === selectedId) ?? null, [elements, selectedId]);
  const isTableSel = selectedId === '__table__';

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  // ── Load layout ──
  useEffect(() => {
    if (!reportId || loaded) return;
    fetch(`${BASE}/api/reports/${reportId}/layout`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        const cfg = d.layoutConfig;
        if (Array.isArray(cfg?.elements)) {
          const pg = A4[cfg.orientation === 'landscape' ? 'landscape' : 'portrait'];
          setElements(migrateEls(cfg.elements, pg));
        }
        if (cfg?.orientation === 'landscape' || cfg?.orientation === 'portrait') setOrientation(cfg.orientation);
        if (typeof cfg?.tableX === 'number') setTableX(cfg.tableX);
        if (typeof cfg?.tableY === 'number') setTableY(cfg.tableY);
        // showTable: explicit flag, or infer from existing columns in legacy layouts
        if (typeof cfg?.showTable === 'boolean') setShowTable(cfg.showTable);
        else if (Array.isArray(cfg?.elements) && cfg.elements.some((e: any) => e.type === 'column')) setShowTable(true);
        if (typeof cfg?.showTableHeader === 'boolean') setShowTableHeader(cfg.showTableHeader);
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

  // ── Save ──
  const handleSave = async () => {
    setIsSaving(true);
    try {
      const r = await fetch(`${BASE}/api/reports/${reportId}/layout`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ layoutConfig: { elements, orientation, tableX, tableY, showTable, showTableHeader } }),
      });
      if (!r.ok) throw new Error();
      toast.success('Layout berhasil disimpan');
    } catch { toast.error('Gagal menyimpan'); }
    finally { setIsSaving(false); }
  };

  // ── PDF download (no preview window) ──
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
      const pageW   = doc.internal.pageSize.getWidth();
      const marginX = 22;
      const contentW = pageW - marginX * 2;

      // Build a unified render queue sorted by canvas Y so PDF order matches visual layout.
      // Both free elements and the data table participate in the sort.
      type RenderItem =
        | { kind: 'free'; el: FreeEl; canvasY: number }
        | { kind: 'datatable'; canvasY: number };

      const renderQueue: RenderItem[] = [
        ...freeEls.map(el => ({ kind: 'free' as const, el, canvasY: el.y })),
        ...(showTable && columnEls.length > 0
          ? [{ kind: 'datatable' as const, canvasY: tableY }]
          : []),
      ];
      renderQueue.sort((a, b) => a.canvasY - b.canvasY);

      let y = marginX;

      for (const item of renderQueue) {
        if (item.kind === 'datatable') {
          // ── Tabel Data (query-driven) ──
          const rows = (data.rows ?? []) as Record<string, any>[];
          const head = showTableHeader ? [columnEls.map(c => c.label || c.columnKey || '')] : undefined;
          const body = rows.map(row => columnEls.map(c => {
            const v = row[c.columnKey];
            if (v == null) return '';
            if (c.format === 'number')   return Number(v).toLocaleString('id-ID', { maximumFractionDigits: 0 });
            if (c.format === 'decimal2') return Number(v).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return String(v);
          }));
          const totalPx = columnEls.reduce((s, c) => s + (c.width ?? 140), 0);
          const colStyles: Record<number, any> = {};
          columnEls.forEach((c, i) => {
            colStyles[i] = { halign: c.align === 'right' ? 'right' : c.align === 'center' ? 'center' : 'left', cellWidth: contentW * ((c.width ?? 140) / totalPx) };
          });
          autoTable(doc, {
            startY: y + 2, head, body, columnStyles: colStyles, tableWidth: contentW,
            margin: { left: marginX, right: marginX },
            styles: { fontSize: 8, cellPadding: 1.8, overflow: 'ellipsize' },
            headStyles: { fillColor: [240, 240, 240], textColor: [30, 30, 30], fontStyle: 'bold', lineColor: [200, 200, 200], lineWidth: 0.2 },
            bodyStyles: { textColor: [40, 40, 40] },
            alternateRowStyles: { fillColor: [249, 249, 249] },
          });
          y = (doc as any).lastAutoTable.finalY + 5;
          continue;
        }

        // ── Free elements ──
        const el = item.el;
        if (el.type === 'static-text') {
          const fs = el.size === 'xl' ? 18 : el.size === 'lg' ? 14 : el.size === 'sm' ? 8 : 11;
          doc.setFontSize(fs); doc.setFont('helvetica', el.bold ? 'bold' : 'normal'); doc.setTextColor(26, 26, 26);
          const ax = el.align === 'right' ? pageW - marginX : el.align === 'center' ? pageW / 2 : marginX;
          doc.text(el.text || '', ax, y, { align: (el.align === 'center' ? 'center' : el.align === 'right' ? 'right' : 'left') as any, maxWidth: contentW });
          y += fs * 0.38 + 3;
        } else if (el.type === 'logo' && el.dataUrl) {
          const hMM = Math.min((el.height ?? 56) * 0.2646, 28);
          const wMM = hMM * 3;
          const ix = el.align === 'right' ? pageW - marginX - wMM : el.align === 'center' ? (pageW - wMM) / 2 : marginX;
          try { doc.addImage(el.dataUrl, el.dataUrl.includes('jpeg') ? 'JPEG' : 'PNG', ix, y, wMM, hMM); } catch {}
          y += hMM + 3;
        } else if (el.type === 'divider') {
          doc.setDrawColor(180, 180, 180); doc.setLineWidth(0.3);
          doc.line(marginX, y, pageW - marginX, y); y += 5;
        } else if (el.type === 'spacer') {
          y += Math.max((el.height ?? 20) * 0.2646, 2);
        } else if (el.type === 'print-date') {
          doc.setFontSize(8); doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 100, 100);
          const ds = `${el.label || 'Dicetak pada:'} ${new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })}`;
          const ax = el.align === 'right' ? pageW - marginX : el.align === 'center' ? pageW / 2 : marginX;
          doc.text(ds, ax, y, { align: (el.align === 'center' ? 'center' : el.align === 'right' ? 'right' : 'left') as any });
          doc.setTextColor(0, 0, 0); y += 7;
        } else if (el.type === 'table-static') {
          const tbl = el as StaticTableEl;
          const head = tbl.showHeader ? [Array.from({ length: tbl.cols }, (_, ci) => tbl.headers[ci] || `Kolom ${ci+1}`)] : undefined;
          const body = Array.from({ length: tbl.rows }, (_, ri) =>
            Array.from({ length: tbl.cols }, (_, ci) => tbl.cells[`${ri}-${ci}`] || '')
          );
          const cellW = contentW / tbl.cols;
          const stColStyles: Record<number, any> = {};
          Array.from({ length: tbl.cols }, (_, ci) => { stColStyles[ci] = { cellWidth: cellW }; });
          autoTable(doc, {
            startY: y + 2, head, body, columnStyles: stColStyles, tableWidth: contentW,
            margin: { left: marginX, right: marginX },
            styles: { fontSize: 8, cellPadding: 1.8, overflow: 'ellipsize' },
            headStyles: { fillColor: [240, 240, 240], textColor: [30, 30, 30], fontStyle: 'bold', lineColor: [200, 200, 200], lineWidth: 0.2 },
            bodyStyles: { textColor: [40, 40, 40], lineColor: [220, 220, 220], lineWidth: 0.1 },
          });
          y = (doc as any).lastAutoTable.finalY + 5;
        }
      }

      const safeName = (report?.name ?? 'laporan').replace(/[^\w\-]/g, '_');
      doc.save(`${safeName}.pdf`);
      toast.success('PDF berhasil diunduh');
    } catch (err) {
      console.error(err); toast.error('Gagal membuat PDF');
    } finally { setIsPrinting(false); }
  };

  // ── DnD handlers — palette items only ──
  const handleDragStart = useCallback((e: DragStartEvent) => {
    const id = String(e.active.id);
    const parsed = parsePalId(id);
    setActiveDrag({ id, label: parsed?.label });
  }, []);

  const handleDragEnd = useCallback((e: DragEndEvent) => {
    setActiveDrag(null);
    const activeId = String(e.active.id);
    if (!activeId.startsWith('pal-')) return;

    const parsed = parsePalId(activeId);
    if (!parsed) return;

    // Compute paper-relative drop position
    const paperRect = paperRef.current?.getBoundingClientRect();
    const translated = e.active.rect.current.translated;

    let x = page.mx, y = page.my;
    if (paperRect && translated) {
      const s = zoomRef.current / 100;
      x = Math.max(0, Math.min((translated.left - paperRect.left) / s, page.w - 40));
      y = Math.max(0, Math.min((translated.top  - paperRect.top)  / s, page.h - 20));
    }

    if (parsed.elType === 'table') {
      if (showTable) { toast('Tabel data sudah ada di kanvas'); return; }
      setTableX(x); setTableY(y);
      setShowTable(true);
      setSelectedId('__table__');
      return;
    }

    if (parsed.elType === 'table-static') {
      const newEl = makeDefault('table-static', x, y, page);
      setElements(prev => [...prev, newEl]);
      setSelectedId(newEl.id);
      return;
    }

    if (parsed.columnKey) {
      const newCol: ColumnEl = { id: genId(), type: 'column', columnKey: parsed.columnKey, label: '', align: 'left', format: 'text', width: 140 };
      setElements(prev => [...prev, newCol]);
      setSelectedId(newCol.id);
      // If table not yet visible, show it at drop location
      if (!showTable) { setTableX(x); setTableY(y); setShowTable(true); }
    } else {
      const newEl = makeDefault(parsed.elType as Exclude<ElType, 'column' | 'table' | 'table-static'>, x, y, page);
      setElements(prev => [...prev, newEl]);
      setSelectedId(newEl.id);
    }
  }, [page, showTable]);

  // ── Loading state ──
  if (isLoading || !loaded) return (
    <div className="flex items-center justify-center h-screen bg-background">
      <RefreshCcw className="animate-spin text-primary w-7 h-7" />
    </div>
  );
  if (!report) return (
    <div className="flex items-center justify-center h-screen text-muted-foreground">
      Report tidak ditemukan.
    </div>
  );

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>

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
            <div className="p-3 border-b border-border">
              <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-2 px-1">Elemen Bebas</p>
              <p className="text-[9px] text-muted-foreground px-1 mb-2">Seret & taruh di mana saja ↗</p>
              <div className="space-y-0.5">
                {/* Table items */}
                {canEdit
                  ? <PaletteItem dragId="pal-table" label="Tabel Data" sub="Data dari query" icon={<Table2 size={13}/>} color="text-primary" />
                  : <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground opacity-50"><Table2 size={13}/> Tabel Data</div>
                }
                {canEdit
                  ? <PaletteItem dragId="pal-table-static" label="Tabel Statis" sub="Isi manual / layout" icon={<Table2 size={13}/>} />
                  : <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground opacity-50"><Table2 size={13}/> Tabel Statis</div>
                }
                {[
                  { type: 'static-text' as const, label: 'Teks Statis',  sub: 'Judul / keterangan',   icon: <Type size={13}/> },
                  { type: 'logo'        as const, label: 'Logo',         sub: 'Gambar perusahaan',     icon: <ImageIcon size={13}/> },
                  { type: 'divider'     as const, label: 'Garis',        sub: 'Pemisah horizontal',    icon: <Minus size={13}/> },
                  { type: 'spacer'      as const, label: 'Spacer',       sub: 'Jarak kosong',          icon: <ArrowUpDown size={13}/> },
                  { type: 'print-date'  as const, label: 'Tgl. Cetak',   sub: 'Tanggal otomatis',      icon: <Calendar size={13}/> },
                ].map(({ type, label, sub, icon }) => (
                  canEdit
                    ? <PaletteItem key={type} dragId={`pal-${type}`} label={label} sub={sub} icon={icon} />
                    : <div key={type} className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground opacity-50">{icon} {label}</div>
                ))}
              </div>
            </div>

            <div className="p-3 flex-1">
              <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-1 px-1">
                Kolom Data <span className="text-primary">({cols.length})</span>
              </p>
              <p className="text-[9px] text-muted-foreground px-1 mb-2">Seret ke kanvas →</p>
              {cols.length === 0
                ? <p className="text-[10px] text-muted-foreground italic px-1">Belum ada kolom.</p>
                : cols.map(col => (
                    canEdit
                      ? <PaletteItem key={col.key} dragId={`pal-col-${col.key}`} label={col.label} icon={<Columns size={12}/>} color="text-primary/80" />
                      : <div key={col.key} className="flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground opacity-50"><Columns size={11}/>{col.label}</div>
                  ))
              }
            </div>
          </aside>

          {/* ── Center: free-form A4 canvas ── */}
          <main className="flex-1 overflow-auto bg-[#d8d8d8] flex flex-col items-center py-6 px-8 gap-4">

            {/* Toolbar bar */}
            <div className="flex items-center gap-3 text-[10px] text-gray-500 bg-white/80 rounded-full px-4 py-1.5 shadow-sm backdrop-blur-sm flex-wrap justify-center sticky top-0 z-10">
              <span>📐 A4 {orientation === 'portrait' ? '210×297mm' : '297×210mm'}</span>
              <span className="text-gray-300">|</span>
              <span>Seret elemen ke mana saja · Seret tepi untuk resize</span>
              <span className="text-gray-300">|</span>
              {/* Zoom */}
              <div className="flex items-center gap-0.5 bg-gray-100 rounded-full px-1.5 py-0.5">
                <button onClick={() => setZoom(z => Math.max(30, z - 10))} className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-white hover:shadow-sm transition-all text-gray-600" title="Zoom out"><ZoomOut size={12} /></button>
                <button onClick={() => setZoom(100)} className="text-[11px] font-bold text-gray-700 hover:text-primary w-11 text-center tabular-nums" title="Reset 100%">{zoom}%</button>
                <button onClick={() => setZoom(z => Math.min(200, z + 10))} className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-white hover:shadow-sm transition-all text-gray-600" title="Zoom in"><ZoomIn size={12} /></button>
              </div>
            </div>

            {/* Paper zoom wrapper */}
            <div style={{ width: page.w * zoom / 100, minHeight: page.h * zoom / 100, flexShrink: 0, overflow: 'visible' }}>
              <div
                ref={paperRef}
                className="bg-white shadow-2xl rounded-sm ring-1 ring-black/10 relative"
                style={{ width: page.w, height: page.h, transform: `scale(${zoom / 100})`, transformOrigin: 'top left', overflow: 'hidden' }}
                onClick={() => setSelectedId(null)}
              >
                {/* Margin guide lines */}
                {canEdit && (
                  <div className="absolute pointer-events-none inset-0" style={{ outline: '1px dashed rgba(99,102,241,0.12)', outlineOffset: `-${page.mx}px` }} />
                )}

                {/* Drop hint when palette dragging */}
                {activeDrag && (
                  <div className="absolute inset-0 bg-primary/[0.03] border-2 border-dashed border-primary/25 pointer-events-none z-50 rounded-sm" />
                )}

                {/* Free elements */}
                {freeEls.map(el => (
                  <CanvasElBox
                    key={el.id} el={el}
                    selected={selectedId === el.id}
                    canEdit={canEdit}
                    zoomRef={zoomRef}
                    onSelect={() => setSelectedId(el.id)}
                    onDelete={() => removeEl(el.id)}
                    onUpdate={patch => updateEl(el.id, patch as any)}
                  />
                ))}

                {/* Table block */}
                {showTable && (
                  <TableBlock
                    columns={columnEls} tx={tableX} ty={tableY}
                    selected={isTableSel} canEdit={canEdit} showHeader={showTableHeader} zoomRef={zoomRef}
                    onSelect={() => setSelectedId('__table__')}
                    onSelectCol={id => setSelectedId(id)}
                    onMove={(x, y) => { setTableX(x); setTableY(y); }}
                    onUpdateCol={updateEl}
                    onDeleteCol={id => {
                      removeEl(id);
                      if (columnEls.length <= 1) setSelectedId(null);
                    }}
                  />
                )}

                {/* Empty state */}
                {elements.length === 0 && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-300 select-none pointer-events-none">
                    <div className="text-5xl mb-4">📄</div>
                    <p className="text-sm font-medium text-gray-400">Kanvas Kosong</p>
                    <p className="text-[11px] mt-1 text-gray-300">Seret elemen dari panel kiri ke sini</p>
                  </div>
                )}
              </div>
            </div>
          </main>

          {/* ── Right: Properties ── */}
          {(selectedEl || isTableSel) ? (
            <aside className="w-[255px] bg-card border-l border-border flex flex-col shrink-0 overflow-hidden">
              <PropertiesPanel
                el={selectedEl} isTable={isTableSel}
                cols={cols} tableX={tableX} tableY={tableY} showTableHeader={showTableHeader}
                onUpdate={patch => selectedEl && updateEl(selectedEl.id, patch)}
                onUpdateTable={(x, y) => { setTableX(x); setTableY(y); }}
                onToggleTableHeader={() => setShowTableHeader(h => !h)}
                onDelete={() => {
                  if (isTableSel) {
                    setElements(p => p.filter(e => e.type !== 'column'));
                    setShowTable(false);
                    setSelectedId(null);
                  } else if (selectedEl) {
                    removeEl(selectedEl.id);
                  }
                }}
                onClose={() => setSelectedId(null)}
              />
            </aside>
          ) : (
            <div className="w-10 bg-card border-l border-border flex items-start justify-center pt-4 shrink-0">
              <div className="text-[9px] text-muted-foreground/40 select-none" style={{ writingMode: 'vertical-rl' }}>
                Klik elemen untuk edit
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Palette drag overlay */}
      <DragOverlay dropAnimation={{ duration: 100, easing: 'ease' }}>
        {activeDrag && (
          <div className="bg-primary/10 border-2 border-primary rounded-lg px-4 py-2.5 text-primary text-xs font-bold shadow-xl whitespace-nowrap pointer-events-none">
            ＋ {activeDrag.label ?? 'Elemen baru'}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
