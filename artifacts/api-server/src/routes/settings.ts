import { Router } from "express";
import nodemailer from "nodemailer";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middleware/requireAuth";
import { logActivity } from "../lib/activityLogger";

const router = Router();
const adminOnly = requireRole("Admin");

/* ── Ensure hana_settings table exists (idempotent) ─────────────────────── */
async function ensureHanaTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hana_settings (
      id         SERIAL PRIMARY KEY,
      host       TEXT NOT NULL DEFAULT '',
      port       INTEGER NOT NULL DEFAULT 30015,
      username   TEXT NOT NULL DEFAULT '',
      password   TEXT NOT NULL DEFAULT '',
      database   TEXT NOT NULL DEFAULT '',
      encrypt    BOOLEAN NOT NULL DEFAULT true,
      validate_cert BOOLEAN NOT NULL DEFAULT false,
      enabled    BOOLEAN NOT NULL DEFAULT false,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by INTEGER
    )
  `);
}
void ensureHanaTable();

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

/* ── GET /settings/hana ─────────────────────────────────────────────────── */
router.get("/hana", requireAuth, adminOnly, async (_req, res) => {
  try {
    await ensureHanaTable();
    const r = await pool.query(
      `SELECT id, host, port, username, database, encrypt, validate_cert, enabled, updated_at,
              (password <> '') AS has_password
       FROM hana_settings LIMIT 1`
    );
    res.json(r.rows[0] ?? null);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/* ── PUT /settings/hana ─────────────────────────────────────────────────── */
router.put("/hana", requireAuth, adminOnly, async (req, res) => {
  const {
    host = "", port = 30015, username = "", password,
    database = "", encrypt = true, validateCert = false, enabled = false,
  } = req.body ?? {};

  try {
    await ensureHanaTable();
    const existing = await pool.query("SELECT id FROM hana_settings LIMIT 1");
    const params: (string | number | boolean)[] = [
      (host as string).trim(), Number(port), (username as string).trim(),
      (database as string).trim(), Boolean(encrypt), Boolean(validateCert),
      Boolean(enabled), req.session.userId!,
    ];

    if (existing.rows.length) {
      let pwdClause = "";
      if (password && (password as string).trim()) {
        pwdClause = ", password=$9";
        params.push((password as string).trim());
      }
      await pool.query(
        `UPDATE hana_settings
         SET host=$1, port=$2, username=$3, database=$4, encrypt=$5,
             validate_cert=$6, enabled=$7, updated_at=NOW(), updated_by=$8
             ${pwdClause}
         WHERE id=${existing.rows[0].id}`,
        params
      );
    } else {
      await pool.query(
        `INSERT INTO hana_settings
           (host, port, username, database, encrypt, validate_cert, enabled, updated_by, password)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [...params, (password as string | undefined)?.trim() ?? ""]
      );
    }

    await logActivity({ req, action: "UPDATE_HANA_SETTINGS", category: "settings", entityType: "hana" });
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

/* ── POST /settings/hana/test ───────────────────────────────────────────── */
router.post("/hana/test", requireAuth, adminOnly, async (req, res) => {
  try {
    await ensureHanaTable();
    const r = await pool.query("SELECT * FROM hana_settings LIMIT 1");
    const cfg = r.rows[0];
    if (!cfg || !cfg.host || !cfg.username) {
      res.status(400).json({ error: "Konfigurasi HANA belum lengkap — isi Host dan Username" });
      return;
    }

    const hdb = await import("hdb");
    const client = (hdb as any).default
      ? (hdb as any).default.createClient({
          host:    cfg.host,
          port:    Number(cfg.port),
          user:    cfg.username,
          password: cfg.password,
          ...(cfg.database ? { databaseName: cfg.database } : {}),
          encrypt: cfg.encrypt,
          sslValidateCertificate: cfg.validate_cert,
        })
      : (hdb as any).createClient({
          host:    cfg.host,
          port:    Number(cfg.port),
          user:    cfg.username,
          password: cfg.password,
          ...(cfg.database ? { databaseName: cfg.database } : {}),
          encrypt: cfg.encrypt,
          sslValidateCertificate: cfg.validate_cert,
        });

    await new Promise<void>((resolve, reject) => {
      client.connect((err: any) => {
        if (err) return reject(err);
        resolve();
      });
    });

    // Run a trivial HANA query to confirm session is live
    const result: any = await new Promise((resolve, reject) => {
      client.exec("SELECT 1 AS n FROM DUMMY", (err: any, rows: any) => {
        if (err) return reject(err);
        resolve(rows);
      });
    });

    client.disconnect();
    await logActivity({ req, action: "TEST_HANA", category: "settings", details: { result: "success" } });
    res.json({ ok: true, message: `Koneksi ke SAP HANA berhasil (${cfg.host}:${cfg.port})` });
  } catch (err: any) {
    await logActivity({ req, action: "TEST_HANA", category: "settings", details: { result: "failed", error: err.message } });
    res.status(400).json({ error: `Koneksi HANA gagal: ${err.message}` });
  }
});

