import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  Upload, X, Loader2, CheckCircle, FileSpreadsheet,
  FileText, AlertTriangle, ChevronDown, Eye, EyeOff, RefreshCcw,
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
  name:          string;
  originalName:  string;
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
  const [step, setStep]               = useState<Step>('upload');
  const [dragging, setDragging]       = useState(false);
  const [file, setFile]               = useState<File | null>(null);
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [tableName, setTableName]     = useState('');
  const [cols, setCols]               = useState<ColDef[]>([]);
  const [showPreview, setShowPreview] = useState(true);
  const [error, setError]             = useState('');
  const [nameError, setNameError]     = useState('');

  // Table existence check
  const [existCheck, setExistCheck]   = useState<{ exists: boolean; columns: string[] } | null>(null);
  const [checkLoading, setCheckLoading] = useState(false);
  const checkTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

  /* ── Check if table name already exists ───────────────────────────────── */
  const checkTableExists = useCallback(async (name: string) => {
    if (!name || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
      setExistCheck(null); return;
    }
    setCheckLoading(true);
    try {
      const r = await fetch(`${BASE}/api/db-admin/tables/${name}/exists`, { credentials: 'include' });
      const d = await r.json();
      setExistCheck(r.ok ? d : null);
    } catch {
      setExistCheck(null);
    } finally {
      setCheckLoading(false);
    }
  }, []);

  useEffect(() => {
    if (step !== 'configure') return;
    if (checkTimeout.current) clearTimeout(checkTimeout.current);
    checkTimeout.current = setTimeout(() => checkTableExists(tableName), 400);
    return () => { if (checkTimeout.current) clearTimeout(checkTimeout.current); };
  }, [tableName, step, checkTableExists]);

  /* In update mode, highlight which columns will actually be inserted */
  const matchedCols = existCheck?.exists
    ? new Set(existCheck.columns)
    : null;

  /* ── File pick / drop ─────────────────────────────────────────────────── */
  const acceptFile = useCallback(async (f: File) => {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['csv', 'xlsx', 'xls', 'ods', 'tsv', 'txt'].includes(ext)) {
      setError('Format tidak didukung. Gunakan CSV, TXT, atau Excel (xlsx/xls).'); return;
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

    const mode = existCheck?.exists ? 'update' : 'create';

    // In update mode, only include cols that exist in the target table
    const finalCols = mode === 'update'
      ? cols.map(c => ({ ...c, include: c.include && (matchedCols?.has(c.name) ?? false) }))
      : cols;

    if (mode === 'update' && !finalCols.some(c => c.include)) {
      toast.error('Tidak ada kolom yang cocok dengan tabel yang ada. Ubah nama kolom atau gunakan mode Buat Tabel.'); return;
    }

    setNameError(''); setStep('importing');
    try {
      const r = await fetch(`${BASE}/api/db-admin/create-from-data`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parseId: parseResult.parseId, tableName, columns: finalCols, mode }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? 'Gagal mengimport');
      setStep('done');
      onSuccess(d.tableName, d.inserted);
    } catch (err: any) {
      toast.error(err.message); setStep('configure');
    }
  };

  const allIncluded   = cols.every(c => c.include);
  const includedCount = cols.filter(c => c.include).length;
  const isUpdateMode  = existCheck?.exists === true;

  /* ════════════════════════════════════════════════════════════════════════ */
  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={e => e.target === e.currentTarget && step !== 'importing' && onClose()}>
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={20} className="text-primary" />
            <h2 className="font-bold text-base">
              {isUpdateMode ? 'Update Data Tabel' : 'Import File sebagai Tabel Baru'}
            </h2>
          </div>
          {step !== 'importing' && (
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
          )}
        </div>

        {/* Step indicator */}
        <div className="shrink-0 px-6 pt-3 pb-0 flex items-center gap-2 text-xs text-muted-foreground">
          {(['upload', 'configure', 'done'] as const).map((s, i) => {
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
                      <p className="text-xs text-muted-foreground mt-1">
                        CSV, TXT (semicolon/tab), Excel (.xlsx / .xls), ODS — maks 50 MB
                      </p>
                    </div>
                  </>
                )}
              </div>
              <input ref={inputRef} type="file"
                accept=".csv,.xlsx,.xls,.ods,.tsv,.txt"
                className="hidden" onChange={onFileChange} />
              {error && (
                <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 px-3 py-2 rounded-lg">
                  <AlertTriangle size={15} /> {error}
                </div>
              )}
            </div>
          )}

          {/* ── CONFIGURE step ── */}
          {(step === 'configure' || step === 'importing') && parseResult && (
            <div className="p-6 flex flex-col gap-5">

              {/* Table name + mode badge */}
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-foreground">Nama Tabel</label>
                <div className="flex items-center gap-2">
                  <input
                    value={tableName}
                    onChange={e => { setTableName(e.target.value); setNameError(''); }}
                    placeholder="nama_tabel"
                    className={`flex-1 border rounded-lg px-3 py-2 text-sm font-mono bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 ${nameError ? 'border-destructive' : 'border-border'}`}
                  />
                  {checkLoading && <RefreshCcw size={14} className="animate-spin text-muted-foreground" />}
                  {!checkLoading && existCheck?.exists && (
                    <span className="text-xs font-semibold px-2 py-1 rounded-full bg-amber-100 text-amber-700 border border-amber-200 whitespace-nowrap">
                      ⚠ Tabel sudah ada → Update
                    </span>
                  )}
                  {!checkLoading && existCheck?.exists === false && (
                    <span className="text-xs font-semibold px-2 py-1 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                      ✓ Buat Tabel Baru
                    </span>
                  )}
                </div>
                {nameError && <p className="text-xs text-destructive">{nameError}</p>}

                {/* Update mode info banner */}
                {isUpdateMode && (
                  <div className="mt-1 flex items-start gap-2 text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2.5">
                    <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                    <span>
                      <strong>Mode Update:</strong> semua data lama di tabel <code className="font-mono">{tableName}</code> akan dihapus
                      dan diganti dengan {parseResult.totalRows.toLocaleString()} baris baru.
                      Hanya kolom yang namanya cocok yang akan diimport.
                    </span>
                  </div>
                )}
              </div>

              {/* File info */}
              <div className="flex items-center gap-3 text-sm text-muted-foreground bg-muted/40 rounded-lg px-4 py-2.5">
                <FileText size={16} className="text-primary shrink-0" />
                <span className="truncate font-medium text-foreground">{file?.name}</span>
                <span className="ml-auto shrink-0 font-semibold text-foreground">
                  {parseResult.totalRows.toLocaleString()} baris
                </span>
              </div>

              {/* Column list */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-medium text-foreground">
                    Kolom ({includedCount} dipilih)
                  </label>
                  <button onClick={() => setCols(c => c.map(x => ({ ...x, include: !allIncluded })))}
                    className="text-xs text-primary hover:underline">
                    {allIncluded ? 'Hapus semua' : 'Pilih semua'}
                  </button>
                </div>
                <div className="border border-border rounded-xl overflow-hidden divide-y divide-border">
                  {cols.map((col, idx) => {
                    const willImport  = !isUpdateMode || (matchedCols?.has(col.name) ?? false);
                    const notMatching = isUpdateMode && col.include && !willImport;
                    return (
                      <div key={idx}
                        className={`flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${
                          col.include ? 'bg-background' : 'bg-muted/30 opacity-60'
                        } ${notMatching ? 'bg-amber-50/50' : ''}`}
                      >
                        <input type="checkbox" checked={col.include}
                          onChange={e => setCols(c => c.map((x, i) => i === idx ? { ...x, include: e.target.checked } : x))}
                          className="rounded" />
                        <div className="flex-1 min-w-0">
                          <input
                            value={col.name}
                            onChange={e => setCols(c => c.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))}
                            className="font-mono text-xs bg-transparent border-b border-dashed border-border focus:outline-none focus:border-primary w-full"
                          />
                          <span className="text-xs text-muted-foreground truncate block">{col.originalName}</span>
                        </div>
                        <select
                          value={col.type}
                          onChange={e => setCols(c => c.map((x, i) => i === idx ? { ...x, type: e.target.value } : x))}
                          className={`text-xs px-1.5 py-0.5 rounded font-medium border-0 ${TYPE_COLOR[col.type] ?? 'bg-muted text-muted-foreground'}`}
                        >
                          {PG_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                        {isUpdateMode && col.include && (
                          <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                            willImport
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}>
                            {willImport ? '✓ cocok' : '⚠ tidak ada'}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Preview toggle */}
              <button onClick={() => setShowPreview(p => !p)}
                className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors self-start">
                {showPreview ? <EyeOff size={14} /> : <Eye size={14} />}
                {showPreview ? 'Sembunyikan' : 'Tampilkan'} preview (10 baris pertama)
              </button>

              {showPreview && parseResult.preview.length > 0 && (
                <div className="border border-border rounded-xl overflow-auto max-h-52 text-xs">
                  <table className="min-w-max w-full">
                    <thead className="bg-muted/60 sticky top-0">
                      <tr>
                        {parseResult.headers.map((h, i) => (
                          <th key={i} className="px-3 py-2 text-left font-semibold text-muted-foreground border-r border-border last:border-0 whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {parseResult.preview.map((row, ri) => (
                        <tr key={ri} className="hover:bg-muted/20">
                          {parseResult.headers.map((h, ci) => (
                            <td key={ci} className="px-3 py-1.5 border-r border-border last:border-0 max-w-[200px] truncate">{row[h] ?? ''}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ── IMPORTING step ── */}
          {step === 'importing' && (
            <div className="flex flex-col items-center justify-center py-16 gap-4">
              <Loader2 size={40} className="animate-spin text-primary" />
              <p className="text-sm font-semibold">
                {isUpdateMode ? 'Mengupdate' : 'Mengimport'} {parseResult?.totalRows.toLocaleString()} baris…
              </p>
              <p className="text-xs text-muted-foreground">Proses mungkin butuh beberapa saat</p>
            </div>
          )}

          {/* ── DONE step ── */}
          {step === 'done' && (
            <div className="flex flex-col items-center justify-center py-12 gap-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center">
                <CheckCircle size={32} className="text-emerald-600" />
              </div>
              <div className="text-center">
                <p className="text-lg font-bold text-foreground">
                  {isUpdateMode ? 'Update Berhasil!' : 'Import Berhasil!'}
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  Tabel <code className="bg-muted px-1.5 py-0.5 rounded font-mono text-foreground">{tableName}</code>
                  {' '}{isUpdateMode ? 'diperbarui' : 'dibuat'} dengan {parseResult?.totalRows.toLocaleString()} baris data.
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
                disabled={!tableName || includedCount === 0 || checkLoading}
                className={`px-5 py-2 text-sm font-semibold rounded-lg disabled:opacity-60 flex items-center gap-2 shadow text-primary-foreground ${
                  isUpdateMode
                    ? 'bg-amber-500 hover:bg-amber-600'
                    : 'bg-primary hover:bg-primary/90'
                }`}>
                {isUpdateMode ? (
                  <><RefreshCcw size={14} /> Truncate &amp; Reimport {parseResult?.totalRows.toLocaleString()} Baris</>
                ) : (
                  <><Upload size={14} /> Buat Tabel &amp; Import {parseResult?.totalRows.toLocaleString()} Baris</>
                )}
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
