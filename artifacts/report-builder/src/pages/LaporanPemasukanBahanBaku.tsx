import React, { useState, useCallback } from 'react';
import { Link } from 'wouter';
import { ArrowLeft, Printer, RefreshCcw, AlertTriangle, FileDown, Search, ChevronDown } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

/* ─── types ─────────────────────────────────────── */
interface PibOption { nomor_pib: string; tanggal_pib: string; }
interface PemasukanRow {
  id: number; no: number; tgl_rekam: string | null;
  jenis_dokumen: string; nomor_pib: string; tanggal_pib: string;
  kode_hs: string | null; seri_barang: number; jenis_dokumen_brg: string;
  nomor_grpo: string; tanggal_grpo: string; kode_bb: string;
  deskripsi_kode_bb: string; nama_uraian_barang: string; nama_barang: string;
  satuan: string; jumlah: string; mata_uang_idr: string; nilai_barang_idr: string;
  mata_uang_usd: string; nilai_barang_usd: string; total_idr: string;
  total_usd: string; gudang: string; penerima_subkontrak: string | null;
  negara_asal_bb: string;
}
interface Totals { total_jumlah: string; grand_total_idr: string; grand_total_usd: string; }
interface ApiResponse { rows: PemasukanRow[]; totals: Totals; }

