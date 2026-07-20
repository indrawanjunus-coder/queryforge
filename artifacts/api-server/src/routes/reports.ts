import { Router } from "express";
import { eq, desc, count, inArray } from "drizzle-orm";
import { db, pool, reportsTable, reportRunsTable } from "@workspace/db";
import {
  CreateReportBody, UpdateReportBody,
  GetReportParams, UpdateReportParams, DeleteReportParams,
  RunReportParams, ListReportRunsParams,
} from "@workspace/api-zod";
import { buildReportSQL } from "../lib/queryBuilder";
import { requireAuth, requireRole } from "../middleware/requireAuth";
import { logActivity } from "../lib/activityLogger";

const router = Router();
const canManage = requireRole("Admin", "Manager");

function str(v: string | string[]): string { return Array.isArray(v) ? v[0] : v; }
function fmt(r: any) {
  return { ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() };
}

async function visibleReportIds(userId: number, role: string): Promise<number[] | "all"> {
  if (role === "Admin" || role === "Manager") return "all";
  const rows = await pool.query<{ report_id: number }>(
    `SELECT report_id FROM report_assignments WHERE user_id = $1`, [userId]
  );
  return rows.rows.map(r => r.report_id);
}

// List reports
router.get("/", requireAuth, async (req, res): Promise<void> => {
  const ids = await visibleReportIds(req.session.userId!, req.session.userRole!);
  let reports: any[];
  if (ids === "all") {
    reports = await db.select().from(reportsTable).orderBy(desc(reportsTable.updatedAt));
  } else if (ids.length === 0) {
    res.json([]); return;
  } else {
    reports = await db.select().from(reportsTable)
      .where(inArray(reportsTable.id, ids))
      .orderBy(desc(reportsTable.updatedAt));
  }
  res.json(reports.map(fmt));
});

// Summary
router.get("/summary", requireAuth, async (req, res): Promise<void> => {
  const ids = await visibleReportIds(req.session.userId!, req.session.userRole!);
  const [totalReportsResult] = await db.select({ count: count() }).from(reportsTable);
  const [totalRunsResult]    = await db.select({ count: count() }).from(reportRunsTable);

  let recentReports: any[];
  if (ids === "all") {
    recentReports = await db.select().from(reportsTable).orderBy(desc(reportsTable.updatedAt)).limit(5);
  } else if (ids.length === 0) {
    recentReports = [];
  } else {
    recentReports = await db.select().from(reportsTable)
      .where(inArray(reportsTable.id, ids))
      .orderBy(desc(reportsTable.updatedAt)).limit(5);
  }
  res.json({
    totalReports: Number(totalReportsResult.count),
    totalRuns:    Number(totalRunsResult.count),
    recentReports: recentReports.map(fmt),
  });
});

// Get single
router.get("/:id", requireAuth, async (req, res): Promise<void> => {
  const parsed = GetReportParams.safeParse({ id: parseInt(str(req.params.id), 10) });
  if (!parsed.success) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [report] = await db.select().from(reportsTable).where(eq(reportsTable.id, parsed.data.id));
  if (!report) { res.status(404).json({ error: "Report not found" }); return; }

  const ids = await visibleReportIds(req.session.userId!, req.session.userRole!);
  if (ids !== "all" && !ids.includes(report.id)) { res.status(403).json({ error: "Access denied" }); return; }
  res.json(fmt(report));
});

// Create
router.post("/", requireAuth, canManage, async (req, res): Promise<void> => {
  const parsed = CreateReportBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.message }); return; }
  const d = parsed.data;
  const [report] = await db.insert(reportsTable).values({
    name: d.name, description: d.description ?? null,
    tables: (d.tables ?? []) as any, joins: (d.joins ?? []) as any,
    fields: (d.fields ?? []) as any, formulas: (d.formulas ?? []) as any,
    filters: (d.filters ?? []) as any,
    runtimeFilters: ((d as any).runtimeFilters ?? []) as any,
    sortBy: d.sortBy ?? null, sortDir: d.sortDir ?? null, limitRows: d.limitRows ?? null,
  }).returning();
  await logActivity({ req, action: "CREATE_REPORT", category: "report", entityType: "report", entityId: report.id, entityName: report.name });
  res.status(201).json(fmt(report));
});

