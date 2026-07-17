import { Router } from "express";
import bcrypt from "bcryptjs";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middleware/requireAuth";
import { logActivity } from "../lib/activityLogger";
import { trySendEmail, tmplWelcome, tmplPasswordChanged } from "../lib/emailService";

const router = Router();
const adminOnly = requireRole("Admin");
function str(v: string | string[]): string { return Array.isArray(v) ? v[0] : v; }

const SYSTEM_USERS = ["admin"];

function appUrl(req: any) {
  return req.headers.origin
    || `${req.protocol}://${req.get("x-forwarded-host") || req.get("host")}`;
}

// ── GET /users ── list all users with role ────────────────────────────────
router.get("/", requireAuth, requireRole("Admin", "Manager"), async (req, res) => {
  const result = await pool.query(
    `SELECT u.id, u.name, u.username, u.email, u.role_id, r.role,
            u.created_date, u.updated_date
     FROM users u JOIN roles r ON u.role_id = r.id
     ORDER BY r.id, u.name`
  );
  res.json(result.rows);
});

// ── GET /users/:id ── single user ─────────────────────────────────────────
router.get("/:id", requireAuth, adminOnly, async (req, res) => {
  const id = parseInt(str(req.params.id), 10);
  const r = await pool.query(
    `SELECT u.id, u.name, u.username, u.email, u.role_id, r.role
     FROM users u JOIN roles r ON u.role_id = r.id WHERE u.id = $1`,
    [id]
  );
  if (!r.rows[0]) { res.status(404).json({ error: "User not found" }); return; }
  res.json(r.rows[0]);
});

// ── POST /users ── create user ────────────────────────────────────────────
router.post("/", requireAuth, adminOnly, async (req, res) => {
  const { name, username, password, roleId, email } = req.body ?? {};
  if (!name || !username || !password || !roleId) {
    res.status(400).json({ error: "name, username, password, roleId diperlukan" }); return;
  }
  if (!/^[a-z0-9._-]+$/.test(username)) {
    res.status(400).json({ error: "Username hanya boleh huruf kecil, angka, titik, underscore, strip" }); return;
  }
  const emailVal = email?.trim() || null;
  try {
    const hash = bcrypt.hashSync(password, 10);
    const r = await pool.query(
      `INSERT INTO users (name, username, password_hash, role_id, email, created_date, updated_date)
       VALUES ($1,$2,$3,$4,$5,NOW(),NOW()) RETURNING id, name, username, role_id, email`,
      [name.trim(), username.trim(), hash, roleId, emailVal]
    );
    const newUser = r.rows[0];

    // Send welcome email if email provided
    if (emailVal) {
      await trySendEmail({
        to: emailVal,
        subject: "Akun QueryForge Anda Telah Dibuat",
        html: tmplWelcome(name.trim(), username.trim(), password, `${appUrl(req)}/`),
      }, { silent: true });
    }

    await logActivity({ req, action: "CREATE_USER", category: "user", entityType: "user", entityId: newUser.id, entityName: name.trim() });
    res.status(201).json(newUser);
  } catch (e: any) {
    if (e.code === "23505") { res.status(400).json({ error: "Username atau email sudah dipakai" }); return; }
    res.status(500).json({ error: e.message });
  }
});

// ── PUT /users/:id ── update name / username / role / email ───────────────
router.put("/:id", requireAuth, adminOnly, async (req, res) => {
  const id = parseInt(str(req.params.id), 10);
  const { name, username, roleId, email } = req.body ?? {};
  if (!name || !username || !roleId) {
    res.status(400).json({ error: "name, username, roleId diperlukan" }); return;
  }
  if (!/^[a-z0-9._-]+$/.test(username)) {
    res.status(400).json({ error: "Username tidak valid" }); return;
  }
  const emailVal = email?.trim() || null;
  try {
    const r = await pool.query(
      `UPDATE users SET name=$1, username=$2, role_id=$3, email=$4, updated_date=NOW()
       WHERE id=$5 RETURNING id, name, username, role_id, email`,
      [name.trim(), username.trim(), roleId, emailVal, id]
    );
    if (!r.rows[0]) { res.status(404).json({ error: "User not found" }); return; }
    await logActivity({ req, action: "UPDATE_USER", category: "user", entityType: "user", entityId: id, entityName: r.rows[0].name });
    res.json(r.rows[0]);
  } catch (e: any) {
    if (e.code === "23505") { res.status(400).json({ error: "Username atau email sudah dipakai" }); return; }
    res.status(500).json({ error: e.message });
  }
});

