import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { pool } from "@workspace/db";
import { logActivity } from "../lib/activityLogger";
import { trySendEmail, tmplPasswordReset } from "../lib/emailService";

const router = Router();

/* helper: build app base URL from request */
function appUrl(req: any) {
  return req.headers.origin
    || `${req.protocol}://${req.get("x-forwarded-host") || req.get("host")}`;
}

// GET /auth/me
router.get("/me", (req, res) => {
  if (!req.session?.userId) { res.status(401).json({ error: "Not authenticated" }); return; }
  res.json({
    id: req.session.userId, name: req.session.userName,
    username: req.session.username, role: req.session.userRole,
  });
});

// POST /auth/login
router.post("/login", async (req, res) => {
  const { username, password } = req.body ?? {};
  if (!username || !password) { res.status(400).json({ error: "Username dan password wajib diisi" }); return; }
  try {
    const result = await pool.query<{
      id: number; name: string; username: string;
      password_hash: string; role: string; role_id: number;
    }>(
      `SELECT u.id, u.name, u.username, u.password_hash, r.role, u.role_id
       FROM users u JOIN roles r ON u.role_id = r.id WHERE u.username = $1`,
      [username]
    );
    const user = result.rows[0];
    if (!user || !user.password_hash) {
      await logActivity({ req, action: "LOGIN_FAILED", category: "auth", details: { username }, entityType: "auth" });
      res.status(401).json({ error: "Username atau password salah" }); return;
    }
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      await logActivity({ req, action: "LOGIN_FAILED", category: "auth", details: { username }, entityType: "auth" });
      res.status(401).json({ error: "Username atau password salah" }); return;
    }
    req.session.userId   = user.id;
    req.session.userName = user.name;
    req.session.username = user.username;
    req.session.userRole = user.role;
    await logActivity({ req, userId: user.id, userName: user.name, action: "LOGIN", category: "auth", entityType: "auth" });
    res.json({ user: { id: user.id, name: user.name, username: user.username, role: user.role, roleId: user.role_id } });
  } catch (err) { console.error(err); res.status(500).json({ error: "Server error" }); }
});

// POST /auth/logout
router.post("/logout", async (req, res) => {
  await logActivity({ req, action: "LOGOUT", category: "auth", entityType: "auth" });
  req.session.destroy(() => { res.clearCookie("connect.sid"); res.json({ ok: true }); });
});

/* ─────────────────────────────────────────────────────────────────────────
   POST /auth/forgot-password
   Body: { email }
   Creates a reset token and emails the user a reset link.
   Always returns 200 (don't reveal whether email exists).
──────────────────────────────────────────────────────────────────────────── */
router.post("/forgot-password", async (req, res) => {
  const { email } = req.body ?? {};
  if (!email?.trim()) { res.status(400).json({ error: "Email wajib diisi" }); return; }

  try {
    const r = await pool.query(
      `SELECT u.id, u.name, u.email FROM users u WHERE LOWER(u.email) = LOWER($1) LIMIT 1`,
      [email.trim()]
    );
    const user = r.rows[0];

    if (user) {
      // Invalidate any existing unused tokens for this user
      await pool.query(
        `UPDATE password_reset_tokens SET used_at = NOW()
         WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()`,
        [user.id]
      );

      // Create new token (expires 24h)
      const token     = crypto.randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await pool.query(
        `INSERT INTO password_reset_tokens (user_id, token, expires_at) VALUES ($1,$2,$3)`,
        [user.id, token, expiresAt]
      );

      const resetUrl = `${appUrl(req)}/reset-password?token=${token}`;
      const { tmplPasswordReset: tpl } = await import("../lib/emailService");
      await trySendEmail({
        to:      user.email,
        subject: "Reset Password QueryForge",
        html:    tpl(user.name, resetUrl),
      }, { silent: true });

      await logActivity({
        req, userId: user.id, userName: user.name,
        action: "FORGOT_PASSWORD", category: "auth",
        entityType: "auth", details: { email: user.email },
      });
    }

    // Always return 200 to avoid email enumeration
    res.json({ ok: true, message: "Jika email terdaftar, link reset password akan dikirimkan." });
  } catch (err: any) {
    console.error("[forgot-password]", err);
    res.status(500).json({ error: "Server error" });
  }
});

/* ─────────────────────────────────────────────────────────────────────────
   GET /auth/validate-reset-token/:token
   Returns { valid: true, name } or { valid: false, reason }
──────────────────────────────────────────────────────────────────────────── */
router.get("/validate-reset-token/:token", async (req, res) => {
  const { token } = req.params;
  if (!token) { res.json({ valid: false, reason: "Token tidak ditemukan" }); return; }

  const r = await pool.query(
    `SELECT prt.id, prt.expires_at, prt.used_at, u.name
     FROM password_reset_tokens prt
     JOIN users u ON u.id = prt.user_id
     WHERE prt.token = $1`,
    [token]
  );
  const row = r.rows[0];
  if (!row)                        { res.json({ valid: false, reason: "Link tidak valid" }); return; }
  if (row.used_at)                 { res.json({ valid: false, reason: "Link ini sudah digunakan" }); return; }
  if (new Date(row.expires_at) < new Date()) {
                                     res.json({ valid: false, reason: "Link sudah kedaluwarsa (24 jam)" }); return; }
  res.json({ valid: true, name: row.name });
});

/* ─────────────────────────────────────────────────────────────────────────
   POST /auth/reset-password
   Body: { token, newPassword }
──────────────────────────────────────────────────────────────────────────── */
router.post("/reset-password", async (req, res) => {
  const { token, newPassword } = req.body ?? {};
  if (!token || !newPassword || newPassword.length < 6) {
    res.status(400).json({ error: "Token dan password baru (min 6 karakter) diperlukan" }); return;
  }

  try {
    const r = await pool.query(
      `SELECT prt.id, prt.expires_at, prt.used_at, prt.user_id, u.name
       FROM password_reset_tokens prt
       JOIN users u ON u.id = prt.user_id
       WHERE prt.token = $1`,
      [token]
    );
    const row = r.rows[0];
    if (!row)                        { res.status(400).json({ error: "Link tidak valid" }); return; }
    if (row.used_at)                 { res.status(400).json({ error: "Link ini sudah digunakan" }); return; }
    if (new Date(row.expires_at) < new Date()) {
                                       res.status(400).json({ error: "Link sudah kedaluwarsa" }); return; }

    const hash = bcrypt.hashSync(newPassword, 10);
    await pool.query("UPDATE users SET password_hash=$1, updated_date=NOW() WHERE id=$2", [hash, row.user_id]);
    await pool.query("UPDATE password_reset_tokens SET used_at=NOW() WHERE id=$1", [row.id]);

    await logActivity({
      req, userId: row.user_id, userName: row.name,
      action: "RESET_PASSWORD_SELF", category: "auth",
      entityType: "auth",
    });

    res.json({ ok: true, message: "Password berhasil diubah. Silakan login." });
  } catch (err: any) {
    console.error("[reset-password]", err);
    res.status(500).json({ error: "Server error" });
  }
});

export default router;