// Update
router.put("/:id", requireAuth, canManage, async (req, res): Promise<void> => {
  const paramsParsed = UpdateReportParams.safeParse({ id: parseInt(str(req.params.id), 10) });
  if (!paramsParsed.success) { res.status(400).json({ error: "Invalid ID" }); return; }
  const bodyParsed = UpdateReportBody.safeParse(req.body);
  if (!bodyParsed.success) { res.status(400).json({ error: bodyParsed.error.message }); return; }
  const d = bodyParsed.data;
  const [report] = await db.update(reportsTable).set({
    name: d.name, description: d.description ?? null,
    tables: (d.tables ?? []) as any, joins: (d.joins ?? []) as any,
    fields: (d.fields ?? []) as any, formulas: (d.formulas ?? []) as any,
    filters: (d.filters ?? []) as any,
    runtimeFilters: ((d as any).runtimeFilters ?? []) as any,
    sortBy: d.sortBy ?? null, sortDir: d.sortDir ?? null, limitRows: d.limitRows ?? null,
    updatedAt: new Date(),
  }).where(eq(reportsTable.id, paramsParsed.data.id)).returning();
  if (!report) { res.status(404).json({ error: "Report not found" }); return; }
  await logActivity({ req, action: "UPDATE_REPORT", category: "report", entityType: "report", entityId: report.id, entityName: report.name });
  res.json(fmt(report));
});

// Delete
router.delete("/:id", requireAuth, canManage, async (req, res): Promise<void> => {
  const parsed = DeleteReportParams.safeParse({ id: parseInt(str(req.params.id), 10) });
  if (!parsed.success) { res.status(400).json({ error: "Invalid ID" }); return; }
  const deleted = await db.delete(reportsTable).where(eq(reportsTable.id, parsed.data.id)).returning({ id: reportsTable.id, name: reportsTable.name });
  if (!deleted.length) { res.status(404).json({ error: "Report not found" }); return; }
  await logActivity({ req, action: "DELETE_REPORT", category: "report", entityType: "report", entityId: deleted[0].id, entityName: deleted[0].name });
  res.status(204).send();
});

// Run
router.post("/:id/run", requireAuth, async (req, res): Promise<void> => {
  const paramsParsed = RunReportParams.safeParse({ id: parseInt(str(req.params.id), 10) });
  if (!paramsParsed.success) { res.status(400).json({ error: "Invalid ID" }); return; }

  const [report] = await db.select().from(reportsTable).where(eq(reportsTable.id, paramsParsed.data.id));
  if (!report) { res.status(404).json({ error: "Report not found" }); return; }

  const ids = await visibleReportIds(req.session.userId!, req.session.userRole!);
  if (ids !== "all" && !ids.includes(report.id)) { res.status(403).json({ error: "Access denied" }); return; }

  const options = req.body || {};
  const limit  = options.limit ?? report.limitRows ?? 1000;
  const offset = options.offset ?? 0;

  const dateFilter = {
    tableAlias:  options.dateFilterAlias   as string | undefined,
    columnName:  options.dateFilterColumn  as string | undefined,
    filterType:  options.dateFilterType    as string | undefined,
    dateFrom:    options.dateFrom          as string | undefined,
    dateTo:      options.dateTo            as string | undefined,
    dateMonth:   options.dateMonth         as number | undefined,
    dateYear:    options.dateYear          as number | undefined,
  };

  const runtimeFilterValues = Array.isArray(options.runtimeFilterValues)
    ? options.runtimeFilterValues
    : undefined;

  const startMs = Date.now();
  const client  = await pool.connect();
  let rowCount = 0, executionMs = 0;
  let success = true, errorMsg: string | null = null;
  let columns: string[] = [], rows: Record<string, unknown>[] = [], sql = "";

  try {
    sql = buildReportSQL(
      {
        tables:    (report.tables   as any) || [],
        joins:     (report.joins    as any) || [],
        fields:    (report.fields   as any) || [],
        formulas:  (report.formulas as any) || [],
        filters:   (report.filters  as any) || [],
        sortBy:    report.sortBy,
        sortDir:   report.sortDir,
        limitRows: report.limitRows,
      },
      limit, offset, dateFilter, runtimeFilterValues
    );
    const result = await client.query(sql);
    executionMs = Date.now() - startMs;
    columns  = result.fields.map(f => f.name);
    rows     = result.rows;
    rowCount = result.rowCount ?? 0;
  } catch (err: any) {
    executionMs = Date.now() - startMs;
    success   = false;
    errorMsg  = err instanceof Error ? err.message : String(err);
    req.log.error({ err }, "Report execution error");
  } finally {
    client.release();
  }

  await db.insert(reportRunsTable).values({ reportId: report.id, rowCount, executionMs, success, error: errorMsg });
  await logActivity({ req, action: "RUN_REPORT", category: "report", entityType: "report", entityId: report.id, entityName: report.name, details: { rowCount, executionMs, success } });

  if (!success) {
    res.status(400).json({ columns: [], rows: [], rowCount: 0, executionMs, sql, error: errorMsg }); return;
  }
  res.json({ columns, rows, rowCount, executionMs, sql, error: null });
});

