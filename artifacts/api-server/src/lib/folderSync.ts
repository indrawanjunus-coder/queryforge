import * as fs from "fs";
import * as path from "path";
import { parse } from "csv-parse/sync";
import * as XLSX from "xlsx";
import { pool } from "@workspace/db";
import { getGDriveSettings, buildGDriveAuth, listGDriveFiles, downloadGDriveFile, findOrCreateFolder } from "./gdriveSync";

export const UPLOADS_DIR = path.join(process.cwd(), "uploads");

/** Verify a resolved path stays inside the expected base directory. */
function assertUnderBase(base: string, resolved: string): void {
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw Object.assign(new Error("Path traversal detected"), { status: 400 });
  }
}

/**
 * Return the effective folder path for a table.
 * If a custom absolute or relative path is configured, use it.
 * Otherwise fall back to UPLOADS_DIR/<tableName>.
 */
export function getEffectiveFolderPath(tableName: string, customPath?: string | null): string {
  if (customPath && customPath.trim()) {
    const trimmed = customPath.trim();
    return path.isAbsolute(trimmed)
      ? trimmed
      : path.resolve(process.cwd(), trimmed);
  }
  return path.resolve(UPLOADS_DIR, tableName);
}

/** Ensure uploads root + per-table subdirectory exist, return the dir path */
export function ensureTableFolder(tableName: string, customPath?: string | null): string {
  const dir = getEffectiveFolderPath(tableName, customPath);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Auto-detect the most likely field delimiter from the first non-empty line. */
function detectDelimiter(firstLine: string): string {
  const candidates: Array<[string, number]> = ["\t", ";", ",", "|"].map(d => [d, firstLine.split(d).length - 1]);
  candidates.sort((a, b) => b[1] - a[1]);
  return candidates[0][1] > 0 ? candidates[0][0] : ",";
}

/** Parse CSV or XLSX buffer → { headers, rows } */
export function parseFileBuffer(
  buf: Buffer,
  filename: string
): { headers: string[]; rows: (string | null)[][] } {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  let rawRows: string[][];

  if (ext === "csv" || ext === "txt" || ext === "tsv") {
    const text = buf.toString("utf-8").replace(/^\uFEFF/, ""); // strip BOM
    // For TSV force tab; for others auto-detect from first non-empty line
    const firstLine = text.split(/\r?\n/).find(l => l.trim()) ?? "";
    const delimiter  = ext === "tsv" ? "\t" : detectDelimiter(firstLine);
    const records = parse(text, {
      skip_empty_lines: true, trim: true, bom: false,
      relax_column_count: true, delimiter,
    }) as string[][];
    rawRows = records;
  } else {
    const wb = XLSX.read(buf, { type: "buffer", cellDates: false, raw: false });
    const ws  = wb.Sheets[wb.SheetNames[0]];
    rawRows = (XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: false }) as string[][])
      .filter(r => r.some(c => c !== "" && c != null));
  }

  if (rawRows.length < 2) return { headers: [], rows: [] };

  // Build header list keeping track of each header's original column index so
  // that (a) empty leading/middle columns don't shift data and (b) duplicate
  // names are disambiguated with a "(2)", "(3)" suffix for independent mapping.
  const rawHdrs = rawRows[0].map((h, i) => ({
    // Give unnamed columns a stable placeholder "(col N)" so they can be mapped
    name: String(h ?? "").trim() || `(col ${i + 1})`,
    origIdx: i,
  }));
  const seen = new Map<string, number>();
  const annotated = rawHdrs.map(({ name, origIdx }) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return { col: count === 1 ? name : `${name} (${count})`, origIdx };
  });

  const headers = annotated.map(a => a.col);
  const rows    = rawRows.slice(1).map(r =>
    annotated.map(({ origIdx }) => {
      const v = String(r[origIdx] ?? "").trim();
      return v === "" ? null : v;
    })
  );
  return { headers, rows };
}

/** List files in a table folder sorted by mtime DESC (newest first) */
export function listFolderFiles(
  tableName: string,
  customPath?: string | null
): { name: string; size: number; mtime: Date }[] {
  const dir = getEffectiveFolderPath(tableName, customPath);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .map(name => {
      const s = fs.statSync(path.join(dir, name));
      return { name, size: s.size, mtime: s.mtime, isDir: s.isDirectory() };
    })
    .filter(f => !f.isDir && f.size > 0)
    .sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
}