/* ── POST /settings/backup ── pg_dump + git commit + push ───────────────── */
router.post("/backup", requireAuth, adminOnly, async (req, res) => {
  const { execSync } = await import("child_process");
  const fs            = await import("fs");
  const path          = await import("path");

  const repoRoot  = path.resolve("../../");                 // workspace root
  const backupDir = path.join(repoRoot, "backups");
  const timestamp = new Date().toISOString()
    .replace(/T/, "_").replace(/:/g, "-").slice(0, 19);
  const filename  = `db-${timestamp}.sql`;
  const filepath  = path.join(backupDir, filename);

  try {
    // ── 1. pg_dump ──────────────────────────────────────────
    fs.mkdirSync(backupDir, { recursive: true });
    execSync(
      `pg_dump "$DATABASE_URL" --no-password --format=plain --encoding=UTF8 --file="${filepath}"`,
      { env: { ...process.env }, stdio: "pipe" }
    );
    const stat = fs.statSync(filepath);
    const sizeMB = (stat.size / 1024 / 1024).toFixed(2);

    // ── 2. Prune: keep last 30 backups ──────────────────────
    const files = fs.readdirSync(backupDir)
      .filter(f => f.startsWith("db-") && f.endsWith(".sql"))
      .sort().reverse();
    for (const old of files.slice(30)) {
      fs.unlinkSync(path.join(backupDir, old));
    }

    // ── 3. git commit ───────────────────────────────────────
    execSync(`git -C "${repoRoot}" config user.email "backup@queryforge.local"`, { stdio: "pipe" });
    execSync(`git -C "${repoRoot}" config user.name "QueryForge Backup"`,        { stdio: "pipe" });
    execSync(`git -C "${repoRoot}" add backups/`,                                { stdio: "pipe" });

    let committed = false;
    try {
      execSync(`git -C "${repoRoot}" commit -m "backup: ${filename}"`, { stdio: "pipe" });
      committed = true;
    } catch {
      // Nothing new to commit — that's fine
    }

    // ── 4. git push (needs GITHUB_TOKEN) ────────────────────
    let pushed = false;
    const token = process.env.GITHUB_TOKEN;
    if (token && committed) {
      const remoteUrl =
        `https://indrawanjunus-coder:${token}@github.com/indrawanjunus-coder/queryforge.git`;
      execSync(`git -C "${repoRoot}" push "${remoteUrl}" HEAD:main`, { stdio: "pipe" });
      pushed = true;
    }

    await logActivity({
      req, action: "DB_BACKUP", category: "settings",
      details: { filename, sizeMB, committed, pushed },
    });

    res.json({
      ok: true,
      filename,
      sizeMB,
      committed,
      pushed,
      message: pushed
        ? `Backup ${filename} (${sizeMB} MB) berhasil di-push ke GitHub`
        : committed
          ? `Backup ${filename} (${sizeMB} MB) tersimpan lokal — GITHUB_TOKEN belum diset, push dilewati`
          : `Backup ${filename} (${sizeMB} MB) tersimpan — tidak ada perubahan untuk di-commit`,
    });
  } catch (err: any) {
    res.status(500).json({ error: `Backup gagal: ${err.message}` });
  }
});

/* ── GET /settings/db-status ────────────────────────────────────────────── */
router.get("/db-status", requireAuth, adminOnly, async (_req, res) => {
  // ── PostgreSQL (main app DB) ───────────────────────────────────────────
  let pg: Record<string, any> = { ok: false };
  try {
    const r = await pool.query(
      `SELECT current_database() AS db_name,
              version()          AS version,
              inet_server_addr() AS server_addr,
              inet_server_port() AS server_port`
    );
    const row = r.rows[0];
    // Parse host from DATABASE_URL so we can show something meaningful
    let urlHost = "";
    try {
      const u = new URL(process.env.DATABASE_URL ?? "");
      urlHost = u.hostname;
    } catch { /* ignore */ }

    const addr = row.server_addr ?? urlHost ?? "localhost";
    const isLocal =
      addr === "127.0.0.1" ||
      addr === "::1"       ||
      addr === "localhost" ||
      urlHost === "localhost" ||
      urlHost === "127.0.0.1";

    // Extract short version string e.g. "PostgreSQL 16.2"
    const verMatch = (row.version as string).match(/PostgreSQL\s[\d.]+/i);
    pg = {
      ok:        true,
      db_name:   row.db_name,
      host:      addr || urlHost || "–",
      port:      row.server_port,
      version:   verMatch ? verMatch[0] : row.version,
      location:  isLocal ? "local" : "remote",
    };
  } catch (err: any) {
    pg = { ok: false, error: err.message };
  }

  // ── SAP HANA ──────────────────────────────────────────────────────────
  let hana: Record<string, any> = { configured: false };
  try {
    await ensureHanaTable();
    const r = await pool.query(
      `SELECT host, port, username, database, encrypt, validate_cert, enabled,
              (password <> '') AS has_password
       FROM hana_settings LIMIT 1`
    );
    if (r.rows.length && r.rows[0].host) {
      const h = r.rows[0];
      hana = {
        configured: true,
        enabled:    h.enabled,
        host:       h.host,
        port:       h.port,
        username:   h.username,
        database:   h.database || null,
        has_password: h.has_password,
      };
    }
  } catch { /* table may not exist yet */ }

  res.json({ pg, hana });
});

export default router;
