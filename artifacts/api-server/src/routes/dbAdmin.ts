import { Router } from "express";
import multer from "multer";
import { parse } from "csv-parse/sync";
import * as XLSX from "xlsx";
import { randomUUID } from "crypto";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middleware/requireAuth";
import { logActivity } from "../lib/activityLogger";
import { registerTableFolder } from "../lib/folderSync";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
const adminOnly = requireRole("Admin");

const VALID_IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
function qi(name: string) { return `"${name.replace(/"/g, '""')}"`; }
function assertIdent(name: string, label = "identifier") {
  if (!VALID_IDENT.test(name)) throw new Error(`Invalid ${label}: ${name}`);
}
function str(v: string | string[]): string { return Array.isArray(v) ? v[0] : v; }

/* ── Temp store for parsed file data (expires 30 min) ───────────────────── */
interface ParsedData {
  headers:   string[];
  sanitized: string[];
  types:     string[];
  rows:      (string|null)[][];
  totalRows: number;
  expiresAt: number;
}
const parseStore = new Map<string, ParsedData>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of parseStore) if (v.expiresAt < now) parseStore.delete(k);
}, 5 * 60 * 1000);

/* ── Delimiter detection ────────────────────────────────────────────────── */
function detectDelimiter(firstLine: string): string {
  const sc = (firstLine.match(/;/g)  || []).length;
  const tb = (firstLine.match(/\t/g) || []).length;
  const cm = (firstLine.match(/,/g)  || []).length;
  if (sc >= tb && sc >= cm && sc > 0) return ";";
  if (tb >= cm && tb > 0) return "\t";
  return ",";
}

/* ── Type helpers ────────────────────────────────────────────────────────── */
function sanitizeIdent(raw: string): string {
  const s = raw
    .toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^(\d)/, "_$1")
    .replace(/^_+|_+$/g, "");
  return s || "col";
}

/** Infer PG column type from a sample of values.
 *  Handles comma-formatted numbers like 31,950 and 3,598.32 */
function inferColType(values: (string | null)[]): string {
  const nonEmpty = values.filter(v => v !== null && v !== "");
  if (nonEmpty.length === 0) return "text";

  // Strip thousands separators for numeric detection: 31,950 → 31950 ; 3,598.32 → 3598.32
  const deComma = (v: string) => v.trim().replace(/,(?=\d{3})/g, "");

  if (nonEmpty.every(v => /^-?\d+$/.test(deComma(v!)))) return "integer";
  if (nonEmpty.every(v => /^-?(\d+\.?\d*|\.\d+)$/.test(deComma(v!)))) return "numeric";
  if (nonEmpty.every(v => /^(true|false|yes|no|1|0|t|f|y|n)$/i.test(v!.trim()))) return "boolean";
  if (nonEmpty.every(v => {
    const s = v!.trim();
    return /^\d{4}[-\/]\d{1,2}[-\/]\d{1,2}/.test(s) && !isNaN(Date.parse(s));
  })) return "date";
  return "text";
}

/** Parse a buffer (CSV / TXT / XLSX) → uniform rows-as-arrays format */
function parseFileBuffer(buf: Buffer, filename: string): { headers: string[]; rows: (string|null)[][] } {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  let rawRows: string[][];

  if (ext === "csv" || ext === "txt" || ext === "tsv") {
    const text      = buf.toString("utf-8");
    const firstLine = text.split(/\r?\n/)[0] ?? "";
    const delimiter = (ext === "csv") ? "," : detectDelimiter(firstLine);
    const records   = parse(text, {
      skip_empty_lines: true, trim: true, bom: true,
      relax_column_count: true, delimiter,
    }) as string[][];
    rawRows = records;
  } else {
    // Excel (xlsx, xls, ods, etc.)
    const wb = XLSX.read(buf, { type: "buffer", cellDates: false, raw: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    rawRows = (XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: false }) as string[][])
      .filter(r => r.some(c => c !== "" && c != null));
  }

  if (rawRows.length < 2) return { headers: [], rows: [] };
  const headers = rawRows[0].map(h => String(h ?? "").trim()).filter(Boolean);
  const colCount = headers.length;
  const rows = rawRows.slice(1).map(r =>
    headers.map((_, i) => {
      const v = String(r[i] ?? "").trim();
      return v === "" ? null : v;
    })
  );
  return { headers, rows };
}

