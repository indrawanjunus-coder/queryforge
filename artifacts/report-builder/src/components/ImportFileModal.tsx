import React, { useState, useRef, useCallback } from 'react';
import {
  Upload, X, Loader2, CheckCircle, FileSpreadsheet,
  FileText, AlertTriangle, ChevronDown, Eye, EyeOff,
} from 'lucide-react';
import { toast } from 'sonner';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

const PG_TYPES = ['text', 'integer', 'bigint', 'numeric', 'boolean', 'date', 'timestamp'];

const TYPE_COLOR: Record<string, string> = {
  text:      'bg-blue-100 text-blue-700',
  integer:   'bg-purple-100 text-purple-700',
  bigint:    'bg-purple-100 text-purple-700',
  numeric:   'bg-orange-100 text-orange-700',
  boolean:   'bg-green-100 text-green-700',
  date:      'bg-red-100 text-red-700',
  timestamp: 'bg-red-100 text-red-700',
};

interface ColDef {
  originalIndex: number;
  name:          string;    // editable identifier
  originalName:  string;    // header from file (display only)
  type:          string;
  include:       boolean;
}

interface ParseResult {
  parseId:    string;
  headers:    string[];
  sanitized:  string[];
  types:      string[];
  totalRows:  number;
  preview:    Record<string, string>[];
}

type Step = 'upload' | 'parsing' | 'configure' | 'importing' | 'done';

interface Props { onClose: () => void; onSuccess: (tableName: string, rows: number) => void; }