/** Run DB migration for table_sync_config + ensure uploads dir exists */
export async function initFolderSync(): Promise<void> {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  await pool.query(`
    CREATE TABLE IF NOT EXISTS table_sync_config (
      id                   SERIAL PRIMARY KEY,
      table_name           TEXT NOT NULL UNIQUE,
      enabled              BOOLEAN NOT NULL DEFAULT true,
      sync_mode            TEXT    NOT NULL DEFAULT 'replace',
      auto_sync_on_upload  BOOLEAN NOT NULL DEFAULT true,
      last_synced_at       TIMESTAMPTZ,
      last_file            TEXT,
      last_row_count       INTEGER,
      created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  // Add scheduled-sync columns if they don't exist yet (safe to re-run)
  await pool.query(`
    ALTER TABLE table_sync_config
      ADD COLUMN IF NOT EXISTS cron_enabled          BOOLEAN  NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS cron_interval_minutes INTEGER  NOT NULL DEFAULT 60,
      ADD COLUMN IF NOT EXISTS next_sync_at          TIMESTAMPTZ
  `);
  // Add email notification column (safe to re-run)
  await pool.query(`
    ALTER TABLE table_sync_config
      ADD COLUMN IF NOT EXISTS notify_on_sync BOOLEAN NOT NULL DEFAULT false
  `);
  // Add custom folder path column (safe to re-run)
  await pool.query(`
    ALTER TABLE table_sync_config
      ADD COLUMN IF NOT EXISTS folder_path TEXT
  `);
  // Add column mapping (safe to re-run)
  await pool.query(`
    ALTER TABLE table_sync_config
      ADD COLUMN IF NOT EXISTS column_mapping JSONB DEFAULT '[]'::jsonb
  `);
  // Add Google Drive source_type and folder ID columns (safe to re-run)
  await pool.query(`
    ALTER TABLE table_sync_config
      ADD COLUMN IF NOT EXISTS source_type      TEXT NOT NULL DEFAULT 'local',
      ADD COLUMN IF NOT EXISTS gdrive_folder_id TEXT
  `);
  // Add auto-erase file column (safe to re-run)
  await pool.query(`
    ALTER TABLE table_sync_config
      ADD COLUMN IF NOT EXISTS auto_erase_file BOOLEAN NOT NULL DEFAULT false
  `);
  // Create Google Drive settings table (safe to re-run)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS gdrive_settings (
      id                   SERIAL PRIMARY KEY,
      service_account_json TEXT    NOT NULL DEFAULT '',
      root_folder_id       TEXT    NOT NULL DEFAULT '',
      enabled              BOOLEAN NOT NULL DEFAULT false,
      updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by           INTEGER
    )
  `);
  // Widen / relax constraints for pemasukan_bahan_baku SAP export format
  await pool.query(`
    ALTER TABLE IF EXISTS pemasukan_bahan_baku
      ALTER COLUMN jenis_dokumen_brg TYPE VARCHAR(100)
  `).catch(() => {});
  // SAP exports "?" for missing PIB date / item type — those columns must be nullable
  await pool.query(`
    ALTER TABLE IF EXISTS pemasukan_bahan_baku
      ALTER COLUMN nomor_pib         DROP NOT NULL,
      ALTER COLUMN tanggal_pib       DROP NOT NULL,
      ALTER COLUMN jenis_dokumen_brg DROP NOT NULL,
      ALTER COLUMN seri_barang       DROP NOT NULL
  `).catch(() => {});
}

/** Delay helper used by the startup stagger */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** Per-folder sync timeout (5 minutes). Keeps the scheduler unblocked even if
 *  a single sync hangs on a DB deadlock, huge file parse, or slow I/O. */
const FOLDER_SYNC_TIMEOUT_MS = 5 * 60 * 1_000;