// Get layout config
router.get("/:id/layout", requireAuth, async (req, res): Promise<void> => {
  const id = parseInt(str(req.params.id), 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }

  const result = await pool.query<{ layout_config: any }>(
    `SELECT layout_config FROM reports WHERE id = $1`, [id]
  );
  if (!result.rows.length) { res.status(404).json({ error: "Report not found" }); return; }

  // Same visibility check as GET /:id
  const ids = await visibleReportIds(req.session.userId!, req.session.userRole!);
  if (ids !== "all" && !ids.includes(id)) { res.status(403).json({ error: "Access denied" }); return; }

  res.json({ layoutConfig: result.rows[0].layout_config });
});

// Save layout config
router.put("/:id/layout", requireAuth, canManage, async (req, res): Promise<void> => {
  const id = parseInt(str(req.params.id), 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid ID" }); return; }
  const layoutConfig = req.body?.layoutConfig ?? null;
  const result = await pool.query(
    `UPDATE reports SET layout_config = $1, updated_at = NOW() WHERE id = $2 RETURNING id`,
    [layoutConfig !== null ? JSON.stringify(layoutConfig) : null, id]
  );
  if (!result.rowCount) { res.status(404).json({ error: "Report not found" }); return; }
  await logActivity({ req, action: "UPDATE_REPORT_LAYOUT", category: "report", entityType: "report", entityId: id, details: { hasLayout: !!layoutConfig } });
  res.json({ ok: true });
});

// List runs
router.get("/:id/runs", requireAuth, async (req, res): Promise<void> => {
  const parsed = ListReportRunsParams.safeParse({ id: parseInt(str(req.params.id), 10) });
  if (!parsed.success) { res.status(400).json({ error: "Invalid ID" }); return; }
  const runs = await db.select().from(reportRunsTable)
    .where(eq(reportRunsTable.reportId, parsed.data.id))
    .orderBy(desc(reportRunsTable.executedAt)).limit(50);
  res.json(runs.map(r => ({ ...r, executedAt: r.executedAt.toISOString() })));
});

// Get assignments
router.get("/:id/assignments", requireAuth, requireRole("Admin", "Manager"), async (req, res): Promise<void> => {
  const reportId = parseInt(str(req.params.id), 10);
  const rows = await pool.query(
    `SELECT ra.id, ra.user_id, u.name, u.username, r.role,
            ra.assigned_by, ab.name AS assigned_by_name, ra.assigned_at
     FROM report_assignments ra
     JOIN users u  ON u.id  = ra.user_id
     JOIN roles r  ON r.id  = u.role_id
     LEFT JOIN users ab ON ab.id = ra.assigned_by
     WHERE ra.report_id = $1 ORDER BY ra.assigned_at DESC`,
    [reportId]
  );
  res.json(rows.rows);
});

// Update assignments
router.put("/:id/assign", requireAuth, requireRole("Admin", "Manager"), async (req, res): Promise<void> => {
  const reportId   = parseInt(str(req.params.id), 10);
  const userIds: number[] = req.body.userIds ?? [];
  const assignedBy = req.session.userId!;
  await pool.query(`DELETE FROM report_assignments WHERE report_id = $1`, [reportId]);
  for (const uid of userIds) {
    await pool.query(
      `INSERT INTO report_assignments (report_id, user_id, assigned_by) VALUES ($1,$2,$3)`,
      [reportId, uid, assignedBy]
    );
  }
  await logActivity({ req, action: "ASSIGN_REPORT", category: "report", entityType: "report", entityId: reportId, details: { userIds } });
  res.json({ ok: true });
});

export default router;