// ── DELETE /users/:id ─────────────────────────────────────────────────────
router.delete("/:id", requireAuth, adminOnly, async (req, res) => {
  const id = parseInt(str(req.params.id), 10);
  if (id === req.session.userId) {
    res.status(400).json({ error: "Tidak bisa menghapus akun sendiri" }); return;
  }
  const check = await pool.query("SELECT username FROM users WHERE id=$1", [id]);
  if (!check.rows[0]) { res.status(404).json({ error: "User not found" }); return; }
  if (SYSTEM_USERS.includes(check.rows[0].username)) {
    res.status(403).json({ error: "Tidak bisa menghapus user sistem" }); return;
  }
  await logActivity({ req, action: "DELETE_USER", category: "user", entityType: "user", entityId: id, entityName: check.rows[0].username });
  await pool.query("DELETE FROM report_assignments WHERE user_id=$1", [id]);
  await pool.query("DELETE FROM users WHERE id=$1", [id]);
  res.status(204).send();
});

// ── POST /users/:id/reset-password ────────────────────────────────────────
router.post("/:id/reset-password", requireAuth, async (req, res) => {
  const id    = parseInt(str(req.params.id), 10);
  const isSelf = id === req.session.userId;
  const isAdm  = req.session.userRole === "Admin";

  if (!isSelf && !isAdm) {
    res.status(403).json({ error: "Hanya Admin atau diri sendiri yang bisa reset password" }); return;
  }

  const { newPassword, currentPassword } = req.body ?? {};
  if (!newPassword || newPassword.length < 6) {
    res.status(400).json({ error: "Password minimal 6 karakter" }); return;
  }

  if (isSelf && !isAdm) {
    if (!currentPassword) { res.status(400).json({ error: "Password lama diperlukan" }); return; }
    const r = await pool.query("SELECT password_hash FROM users WHERE id=$1", [id]);
    const ok = r.rows[0] && bcrypt.compareSync(currentPassword, r.rows[0].password_hash);
    if (!ok) { res.status(400).json({ error: "Password lama salah" }); return; }
  }

  const hash = bcrypt.hashSync(newPassword, 10);
  await pool.query("UPDATE users SET password_hash=$1, updated_date=NOW() WHERE id=$2", [hash, id]);

  // Send notification email to the user (if they have an email and admin is resetting)
  if (isAdm && !isSelf) {
    const userRow = await pool.query("SELECT name, email FROM users WHERE id=$1", [id]);
    const u = userRow.rows[0];
    if (u?.email) {
      await trySendEmail({
        to:      u.email,
        subject: "Password QueryForge Anda Telah Direset",
        html:    tmplPasswordChanged(u.name, newPassword, `${appUrl(req)}/`),
      }, { silent: true });
    }
  }

  await logActivity({ req, action: "RESET_PASSWORD", category: "user", entityType: "user", entityId: id, details: { isSelf, byAdmin: isAdm } });
  res.json({ ok: true });
});

// ── GET /users/:id/reports ── assigned reports for this user ──────────────
router.get("/:id/reports", requireAuth, requireRole("Admin", "Manager"), async (req, res) => {
  const id = parseInt(str(req.params.id), 10);
  const r  = await pool.query(
    `SELECT r.id, r.name, r.description,
            (SELECT ra2.id FROM report_assignments ra2 WHERE ra2.report_id=r.id AND ra2.user_id=$1 LIMIT 1) IS NOT NULL AS assigned
     FROM reports r ORDER BY r.name`,
    [id]
  );
  res.json(r.rows);
});

// ── PUT /users/:id/reports ── set assigned reports ────────────────────────
router.put("/:id/reports", requireAuth, requireRole("Admin", "Manager"), async (req, res) => {
  const id       = parseInt(str(req.params.id), 10);
  const reportIds: number[] = req.body.reportIds ?? [];
  const assignedBy = req.session.userId!;

  await pool.query("DELETE FROM report_assignments WHERE user_id=$1", [id]);
  for (const rid of reportIds) {
    await pool.query(
      `INSERT INTO report_assignments (report_id, user_id, assigned_by) VALUES ($1,$2,$3)
       ON CONFLICT DO NOTHING`,
      [rid, id, assignedBy]
    );
  }
  await logActivity({ req, action: "UPDATE_USER_REPORTS", category: "user", entityType: "user", entityId: id, details: { reportCount: reportIds.length } });
  res.json({ ok: true });
});

export default router;
