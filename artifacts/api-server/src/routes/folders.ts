import { Router } from "express";
import multer from "multer";
import * as fs from "fs";
import * as path from "path";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middleware/requireAuth";
import { logActivity } from "../lib/activityLogger";
import {
  UPLOADS_DIR, ensureTableFolder, listFolderFiles, syncTableFromFolder,
  getEffectiveFolderPath,
} from "../lib/folderSync";
import { sendSyncNotification } from "../lib/emailService";
import { getGDriveSettings, buildGDriveAuth, findOrCreateFolder, listGDriveFolders, listGDriveFiles, getDriveItemMeta } from "../lib/gdriveSync";

const router    = Router();
const adminOnly = requireRole("Admin");

function str(v: string | string[]): string { return Array.isArray(v) ? v[0] : v; }

/* ── Security helpers ────────────────────────────────────────────────────── */

/** Reject any tableName that isn't a plain SQL identifier — no dots, slashes, etc. */
const VALID_IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
function assertTableName(name: string): void {
  if (!VALID_IDENT.test(name)) {
    const err: any = new Error(`Invalid table name: "${name}"`);
    err.status = 400;
    throw err;
  }
}

/**
 * Resolve a joined path and verify it remains strictly inside `base`.
 * Throws a 400 error on path traversal attempts.
 */
function safeResolve(base: string, ...parts: string[]): string {
  const resolved = path.resolve(base, ...parts);
  // Must be either `base` itself or start with `base/`
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    const err: any = new Error("Path traversal detected");
    err.status = 400;
    throw err;
  }
  return resolved;
}

function handleErr(res: any, err: any): void {
  const status = (err && err.status) ? err.status : 500;
  res.status(status).json({ error: err?.message ?? "Terjadi kesalahan" });
}

/* ── Multer — save to disk using configured folder_path ─────────────────── */
const storage = multer.diskStorage({
  destination: async (req, _file, cb) => {
    try {
      const tbl = str(req.params["tableName"] ?? "");
      assertTableName(tbl);
      // Read configured folder_path (may be null → default)
      const cfgRow = await pool.query<{ folder_path: string | null }>(
        `SELECT folder_path FROM table_sync_config WHERE table_name = $1`, [tbl]
      );
      const customPath = cfgRow.rows[0]?.folder_path ?? null;
      const dir = getEffectiveFolderPath(tbl, customPath);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    } catch (err: any) {
      cb(err, "");
    }
  },
  filename: (_req, file, cb) => {
    const ts   = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
    cb(null, `${ts}_${safe}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

/* ═════════════════════════════════════════════════════════════════════════ */

// GET /folders — list all configured folders
router.get("/", requireAuth, adminOnly, async (_req, res) => {
  try {
    const rows = await pool.query<{
      id: number; table_name: string; enabled: boolean; sync_mode: string;
      auto_sync_on_upload: boolean; last_synced_at: string | null;
      last_file: string | null; last_row_count: number | null; created_at: string;
      source_type: string | null; gdrive_folder_id: string | null;
    }>(`SELECT * FROM table_sync_config ORDER BY table_name`);

    const result = rows.rows.map(cfg => ({
      ...cfg,
      source_type: cfg.source_type ?? 'local',
      fileCount: (cfg.source_type === 'gdrive')
        ? 0
        : listFolderFiles(cfg.table_name).length,
    }));
    res.json(result);
  } catch (err: any) {
    handleErr(res, err);
  }
});

// POST /folders — activate folder for an existing table
router.post("/", requireAuth, adminOnly, async (req, res) => {
  const { tableName, sourceType = "local" } = req.body ?? {};
  if (!tableName) { res.status(400).json({ error: "tableName diperlukan" }); return; }
  const tbl = str(tableName);
  const srcType = sourceType === "gdrive" ? "gdrive" : "local";
  try {
    assertTableName(tbl);
  } catch (err: any) {
    handleErr(res, err); return;
  }

  try {
    const tableCheck = await pool.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema='public' AND table_name=$1`,
      [tbl]
    );
    if (tableCheck.rows.length === 0) {
      res.status(404).json({ error: `Tabel "${tbl}" tidak ditemukan` }); return;
    }

    let gdriveFolderId: string | null = null;

    if (srcType === "gdrive") {
      // Auto-create subfolder in Google Drive using the table name
      const gdCfg = await getGDriveSettings();
      if (!gdCfg) {
        res.status(400).json({ error: "Google Drive belum dikonfigurasi di Pengaturan" }); return;
      }
      const auth = buildGDriveAuth(gdCfg.service_account_json);
      gdriveFolderId = await findOrCreateFolder(auth, tbl, gdCfg.root_folder_id);
    } else {
      ensureTableFolder(tbl);               // local: create directory on disk
    }

    await pool.query(
      `INSERT INTO table_sync_config (table_name, source_type, gdrive_folder_id) VALUES ($1, $2, $3)
       ON CONFLICT (table_name) DO UPDATE SET source_type=$2, gdrive_folder_id=$3`,
      [tbl, srcType, gdriveFolderId]
    );
    await logActivity({ req, action: "ENABLE_FOLDER", category: "database", entityType: "table", entityName: tbl, details: { sourceType: srcType } });
    const cfg = await pool.query(`SELECT * FROM table_sync_config WHERE table_name=$1`, [tbl]);
    res.json(cfg.rows[0]);
  } catch (err: any) {
    handleErr(res, err);
  }
});