const PG_TYPE_MAP: Record<string, string> = {
  text: "TEXT", integer: "INTEGER", bigint: "BIGINT", numeric: "NUMERIC",
  boolean: "BOOLEAN", date: "DATE", timestamp: "TIMESTAMP", jsonb: "JSONB",
};

// ─── GET /db-admin/tables/:tableName/exists ─────────────────────────────────
router.get("/tables/:tableName/exists", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  try {
    assertIdent(tbl, "table name");
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema='public' AND table_name=$1 AND column_name<>'id'
       ORDER BY ordinal_position`,
      [tbl]
    );
    res.json({ exists: rows.length > 0, columns: rows.map((r: any) => r.column_name) });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ─── GET /db-admin/tables/:name/data ─ view table rows ──────────────────────
// Query params:
//   limit       – max rows to return (0 = no limit, capped at 100 000)
//   filter_col  – column to filter on
//   filter_op   – = | != | > | < | >= | <= | LIKE | date-range
//   filter_val  – value for single-value operators
//   date_from   – YYYY-MM-DD  (when filter_op=date-range)
//   date_to     – YYYY-MM-DD  (when filter_op=date-range)
router.get("/tables/:name/data", requireAuth, adminOnly, async (req, res) => {
  const name = str(req.params.name);
  try {
    assertIdent(name, "table name");

    const rawLimit  = Number(req.query.limit ?? 1000);
    // 0 means "all" → use a safe cap; otherwise clamp 1-100 000
    const fetchLimit = rawLimit === 0 ? 100_000 : Math.min(Math.max(rawLimit, 1), 100_000);
    const noLimit    = rawLimit === 0;

    const filterCol = typeof req.query.filter_col === "string" ? req.query.filter_col.trim() : "";
    const filterOp  = typeof req.query.filter_op  === "string" ? req.query.filter_op.trim()  : "";
    const filterVal = typeof req.query.filter_val === "string" ? req.query.filter_val        : "";
    const dateFrom  = typeof req.query.date_from  === "string" ? req.query.date_from.trim()  : "";
    const dateTo    = typeof req.query.date_to    === "string" ? req.query.date_to.trim()    : "";

    const ALLOWED_OPS = new Set(["=", "!=", ">", "<", ">=", "<=", "LIKE"]);

    const conditions: string[] = [];
    const params: any[]        = [];
    let   p = 1;

    if (filterCol && VALID_IDENT.test(filterCol)) {
      const col = qi(filterCol);
      if (filterOp === "date-range") {
        // cast to date to avoid type mismatch when column is timestamp
        // NOTE: use string concat for $N — template literal strips the leading $
        if (dateFrom) { conditions.push(col + "::date >= $" + p++ + "::date"); params.push(dateFrom); }
        if (dateTo)   { conditions.push(col + "::date <= $" + p++ + "::date"); params.push(dateTo);   }
      } else if (ALLOWED_OPS.has(filterOp) && filterVal !== "") {
        if (filterOp === "LIKE") {
          conditions.push(col + "::text ILIKE $" + p++);
          params.push("%" + filterVal + "%");
        } else {
          conditions.push(col + "::text " + filterOp + " $" + p++ + "::text");
          params.push(filterVal);
        }
      }
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    // total matching rows
    const countRes = await pool.query(
      `SELECT COUNT(*) AS total FROM ${qi(name)} ${where}`,
      params
    );
    const total = parseInt(countRes.rows[0].total, 10);

    // data rows — limit/fetchLimit are validated integers, safe to inline
    const limitClause = noLimit ? "" : `LIMIT ${fetchLimit}`;
    const dataRes = await pool.query(
      `SELECT * FROM ${qi(name)} ${where} ${limitClause}`,
      params
    );

    res.json({
      columns: dataRes.fields.map((f: any) => f.name),
      rows:    dataRes.rows,
      total,
      fetched: dataRes.rows.length,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── POST /db-admin/parse-file ── parse CSV/TXT/XLSX, infer types, store temp ─
router.post("/parse-file", requireAuth, adminOnly,
  upload.single("file"), async (req, res) => {
    if (!req.file) { res.status(400).json({ error: "Tidak ada file yang diupload" }); return; }
    try {
      const { headers, rows } = parseFileBuffer(req.file.buffer, req.file.originalname);
      if (headers.length === 0) {
        res.status(400).json({ error: "File kosong atau tidak memiliki header" }); return;
      }
      if (rows.length === 0) {
        res.status(400).json({ error: "File tidak memiliki data (hanya header)" }); return;
      }

      const sanitized = headers.map(sanitizeIdent);
      // De-duplicate sanitized names
      const seen = new Map<string, number>();
      const uniqueSanitized = sanitized.map(s => {
        const count = (seen.get(s) ?? 0) + 1;
        seen.set(s, count);
        return count > 1 ? s + "_" + count : s;
      });

      const types = headers.map((_, colIdx) =>
        inferColType(rows.map(r => r[colIdx]))
      );

      const parseId = randomUUID();
      parseStore.set(parseId, {
        headers, sanitized: uniqueSanitized, types, rows,
        totalRows: rows.length,
        expiresAt: Date.now() + 30 * 60 * 1000,
      });

      res.json({
        parseId, headers, sanitized: uniqueSanitized, types,
        totalRows: rows.length,
        preview: rows.slice(0, 10).map(r =>
          Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""]))
        ),
      });
    } catch (err: any) {
      res.status(400).json({ error: "Gagal memparse file: " + err.message });
    }
  }
);

// ─── POST /db-admin/create-from-data ── create or update table + bulk insert ──
//   mode = 'create' → CREATE TABLE + INSERT (default)
//   mode = 'update' → TRUNCATE existing table + INSERT matching columns
router.post("/create-from-data", requireAuth, adminOnly, async (req, res) => {
  const { parseId, tableName, columns, mode: rawMode } = req.body ?? {};
  const mode = rawMode === "update" ? "update" : "create";

  if (!parseId || !tableName || !Array.isArray(columns) || columns.length === 0) {
    res.status(400).json({ error: "parseId, tableName, columns diperlukan" }); return;
  }

  const stored = parseStore.get(parseId);
  if (!stored) {
    res.status(400).json({ error: "Data parse tidak ditemukan atau sudah kedaluwarsa. Silakan upload ulang." }); return;
  }
  if (stored.expiresAt < Date.now()) {
    parseStore.delete(parseId);
    res.status(400).json({ error: "Sesi upload kedaluwarsa. Silakan upload ulang." }); return;
  }

  const tbl = str(tableName);
  try { assertIdent(tbl, "table name"); }
  catch (err: any) { res.status(400).json({ error: err.message }); return; }

  type ColDef = { originalIndex: number; name: string; type: string; include: boolean };
  let activeCols = (columns as ColDef[]).filter(c => c.include !== false);
  if (activeCols.length === 0) {
    res.status(400).json({ error: "Minimal satu kolom harus dipilih" }); return;
  }
  for (const c of activeCols) {
    try { assertIdent(c.name, "column name \"" + c.name + "\""); }
    catch (err: any) { res.status(400).json({ error: err.message }); return; }
    if (!PG_TYPE_MAP[c.type?.toLowerCase()]) {
      res.status(400).json({ error: "Tipe tidak valid: " + c.type }); return;
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    if (mode === "update") {
      // Verify table exists and get its columns
      const { rows: existCols } = await client.query(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema='public' AND table_name=$1 AND column_name<>'id'`,
        [tbl]
      );
      if (existCols.length === 0) {
        res.status(400).json({ error: "Tabel \"" + tbl + "\" tidak ditemukan. Gunakan mode Create." });
        await client.query("ROLLBACK"); return;
      }
      const existColSet = new Set(existCols.map((r: any) => r.column_name));
      // Keep only columns that exist in the target table
      activeCols = activeCols.filter(c => existColSet.has(c.name));
      if (activeCols.length === 0) {
        res.status(400).json({ error: "Tidak ada kolom file yang cocok dengan kolom di tabel." });
        await client.query("ROLLBACK"); return;
      }
      await client.query("TRUNCATE TABLE " + qi(tbl));
    } else {
      // Create table
      const colDefs = [
        "id SERIAL PRIMARY KEY",
        ...activeCols.map(c => qi(c.name) + " " + PG_TYPE_MAP[c.type.toLowerCase()])
      ];
      await client.query("CREATE TABLE " + qi(tbl) + " (" + colDefs.join(", ") + ")");
    }

    // Bulk insert in chunks of 500
    const colNames = activeCols.map(c => qi(c.name)).join(", ");
    const CHUNK = 500;
    let inserted = 0;
    const { rows } = stored;

    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const valueParts: string[] = [];
      const params: (string | null)[] = [];
      let p = 1;
      for (const row of chunk) {
        const placeholders = activeCols.map(c => {
          const raw = row[c.originalIndex];
          params.push(raw === "" ? null : raw);
          return '$' + p++;
        });
        valueParts.push("(" + placeholders.join(", ") + ")");
      }
      if (valueParts.length > 0) {
        await client.query(
          "INSERT INTO " + qi(tbl) + " (" + colNames + ") VALUES " + valueParts.join(", "),
          params
        );
        inserted += chunk.length;
      }
    }

    await client.query("COMMIT");
    parseStore.delete(parseId);

    await logActivity({
      req,
      action: mode === "update" ? "UPDATE_TABLE_DATA" : "IMPORT_FILE_AS_TABLE",
      category: "database",
      entityType: "table", entityName: tbl,
      details: { inserted, columns: activeCols.length, mode },
    });

    if (mode === "create") {
      registerTableFolder(tbl).catch(e =>
        console.error("[folderSync] registerTableFolder failed:", e)
      );
    }

    res.json({ ok: true, tableName: tbl, inserted, mode });
  } catch (err: any) {
    await client.query("ROLLBACK");
    res.status(400).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ─── GET /db-admin/schema ─────────────────────────────────────────────────────
router.get("/schema", requireAuth, adminOnly, async (req, res) => {
  try {
    const tablesRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name`
    );
    const colsRes = await pool.query<{
      table_name: string; column_name: string; data_type: string;
      is_nullable: string; column_default: string | null; ordinal_position: number;
    }>(
      `SELECT table_name, column_name, data_type, is_nullable, column_default, ordinal_position
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, ordinal_position`
    );
    const fkRes = await pool.query<{
      from_table: string; from_column: string;
      to_table: string;   to_column: string; constraint_name: string;
    }>(
      `SELECT
         tc.table_name   AS from_table,
         kcu.column_name AS from_column,
         ccu.table_name  AS to_table,
         ccu.column_name AS to_column,
         tc.constraint_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
       WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
       ORDER BY tc.table_name`
    );
    const pkRes = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT kcu.table_name, kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public'`
    );
    const pkSet = new Set(pkRes.rows.map(r => r.table_name + "." + r.column_name));
    const colsByTable: Record<string, any[]> = {};
    for (const col of colsRes.rows) {
      if (!colsByTable[col.table_name]) colsByTable[col.table_name] = [];
      colsByTable[col.table_name].push({
        name:     col.column_name,
        type:     col.data_type,
        nullable: col.is_nullable === "YES",
        isPk:     pkSet.has(col.table_name + "." + col.column_name),
        default:  col.column_default,
      });
    }
    const tables = tablesRes.rows.map(t => ({
      name:    t.table_name,
      columns: colsByTable[t.table_name] || [],
    }));
    res.json({ tables, relations: fkRes.rows });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── POST /db-admin/tables ────────────────────────────────────────────────────
router.post("/tables", requireAuth, adminOnly, async (req, res) => {
  const { tableName, columns } = req.body ?? {};
  if (!tableName || !Array.isArray(columns) || columns.length === 0) {
    res.status(400).json({ error: "tableName and columns are required" }); return;
  }
  const tbl = str(tableName);
  assertIdent(tbl, "table name");
  const colDefs = [`id SERIAL PRIMARY KEY`];
  for (const col of columns as { name: string; type: string; nullable?: boolean }[]) {
    assertIdent(col.name, "column name");
    const pgType = PG_TYPE_MAP[col.type?.toLowerCase()];
    if (!pgType) { res.status(400).json({ error: "Unknown type: " + col.type }); return; }
    colDefs.push(qi(col.name) + " " + pgType + (col.nullable === false ? " NOT NULL" : ""));
  }
  try {
    await pool.query("CREATE TABLE " + qi(tbl) + " (" + colDefs.join(", ") + ")");
    await logActivity({ req, action: "CREATE_TABLE", category: "database", entityType: "table", entityName: tbl, details: { columns: columns.length } });
    res.json({ ok: true, tableName: tbl });
  } catch (err: any) { res.status(400).json({ error: err.message }); }
});

// ─── DELETE /db-admin/tables/:tableName ───────────────────────────────────────
router.delete("/tables/:tableName", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  const PROTECTED = ["users", "roles", "reports", "report_runs", "report_assignments"];
  if (PROTECTED.includes(tbl)) { res.status(403).json({ error: "Cannot drop system table" }); return; }
  assertIdent(tbl, "table name");
  try {
    await pool.query("DROP TABLE IF EXISTS " + qi(tbl) + " CASCADE");
    await logActivity({ req, action: "DROP_TABLE", category: "database", entityType: "table", entityName: tbl });
    res.json({ ok: true });
  } catch (err: any) { res.status(400).json({ error: err.message }); }
});

// ─── POST /db-admin/tables/:tableName/columns ─────────────────────────────────
router.post("/tables/:tableName/columns", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  const { name, type, nullable = true } = req.body ?? {};
  assertIdent(tbl, "table name");
  assertIdent(name, "column name");
  const pgType = PG_TYPE_MAP[type?.toLowerCase()];
  if (!pgType) { res.status(400).json({ error: "Unknown type: " + type }); return; }
  try {
    await pool.query("ALTER TABLE " + qi(tbl) + " ADD COLUMN " + qi(name) + " " + pgType + (!nullable ? " NOT NULL" : ""));
    await logActivity({ req, action: "ADD_COLUMN", category: "database", entityType: "column", entityName: tbl + "." + name, details: { type, nullable } });
    res.json({ ok: true });
  } catch (err: any) { res.status(400).json({ error: err.message }); }
});

// ─── DELETE /db-admin/tables/:tableName/columns/:columnName ───────────────────
router.delete("/tables/:tableName/columns/:columnName", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  const col = str(req.params.columnName);
  const PROTECTED_COLS: Record<string, string[]> = {
    users: ["id", "name", "role_id"],
    roles: ["id", "role"],
    reports: ["id"],
    report_assignments: ["id", "report_id", "user_id"],
  };
  if (PROTECTED_COLS[tbl]?.includes(col)) {
    res.status(403).json({ error: "Cannot drop this system column" }); return;
  }
  assertIdent(tbl, "table name"); assertIdent(col, "column name");
  try {
    await pool.query("ALTER TABLE " + qi(tbl) + " DROP COLUMN IF EXISTS " + qi(col));
    await logActivity({ req, action: "DROP_COLUMN", category: "database", entityType: "column", entityName: tbl + "." + col });
    res.json({ ok: true });
  } catch (err: any) { res.status(400).json({ error: err.message }); }
});

