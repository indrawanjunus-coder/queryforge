import { Router } from "express";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middleware/requireAuth";
import { logActivity } from "../lib/activityLogger";

const router = Router();
const adminOnly = requireRole("Admin");
function str(v: string | string[]): string { return Array.isArray(v) ? v[0] : v; }

const SYSTEM_ROLES = ["Admin", "Manager", "Analyst", "Viewer"];

// GET /roles
router.get("/", requireAuth, async (req, res) => {
  const r = await pool.query(
    `SELECT r.id, r.role, r."desc",
            COUNT(u.id)::int AS user_count
     FROM roles r LEFT JOIN users u ON u.role_id = r.id
     GROUP BY r.id, r.role, r."desc" ORDER BY r.id`
  );
  res.json(r.rows);
});

// POST /roles
router.post("/", requireAuth, adminOnly, async (req, res) => {
  const { role, desc } = req.body ?? {};
  if (!role?.trim()) { res.status(400).json({ error: "Nama role diperlukan" }); return; }
  try {
    const r = await pool.query(
      `INSERT INTO roles (role, "desc", created_date) VALUES ($1,$2,NOW()) RETURNING *`,
      [role.trim(), desc?.trim() ?? null]
    );
    await logActivity({ req, action: "CREATE_ROLE", category: "role", entityType: "role", entityId: r.rows[0].id, entityName: role.trim() });
    res.status(201).json(r.rows[0]);
  } catch (e: any) {
    if (e.code === "23505") { res.status(400).json({ error: "Nama role sudah ada" }); return; }
    res.status(500).json({ error: e.message });
  }
});

// PUT /roles/:id
router.put("/:id", requireAuth, adminOnly, async (req, res) => {
  const id   = parseInt(str(req.params.id), 10);
  const { role, desc } = req.body ?? {};
  if (!role?.trim()) { res.status(400).json({ error: "Nama role diperlukan" }); return; }

  // Protect system roles name changes
  const cur = await pool.query("SELECT role FROM roles WHERE id=$1", [id]);
  if (!cur.rows[0]) { res.status(404).json({ error: "Role not found" }); return; }
  if (SYSTEM_ROLES.includes(cur.rows[0].role) && cur.rows[0].role !== role.trim()) {
    res.status(403).json({ error: "Nama role sistem tidak bisa diubah" }); return;
  }

  try {
    const r = await pool.query(
      `UPDATE roles SET role=$1, "desc"=$2 WHERE id=$3 RETURNING *`,
      [role.trim(), desc?.trim() ?? null, id]
    );
    await logActivity({ req, action: "UPDATE_ROLE", category: "role", entityType: "role", entityId: id, entityName: role.trim() });
    res.json(r.rows[0]);
  } catch (e: any) {
    if (e.code === "23505") { res.status(400).json({ error: "Nama role sudah ada" }); return; }
    res.status(500).json({ error: e.message });
  }
});

// DELETE /roles/:id
router.delete("/:id", requireAuth, adminOnly, async (req, res) => {
  const id  = parseInt(str(req.params.id), 10);
  const cur = await pool.query("SELECT role FROM roles WHERE id=$1", [id]);
  if (!cur.rows[0]) { res.status(404).json({ error: "Role not found" }); return; }
  if (SYSTEM_ROLES.includes(cur.rows[0].role)) {
    res.status(403).json({ error: "Role sistem tidak bisa dihapus" }); return;
  }
  const used = await pool.query("SELECT id FROM users WHERE role_id=$1 LIMIT 1", [id]);
  if (used.rows.length) {
    res.status(400).json({ error: "Role masih dipakai oleh user, pindahkan dulu" }); return;
  }
  await logActivity({ req, action: "DELETE_ROLE", category: "role", entityType: "role", entityId: id, entityName: cur.rows[0].role });
  await pool.query("DELETE FROM roles WHERE id=$1", [id]);
  res.status(204).send();
});

export default router;
