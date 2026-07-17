import { Router } from "express";
import multer from "multer";
import { parse } from "csv-parse/sync";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middleware/requireAuth";
import { logActivity } from "../lib/activityLogger";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
const adminOnly = requireRole("Admin");

const VALID_IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
function qi(name: string) { return `"${name.replace(/"/g, '""')}"`; }
function assertIdent(name: string, label = "identifier") {
  if (!VALID_IDENT.test(name)) throw new Error(`Invalid ${label}: ${name}`);
}
function str(v: string | string[]): string { return Array.isArray(v) ? v[0] : v; }

const PG_TYPE_MAP: Record<string, string> = {
  text: "TEXT", integer: "INTEGER", bigint: "BIGINT", numeric: "NUMERIC",
  boolean: "BOOLEAN", date: "DATE", timestamp: "TIMESTAMP", jsonb: "JSONB",
};

// ─── GET /db-admin/schema ─ full schema: tables + columns + FK relations ─────
router.get("/schema", requireAuth, adminOnly, async (req, res) => {
  try {
    // All user tables
    const tablesRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name`
    );

    // All columns grouped by table
    const colsRes = await pool.query<{
      table_name: string; column_name: string; data_type: string;
      is_nullable: string; column_default: string | null; ordinal_position: number;
    }>(
      `SELECT table_name, column_name, data_type, is_nullable, column_default, ordinal_position
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, ordinal_position`
    );

    // All FK relationships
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

    // Primary keys
    const pkRes = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT kcu.table_name, kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public'`
    );

    const pkSet = new Set(pkRes.rows.map(r => `${r.table_name}.${r.column_name}`));

    // Group columns by table
    const colsByTable: Record<string, any[]> = {};
    for (const col of colsRes.rows) {
      if (!colsByTable[col.table_name]) colsByTable[col.table_name] = [];
      colsByTable[col.table_name].push({
        name:     col.column_name,
        type:     col.data_type,
        nullable: col.is_nullable === "YES",
        isPk:     pkSet.has(`${col.table_name}.${col.column_name}`),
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
    if (!pgType) { res.status(400).json({ error: `Unknown type: ${col.type}` }); return; }
    colDefs.push(`${qi(col.name)} ${pgType}${col.nullable === false ? " NOT NULL" : ""}`);
  }
  try {
    await pool.query(`CREATE TABLE ${qi(tbl)} (${colDefs.join(", ")})`);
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
    await pool.query(`DROP TABLE IF EXISTS ${qi(tbl)} CASCADE`);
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
  if (!pgType) { res.status(400).json({ error: `Unknown type: ${type}` }); return; }
  try {
    await pool.query(`ALTER TABLE ${qi(tbl)} ADD COLUMN ${qi(name)} ${pgType}${!nullable ? " NOT NULL" : ""}`);
    await logActivity({ req, action: "ADD_COLUMN", category: "database", entityType: "column", entityName: `${tbl}.${name}`, details: { type, nullable } });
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
    await pool.query(`ALTER TABLE ${qi(tbl)} DROP COLUMN IF EXISTS ${qi(col)}`);
    await logActivity({ req, action: "DROP_COLUMN", category: "database", entityType: "column", entityName: `${tbl}.${col}` });
    res.json({ ok: true });
  } catch (err: any) { res.status(400).json({ error: err.message }); }
});

// ─── POST /db-admin/tables/:tableName/import-csv ──────────────────────────────
router.post("/tables/:tableName/import-csv", requireAuth, adminOnly,
  upload.single("file"), async (req, res) => {
    const tbl = str(req.params.tableName);
    assertIdent(tbl, "table name");
    if (!req.file) { res.status(400).json({ error: "No file uploaded" }); return; }
    try {
      const records = parse(req.file.buffer.toString("utf-8"), {
        columns: true, skip_empty_lines: true, trim: true, bom: true,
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
        res.status(400).json({ error: "CSV columns don't match any table columns" }); return;
      }
      const colList = csvCols.map(qi).join(", ");
      let inserted = 0;
      for (const row of records) {
        const values      = csvCols.map(c => row[c] === "" ? null : row[c]);
        const placeholders = values.map((_, i) => `$${i + 1}`).join(", ");
        await pool.query(`INSERT INTO ${qi(tbl)} (${colList}) VALUES (${placeholders})`, values);
        inserted++;
      }
      await logActivity({ req, action: "IMPORT_CSV", category: "database", entityType: "table", entityName: tbl, details: { inserted, file: req.file!.originalname } });
      res.json({ ok: true, inserted });
    } catch (err: any) { res.status(400).json({ error: err.message }); }
  }
);

export default router;