// ─── POST /db-admin/tables/:tableName/import-csv ── import CSV/TXT into existing table
router.post("/tables/:tableName/import-csv", requireAuth, adminOnly,
  upload.single("file"), async (req, res) => {
    const tbl = str(req.params.tableName);
    assertIdent(tbl, "table name");
    if (!req.file) { res.status(400).json({ error: "No file uploaded" }); return; }
    try {
      // Auto-detect delimiter for TXT/TSV files
      const ext = req.file.originalname.split(".").pop()?.toLowerCase() ?? "";
      const text = req.file.buffer.toString("utf-8");
      const delimiter = (ext === "txt" || ext === "tsv")
        ? detectDelimiter(text.split(/\r?\n/)[0] ?? "")
        : ",";

      const records = parse(text, {
        columns: true, skip_empty_lines: true, trim: true, bom: true, delimiter,
      }) as Record<string, string>[];
      if (records.length === 0) { res.json({ ok: true, inserted: 0 }); return; }

      const colResult = await pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND column_name <> 'id'`,
        [tbl]
      );
      const validCols = new Set(colResult.rows.map(r => r.column_name));
      const csvCols   = Object.keys(records[0]).filter(c => validCols.has(c));
      if (csvCols.length === 0) {
        res.status(400).json({ error: "Kolom file tidak cocok dengan kolom tabel" }); return;
      }
      const colList  = csvCols.map(qi).join(", ");
      const CHUNK    = 500;
      let inserted   = 0;
      for (let i = 0; i < records.length; i += CHUNK) {
        const chunk = records.slice(i, i + CHUNK);
        const parts: string[] = [];
        const params: (string | null)[] = [];
        let p = 1;
        for (const row of chunk) {
          const phs = csvCols.map(c => {
            params.push(row[c] === "" ? null : row[c]);
            return '$' + p++;
          });
          parts.push("(" + phs.join(", ") + ")");
        }
        await pool.query(
          "INSERT INTO " + qi(tbl) + " (" + colList + ") VALUES " + parts.join(", "),
          params
        );
        inserted += chunk.length;
      }
      await logActivity({
        req, action: "IMPORT_CSV", category: "database",
        entityType: "table", entityName: tbl,
        details: { inserted, file: req.file!.originalname },
      });
      res.json({ ok: true, inserted });
    } catch (err: any) { res.status(400).json({ error: err.message }); }
  }
);

// ─── POST /db-admin/tables/:tableName/rows ── insert one row ────────────────
router.post("/tables/:tableName/rows", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  try {
    assertIdent(tbl, "table name");
    const values: Record<string, any> = req.body?.values ?? {};
    const keys = Object.keys(values).filter(k => VALID_IDENT.test(k));
    if (keys.length === 0) { res.status(400).json({ error: "Tidak ada kolom yang dikirim" }); return; }
    const colList = keys.map(qi).join(", ");
    const phList  = keys.map((_, i) => '$' + (i + 1)).join(", ");
    const params  = keys.map(k => (values[k] === "" ? null : values[k]));
    const result  = await pool.query(
      `INSERT INTO ${qi(tbl)} (${colList}) VALUES (${phList}) RETURNING *`,
      params
    );
    await logActivity({ req, action: "INSERT_ROW", category: "database",
      entityType: "table", entityName: tbl, details: { row: result.rows[0] } });
    res.json({ ok: true, row: result.rows[0] });
  } catch (err: any) { res.status(400).json({ error: err.message }); }
});

// ─── DELETE /db-admin/tables/:tableName/rows/:pkVal ── delete one row ────────
// Query param:  pk_col  (default: "id")
router.delete("/tables/:tableName/rows/:pkVal", requireAuth, adminOnly, async (req, res) => {
  const tbl   = str(req.params.tableName);
  const pkVal = req.params.pkVal;
  const pkCol = typeof req.query.pk_col === "string" && req.query.pk_col ? req.query.pk_col : "id";
  try {
    assertIdent(tbl, "table name");
    assertIdent(pkCol, "pk_col");
    const result = await pool.query(
      `DELETE FROM ${qi(tbl)} WHERE ${qi(pkCol)} = $1`, [pkVal]
    );
    if ((result.rowCount ?? 0) === 0) { res.status(404).json({ error: "Baris tidak ditemukan" }); return; }
    await logActivity({ req, action: "DELETE_ROW", category: "database",
      entityType: "table", entityName: tbl, details: { pkCol, pkVal } });
    res.json({ ok: true, deleted: result.rowCount });
  } catch (err: any) { res.status(400).json({ error: err.message }); }
});

export default router;