export function ImportFileModal({ onClose, onSuccess }: Props) {
  const [step, setStep]           = useState<Step>('upload');
  const [dragging, setDragging]   = useState(false);
  const [file, setFile]           = useState<File | null>(null);
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [tableName, setTableName] = useState('');
  const [cols, setCols]           = useState<ColDef[]>([]);
  const [showPreview, setShowPreview] = useState(true);
  const [error, setError]         = useState('');
  const [nameError, setNameError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  /* ── File pick / drop ─────────────────────────────────────────────────── */
  const acceptFile = useCallback(async (f: File) => {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['csv', 'xlsx', 'xls', 'ods', 'tsv', 'txt'].includes(ext)) {
      setError('Format tidak didukung. Gunakan CSV atau Excel (xlsx/xls).'); return;
    }
    setError(''); setFile(f); setStep('parsing');

    const fd = new FormData(); fd.append('file', f);
    try {
      const r = await fetch(`${BASE}/api/db-admin/parse-file`, {
        method: 'POST', credentials: 'include', body: fd,
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? 'Gagal memparse file');

      setParseResult(d);
      setCols(d.headers.map((h: string, i: number) => ({
        originalIndex: i,
        name:         d.sanitized[i],
        originalName: h,
        type:         d.types[i],
        include:      true,
      })));
      // Suggest table name from filename
      const suggested = f.name
        .replace(/\.[^.]+$/, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        || 'imported_table';
      setTableName(suggested);
      setStep('configure');
    } catch (err: any) {
      setError(err.message); setStep('upload');
    }
  }, []);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) acceptFile(f);
  }, [acceptFile]);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) acceptFile(f);
    e.target.value = '';
  };

  /* ── Submit ───────────────────────────────────────────────────────────── */
  const handleImport = async () => {
    if (!parseResult) return;
    const nameOk = /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tableName);
    if (!nameOk) { setNameError('Gunakan huruf, angka, underscore. Tidak boleh diawali angka.'); return; }
    if (!cols.some(c => c.include)) { toast.error('Pilih minimal satu kolom'); return; }
    setNameError(''); setStep('importing');
    try {
      const r = await fetch(`${BASE}/api/db-admin/create-from-data`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parseId: parseResult.parseId, tableName, columns: cols }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? 'Gagal membuat tabel');
      setStep('done');
      onSuccess(d.tableName, d.inserted);
    } catch (err: any) {
      toast.error(err.message); setStep('configure');
    }
  };

  const allIncluded    = cols.every(c => c.include);
  const includedCount  = cols.filter(c => c.include).length;

  /* ════════════════════════════════════════════════════════════════════════ */
  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={e => e.target === e.currentTarget && step !== 'importing' && onClose()}>
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={20} className="text-primary" />
            <h2 className="font-bold text-base">Import File sebagai Tabel Baru</h2>
          </div>
          {step !== 'importing' && (
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
          )}
        </div>

        {/* Step indicator */}
        <div className="shrink-0 px-6 pt-3 pb-0 flex items-center gap-2 text-xs text-muted-foreground">
          {(['upload','configure','done'] as const).map((s, i) => {
            const label = ['Upload File', 'Konfigurasi', 'Selesai'][i];
            const active = step === s || (step === 'parsing' && s === 'upload') || (step === 'importing' && s === 'configure');
            const done   = (i === 0 && ['configure','importing','done'].includes(step))
                        || (i === 1 && step === 'done');
            return (
              <React.Fragment key={s}>
                <span className={`font-semibold ${done ? 'text-emerald-600' : active ? 'text-primary' : ''}`}>
                  {done ? '✓ ' : ''}{label}
                </span>
                {i < 2 && <span className="mx-1">→</span>}
              </React.Fragment>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">

          {/* ── UPLOAD step ── */}
          {(step === 'upload' || step === 'parsing') && (
            <div className="p-6 flex flex-col gap-4">
              <div
                onDragOver={e => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                onClick={() => inputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-10 flex flex-col items-center justify-center gap-3 cursor-pointer transition-all ${
                  dragging ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50 hover:bg-muted/30'
                }`}
              >
                {step === 'parsing' ? (
                  <>
                    <Loader2 size={36} className="animate-spin text-primary" />
                    <p className="font-semibold text-sm">Memparse {file?.name}…</p>
                    <p className="text-xs text-muted-foreground">Mendeteksi kolom dan tipe data</p>
                  </>
                ) : (
                  <>
                    <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
                      <Upload size={24} className="text-primary" />
                    </div>
                    <div className="text-center">
                      <p className="font-semibold text-sm text-foreground">Seret file ke sini atau klik untuk memilih</p>
                      <p className="text-xs text-muted-foreground mt-1">CSV, Excel (.xlsx / .xls), ODS — maks 50 MB</p>
                    </div>
                  </>
                )}
              </div>
              <input ref={inputRef} type="file"
                accept=".csv,.xlsx,.xls,.ods,.tsv,.txt"
                className="hidden" onChange={onFileChange} />

              {error && (
                <div className="flex items-start gap-2 bg-destructive/10 border border-destructive/20 text-destructive text-sm px-4 py-3 rounded-lg">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />{error}
                </div>
              )}

              {/* Format hints */}
              <div className="grid grid-cols-2 gap-3">
                {[
                  { icon: FileText,        label: 'CSV / TSV', desc: 'Baris pertama sebagai header kolom' },
                  { icon: FileSpreadsheet, label: 'Excel (xlsx/xls)', desc: 'Sheet pertama, baris pertama header' },
                ].map(({ icon: Icon, label, desc }) => (
                  <div key={label} className="flex items-start gap-3 p-3 rounded-lg border border-border bg-muted/20">
                    <Icon size={18} className="text-muted-foreground shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-foreground">{label}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── CONFIGURE step ── */}
          {(step === 'configure' || step === 'importing') && parseResult && (
            <div className="p-6 space-y-5">
              {/* File summary */}
              <div className="flex items-center gap-3 p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                <CheckCircle size={18} className="text-emerald-600 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-emerald-800 truncate">{file?.name}</p>
                  <p className="text-xs text-emerald-700">
                    {parseResult.totalRows.toLocaleString()} baris · {parseResult.headers.length} kolom terdeteksi
                  </p>
                </div>
                <button onClick={() => { setStep('upload'); setFile(null); setParseResult(null); }}
                  className="text-xs text-muted-foreground hover:text-foreground underline shrink-0">
                  Ganti file
                </button>
              </div>

              {/* Table name */}
              <div>
                <label className="text-sm font-semibold block mb-1.5">Nama Tabel Baru</label>
                <input value={tableName} onChange={e => { setTableName(e.target.value); setNameError(''); }}
                  placeholder="contoh: data_penjualan"
                  className="w-full px-3 py-2 border border-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/40" />
                {nameError && <p className="text-xs text-destructive mt-1">{nameError}</p>}
                <p className="text-xs text-muted-foreground mt-1">
                  Kolom <code className="bg-muted px-1 rounded">id SERIAL PRIMARY KEY</code> ditambahkan otomatis
                </p>
              </div>

              {/* Column editor */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-semibold">
                    Kolom <span className="text-muted-foreground font-normal">({includedCount}/{cols.length} dipilih)</span>
                  </label>
                  <button onClick={() => setCols(p => p.map(c => ({ ...c, include: !allIncluded })))}
                    className="text-xs text-primary hover:underline">
                    {allIncluded ? 'Hapus semua' : 'Pilih semua'}
                  </button>
                </div>

                <div className="border border-border rounded-xl overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted/50 border-b border-border">
                        <th className="w-8 px-3 py-2"><input type="checkbox" className="w-3.5 h-3.5 accent-primary"
                          checked={allIncluded} onChange={() => setCols(p => p.map(c => ({ ...c, include: !allIncluded })))} /></th>
                        <th className="text-left px-3 py-2 text-muted-foreground font-semibold uppercase tracking-wide">Header di File</th>
                        <th className="text-left px-3 py-2 text-muted-foreground font-semibold uppercase tracking-wide">Nama Kolom DB</th>
                        <th className="text-left px-3 py-2 text-muted-foreground font-semibold uppercase tracking-wide">Tipe Data</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {cols.map((col, i) => (
                        <tr key={i} className={`transition-colors ${col.include ? 'bg-card hover:bg-muted/20' : 'bg-muted/30 opacity-50'}`}>
                          <td className="px-3 py-2 text-center">
                            <input type="checkbox" className="w-3.5 h-3.5 accent-primary"
                              checked={col.include}
                              onChange={() => setCols(p => p.map((c, j) => j === i ? { ...c, include: !c.include } : c))} />
                          </td>
                          <td className="px-3 py-2 text-muted-foreground font-mono truncate max-w-[180px]" title={col.originalName}>
                            {col.originalName}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              value={col.name}
                              onChange={e => setCols(p => p.map((c, j) => j === i ? { ...c, name: e.target.value.replace(/[^a-z0-9_]/g, '_').replace(/^(\d)/, '_$1') } : c))}
                              disabled={!col.include}
                              className="font-mono w-full bg-transparent border-0 border-b border-dashed border-border focus:outline-none focus:border-primary py-0.5 text-xs disabled:opacity-50"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <select value={col.type} disabled={!col.include}
                              onChange={e => setCols(p => p.map((c, j) => j === i ? { ...c, type: e.target.value } : c))}
                              className="text-xs px-1.5 py-0.5 rounded border border-border bg-card focus:outline-none disabled:opacity-50">
                              {PG_TYPES.map(t => (
                                <option key={t} value={t}>{t}</option>
                              ))}
                            </select>
                            <span className={`ml-1.5 text-[10px] px-1.5 py-0.5 rounded font-medium ${TYPE_COLOR[col.type] ?? 'bg-gray-100 text-gray-600'}`}>
                              {col.type === parseResult.types[col.originalIndex] ? 'auto' : 'manual'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Data preview */}
              <div>
                <button onClick={() => setShowPreview(p => !p)}
                  className="flex items-center gap-1.5 text-sm font-semibold mb-2 hover:text-primary transition-colors">
                  {showPreview ? <EyeOff size={14} /> : <Eye size={14} />}
                  Preview Data ({Math.min(10, parseResult.totalRows)} baris pertama)
                  <ChevronDown size={14} className={`transition-transform ${showPreview ? 'rotate-180' : ''}`} />
                </button>
                {showPreview && (
                  <div className="border border-border rounded-xl overflow-auto max-h-48">
                    <table className="text-xs whitespace-nowrap">
                      <thead>
                        <tr className="bg-muted/50 border-b border-border">
                          {cols.filter(c => c.include).map((col, i) => (
                            <th key={i} className="px-3 py-2 text-left font-semibold text-muted-foreground sticky top-0 bg-muted/50">
                              {col.name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {parseResult.preview.map((row, ri) => (
                          <tr key={ri} className="hover:bg-muted/20">
                            {cols.filter(c => c.include).map((col, ci) => (
                              <td key={ci} className="px-3 py-1.5 font-mono text-foreground/80 max-w-[200px] truncate">
                                {row[col.originalName] || <span className="text-muted-foreground/50 italic">null</span>}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── IMPORTING step ── */}
          {step === 'importing' && (
            <div className="flex flex-col items-center justify-center py-16 gap-4">
              <Loader2 size={40} className="animate-spin text-primary" />
              <div className="text-center">
                <p className="font-semibold text-sm">Membuat tabel dan mengimport data…</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {parseResult?.totalRows.toLocaleString()} baris sedang diproses
                </p>
              </div>
            </div>
          )}

          {/* ── DONE step ── */}
          {step === 'done' && (
            <div className="flex flex-col items-center justify-center py-12 gap-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center">
                <CheckCircle size={32} className="text-emerald-600" />
              </div>
              <div className="text-center">
                <p className="text-lg font-bold text-foreground">Import Berhasil!</p>
                <p className="text-sm text-muted-foreground mt-1">
                  Tabel <code className="bg-muted px-1.5 py-0.5 rounded font-mono text-foreground">{tableName}</code> dibuat
                  dengan {parseResult?.totalRows.toLocaleString()} baris data.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {step !== 'importing' && step !== 'done' && (
          <div className="shrink-0 flex justify-end gap-2 px-6 py-4 border-t border-border">
            <button onClick={onClose}
              className="px-4 py-2 text-sm border border-border rounded-lg hover:bg-muted">
              Batal
            </button>
            {step === 'configure' && (
              <button onClick={handleImport}
                disabled={!tableName || includedCount === 0}
                className="px-5 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-60 flex items-center gap-2 shadow">
                <Upload size={14} />
                Buat Tabel &amp; Import {parseResult?.totalRows.toLocaleString()} Baris
              </button>
            )}
          </div>
        )}
        {step === 'done' && (
          <div className="shrink-0 flex justify-center gap-2 px-6 py-4 border-t border-border">
            <button onClick={onClose}
              className="px-6 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 shadow">
              Selesai
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
