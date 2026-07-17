"""
Import BC_Pemasukkan_bahan_baku TXT file into pemasukan_bahan_baku table.
Skips PIBs that already exist in the table.
"""
import os, re, sys
from datetime import datetime

# ── DB connection ────────────────────────────────────────────────────────────
try:
    import psycopg2
except ImportError:
    os.system("pip install psycopg2-binary -q")
    import psycopg2

DATABASE_URL = os.environ.get("DATABASE_URL", "")
if not DATABASE_URL:
    print("ERROR: DATABASE_URL not set"); sys.exit(1)

conn = psycopg2.connect(DATABASE_URL)
cur  = conn.cursor()

# ── helpers ──────────────────────────────────────────────────────────────────
MONTH_MAP = {
    "Jan":1,"Feb":2,"Mar":3,"Apr":4,"May":5,"Jun":6,
    "Jul":7,"Aug":8,"Sep":9,"Oct":10,"Nov":11,"Dec":12,
}

def parse_date(s: str):
    """Parse 'Sep 19, 2025, 12:00:00.0 AM' → date string 'YYYY-MM-DD'"""
    s = s.strip()
    if not s or s == "?": return None
    m = re.match(r"([A-Za-z]+)\s+(\d+),\s+(\d{4})", s)
    if not m: return None
    mon, day, yr = m.group(1), int(m.group(2)), int(m.group(3))
    mon_n = MONTH_MAP.get(mon[:3].capitalize())
    if not mon_n: return None
    return f"{yr:04d}-{mon_n:02d}-{day:02d}"

def parse_num(s: str):
    """'31,950' → 31950.0 ; '3,598.32' → 3598.32"""
    s = s.strip().replace(",", "")
    try:    return float(s)
    except: return 0.0

# ── load existing PIBs ───────────────────────────────────────────────────────
cur.execute("SELECT DISTINCT nomor_pib FROM pemasukan_bahan_baku")
existing_pibs = {r[0] for r in cur.fetchall()}
print(f"Existing PIBs in table: {sorted(existing_pibs)}")

# ── read file ────────────────────────────────────────────────────────────────
FILE = "attached_assets/BC_Pemasukkan_bahan_baku_1784270506484.txt"
with open(FILE, encoding="utf-8") as f:
    lines = [l.rstrip("\n\r") for l in f if l.strip()]

header = lines[0].split(";")
print(f"File columns ({len(header)}): {[h.strip() for h in header]}")
print(f"Total data rows in file: {len(lines)-1}")

# ── parse rows, group by PIB for seri_barang ─────────────────────────────────
by_pib: dict[str, list] = {}
skipped_pibs = set()

for raw_line in lines[1:]:
    cols = raw_line.split(";")
    if len(cols) < 21:
        continue

    nomor_pib = cols[2].strip()
    if not nomor_pib or nomor_pib == "?":
        continue
    if nomor_pib in existing_pibs:
        skipped_pibs.add(nomor_pib)
        continue

    by_pib.setdefault(nomor_pib, []).append(cols)

print(f"PIBs already in table (skipped): {sorted(skipped_pibs)}")
print(f"New PIBs to import: {sorted(by_pib.keys())}")
total_new = sum(len(v) for v in by_pib.values())
print(f"Total new rows: {total_new}")

if total_new == 0:
    print("Nothing to import."); conn.close(); sys.exit(0)

# ── insert ───────────────────────────────────────────────────────────────────
INSERT_SQL = """
INSERT INTO pemasukan_bahan_baku (
    no, tgl_rekam, jenis_dokumen, nomor_pib, tanggal_pib, kode_hs,
    seri_barang, jenis_dokumen_brg, nomor_grpo, tanggal_grpo,
    kode_bb, deskripsi_kode_bb, nama_uraian_barang, nama_barang,
    satuan, jumlah, mata_uang_idr, nilai_barang_idr,
    mata_uang_usd, nilai_barang_usd, total_idr, total_usd,
    gudang, penerima_subkontrak, negara_asal_bb
) VALUES (
    %s,%s,%s,%s,%s,%s,
    %s,%s,%s,%s,
    %s,%s,%s,%s,
    %s,%s,%s,%s,
    %s,%s,%s,%s,
    %s,%s,%s
)
"""

total_inserted = 0
for nomor_pib, pib_rows in sorted(by_pib.items()):
    batch = []
    for seri, cols in enumerate(pib_rows, start=1):
        no_val       = int(cols[0].strip()) if cols[0].strip().isdigit() else seri
        jenis_dok_brg = cols[1].strip()          # "GRPO"
        tgl_pib      = parse_date(cols[3])
        nomor_grpo   = cols[4].strip().replace(",", "")  # "250009785"
        tgl_grpo     = parse_date(cols[5])
        kode_bb      = cols[6].strip()
        nama_barang  = cols[7].strip()
        nama_uraian  = cols[8].strip()
        satuan       = cols[9].strip()
        deskripsi    = cols[10].strip()
        jumlah       = parse_num(cols[11])
        # cols[12] = OutQty — skip
        mu_idr       = cols[13].strip()
        mu_usd       = cols[14].strip()
        harga_idr    = parse_num(cols[15])
        harga_usd    = parse_num(cols[16])
        gudang       = cols[17].strip()
        negara       = cols[18].strip()
        kode_hs      = cols[19].strip()
        tgl_rekam    = parse_date(cols[20])

        total_idr = round(jumlah * harga_idr, 2)
        total_usd = round(jumlah * harga_usd, 6)

        batch.append((
            no_val, tgl_rekam, "BC 2.0", nomor_pib, tgl_pib, kode_hs or None,
            seri, jenis_dok_brg, nomor_grpo, tgl_grpo,
            kode_bb, deskripsi or None, nama_uraian or None, nama_barang or None,
            satuan, jumlah, mu_idr, harga_idr,
            mu_usd, harga_usd, total_idr, total_usd,
            gudang or None, None, negara or None,
        ))

    cur.executemany(INSERT_SQL, batch)
    conn.commit()
    total_inserted += len(batch)
    print(f"  PIB {nomor_pib}: {len(batch)} rows inserted")

print(f"\nDone. {total_inserted} rows inserted total.")
conn.close()
