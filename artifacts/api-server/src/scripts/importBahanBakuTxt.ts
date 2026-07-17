/**
 * Import BC_Pemasukkan_bahan_baku TXT → pemasukan_bahan_baku table.
 * Skips PIBs already present. Run with:
 *   pnpm --filter @workspace/api-server exec tsx src/scripts/importBahanBakuTxt.ts
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { pool } from "@workspace/db";

const FILE = resolve(process.cwd(), "../../attached_assets/BC_Pemasukkan_bahan_baku_1784270506484.txt");

const MONTH: Record<string, string> = {
  Jan:"01",Feb:"02",Mar:"03",Apr:"04",May:"05",Jun:"06",
  Jul:"07",Aug:"08",Sep:"09",Oct:"10",Nov:"11",Dec:"12",
};

/** "Sep 19, 2025, 12:00:00.0 AM" → "2025-09-19" */
function parseDate(s: string): string | null {
  const m = s.trim().match(/^([A-Za-z]{3})\s+(\d{1,2}),\s+(\d{4})/);
  if (!m) return null;
  const mon = MONTH[m[1]];
  if (!mon) return null;
  return `${m[3]}-${mon}-${m[2].padStart(2, "0")}`;
}

/** "31,950" → 31950 | "3,598.32" → 3598.32 */
function parseNum(s: string): number {
  const n = parseFloat(s.trim().replace(/,/g, ""));
  return isNaN(n) ? 0 : n;
}

async function main() {
  // ── load existing PIBs ──────────────────────────────────────────────────
  const { rows: existingRows } = await pool.query(
    "SELECT DISTINCT nomor_pib FROM pemasukan_bahan_baku"
  );
  const existingPibs = new Set(existingRows.map((r: any) => r.nomor_pib));
  console.log("Existing PIBs:", [...existingPibs].sort().join(", "));

  // ── parse file ──────────────────────────────────────────────────────────
  const lines = readFileSync(FILE, "utf-8")
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  console.log(`File rows (incl. header): ${lines.length}`);

  // Group rows by PIB
  const byPib = new Map<string, string[][]>();
  let skipped = 0;

  for (const line of lines.slice(1)) {
    const cols = line.split(";");
    if (cols.length < 21) continue;
    const pib = cols[2].trim();
    if (!pib || pib === "?") continue;
    if (existingPibs.has(pib)) { skipped++; continue; }
    if (!byPib.has(pib)) byPib.set(pib, []);
    byPib.get(pib)!.push(cols);
  }

  console.log(`Skipped (existing PIB rows): ${skipped}`);
  console.log(`New PIBs: ${[...byPib.keys()].sort().join(", ")}`);
  const totalNew = [...byPib.values()].reduce((s, r) => s + r.length, 0);
  console.log(`Total new rows to insert: ${totalNew}`);
  if (totalNew === 0) { await pool.end(); return; }

  // ── insert ──────────────────────────────────────────────────────────────
  const INSERT = `
    INSERT INTO pemasukan_bahan_baku (
      no, tgl_rekam, jenis_dokumen, nomor_pib, tanggal_pib, kode_hs,
      seri_barang, jenis_dokumen_brg, nomor_grpo, tanggal_grpo,
      kode_bb, deskripsi_kode_bb, nama_uraian_barang, nama_barang,
      satuan, jumlah, mata_uang_idr, nilai_barang_idr,
      mata_uang_usd, nilai_barang_usd, total_idr, total_usd,
      gudang, penerima_subkontrak, negara_asal_bb
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
  `;

  let totalInserted = 0;

  for (const [nomor_pib, pibRows] of [...byPib.entries()].sort()) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (let i = 0; i < pibRows.length; i++) {
        const cols = pibRows[i];
        const no_val     = cols[0].trim() ? parseInt(cols[0].trim(), 10) || (i + 1) : (i + 1);
        const jenis_brg  = cols[1].trim();
        const tgl_pib    = parseDate(cols[3]);
        const nomor_grpo = cols[4].trim().replace(/,/g, "");
        const tgl_grpo   = parseDate(cols[5]);
        const kode_bb    = cols[6].trim();
        const nama_brg   = cols[7].trim();
        const nama_uraian= cols[8].trim();
        const satuan     = cols[9].trim();
        const deskripsi  = cols[10].trim();
        const jumlah     = parseNum(cols[11]);
        const mu_idr     = cols[13].trim();
        const mu_usd     = cols[14].trim();
        const harga_idr  = parseNum(cols[15]);
        const harga_usd  = parseNum(cols[16]);
        const gudang     = cols[17].trim();
        const negara     = cols[18].trim();
        const kode_hs    = cols[19].trim() || null;
        const tgl_rekam  = parseDate(cols[20]);
        const total_idr  = Math.round(jumlah * harga_idr * 100) / 100;
        const total_usd  = Math.round(jumlah * harga_usd * 1_000_000) / 1_000_000;

        await client.query(INSERT, [
          no_val, tgl_rekam, "BC 2.0", nomor_pib, tgl_pib, kode_hs,
          i + 1, jenis_brg, nomor_grpo, tgl_grpo,
          kode_bb, deskripsi || null, nama_uraian || null, nama_brg || null,
          satuan, jumlah, mu_idr, harga_idr,
          mu_usd, harga_usd, total_idr, total_usd,
          gudang || null, null, negara || null,
        ]);
      }
      await client.query("COMMIT");
      console.log(`  PIB ${nomor_pib}: ${pibRows.length} rows ✓`);
      totalInserted += pibRows.length;
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(`  PIB ${nomor_pib}: ROLLBACK —`, err);
    } finally {
      client.release();
    }
  }

  console.log(`\nDone. ${totalInserted} rows inserted.`);
  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
