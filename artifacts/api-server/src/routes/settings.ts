import { Router } from "express";
import nodemailer from "nodemailer";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middleware/requireAuth";
import { logActivity } from "../lib/activityLogger";

const router = Router();
const adminOnly = requireRole("Admin");

/* ── GET /settings/smtp ── returns config (never returns password) ───────── */
router.get("/smtp", requireAuth, adminOnly, async (req, res) => {
  const r = await pool.query(
    `SELECT id, host, port, username, from_email, from_name, use_tls, enabled,
            updated_at, updated_by,
            (password <> '') AS has_password
     FROM smtp_settings LIMIT 1`
  );
  res.json(r.rows[0] ?? null);
});

/* ── PUT /settings/smtp ── update config ─────────────────────────────────── */
router.put("/smtp", requireAuth, adminOnly, async (req, res) => {
  const {
    host = "", port = 587, username = "", password,
    fromEmail = "", fromName = "QueryForge",
    useTls = true, enabled = false,
  } = req.body ?? {};

  // If password field is empty/missing, keep existing password
  let pwdClause = "";
  const params: (string | number | boolean)[] = [
    host, Number(port), username, fromEmail, fromName,
    Boolean(useTls), Boolean(enabled), req.session.userId!,
  ];

  if (password && password.trim()) {
    pwdClause = ", password = $9";
    params.push(password.trim());
  }

  const existing = await pool.query("SELECT id FROM smtp_settings LIMIT 1");
  if (existing.rows.length) {
    await pool.query(
      `UPDATE smtp_settings SET
         host=$1, port=$2, username=$3, from_email=$4, from_name=$5,
         use_tls=$6, enabled=$7, updated_at=NOW(), updated_by=$8
         ${pwdClause}
       WHERE id=${existing.rows[0].id}`,
      params
    );
  } else {
    await pool.query(
      `INSERT INTO smtp_settings (host,port,username,from_email,from_name,use_tls,enabled,updated_by,password)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [...params, password?.trim() ?? ""]
    );
  }

  await logActivity({ req, action: "UPDATE_SMTP_SETTINGS", category: "settings", entityType: "smtp" });
  res.json({ ok: true });
});

/* ── POST /settings/smtp/test ── test connection ─────────────────────────── */
router.post("/smtp/test", requireAuth, adminOnly, async (req, res) => {
  const { testEmail } = req.body ?? {};
  if (!testEmail) { res.status(400).json({ error: "testEmail diperlukan" }); return; }

  const r = await pool.query("SELECT * FROM smtp_settings LIMIT 1");
  const cfg = r.rows[0];
  if (!cfg || !cfg.host) {
    res.status(400).json({ error: "Konfigurasi SMTP belum lengkap" }); return;
  }

  try {
    const transporter = nodemailer.createTransport({
      host:   cfg.host,
      port:   Number(cfg.port),
      secure: !cfg.use_tls && Number(cfg.port) === 465,
      ...(cfg.use_tls && Number(cfg.port) !== 465 ? { requireTLS: true } : {}),
      auth:   cfg.username ? { user: cfg.username, pass: cfg.password } : undefined,
      connectionTimeout: 8000,
      socketTimeout:     8000,
    });

    await transporter.verify();
    await transporter.sendMail({
      from:    `"${cfg.from_name}" <${cfg.from_email || cfg.username}>`,
      to:      testEmail,
      subject: "Test Email dari QueryForge",
      html:    `<p>Email test berhasil dikirim dari <strong>QueryForge</strong>.<br>Konfigurasi SMTP Anda berfungsi dengan baik.</p>`,
    });

    await logActivity({ req, action: "TEST_SMTP", category: "settings", details: { testEmail, result: "success" } });
    res.json({ ok: true, message: `Email test berhasil dikirim ke ${testEmail}` });
  } catch (err: any) {
    await logActivity({ req, action: "TEST_SMTP", category: "settings", details: { testEmail, result: "failed", error: err.message } });
    res.status(400).json({ error: `Koneksi SMTP gagal: ${err.message}` });
  }
});

export default router;
