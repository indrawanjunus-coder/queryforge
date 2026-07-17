import { Router } from "express";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middleware/requireAuth";

const router = Router();

/* ── GET /logs ─────────────────────────────────────────────────────────────
   Query params:
     page       (default 1)
     limit      (default 50, max 200)
     category   (auth|report|user|role|database|settings|system)
     userId     (number)
     action     (exact string)
     search     (entity_name ILIKE)
     dateFrom   (ISO date)
     dateTo     (ISO date)
──────────────────────────────────────────────────────────────────────────── */
router.get("/", requireAuth, requireRole("Admin"), async (req, res) => {
  const page     = Math.max(1, parseInt(req.query.page  as string) || 1);
  const limit    = Math.min(200, Math.max(1, parseInt(req.query.limit as string) || 50));
  const offset   = (page - 1) * limit;

  const conditions: string[] = [];
  const params:     unknown[] = [];
  let p = 1;

  const add = (clause: string, val: unknown) => {
    conditions.push(clause.replace("?", `$${p++}`));
    params.push(val);
  };

  if (req.query.category) add(`category = ?`, req.query.category);
  if (req.query.userId)   add(`user_id  = ?`, parseInt(req.query.userId as string));
  if (req.query.action)   add(`action   = ?`, req.query.action);
  if (req.query.search)   add(`entity_name ILIKE ?`, `%${req.query.search}%`);
  if (req.query.dateFrom) add(`created_at >= ?`, req.query.dateFrom);
  if (req.query.dateTo)   add(`created_at <  ?::date + INTERVAL '1 day'`, req.query.dateTo);

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const [dataRes, countRes] = await Promise.all([
    pool.query(
      `SELECT id, user_id, user_name, action, category, entity_type, entity_id,
              entity_name, details, ip_address, created_at
       FROM activity_logs ${where}
       ORDER BY created_at DESC
       LIMIT $${p++} OFFSET $${p++}`,
      [...params, limit, offset]
    ),
    pool.query(`SELECT COUNT(*)::int AS total FROM activity_logs ${where}`, params),
  ]);

  res.json({
    logs:  dataRes.rows,
    total: countRes.rows[0].total,
    page,
    limit,
    totalPages: Math.ceil(countRes.rows[0].total / limit),
  });
});

/* ── GET /logs/summary ── counts by category for last 24h ───────────────── */
router.get("/summary", requireAuth, requireRole("Admin"), async (req, res) => {
  const r = await pool.query(`
    SELECT category, COUNT(*)::int AS count
    FROM activity_logs
    WHERE created_at >= NOW() - INTERVAL '24 hours'
    GROUP BY category ORDER BY count DESC
  `);
  const total = await pool.query("SELECT COUNT(*)::int AS total FROM activity_logs");
  res.json({ byCategory: r.rows, total24h: r.rows.reduce((s: number, r: any) => s + r.count, 0), totalAll: total.rows[0].total });
});

/* ── GET /logs/users ── distinct users who have logs (for filter) ────────── */
router.get("/users", requireAuth, requireRole("Admin"), async (req, res) => {
  const r = await pool.query(
    `SELECT DISTINCT user_id, user_name FROM activity_logs
     WHERE user_id IS NOT NULL ORDER BY user_name`
  );
  res.json(r.rows);
});

export default router;