// GET /folders/gdrive/browse — list subfolders inside a GDrive folder
router.get("/gdrive/browse", requireAuth, adminOnly, async (req, res) => {
  try {
    const folderId = ((req.query["folderId"] as string) ?? "").trim();
    const gdCfg = await getGDriveSettings();
    if (!gdCfg) { res.status(400).json({ error: "Google Drive belum dikonfigurasi" }); return; }
    const auth = buildGDriveAuth(gdCfg.service_account_json);

    const targetId = folderId || gdCfg.root_folder_id;
    const [folders, fileList, meta] = await Promise.all([
      listGDriveFolders(auth, targetId),
      listGDriveFiles(auth, targetId),
      getDriveItemMeta(auth, targetId),
    ]);
    res.json({ current: meta, parent: null, folders, fileCount: fileList.length });
  } catch (err: any) {
    handleErr(res, err);
  }
});

// GET /folders/browse — list subdirectories at a given path (for folder picker UI)
router.get("/browse", requireAuth, adminOnly, (req, res) => {
  const raw: string = ((req.query["path"] as string) ?? "").trim();
  // Default to filesystem root or home directory
  const base = raw
    ? (path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw))
    : "/";
  try {
    if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) {
      res.status(400).json({ error: "Bukan folder yang valid" }); return;
    }
    const entries = fs.readdirSync(base, { withFileTypes: true });
    const dirs = entries
      .filter(e => {
        try { return e.isDirectory() && !e.name.startsWith("."); } catch { return false; }
      })
      .map(e => ({ name: e.name, path: path.join(base, e.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const fileCount = entries.filter(e => {
      try { return e.isFile(); } catch { return false; }
    }).length;
    const parent = path.dirname(base);
    res.json({ current: base, parent: parent !== base ? parent : null, dirs, fileCount });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /folders/check-path — validate / preview a custom folder path
router.post("/check-path", requireAuth, adminOnly, (req, res) => {
  const raw: string = (req.body?.folderPath ?? "").trim();
  if (!raw) { res.status(400).json({ error: "folderPath diperlukan" }); return; }
  try {
    const resolved = path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), raw);
    const exists   = fs.existsSync(resolved);
    const isDir    = exists && fs.statSync(resolved).isDirectory();
    let fileCount  = 0;
    if (isDir) {
      fileCount = fs.readdirSync(resolved).filter(f => {
        try { return fs.statSync(path.join(resolved, f)).isFile(); } catch { return false; }
      }).length;
    }
    res.json({ resolved, exists: isDir, fileCount });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /folders/available-tables — tables that don't have a folder yet
router.get("/available-tables", requireAuth, adminOnly, async (_req, res) => {
  try {
    const all = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema='public' AND table_type='BASE TABLE'
       ORDER BY table_name`
    );
    const configured = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM table_sync_config`
    );
    const configuredSet = new Set(configured.rows.map(r => r.table_name));
    const available = all.rows.map(r => r.table_name).filter(t => !configuredSet.has(t));
    res.json(available);
  } catch (err: any) {
    handleErr(res, err);
  }
});

// GET /folders/:tableName/files — list files in a folder (local or GDrive)
router.get("/:tableName/files", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  try {
    assertTableName(tbl);
    const cfgRow = await pool.query<{
      folder_path: string | null;
      source_type: string | null;
      gdrive_folder_id: string | null;
    }>(
      `SELECT folder_path, source_type, gdrive_folder_id FROM table_sync_config WHERE table_name = $1`,
      [tbl]
    );
    const cfg = cfgRow.rows[0];

    if (cfg?.source_type === "gdrive") {
      // List files from Google Drive
      try {
        const gdCfg = await getGDriveSettings();
        if (!gdCfg) { res.json([]); return; }
        const auth   = buildGDriveAuth(gdCfg.service_account_json);
        const fid    = cfg.gdrive_folder_id || await findOrCreateFolder(auth, tbl, gdCfg.root_folder_id);
        const gfiles = await listGDriveFiles(auth, fid);
        res.json(gfiles.map(f => ({
          name:     f.name,
          size:     parseInt(f.size) || 0,
          mtime:    f.modifiedTime,
          source:   "gdrive",
        })));
      } catch {
        res.json([]);
      }
      return;
    }

    // Local files (default)
    const customPath = cfg?.folder_path ?? null;
    const files = listFolderFiles(tbl, customPath).map(f => ({
      name: f.name, size: f.size, mtime: f.mtime.toISOString(), source: "local",
    }));
    res.json(files);
  } catch (err: any) {
    handleErr(res, err);
  }
});

// POST /folders/:tableName/upload — upload a file to a folder
router.post("/:tableName/upload", requireAuth, adminOnly,
  upload.single("file"), async (req, res) => {
    const tbl = str(req.params.tableName);
    try {
      assertTableName(tbl);
    } catch (err: any) {
      handleErr(res, err); return;
    }
    if (!req.file) { res.status(400).json({ error: "Tidak ada file" }); return; }

    try {
      await logActivity({
        req, action: "UPLOAD_FILE", category: "database",
        entityType: "table", entityName: tbl,
        details: { file: req.file.filename, size: req.file.size },
      });

      // Auto-sync if enabled
      const cfgRow = await pool.query<{ sync_mode: string; auto_sync_on_upload: boolean; enabled: boolean; notify_on_sync: boolean; folder_path: string | null; source_type: string | null; gdrive_folder_id: string | null; auto_erase_file: boolean }>(
        `SELECT sync_mode, auto_sync_on_upload, enabled, notify_on_sync, folder_path, source_type, gdrive_folder_id, auto_erase_file FROM table_sync_config WHERE table_name=$1`,
        [tbl]
      );
      let autoSync: object | null = null;
      if (cfgRow.rows[0]?.enabled && cfgRow.rows[0]?.auto_sync_on_upload) {
        const mode = (cfgRow.rows[0].sync_mode as "replace" | "append") ?? "replace";
        const syncResult = await syncTableFromFolder(tbl, mode, cfgRow.rows[0].folder_path, cfgRow.rows[0].source_type, cfgRow.rows[0].gdrive_folder_id, cfgRow.rows[0].auto_erase_file);
        autoSync = syncResult;
        // Always log auto-sync attempts — success and failure
        await logActivity({
          req, action: syncResult.ok ? "SYNC_TABLE" : "SYNC_TABLE_FAILED", category: "database",
          entityType: "table", entityName: tbl,
          details: {
            file: syncResult.file, inserted: syncResult.inserted, mode, trigger: "auto",
            ...(syncResult.ok ? {} : { error: syncResult.error }),
          },
        });
        if (cfgRow.rows[0]?.notify_on_sync) {
          void sendSyncNotification({
            tableName: tbl, ok: syncResult.ok,
            inserted: syncResult.inserted, deleted: syncResult.deleted,
            file: syncResult.file, trigger: "auto", error: syncResult.error,
          });
        }
      }

      res.json({ ok: true, filename: req.file.filename, autoSync });
    } catch (err: any) {
      handleErr(res, err);
    }
  }
);

// DELETE /folders/:tableName/:filename — delete a file
router.delete("/:tableName/:filename", requireAuth, adminOnly, async (req, res) => {
  const tbl      = str(req.params.tableName);
  const filename = str(req.params.filename);
  try {
    assertTableName(tbl);
    // Validate filename has no path separators or traversal components
    if (!filename || filename.includes("/") || filename.includes("\\") || filename.includes("\0")) {
      res.status(400).json({ error: "Invalid filename" }); return;
    }
    const cfgRow = await pool.query<{ folder_path: string | null }>(
      `SELECT folder_path FROM table_sync_config WHERE table_name = $1`, [tbl]
    );
    const tableDir = getEffectiveFolderPath(tbl, cfgRow.rows[0]?.folder_path ?? null);
    const filePath = path.resolve(tableDir, filename);
    // Ensure file stays inside tableDir
    if (!filePath.startsWith(tableDir + path.sep) && filePath !== tableDir) {
      res.status(400).json({ error: "Invalid filename" }); return;
    }

    if (!fs.existsSync(filePath)) { res.status(404).json({ error: "File tidak ditemukan" }); return; }
    fs.unlinkSync(filePath);
    await logActivity({
      req, action: "DELETE_FILE", category: "database",
      entityType: "table", entityName: tbl, details: { file: filename },
    });
    res.json({ ok: true });
  } catch (err: any) {
    handleErr(res, err);
  }
});

// GET /folders/:tableName/file-headers — read headers from the latest file + table columns
router.get("/:tableName/file-headers", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  try {
    assertTableName(tbl);
    const [cfgRow, colRes] = await Promise.all([
      pool.query<{ folder_path: string | null; column_mapping: any }>(
        `SELECT folder_path, column_mapping FROM table_sync_config WHERE table_name=$1`, [tbl]
      ),
      pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema='public' AND table_name=$1 AND column_name<>'id'
         ORDER BY ordinal_position`, [tbl]
      ),
    ]);
    const folderPath   = getEffectiveFolderPath(tbl, cfgRow.rows[0]?.folder_path ?? null);
    const tableCols    = colRes.rows.map(r => r.column_name);
    const files        = listFolderFiles(tbl, cfgRow.rows[0]?.folder_path ?? null);
    if (files.length === 0) { res.json({ headers: [], file: null, tableCols }); return; }
    const latest   = files[0];
    const filePath = path.resolve(folderPath, latest.name);
    const buf      = fs.readFileSync(filePath);
    const { parseFileBuffer } = await import("../lib/folderSync");
    const { headers } = parseFileBuffer(buf, latest.name);
    res.json({ headers, file: latest.name, tableCols });
  } catch (err: any) {
    handleErr(res, err);
  }
});

// GET /folders/:tableName/config — get sync config for a folder
router.get("/:tableName/config", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  try {
    assertTableName(tbl);
    const r = await pool.query(`SELECT * FROM table_sync_config WHERE table_name=$1`, [tbl]);
    if (!r.rows[0]) { res.status(404).json({ error: "Folder belum diaktifkan" }); return; }
    res.json(r.rows[0]);
  } catch (err: any) {
    handleErr(res, err);
  }
});

// PUT /folders/:tableName/config — update sync config
router.put("/:tableName/config", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  try {
    assertTableName(tbl);
  } catch (err: any) {
    handleErr(res, err); return;
  }
  const { enabled, sync_mode, auto_sync_on_upload, cron_enabled, cron_interval_minutes, notify_on_sync, folder_path, column_mapping, source_type, gdrive_folder_id, auto_erase_file } = req.body ?? {};
  // Whitelist sync_mode values
  if (sync_mode !== undefined && !["replace", "append"].includes(sync_mode)) {
    res.status(400).json({ error: "sync_mode harus 'replace' atau 'append'" }); return;
  }
  // Whitelist cron_interval_minutes values
  const VALID_INTERVALS = [15, 60, 360, 1440];
  if (cron_interval_minutes !== undefined && !VALID_INTERVALS.includes(Number(cron_interval_minutes))) {
    res.status(400).json({ error: "cron_interval_minutes harus salah satu dari: 15, 60, 360, 1440" }); return;
  }
  try {
    const intervalMinutes = cron_interval_minutes !== undefined ? Number(cron_interval_minutes) : 60;
    const cronOn = cron_enabled !== undefined ? Boolean(cron_enabled) : false;
    // Recalculate next_sync_at when cron is being enabled or interval changes
    const nextSyncExpr = cronOn
      ? `NOW() + (${intervalMinutes} * INTERVAL '1 minute')`
      : "NULL";
    const effectiveSourceType = source_type === "gdrive" ? "gdrive" : "local";
    const effectiveGdriveFolderId: string | null =
      effectiveSourceType === "gdrive" && gdrive_folder_id?.trim()
        ? gdrive_folder_id.trim()
        : null;
    // Sanitise folder_path: only applies when source_type is local
    const effectiveFolderPath: string | null =
      effectiveSourceType === "local" && folder_path && typeof folder_path === "string" && folder_path.trim()
        ? folder_path.trim()
        : null;

    // If a custom local path is provided, create it now so the save doesn't leave an unusable config
    if (effectiveSourceType === "local" && effectiveFolderPath) {
      fs.mkdirSync(effectiveFolderPath, { recursive: true });
    }

    // Validate & sanitise column_mapping: preserve formula and staticValue entries
    const effectiveMapping =
      Array.isArray(column_mapping)
        ? column_mapping
            .filter((m: any) => m && typeof m.tableCol === "string" && m.tableCol.trim())
            .map((m: any) => {
              const base: any = { fileCol: (m.fileCol ?? "").trim(), tableCol: m.tableCol.trim() };
              if (m.formula?.trim()) base.formula = m.formula.trim();
              if (m.staticValue !== undefined) base.staticValue = String(m.staticValue);
              return base;
            })
        : [];

    await pool.query(
      `UPDATE table_sync_config
       SET enabled=$1, sync_mode=$2, auto_sync_on_upload=$3,
           cron_enabled=$4, cron_interval_minutes=$5,
           next_sync_at=${nextSyncExpr},
           notify_on_sync=$7,
           folder_path=$8,
           column_mapping=$9,
           source_type=$10,
           gdrive_folder_id=$11,
           auto_erase_file=$12,
           updated_at=NOW()
       WHERE table_name=$6`,
      [
        enabled             !== undefined ? Boolean(enabled)             : true,
        sync_mode           !== undefined ? sync_mode                    : "replace",
        auto_sync_on_upload !== undefined ? Boolean(auto_sync_on_upload) : true,
        cronOn,
        intervalMinutes,
        tbl,
        notify_on_sync     !== undefined ? Boolean(notify_on_sync)     : false,
        effectiveFolderPath,
        JSON.stringify(effectiveMapping),
        effectiveSourceType,
        effectiveGdriveFolderId,
        auto_erase_file    !== undefined ? Boolean(auto_erase_file)    : false,
      ]
    );
    await logActivity({
      req, action: "UPDATE_FOLDER_CONFIG", category: "database",
      entityType: "table", entityName: tbl,
      details: { enabled, sync_mode, auto_sync_on_upload, cron_enabled, cron_interval_minutes, notify_on_sync, folder_path: effectiveFolderPath, source_type: effectiveSourceType, mappingCount: effectiveMapping.length },
    });
    res.json({ ok: true });
  } catch (err: any) {
    handleErr(res, err);
  }
});

// POST /folders/:tableName/sync — manual sync trigger
router.post("/:tableName/sync", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  try {
    assertTableName(tbl);
    const cfgRow = await pool.query<{ sync_mode: string; notify_on_sync: boolean; folder_path: string | null; source_type: string | null; gdrive_folder_id: string | null; auto_erase_file: boolean }>(
      `SELECT sync_mode, notify_on_sync, folder_path, source_type, gdrive_folder_id, auto_erase_file FROM table_sync_config WHERE table_name=$1`,
      [tbl]
    );
    if (!cfgRow.rows[0]) {
      res.status(404).json({ error: "Folder belum diaktifkan" }); return;
    }
    const mode   = (cfgRow.rows[0].sync_mode as "replace" | "append") ?? "replace";
    const result = await syncTableFromFolder(tbl, mode, cfgRow.rows[0].folder_path, cfgRow.rows[0].source_type, cfgRow.rows[0].gdrive_folder_id, cfgRow.rows[0].auto_erase_file);

    // Always log sync attempts — success and failure
    await logActivity({
      req, action: result.ok ? "SYNC_TABLE" : "SYNC_TABLE_FAILED", category: "database",
      entityType: "table", entityName: tbl,
      details: {
        file: result.file, inserted: result.inserted, mode, trigger: "manual",
        ...(result.ok ? {} : { error: result.error }),
      },
    });

    if (cfgRow.rows[0]?.notify_on_sync) {
      void sendSyncNotification({
        tableName: tbl, ok: result.ok,
        inserted: result.inserted, deleted: result.deleted,
        file: result.file, trigger: "manual", error: result.error,
      });
    }

    res.json(result);
  } catch (err: any) {
    handleErr(res, err);
  }
});

// GET /folders/:tableName/sync-history — last N scheduled sync attempts
router.get("/:tableName/sync-history", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  try {
    assertTableName(tbl);
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "5"), 10) || 5, 1), 20);
    const result = await pool.query<{
      id: number;
      action: string;
      details: Record<string, unknown> | null;
      created_at: string;
    }>(
      `SELECT id, action, details, created_at
       FROM activity_logs
       WHERE entity_name = $1
         AND action IN ('SYNC_TABLE', 'SYNC_TABLE_FAILED')
         AND details->>'trigger' = 'scheduled'
       ORDER BY created_at DESC
       LIMIT $2`,
      [tbl, limit]
    );
    // Derive success from details.ok (scheduler always logs SYNC_TABLE but
    // stores the real outcome in details.ok / details.error).
    res.json(result.rows.map(r => ({
      id:         r.id,
      ok:         (r.details as any)?.ok === true && !(r.details as any)?.error,
      inserted:   (r.details as any)?.inserted ?? null,
      file:       (r.details as any)?.file ?? null,
      error:      (r.details as any)?.error ?? null,
      created_at: r.created_at,
    })));
  } catch (err: any) {
    handleErr(res, err);
  }
});

// DELETE /folders/:tableName — remove folder config (deactivate)
router.delete("/:tableName", requireAuth, adminOnly, async (req, res) => {
  const tbl = str(req.params.tableName);
  try {
    assertTableName(tbl);
    await pool.query(`DELETE FROM table_sync_config WHERE table_name=$1`, [tbl]);
    await logActivity({
      req, action: "DISABLE_FOLDER", category: "database",
      entityType: "table", entityName: tbl,
    });
    res.json({ ok: true });
  } catch (err: any) {
    handleErr(res, err);
  }
});

export default router;