/* ─── helpers ────────────────────────────────────── */
const fmt = (v: string | number | null | undefined, dec = 2) => {
  if (v == null || v === '') return '';
  const n = typeof v === 'string' ? parseFloat(v) : v;
  if (isNaN(n)) return String(v);
  return n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
};
const fmtDate = (v: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${String(d.getUTCDate()).padStart(2,'0')}-${m[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
};

/* ─── component ──────────────────────────────────── */
export default function LaporanPemasukanBahanBaku() {
  const [selectedPib, setSelectedPib] = useState('');
  const [confirmedPib, setConfirmedPib] = useState('');
  const [xlsLoading, setXlsLoading] = useState(false);

  /* ── fetch distinct PIB list ── */
  const { data: pibList = [], isLoading: pibLoading } = useQuery<PibOption[]>({
    queryKey: ['laporan-pemasukan-bb-pibs'],
    queryFn: async () => {
      const res = await fetch('/api/laporan/pemasukan-bahan-baku/pib-list', { credentials: 'include' });
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
  });

  /* ── fetch report data (only when PIB confirmed) ── */
  const { data, isLoading, isError, refetch } = useQuery<ApiResponse>({
    queryKey: ['laporan-pemasukan-bb', confirmedPib],
    enabled: !!confirmedPib,
    queryFn: async () => {
      const res = await fetch(
        `/api/laporan/pemasukan-bahan-baku?nomor_pib=${encodeURIComponent(confirmedPib)}`,
        { credentials: 'include' }
      );
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    },
  });

  const handleSearch = () => {
    if (selectedPib) setConfirmedPib(selectedPib);
  };

  const handlePrint = useCallback(() => window.print(), []);

  const handleExcel = useCallback(async () => {
    if (!confirmedPib) return;
    setXlsLoading(true);
    try {
      const res = await fetch(
        `/api/laporan/pemasukan-bahan-baku/excel?nomor_pib=${encodeURIComponent(confirmedPib)}`,
        { credentials: 'include' }
      );
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = `Laporan_Pemasukan_BB_${confirmedPib.replace(/\//g, '-')}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      alert('Gagal export Excel');
    } finally {
      setXlsLoading(false);
    }
  }, [confirmedPib]);

  const rows   = data?.rows   ?? [];
  const totals = data?.totals;
  let lastTglRekam: string | null = null;

  return (
    <div className="flex h-screen bg-background overflow-hidden font-sans">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #print-area, #print-area * { visibility: visible !important; }
          #print-area {
            position: static !important;
            width: 100% !important;
            overflow: visible !important;
          }
          @page { size: A4 landscape; margin: 8mm; }
          #print-area thead { display: table-header-group !important; }
          #print-area tfoot { display: table-footer-group !important; }
          #print-area tbody tr { page-break-inside: avoid; }
        }
      `}</style>

      <div className="flex-1 flex flex-col min-w-0">
        {/* ── toolbar (screen only) ── */}
        <header className="h-14 border-b border-border bg-card px-6 flex items-center gap-3 shrink-0 shadow-sm print:hidden">
          <Link href="/reports" className="text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft size={18} />
          </Link>
          <h1 className="text-base font-bold text-foreground">
            Laporan Pemasukan Bahan Baku
          </h1>

          <div className="flex-1" />

          {/* PIB selector */}
          <label className="text-sm font-medium text-muted-foreground whitespace-nowrap">Nomor PIB</label>
          <div className="relative">
            <select
              value={selectedPib}
              onChange={e => setSelectedPib(e.target.value)}
              disabled={pibLoading}
              className="appearance-none border border-border rounded-lg pl-3 pr-8 py-1.5 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 min-w-[200px] disabled:opacity-50"
            >
              <option value="">— Pilih Nomor PIB —</option>
              {pibList.map((p, i) => {
                const val   = p.nomor_pib ?? '__null__';
                const label = p.nomor_pib
                  ? `${p.nomor_pib}${p.tanggal_pib ? `  (${fmtDate(p.tanggal_pib)})` : ''}`
                  : '(tanpa nomor PIB)';
                return <option key={val + i} value={val}>{label}</option>;
              })}
            </select>
            <ChevronDown size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          </div>

          <button
            onClick={handleSearch}
            disabled={!selectedPib}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-40"
          >
            <Search size={14} /> Cari
          </button>

          {/* action buttons — only when data is loaded */}
          {rows.length > 0 && (
            <>
              <button
                onClick={handleExcel}
                disabled={xlsLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-sm hover:bg-accent transition-colors disabled:opacity-50"
              >
                {xlsLoading
                  ? <RefreshCcw size={14} className="animate-spin" />
                  : <FileDown size={14} />}
                Excel
              </button>
              <button
                onClick={handlePrint}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-sm hover:bg-accent transition-colors"
              >
                <Printer size={14} /> Cetak / PDF
              </button>
            </>
          )}
        </header>

        {/* ── content ── */}
        <main className="flex-1 overflow-auto p-4">

          {/* empty state – no PIB selected yet */}
          {!confirmedPib && (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground">
              <Search size={48} className="opacity-20" />
              <p className="text-lg font-medium">Pilih Nomor PIB untuk menampilkan laporan</p>
              <p className="text-sm">Gunakan dropdown di atas lalu klik <span className="font-semibold text-foreground">Cari</span></p>
            </div>
          )}

          {confirmedPib && isLoading && (
            <div className="flex items-center justify-center h-full">
              <RefreshCcw className="animate-spin text-primary w-8 h-8" />
            </div>
          )}

          {confirmedPib && isError && (
            <div className="flex flex-col items-center justify-center h-full gap-2 text-destructive">
              <AlertTriangle size={32} />
              <p className="font-medium">Gagal memuat data</p>
              <button onClick={() => refetch()} className="text-sm underline">Coba lagi</button>
            </div>
          )}

          {confirmedPib && !isLoading && !isError && (
            <div id="print-area"
              style={{ fontFamily: 'Arial, sans-serif', fontSize: '7.5px', color: '#000', background: '#fff' }}
            >
              {/* ── LETTERHEAD ── */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
                {/* left – logo + address */}
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <img
                    src={`${BASE}/arena-logo.png`}
                    alt="Arena Logo"
                    style={{ height: 52, width: 'auto', objectFit: 'contain', flexShrink: 0 }}
                    onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
                  />
                  <div style={{ lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 'bold' }}>PT. Arena Agro Andalan</div>
                    <div style={{ fontWeight: 'bold' }}>HEAD OFFICE</div>
                    <div>RP. SOEROSO NO. 32</div>
                    <div>RT. 010 RW. 005</div>
                    <div>CIKINI - MENTENG</div>
                    <div>Indonesia 10330</div>
                  </div>
                </div>
                {/* center */}
                <div style={{ textAlign: 'center', flex: 1, lineHeight: 1.6 }}>
                  <div style={{ fontWeight: 'bold', fontSize: '10px' }}>Laporan Pemasukan Bahan Baku</div>
                  <div>Nomor PIB &nbsp;&nbsp;: {confirmedPib}</div>
                  {rows.length > 0 && (
                    <div>Tanggal PIB : {fmtDate(rows[0].tanggal_pib)}</div>
                  )}
                </div>
                {/* right */}
                <div style={{ textAlign: 'right', lineHeight: 1.4 }}>
                  <div style={{ fontWeight: 'bold' }}>PABRIK / WAREHOUSE</div>
                  <div>PONDOK RT 003 RW 008</div>
                  <div>PONDOK, NGADIROJO,</div>
                  <div>WONOGIRI, JAWA TENGAH</div>
                </div>
              </div>

              {/* ── TABLE ── */}
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '6.5px', tableLayout: 'auto' }}>
                <colgroup>
                  <col style={{ width: '1.5%' }} /><col style={{ width: '4.5%' }} />
                  <col style={{ width: '4.5%' }} /><col style={{ width: '4%' }} />
                  <col style={{ width: '4.5%' }} /><col style={{ width: '2%' }} />
                  <col style={{ width: '2%' }} /><col style={{ width: '3%' }} />
                  <col style={{ width: '5%' }} /><col style={{ width: '4.5%' }} />
                  <col style={{ width: '5%' }} /><col style={{ width: '10%' }} />
                  <col style={{ width: '5%' }} /><col style={{ width: '4%' }} />
                  <col style={{ width: '2.5%' }} /><col style={{ width: '3.5%' }} />
                  <col style={{ width: '2%' }} /><col style={{ width: '5%' }} />
                  <col style={{ width: '2%' }} /><col style={{ width: '3.5%' }} />
                  <col style={{ width: '6.5%' }} /><col style={{ width: '4.5%' }} />
                  <col style={{ width: '3.5%' }} /><col style={{ width: '4%' }} />
                  <col style={{ width: '4%' }} />
                </colgroup>
                <thead>
                  <tr style={{ background: '#ddd' }}>
                    <th rowSpan={3} style={thS}>No.</th>
                    <th rowSpan={3} style={thS}>Tgl<br/>Rekam</th>
                    <th rowSpan={3} style={thS}>
                      <div>Jenis Dokumen</div>
                      <div style={{ fontWeight: 'normal', fontSize: '0.85em', marginTop: 2 }}>BC 2.0/BC 2.4/<br/>BC 2.5/BC 2.8</div>
                    </th>
                    <th colSpan={4} style={thS}>Dokumen Pabean</th>
                    <th colSpan={3} style={thS}>Bukti Penerimaan Barang</th>
                    <th rowSpan={3} style={thS}>Kode<br/>BB</th>
                    <th rowSpan={3} style={thS}>Deskripsi Kode BB</th>
                    <th rowSpan={3} style={thS}>Nama Uraian<br/>Barang</th>
                    <th rowSpan={3} style={thS}>Nama<br/>Barang</th>
                    <th rowSpan={3} style={thS}>Satuan</th>
                    <th rowSpan={3} style={thS}>Jumlah</th>
                    <th colSpan={2} style={thS}>Mata Uang /<br/>Nilai Barang</th>
                    <th colSpan={2} style={thS}>Mata Uang /<br/>Nilai Barang</th>
                    <th rowSpan={3} style={thS}>Total IDR</th>
                    <th rowSpan={3} style={thS}>Total USD</th>
                    <th rowSpan={3} style={thS}>Gudang</th>
                    <th rowSpan={3} style={thS}>Penerima<br/>Subkontrak</th>
                    <th rowSpan={3} style={thS}>Negara<br/>Asal BB</th>
                  </tr>
                  <tr style={{ background: '#ddd' }}>
                    <th rowSpan={2} style={thS}>Nomor</th>
                    <th rowSpan={2} style={thS}>Tanggal</th>
                    <th rowSpan={2} style={thS}>Kode<br/>HS</th>
                    <th rowSpan={2} style={thS}>Nomor/<br/>Seri<br/>Barang</th>
                    <th rowSpan={2} style={thS}>Jenis<br/>Dokumen</th>
                    <th rowSpan={2} style={thS}>Nomor</th>
                    <th rowSpan={2} style={thS}>Tanggal</th>
                    <th style={thS}>Mata<br/>Uang</th>
                    <th style={thS}>Nilai<br/>Barang</th>
                    <th style={thS}>Mata<br/>Uang</th>
                    <th style={thS}>Nilai<br/>Barang</th>
                  </tr>
                  <tr style={{ background: '#ddd' }}>
                    <th style={thS}>IDR</th>
                    <th style={thS}></th>
                    <th style={thS}>USD</th>
                    <th style={thS}></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, idx) => {
                    const showTgl = row.tgl_rekam != null;
                    if (row.tgl_rekam) lastTglRekam = row.tgl_rekam;
                    return (
                      <tr key={row.id} style={{ background: idx % 2 === 0 ? '#fff' : '#f8f8f8' }}>
                        <td style={{ ...tdS, textAlign: 'center' }}>{idx + 1}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{showTgl ? fmtDate(row.tgl_rekam) : ''}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{row.jenis_dokumen}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{row.nomor_pib}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{fmtDate(row.tanggal_pib)}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{row.kode_hs ?? ''}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}></td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{row.jenis_dokumen_brg}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{row.nomor_grpo}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{fmtDate(row.tanggal_grpo)}</td>
                        <td style={tdS}>{row.kode_bb}</td>
                        <td style={tdS}>{row.deskripsi_kode_bb}</td>
                        <td style={tdS}>{row.nama_uraian_barang}</td>
                        <td style={tdS}>{row.nama_barang}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{row.satuan}</td>
                        <td style={{ ...tdS, textAlign: 'right' }}>{fmt(row.jumlah, 4)}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{row.mata_uang_idr}</td>
                        <td style={{ ...tdS, textAlign: 'right' }}>{fmt(row.nilai_barang_idr)}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{row.mata_uang_usd}</td>
                        <td style={{ ...tdS, textAlign: 'right' }}>{fmt(row.nilai_barang_usd)}</td>
                        <td style={{ ...tdS, textAlign: 'right' }}>{fmt(row.total_idr)}</td>
                        <td style={{ ...tdS, textAlign: 'right' }}>{fmt(row.total_usd)}</td>
                        <td style={{ ...tdS, textAlign: 'center' }}>{row.gudang}</td>
                        <td style={tdS}>{row.penerima_subkontrak ?? ''}</td>
                        <td style={tdS}>{row.negara_asal_bb}</td>
                      </tr>
                    );
                  })}
                  {totals && (
                    <tr style={{ background: '#ddd', fontWeight: 'bold' }}>
                      <td colSpan={9} style={{ ...tdS, textAlign: 'center', fontWeight: 'bold' }}>Grand Total</td>
                      <td colSpan={6} style={tdS}></td>
                      <td style={{ ...tdS, textAlign: 'right', fontWeight: 'bold' }}>{fmt(totals.total_jumlah, 4)}</td>
                      <td colSpan={4} style={tdS}></td>
                      <td style={{ ...tdS, textAlign: 'right', fontWeight: 'bold' }}>{fmt(totals.grand_total_idr)}</td>
                      <td style={{ ...tdS, textAlign: 'right', fontWeight: 'bold' }}>{fmt(totals.grand_total_usd)}</td>
                      <td colSpan={3} style={tdS}></td>
                    </tr>
                  )}
                </tbody>
              </table>

              {rows.length === 0 && (
                <p style={{ textAlign: 'center', padding: '20px', color: '#666' }}>
                  Tidak ada data untuk PIB {confirmedPib}.
                </p>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

/* ── shared cell styles ──────────────────────────── */
const border = '1px solid #999';
const thS: React.CSSProperties = {
  border, padding: '2px 2px', textAlign: 'center',
  verticalAlign: 'middle', fontWeight: 'bold', lineHeight: 1.3, whiteSpace: 'pre-line',
};
const tdS: React.CSSProperties = {
  border, padding: '1px 2px', verticalAlign: 'middle', lineHeight: 1.3,
};