/**
 * Race a promise against a deadline.
 * Resolves with the promise's value if it finishes in time;
 * rejects with an Error("Sync timed out") if the deadline fires first.
 */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Sync timed out after ${ms / 1000}s (${label})`)),
      ms
    );
    promise.then(
      v  => { clearTimeout(timer); resolve(v); },
      err => { clearTimeout(timer); reject(err); }
    );
  });
}

/**
 * Start the in-process scheduled-sync ticker.
 * Checks every 60 s whether any folder is due for a scheduled sync.
 * Returns a cleanup function that stops the ticker.
 *
 * Concurrency safety:
 *   1. `isRunning` guard prevents re-entrant ticks (single-flight).
 *   2. Due rows are claimed atomically with a single UPDATE…RETURNING before
 *      any sync work begins, so a second concurrent tick (if the guard were
 *      somehow bypassed) would find no claimable rows.
 *
 * Thundering-herd protection on startup:
 *   - Folders overdue by more than one full interval (server was down a long
 *     time) are rescheduled from NOW() without running a catch-up sync.
 *   - Remaining overdue folders are synced one-by-one with a 7-second stagger
 *     so they don't all hammer the DB at the same moment.
 */
export function startScheduler(
  onSync?: (tableName: string, result: Awaited<ReturnType<typeof syncTableFromFolder>>) => Promise<void>
): () => void {
  let isRunning = false;

  /** Startup tick: skip deep backlog, stagger remaining overdue folders. */
  async function startupTick() {
    // Step 1: folders overdue by MORE than one full interval → just reschedule,
    // no sync. This avoids replaying every missed window after a long outage.
    await pool.query(
      `UPDATE table_sync_config
       SET next_sync_at = NOW() + (cron_interval_minutes * INTERVAL '1 minute'),
           updated_at   = NOW()
       WHERE enabled               = true
         AND cron_enabled          = true
         AND cron_interval_minutes > 0
         AND next_sync_at IS NOT NULL
         AND next_sync_at < NOW() - (cron_interval_minutes * INTERVAL '1 minute')`
    );

    // Step 2: claim folders that are still due (overdue ≤ 1 interval, or
    // next_sync_at IS NULL meaning never scheduled yet).
    const claimed = await pool.query<{ table_name: string; sync_mode: string; folder_path: string | null; source_type: string | null; gdrive_folder_id: string | null; auto_erase_file: boolean }>(
      `UPDATE table_sync_config
       SET next_sync_at = NOW() + (cron_interval_minutes * INTERVAL '1 minute'),
           updated_at   = NOW()
       WHERE enabled               = true
         AND cron_enabled          = true
         AND cron_interval_minutes > 0
         AND (next_sync_at IS NULL OR next_sync_at <= NOW())
       RETURNING table_name, sync_mode, folder_path, source_type, gdrive_folder_id, auto_erase_file`
    );

    // Step 3: sync claimed folders one-by-one with a stagger delay between them
    // to avoid a simultaneous DB spike on server restart.
    const STAGGER_MS = 7_000;
    for (let i = 0; i < claimed.rows.length; i++) {
      if (i > 0) await sleep(STAGGER_MS);
      const row  = claimed.rows[i];
      const mode = (row.sync_mode as "replace" | "append") ?? "replace";
      let result: Awaited<ReturnType<typeof syncTableFromFolder>>;
      try {
        result = await withTimeout(
          syncTableFromFolder(row.table_name, mode, row.folder_path, row.source_type, row.gdrive_folder_id, row.auto_erase_file),
          FOLDER_SYNC_TIMEOUT_MS,
          row.table_name
        );
      } catch (err: any) {
        // Timeout or unexpected error — log and continue with the next folder
        console.error(`[scheduler] startup sync failed for "${row.table_name}":`, err.message);
        result = { ok: false, inserted: 0, file: "", error: err.message };
      }
      if (onSync) {
        try {
          await onSync(row.table_name, result);
        } catch {
          // Never let logging failure abort remaining syncs
        }
      }
    }
  }

  /** Regular tick: atomically claim and sync all due rows. */
  async function regularTick() {
    // Atomically claim all due rows in one statement — no second tick can
    // claim the same rows because next_sync_at is already advanced.
    const claimed = await pool.query<{ table_name: string; sync_mode: string; folder_path: string | null; source_type: string | null; gdrive_folder_id: string | null; auto_erase_file: boolean }>(
      `UPDATE table_sync_config
       SET next_sync_at = NOW() + (cron_interval_minutes * INTERVAL '1 minute'),
           updated_at   = NOW()
       WHERE enabled               = true
         AND cron_enabled          = true
         AND cron_interval_minutes > 0
         AND (next_sync_at IS NULL OR next_sync_at <= NOW())
       RETURNING table_name, sync_mode, folder_path, source_type, gdrive_folder_id, auto_erase_file`
    );

    for (const row of claimed.rows) {
      const mode = (row.sync_mode as "replace" | "append") ?? "replace";
      let result: Awaited<ReturnType<typeof syncTableFromFolder>>;
      try {
        result = await withTimeout(
          syncTableFromFolder(row.table_name, mode, row.folder_path, row.source_type, row.gdrive_folder_id, row.auto_erase_file),
          FOLDER_SYNC_TIMEOUT_MS,
          row.table_name
        );
      } catch (err: any) {
        // Timeout or unexpected error — log and continue with the next folder
        console.error(`[scheduler] regular sync failed for "${row.table_name}":`, err.message);
        result = { ok: false, inserted: 0, file: "", error: err.message };
      }
      if (onSync) {
        try {
          await onSync(row.table_name, result);
        } catch {
          // Never let logging failure abort remaining syncs
        }
      }
    }
  }

  async function tick(isStartup = false) {
    if (isRunning) return;          // single-flight guard
    isRunning = true;
    try {
      if (isStartup) {
        await startupTick();
      } else {
        await regularTick();
      }
    } catch {
      // Scheduler errors must never crash the server
    } finally {
      isRunning = false;
    }
  }

  const handle = setInterval(() => { void tick(false); }, 60_000);
  // Fire an initial startup tick (with thundering-herd protection) immediately
  // so a newly enabled schedule does not wait a full minute.
  void tick(true);
  return () => clearInterval(handle);
}

const qi = (n: string) => `"${n.replace(/"/g, '""')}"`;

