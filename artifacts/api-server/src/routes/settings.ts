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

/* ── GET /settings/gdrive ── return config (never exposes full key) ──────── */
router.get("/gdrive", requireAuth, adminOnly, async (_req, res) => {
  const r = await pool.query(
    `SELECT id, root_folder_id, enabled, updated_at,
            (service_account_json <> '') AS has_credentials
     FROM gdrive_settings LIMIT 1`
  );
  res.json(r.rows[0] ?? null);
});

/* ── PUT /settings/gdrive ── update config ───────────────────────────────── */
router.put("/gdrive", requireAuth, adminOnly, async (req, res) => {
  const { serviceAccountJson, rootFolderId, enabled = false } = req.body ?? {};
  const existing = await pool.query("SELECT id FROM gdrive_settings LIMIT 1");
  if (existing.rows.length) {
    const params: (string | boolean | number)[] = [
      Boolean(enabled),
      (rootFolderId ?? "").trim(),
      req.session.userId!,
    ];
    let jsonClause = "";
    if (serviceAccountJson && serviceAccountJson.trim()) {
      jsonClause = ", service_account_json = $4";
      params.push(serviceAccountJson.trim());
    }
    await pool.query(
      `UPDATE gdrive_settings SET enabled=$1, root_folder_id=$2, updated_at=NOW(), updated_by=$3${jsonClause} WHERE id=${existing.rows[0].id}`,
      params
    );
  } else {
    await pool.query(
      `INSERT INTO gdrive_settings (service_account_json, root_folder_id, enabled, updated_by)
       VALUES ($1, $2, $3, $4)`,
      [
        (serviceAccountJson ?? "").trim(),
        (rootFolderId ?? "").trim(),
        Boolean(enabled),
        req.session.userId!,
      ]
    );
  }
  await logActivity({ req, action: "UPDATE_GDRIVE_SETTINGS", category: "settings", entityType: "gdrive" });
  res.json({ ok: true });
});

/* ── POST /settings/gdrive/test ── test GDrive connection ─────────────────  */
router.post("/gdrive/test", requireAuth, adminOnly, async (req, res) => {
  try {
    const { getGDriveSettings, buildGDriveAuth, listGDriveFolders } = await import("../lib/gdriveSync");
    const cfg = await getGDriveSettings();
    if (!cfg || !cfg.service_account_json || !cfg.root_folder_id) {
      res.status(400).json({ error: "Konfigurasi Google Drive belum lengkap — isi Service Account JSON dan Root Folder ID" });
      return;
    }
    const auth    = buildGDriveAuth(cfg.service_account_json);
    const folders = await listGDriveFolders(auth, cfg.root_folder_id);
    await logActivity({ req, action: "TEST_GDRIVE", category: "settings", details: { result: "success", folderCount: folders.length } });
    res.json({ ok: true, message: `Koneksi berhasil — ${folders.length} subfolder ditemukan di root folder` });
  } catch (err: any) {
    res.status(400).json({ error: `Koneksi gagal: ${err.message}` });
  }
});

export default router;
