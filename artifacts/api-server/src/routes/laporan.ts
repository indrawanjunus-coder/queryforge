import { Router } from "express";
import { pool } from "@workspace/db";
import { requireAuth } from "../middleware/requireAuth";
import ExcelJS from "exceljs";
import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const router = Router();
const __dirname2 = dirname(fileURLToPath(import.meta.url));

/* ── helpers ──────────────────────────────────────────────────────────────── */
function fmtNum(v: number | null | undefined, dec = 2): string {
  if (v == null || isNaN(v)) return "";
  return v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtDate(v: Date | string | null): string {
  if (!v) return "";
  const d = typeof v === "string" ? new Date(v) : v;
  const m = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${String(d.getUTCDate()).padStart(2,"0")}-${m[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}

/* ── fetch helper (shared between JSON and Excel routes) ─────────────────── */
async function fetchData(date_from?: string, date_to?: string, nomor_pib?: string) {
  const conditions: string[] = [];
  const params: any[] = [];
  let p = 1;
  if (date_from) { conditions.push(`tanggal_grpo >= $${p++}`); params.push(date_from); }
  if (date_to)   { conditions.push(`tanggal_grpo <= $${p++}`); params.push(date_to); }
  if (nomor_pib === "__null__") { conditions.push(`nomor_pib IS NULL`); }
  else if (nomor_pib)           { conditions.push('nomor_pib = $' + p++); params.push(nomor_pib); }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const { rows } = await pool.query(
    `SELECT * FROM pemasukan_bahan_baku ${where} ORDER BY no`, params
  );
  const totals = await pool.query(
    `SELECT SUM(jumlah) AS total_jumlah, SUM(total_idr) AS grand_total_idr, SUM(total_usd) AS grand_total_usd
     FROM pemasukan_bahan_baku ${where}`, params
  );
  return { rows, totals: totals.rows[0] };
}

/* ── GET /laporan/pemasukan-bahan-baku/pib-list ─ distinct PIB numbers ──── */
router.get("/pemasukan-bahan-baku/pib-list", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT DISTINCT nomor_pib, tanggal_pib
       FROM pemasukan_bahan_baku
       ORDER BY tanggal_pib, nomor_pib`
    );
    res.json(rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/* ── GET /laporan/pemasukan-bahan-baku ─ JSON ─────────────────────────────── */
router.get("/pemasukan-bahan-baku", requireAuth, async (req, res) => {
  try {
    const { date_from, date_to, nomor_pib } = req.query as Record<string, string>;
    const result = await fetchData(date_from, date_to, nomor_pib);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/* ── GET /laporan/pemasukan-bahan-baku/excel ─ XLSX with logo ─────────────── */
router.get("/pemasukan-bahan-baku/excel", requireAuth, async (req, res) => {
  try {
    const { date_from, date_to, nomor_pib } = req.query as Record<string, string>;
    const { rows, totals } = await fetchData(date_from, date_to, nomor_pib);

    const wb = new ExcelJS.Workbook();
    wb.creator = "PT. Arena Agro Andalan";
    const ws = wb.addWorksheet("Laporan Pemasukan BB", { pageSetup: { orientation: "landscape", paperSize: 9 } });

    /* ── Logo ── */
    const logoPath = join(__dirname2, "../assets/arena-logo.png");
    if (existsSync(logoPath)) {
      const logoId = wb.addImage({ buffer: readFileSync(logoPath), extension: "png" });
      ws.addImage(logoId, { tl: { col: 0, row: 0 }, ext: { width: 110, height: 70 } });
    }

    /* ── Company header ─────────────────────────────────────────── */
    // Row 1: padding for logo height
    ws.getRow(1).height = 40;
    ws.getRow(2).height = 25;
    ws.getRow(3).height = 15;
    ws.getRow(4).height = 15;

    // Company name (column B so it doesn't overlap logo in col A)
    ws.mergeCells("B1:H1");
    const companyCell = ws.getCell("B1");
    companyCell.value = "PT. Arena Agro Andalan";
    companyCell.font  = { bold: true, size: 14 };
    companyCell.alignment = { vertical: "middle", horizontal: "center" };

    ws.mergeCells("B2:H2");
    const titleCell = ws.getCell("B2");
    titleCell.value = "Laporan Pemasukan Bahan Baku";
    titleCell.font  = { bold: true, size: 12 };
    titleCell.alignment = { vertical: "middle", horizontal: "center" };

    if (rows.length > 0) {
      ws.mergeCells("B3:H3");
      const pibCell = ws.getCell("B3");
      pibCell.value = `Nomor PIB: ${rows[0].nomor_pib}`;
      pibCell.font  = { size: 10 };
      pibCell.alignment = { horizontal: "center" };
    }

    /* ── Column headers ─────────────────────────────────────────── */
    const HEADER_ROW = 5;
    const headers = [
      "No.", "Tgl Rekam", "Jenis Dokumen", "Nomor PIB", "Tgl PIB",
      "Kode HS", "Seri", "Jenis Brg", "Nomor GRPO", "Tgl GRPO",
      "Kode BB", "Deskripsi Kode BB", "Nama Uraian Barang", "Nama Barang",
      "Satuan", "Jumlah", "Mata Uang IDR", "Nilai IDR", "Mata Uang USD",
      "Nilai USD", "Total IDR", "Total USD", "Gudang", "Penerima Subkontrak",
      "Negara Asal BB",
    ];

    const headerRow = ws.getRow(HEADER_ROW);
    headerRow.values = ["", ...headers];  // col A is logo space
    headerRow.font   = { bold: true };
    headerRow.fill   = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDDDDDD" } };
    headerRow.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    headerRow.height = 36;

    // Border header cells
    for (let c = 2; c <= headers.length + 1; c++) {
      const cell = headerRow.getCell(c);
      cell.border = {
        top: { style: "thin" }, bottom: { style: "thin" },
        left: { style: "thin" }, right: { style: "thin" },
      };
    }

    /* ── Data rows ──────────────────────────────────────────────── */
    let lastTgl: string | null = null;
    rows.forEach((row: any, idx: number) => {
      const tglRekam = row.tgl_rekam ? fmtDate(row.tgl_rekam) : "";
      if (row.tgl_rekam) lastTgl = row.tgl_rekam;

      const values = [
        row.no, tglRekam, row.jenis_dokumen, row.nomor_pib,
        fmtDate(row.tanggal_pib), row.kode_hs ?? "",
        row.seri_barang, row.jenis_dokumen_brg, row.nomor_grpo,
        fmtDate(row.tanggal_grpo), row.kode_bb, row.deskripsi_kode_bb,
        row.nama_uraian_barang, row.nama_barang, row.satuan,
        parseFloat(row.jumlah), row.mata_uang_idr,
        parseFloat(row.nilai_barang_idr), row.mata_uang_usd,
        parseFloat(row.nilai_barang_usd), parseFloat(row.total_idr),
        parseFloat(row.total_usd), row.gudang,
        row.penerima_subkontrak ?? "", row.negara_asal_bb,
      ];

      const dataRow = ws.getRow(HEADER_ROW + 1 + idx);
      dataRow.values = ["", ...values];
      dataRow.height = 14;
      if (idx % 2 === 1) {
        dataRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8F8F8" } };
      }
      for (let c = 2; c <= headers.length + 1; c++) {
        dataRow.getCell(c).border = {
          top: { style: "thin" }, bottom: { style: "thin" },
          left: { style: "thin" }, right: { style: "thin" },
        };
      }
      // Right-align numeric cells: jumlah(17), nilaiIDR(19), nilaiUSD(21), totalIDR(22), totalUSD(23)
      for (const ci of [17, 19, 21, 22, 23]) {
        dataRow.getCell(ci).alignment = { horizontal: "right" };
        dataRow.getCell(ci).numFmt = "#,##0.00";
      }
      dataRow.getCell(17).numFmt = "#,##0.0000"; // jumlah 4 dec
    });

    /* ── Grand Total row ─────────────────────────────────────────── */
    if (rows.length > 0 && totals) {
      const totalRowNum = HEADER_ROW + 1 + rows.length;
      const totalRow    = ws.getRow(totalRowNum);
      totalRow.getCell(2).value = "Grand Total";
      totalRow.getCell(17).value = parseFloat(totals.total_jumlah);
      totalRow.getCell(22).value = parseFloat(totals.grand_total_idr);
      totalRow.getCell(23).value = parseFloat(totals.grand_total_usd);
      totalRow.font = { bold: true };
      totalRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDDDDDD" } };
      totalRow.height = 16;
      for (const ci of [17, 22, 23]) {
        totalRow.getCell(ci).numFmt = "#,##0.00";
        totalRow.getCell(ci).alignment = { horizontal: "right" };
      }
      totalRow.getCell(17).numFmt = "#,##0.0000";
      for (let c = 2; c <= headers.length + 1; c++) {
        totalRow.getCell(c).border = {
          top: { style: "thin" }, bottom: { style: "thin" },
          left: { style: "thin" }, right: { style: "thin" },
        };
      }
    }

    /* ── Column widths ───────────────────────────────────────────── */
    const colWidths = [12, 7, 9, 8, 7, 5, 5, 7, 10, 8, 8, 25, 18, 10, 6, 8, 5, 12, 5, 8, 14, 10, 8, 14, 10];
    colWidths.forEach((w, i) => { ws.getColumn(i + 2).width = w; });

    /* ── Send ─────────────────────────────────────────────────────── */
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="Laporan_Pemasukan_BB.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (err: any) {
    console.error("[laporan/excel]", err);
    res.status(500).json({ error: err.message });
  }
});

export default router;