export interface ColMapping {
  fileCol: string;      // source column name in the file (ignored when formula is set)
  tableCol: string;     // target column in the DB table
  formula?: string;     // optional arithmetic expression over file column names, e.g. "InQty - OutQty"
  staticValue?: string; // literal value inserted for every row
}

/**
 * Evaluate a simple arithmetic formula referencing file column names.
 * Supports + - * / with correct operator precedence.
 * Any column value that is null / "?" / non-numeric propagates as null.
 */
function evalFormula(
  formula: string,
  headersSortedByLength: string[],  // headers sorted longest-first for greedy match
  headerNameToIdx: Map<string, number>,
  row: (string | null)[]
): string | null {
  type Token = { kind: "val"; v: number | null } | { kind: "op"; op: string };
  const tokens: Token[] = [];
  let pos = 0;

  while (pos < formula.length) {
    if (formula[pos] === " ") { pos++; continue; }
    if (["+", "-", "*", "/"].includes(formula[pos])) {
      tokens.push({ kind: "op", op: formula[pos] });
      pos++;
      continue;
    }
    // Try to match a known header name (greedy — longest first)
    let matched = false;
    for (const name of headersSortedByLength) {
      if (formula.startsWith(name, pos)) {
        const idx = headerNameToIdx.get(name);
        let v: number | null = null;
        if (idx !== undefined) {
          const raw = row[idx];
          if (raw !== null && raw !== "?") {
            const n = parseFloat(raw.replace(/,/g, ""));
            v = isNaN(n) ? null : n;
          }
        }
        tokens.push({ kind: "val", v });
        pos += name.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    // Try a numeric literal
    const m = formula.slice(pos).match(/^(\d+\.?\d*)/);
    if (m) { tokens.push({ kind: "val", v: parseFloat(m[1]) }); pos += m[1].length; continue; }
    pos++; // skip unrecognised char
  }

  const vals = tokens.filter(t => t.kind === "val").map(t => (t as { kind: "val"; v: number | null }).v);
  const ops  = tokens.filter(t => t.kind === "op").map(t => (t as { kind: "op"; op: string }).op);
  if (vals.length === 0) return null;

  // Two-pass evaluation: * / first, then + -
  const ev = [...vals];
  const eo = [...ops];
  let i = 0;
  while (i < eo.length) {
    if (eo[i] === "*" || eo[i] === "/") {
      const l = ev[i], r = ev[i + 1];
      ev.splice(i, 2, l === null || r === null ? null : eo[i] === "*" ? l * r : r !== 0 ? l / r : null);
      eo.splice(i, 1);
    } else { i++; }
  }
  let result: number | null = ev[0] ?? null;
  for (let j = 0; j < eo.length; j++) {
    if (result === null || ev[j + 1] === null) { result = null; break; }
    result = eo[j] === "+" ? result + ev[j + 1]! : result - ev[j + 1]!;
  }
  if (result === null) return null;
  return Number.isInteger(result) ? String(result) : parseFloat(result.toFixed(10)).toString();
}

/** Sync table data from the latest file in its folder (local or Google Drive) */
export async function syncTableFromFolder(
  tableName: string,
  mode: "replace" | "append",
  folderPath?: string | null,
  sourceType?: string | null,
  gdriveFolderId?: string | null,
  autoEraseFile?: boolean,
): Promise<{ ok: boolean; inserted: number; deleted?: number; file: string; error?: string; erased?: boolean }> {
  let buf: Buffer;
  let latestName: string;
  // Track info needed for post-sync erasure
  let eraseCtx: { kind: "local"; filePath: string } | { kind: "gdrive"; auth: any; fileId: string } | null = null;

  if (sourceType === "gdrive") {
    try {
      const gdCfg = await getGDriveSettings();
      if (!gdCfg) return { ok: false, inserted: 0, file: "", error: "Google Drive belum dikonfigurasi di Pengaturan" };
      const auth   = buildGDriveAuth(gdCfg.service_account_json);
      const fid    = gdriveFolderId || await findOrCreateFolder(auth, tableName, gdCfg.root_folder_id);
      const gfiles = await listGDriveFiles(auth, fid);
      if (gfiles.length === 0) return { ok: false, inserted: 0, file: "", error: "Tidak ada file di folder Google Drive" };
      const latest = gfiles[0];
      buf        = await downloadGDriveFile(auth, latest.id);
      latestName = latest.name;
      if (autoEraseFile) eraseCtx = { kind: "gdrive", auth, fileId: latest.id };
    } catch (err: any) {
      return { ok: false, inserted: 0, file: "", error: "GDrive error: " + err.message };
    }
  } else {
    const files = listFolderFiles(tableName, folderPath);
    if (files.length === 0) return { ok: false, inserted: 0, file: "", error: "Tidak ada file di folder" };
    const latest   = files[0];
    const tableDir = getEffectiveFolderPath(tableName, folderPath);
    const filePath = path.resolve(tableDir, latest.name);
    buf        = fs.readFileSync(filePath);
    latestName = latest.name;
    if (autoEraseFile) eraseCtx = { kind: "local", filePath };
  }

  const { headers, rows } = parseFileBuffer(buf, latestName);

  if (headers.length === 0) return { ok: false, inserted: 0, file: latestName, error: "File tidak memiliki header" };
  if (rows.length === 0)    return { ok: false, inserted: 0, file: latestName, error: "File tidak memiliki data" };

  // Load column mapping from config
  const cfgRow = await pool.query<{ column_mapping: ColMapping[] | null }>(
    `SELECT column_mapping FROM table_sync_config WHERE table_name=$1`, [tableName]
  );
  const mapping: ColMapping[] = cfgRow.rows[0]?.column_mapping ?? [];

  // Separate formula / static / direct column→column mappings
  const formulaForTableCol  = new Map<string, string>(); // tableCol → expression
  const staticValueForCol   = new Map<string, string>(); // tableCol → literal value
  const directMappingMap    = new Map<string, string>(); // fileCol  → tableCol
  for (const m of mapping) {
    const tc = m.tableCol?.trim();
    if (!tc) continue;
    if (m.formula?.trim()) {
      formulaForTableCol.set(tc, m.formula.trim());
    } else if (m.staticValue !== undefined) {
      staticValueForCol.set(tc, m.staticValue);
    } else if (m.fileCol?.trim()) {
      directMappingMap.set(m.fileCol.trim(), tc);
    }
  }

  // Index headers by name for formula evaluation (longest first for greedy token match)
  const headerNameToIdx       = new Map(headers.map((h, i) => [h, i]));
  const headersSortedByLength = [...headers].sort((a, b) => b.length - a.length);

  // Apply direct mappings to produce mapped header names
  const mappedHeaders = headers.map(h => directMappingMap.get(h) ?? h);

  // Match mapped headers against actual table columns (excluding id)
  const colRes = await pool.query<{ column_name: string; data_type: string }>(
    `SELECT column_name, data_type FROM information_schema.columns
     WHERE table_schema='public' AND table_name=$1 AND column_name<>'id'
     ORDER BY ordinal_position`,
    [tableName]
  );
  const validCols    = new Set(colRes.rows.map(r => r.column_name));
  const numericTypes = new Set(["integer","bigint","smallint","numeric","decimal","real","double precision","money"]);
  const dateTypes    = new Set(["date","timestamp without time zone","timestamp with time zone","timestamp"]);
  const colTypeMap   = new Map(colRes.rows.map(r => [r.column_name, r.data_type]));

  // Direct-matched columns
  const directMatchedCols = mappedHeaders.filter(h => validCols.has(h));
  const directHeaderIdx   = directMatchedCols.map(c => mappedHeaders.indexOf(c));

  // Formula columns that target a valid table column
  const formulaMatchedCols = [...formulaForTableCol.keys()].filter(tc => validCols.has(tc));
  // Static-value columns that target a valid table column
  const staticMatchedCols  = [...staticValueForCol.keys()].filter(tc => validCols.has(tc));

  const matchedCols = [...directMatchedCols, ...formulaMatchedCols, ...staticMatchedCols];

  if (matchedCols.length === 0) {
    return { ok: false, inserted: 0, file: latestName, error: "Tidak ada kolom di file yang cocok dengan kolom tabel" };
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    let deleted = 0;
    if (mode === "replace") {
      const delRes = await client.query(`DELETE FROM ${qi(tableName)}`);
      deleted = delRes.rowCount ?? 0;
    }

    const colList = matchedCols.map(qi).join(", ");
    const CHUNK   = 500;
    let inserted  = 0;

    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const valueParts: string[] = [];
      const params: (string | null)[] = [];
      let p = 1;
      for (const row of chunk) {
        const ph = matchedCols.map((col, colPos) => {
          const colType = colTypeMap.get(col) ?? "";
          let val: string | null;

          if (colPos < directMatchedCols.length) {
            // ── Direct column lookup ──────────────────────────────────────
            val = row[directHeaderIdx[colPos]];
            // Strip thousand-separator commas from numeric columns (e.g. "31,950" → "31950")
            if (val !== null && numericTypes.has(colType)) {
              val = val.replace(/,(?=\d)/g, "");
            }
            // Also strip for text/varchar when the value is purely a number with thousand separators
            // (e.g. SAP DocNum "250,009,785" stored as VARCHAR)
            if (val !== null && !numericTypes.has(colType) && /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(val)) {
              val = val.replace(/,/g, "");
            }
          } else if (colPos < directMatchedCols.length + formulaMatchedCols.length) {
            // ── Formula column ────────────────────────────────────────────
            val = evalFormula(
              formulaForTableCol.get(col)!,
              headersSortedByLength,
              headerNameToIdx,
              row
            );
          } else {
            // ── Static value column ───────────────────────────────────────
            val = staticValueForCol.get(col) ?? null;
          }

          // Normalise SAP-style timestamps to ISO date for date columns.
          // Unparseable values (SAP null placeholder "?", etc.) become NULL.
          if (val !== null && dateTypes.has(colType)) {
            const stripped = val.replace(/,\s*\d{1,2}:\d{2}:\d{2}(\.\d+)?\s*(AM|PM)?$/i, "").trim();
            const d = new Date(stripped);
            val = isNaN(d.getTime())
              ? null
              : colType === "date"
                ? d.toISOString().slice(0, 10)
                : d.toISOString();
          }

          params.push(val);
          return '$' + p++;
        });
        valueParts.push(`(${ph.join(", ")})`);
      }
      if (valueParts.length > 0) {
        await client.query(
          `INSERT INTO ${qi(tableName)} (${colList}) VALUES ${valueParts.join(", ")}`,
          params
        );
        inserted += chunk.length;
      }
    }

    await client.query("COMMIT");

    // Update last sync metadata
    await pool.query(
      `UPDATE table_sync_config
       SET last_synced_at=NOW(), last_file=$1, last_row_count=$2, updated_at=NOW()
       WHERE table_name=$3`,
      [latestName, inserted, tableName]
    );

    // Auto-erase file after successful sync if requested
    let erased = false;
    if (eraseCtx) {
      try {
        if (eraseCtx.kind === "local") {
          if (fs.existsSync(eraseCtx.filePath)) {
            fs.unlinkSync(eraseCtx.filePath);
            erased = true;
          }
        } else {
          const { deleteGDriveFile } = await import("./gdriveSync");
          await deleteGDriveFile(eraseCtx.auth, eraseCtx.fileId);
          erased = true;
        }
      } catch (eraseErr: any) {
        // Erasure failure must not void a successful sync — just log
        console.warn(`[folderSync] auto-erase failed for "${tableName}" (${latestName}):`, eraseErr.message);
      }
    }

    return { ok: true, inserted, deleted, file: latestName, erased };
  } catch (err: any) {
    await client.query("ROLLBACK");
    return { ok: false, inserted: 0, file: latestName, error: err.message };
  } finally {
    client.release();
  }
}

/** Create folder + insert config row for a newly imported table */
export async function registerTableFolder(tableName: string): Promise<void> {
  ensureTableFolder(tableName);
  await pool.query(
    `INSERT INTO table_sync_config (table_name)
     VALUES ($1)
     ON CONFLICT (table_name) DO NOTHING`,
    [tableName]
  );
}
