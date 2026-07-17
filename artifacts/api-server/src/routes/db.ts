import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();

const EXCLUDED_SCHEMAS = ["information_schema", "pg_catalog", "pg_toast"];
const EXCLUDED_TABLES = ["drizzle", "__drizzle_migrations"];

router.get("/db/tables", async (req, res): Promise<void> => {
  const client = await pool.connect();
  try {
    const result = await client.query<{
      table_name: string;
      table_schema: string;
    }>(`
      SELECT table_name, table_schema
      FROM information_schema.tables
      WHERE table_schema NOT IN (${EXCLUDED_SCHEMAS.map((s) => `'${s}'`).join(", ")})
        AND table_type = 'BASE TABLE'
      ORDER BY table_schema, table_name
    `);

    const tables = [];
    for (const row of result.rows) {
      if (EXCLUDED_TABLES.includes(row.table_name)) continue;
      // Try to get approximate row count
      let rowCount: number | null = null;
      try {
        const countRes = await client.query<{ estimate: string }>(
          `SELECT reltuples::bigint AS estimate FROM pg_class WHERE relname = $1`,
          [row.table_name]
        );
        if (countRes.rows.length) rowCount = parseInt(countRes.rows[0].estimate, 10);
      } catch {
        // ignore count errors
      }
      tables.push({
        tableName: row.table_name,
        schemaName: row.table_schema,
        rowCount,
      });
    }

    res.json(tables);
  } finally {
    client.release();
  }
});

router.get("/db/tables/:tableName/columns", async (req, res): Promise<void> => {
  const rawTableName = Array.isArray(req.params.tableName)
    ? req.params.tableName[0]
    : req.params.tableName;

  if (!rawTableName || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(rawTableName)) {
    res.status(400).json({ error: "Invalid table name" });
    return;
  }

  const client = await pool.connect();
  try {
    const result = await client.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      table_name: string;
    }>(
      `SELECT column_name, data_type, is_nullable, table_name
       FROM information_schema.columns
       WHERE table_name = $1
         AND table_schema NOT IN (${EXCLUDED_SCHEMAS.map((s) => `'${s}'`).join(", ")})
       ORDER BY ordinal_position`,
      [rawTableName]
    );

    if (!result.rows.length) {
      res.status(404).json({ error: "Table not found" });
      return;
    }

    // Get primary key columns
    const pkResult = await client.query<{ column_name: string }>(
      `SELECT a.attname AS column_name
       FROM pg_index i
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
       WHERE i.indrelid = $1::regclass AND i.indisprimary`,
      [rawTableName]
    );
    const pkCols = new Set(pkResult.rows.map((r) => r.column_name));

    // Get foreign key columns
    const fkResult = await client.query<{ column_name: string }>(
      `SELECT kcu.column_name
       FROM information_schema.key_column_usage kcu
       JOIN information_schema.referential_constraints rc
         ON kcu.constraint_name = rc.constraint_name
       WHERE kcu.table_name = $1`,
      [rawTableName]
    );
    const fkCols = new Set(fkResult.rows.map((r) => r.column_name));

    const columns = result.rows.map((row) => ({
      columnName: row.column_name,
      dataType: row.data_type,
      isNullable: row.is_nullable === "YES",
      tableName: row.table_name,
      isPrimaryKey: pkCols.has(row.column_name),
      isForeignKey: fkCols.has(row.column_name),
    }));

    res.json(columns);
  } catch {
    res.status(404).json({ error: "Table not found" });
  } finally {
    client.release();
  }
});

export default router;
