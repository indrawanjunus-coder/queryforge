import { Router } from "express";
import { eq, desc, count } from "drizzle-orm";
import { db, pool, reportsTable, reportRunsTable } from "@workspace/db";
import {
  CreateReportBody,
  UpdateReportBody,
  GetReportParams,
  UpdateReportParams,
  DeleteReportParams,
  RunReportParams,
  ListReportRunsParams,
} from "@workspace/api-zod";
import { buildReportSQL } from "../lib/queryBuilder";

const router = Router();

// List all reports
router.get("/reports", async (req, res): Promise<void> => {
  const reports = await db
    .select()
    .from(reportsTable)
    .orderBy(desc(reportsTable.updatedAt));
  res.json(
    reports.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }))
  );
});

// Summary
router.get("/reports/summary", async (req, res): Promise<void> => {
  const [totalReportsResult] = await db.select({ count: count() }).from(reportsTable);
  const [totalRunsResult] = await db.select({ count: count() }).from(reportRunsTable);
  const recentReports = await db
    .select()
    .from(reportsTable)
    .orderBy(desc(reportsTable.updatedAt))
    .limit(5);

  res.json({
    totalReports: Number(totalReportsResult.count),
    totalRuns: Number(totalRunsResult.count),
    recentReports: recentReports.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
  });
});

// Get a single report
router.get("/reports/:id", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const parsed = GetReportParams.safeParse({ id: parseInt(rawId, 10) });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const [report] = await db
    .select()
    .from(reportsTable)
    .where(eq(reportsTable.id, parsed.data.id));

  if (!report) {
    res.status(404).json({ error: "Report not found" });
    return;
  }

  res.json({
    ...report,
    createdAt: report.createdAt.toISOString(),
    updatedAt: report.updatedAt.toISOString(),
  });
});

// Create report
router.post("/reports", async (req, res): Promise<void> => {
  const parsed = CreateReportBody.safeParse(req.body);
  if (!parsed.success) {
    req.log.warn({ errors: parsed.error.message }, "Invalid create report body");
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  const [report] = await db
    .insert(reportsTable)
    .values({
      name: data.name,
      description: data.description ?? null,
      tables: (data.tables ?? []) as any,
      joins: (data.joins ?? []) as any,
      fields: (data.fields ?? []) as any,
      formulas: (data.formulas ?? []) as any,
      filters: (data.filters ?? []) as any,
      sortBy: data.sortBy ?? null,
      sortDir: data.sortDir ?? null,
      limitRows: data.limitRows ?? null,
    })
    .returning();

  res.status(201).json({
    ...report,
    createdAt: report.createdAt.toISOString(),
    updatedAt: report.updatedAt.toISOString(),
  });
});

// Update report
router.put("/reports/:id", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const paramsParsed = UpdateReportParams.safeParse({ id: parseInt(rawId, 10) });
  if (!paramsParsed.success) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const bodyParsed = UpdateReportBody.safeParse(req.body);
  if (!bodyParsed.success) {
    res.status(400).json({ error: bodyParsed.error.message });
    return;
  }

  const data = bodyParsed.data;
  const [report] = await db
    .update(reportsTable)
    .set({
      name: data.name,
      description: data.description ?? null,
      tables: (data.tables ?? []) as any,
      joins: (data.joins ?? []) as any,
      fields: (data.fields ?? []) as any,
      formulas: (data.formulas ?? []) as any,
      filters: (data.filters ?? []) as any,
      sortBy: data.sortBy ?? null,
      sortDir: data.sortDir ?? null,
      limitRows: data.limitRows ?? null,
      updatedAt: new Date(),
    })
    .where(eq(reportsTable.id, paramsParsed.data.id))
    .returning();

  if (!report) {
    res.status(404).json({ error: "Report not found" });
    return;
  }

  res.json({
    ...report,
    createdAt: report.createdAt.toISOString(),
    updatedAt: report.updatedAt.toISOString(),
  });
});

// Delete report
router.delete("/reports/:id", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const parsed = DeleteReportParams.safeParse({ id: parseInt(rawId, 10) });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const deleted = await db
    .delete(reportsTable)
    .where(eq(reportsTable.id, parsed.data.id))
    .returning({ id: reportsTable.id });

  if (!deleted.length) {
    res.status(404).json({ error: "Report not found" });
    return;
  }

  res.status(204).send();
});

// Run a report
router.post("/reports/:id/run", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const paramsParsed = RunReportParams.safeParse({ id: parseInt(rawId, 10) });
  if (!paramsParsed.success) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const [report] = await db
    .select()
    .from(reportsTable)
    .where(eq(reportsTable.id, paramsParsed.data.id));

  if (!report) {
    res.status(404).json({ error: "Report not found" });
    return;
  }

  const options = req.body || {};
  const limit = options.limit ?? report.limitRows ?? 1000;
  const offset = options.offset ?? 0;

  const startMs = Date.now();
  const client = await pool.connect();
  let rowCount = 0;
  let executionMs = 0;
  let success = true;
  let errorMsg: string | null = null;
  let columns: string[] = [];
  let rows: Record<string, unknown>[] = [];
  let sql = "";

  try {
    sql = buildReportSQL(
      {
        tables: (report.tables as any) || [],
        joins: (report.joins as any) || [],
        fields: (report.fields as any) || [],
        formulas: (report.formulas as any) || [],
        filters: (report.filters as any) || [],
        sortBy: report.sortBy,
        sortDir: report.sortDir,
        limitRows: report.limitRows,
      },
      limit,
      offset
    );

    const result = await client.query(sql);
    executionMs = Date.now() - startMs;
    columns = result.fields.map((f) => f.name);
    rows = result.rows;
    rowCount = result.rowCount ?? 0;
  } catch (err: any) {
    executionMs = Date.now() - startMs;
    success = false;
    errorMsg = err instanceof Error ? err.message : String(err);
    req.log.error({ err }, "Report execution error");
  } finally {
    client.release();
  }

  // Record run
  await db.insert(reportRunsTable).values({
    reportId: report.id,
    rowCount,
    executionMs,
    success,
    error: errorMsg,
  });

  if (!success) {
    res.status(400).json({
      columns: [],
      rows: [],
      rowCount: 0,
      executionMs,
      sql,
      error: errorMsg,
    });
    return;
  }

  res.json({ columns, rows, rowCount, executionMs, sql, error: null });
});

// List runs for a report
router.get("/reports/:id/runs", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const parsed = ListReportRunsParams.safeParse({ id: parseInt(rawId, 10) });
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const runs = await db
    .select()
    .from(reportRunsTable)
    .where(eq(reportRunsTable.reportId, parsed.data.id))
    .orderBy(desc(reportRunsTable.executedAt))
    .limit(50);

  res.json(
    runs.map((r) => ({
      ...r,
      executedAt: r.executedAt.toISOString(),
    }))
  );
});

export default router;
