import nodemailer from "nodemailer";
import { pool } from "@workspace/db";

interface SendOptions {
  to:      string;
  subject: string;
  html:    string;
}

/** Read SMTP config from DB. Returns null if not configured / not enabled. */
export async function getSmtpCfg() {
  const r = await pool.query("SELECT * FROM smtp_settings LIMIT 1");
  const cfg = r.rows[0];
  if (!cfg || !cfg.enabled || !cfg.host) return null;
  return cfg;
}

/** Send an email via the configured SMTP settings.
 *  Throws an Error with a user-friendly message on failure. */
export async function sendEmail(opts: SendOptions): Promise<void> {
  const cfg = await getSmtpCfg();
  if (!cfg) throw new Error("SMTP belum dikonfigurasi atau tidak aktif. Hubungi administrator.");

  const transporter = nodemailer.createTransport({
    host:   cfg.host,
    port:   Number(cfg.port),
    secure: !cfg.use_tls && Number(cfg.port) === 465,
    ...(cfg.use_tls && Number(cfg.port) !== 465 ? { requireTLS: true } : {}),
    auth:   cfg.username ? { user: cfg.username, pass: cfg.password } : undefined,
    connectionTimeout: 10_000,
    socketTimeout:     10_000,
  });

  await transporter.sendMail({
    from: `"${cfg.from_name || "QueryForge"}" <${cfg.from_email || cfg.username}>`,
    to:   opts.to,
    subject: opts.subject,
    html:    opts.html,
  });
}

/** Try to send; on failure log + optionally re-throw */
export async function trySendEmail(
  opts: SendOptions,
  { silent = false }: { silent?: boolean } = {}
): Promise<{ ok: boolean; error?: string }> {
  try {
    await sendEmail(opts);
    return { ok: true };
  } catch (err: any) {
    console.error("[emailService] send failed:", err.message);
    if (!silent) return { ok: false, error: err.message };
    return { ok: false, error: err.message };
  }
}

/* ── HTML templates ──────────────────────────────────────────────────────── */
const BASE_STYLE = `
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  background: #f1f5f9; padding: 32px 16px; margin: 0;
`;
const CARD = `
  background: #fff; border-radius: 12px; padding: 32px;
  max-width: 480px; margin: 0 auto; box-shadow: 0 1px 4px rgba(0,0,0,.08);
`;
const BTN = `
  display: inline-block; background: #10b981; color: #fff;
  text-decoration: none; padding: 12px 28px; border-radius: 8px;
  font-weight: 600; font-size: 14px; margin: 20px 0;
`;
const MUTED = "color: #64748b; font-size: 13px; margin-top: 16px; line-height: 1.6;";

export function tmplWelcome(name: string, username: string, password: string, loginUrl: string) {
  return `<body style="${BASE_STYLE}">
  <div style="${CARD}">
    <h2 style="color:#0f172a;margin:0 0 4px">Selamat datang di QueryForge 👋</h2>
    <p style="color:#475569;margin:0 0 20px">Akun Anda telah dibuat oleh administrator.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <tr><td style="padding:6px 0;color:#64748b">Nama</td><td style="font-weight:600">${name}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Username</td><td style="font-family:monospace;font-weight:600">${username}</td></tr>
      <tr><td style="padding:6px 0;color:#64748b">Password</td><td style="font-family:monospace;font-weight:600">${password}</td></tr>
    </table>
    <a href="${loginUrl}" style="${BTN}">Masuk ke QueryForge</a>
    <p style="${MUTED}">Disarankan untuk mengganti password setelah login pertama Anda.</p>
    <p style="${MUTED}">Jika Anda tidak mengenal email ini, abaikan pesan ini.</p>
  </div>
</body>`;
}

export function tmplPasswordReset(name: string, resetUrl: string) {
  return `<body style="${BASE_STYLE}">
  <div style="${CARD}">
    <h2 style="color:#0f172a;margin:0 0 4px">Reset Password QueryForge</h2>
    <p style="color:#475569;margin:0 0 20px">Halo <strong>${name}</strong>, kami menerima permintaan reset password untuk akun Anda.</p>
    <p style="color:#0f172a;margin:0">Klik tombol di bawah untuk membuat password baru:</p>
    <a href="${resetUrl}" style="${BTN}">Reset Password</a>
    <p style="${MUTED}">Link ini berlaku selama <strong>24 jam</strong>. Jika Anda tidak meminta reset password, abaikan email ini — akun Anda tetap aman.</p>
    <p style="color:#94a3b8;font-size:12px;margin-top:24px;word-break:break-all">Atau salin link ini: ${resetUrl}</p>
  </div>
</body>`;
}

export function tmplSyncNotification(opts: {
  tableName: string;
  ok: boolean;
  inserted: number;
  deleted?: number;
  file: string;
  syncedAt: Date;
  trigger: string;
  error?: string;
}) {
  const statusColor = opts.ok ? '#10b981' : '#ef4444';
  const statusText  = opts.ok ? 'Berhasil ✅' : 'Gagal ❌';
  const triggerLabel: Record<string, string> = {
    manual: 'Manual (oleh admin)',
    auto:   'Otomatis (setelah upload)',
    scheduled: 'Terjadwal (cron)',
  };
  const rows = [
    ['Tabel',     `<code style="font-family:monospace">${opts.tableName}</code>`],
    ['Status',    `<strong style="color:${statusColor}">${statusText}</strong>`],
    ['Trigger',   triggerLabel[opts.trigger] ?? opts.trigger],
    ['File',      opts.file || '—'],
    ['Waktu',     opts.syncedAt.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })],
    ...(opts.ok
      ? [['Baris dimasukkan', opts.inserted.toLocaleString('id-ID')],
         ...(opts.deleted != null ? [['Baris dihapus', opts.deleted.toLocaleString('id-ID')]] : [])]
      : [['Error', `<span style="color:#ef4444">${opts.error ?? 'Unknown error'}</span>`]]),
  ];
  const tableRows = rows.map(([label, value]) =>
    `<tr>
       <td style="padding:6px 0;color:#64748b;white-space:nowrap;vertical-align:top">${label}</td>
       <td style="padding:6px 0 6px 12px;font-weight:500">${value}</td>
     </tr>`
  ).join('');
  return `<body style="${BASE_STYLE}">
  <div style="${CARD}">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:4px">
      <div style="width:10px;height:10px;border-radius:50%;background:${statusColor};flex-shrink:0"></div>
      <h2 style="color:#0f172a;margin:0;font-size:18px">Notifikasi Sync Tabel</h2>
    </div>
    <p style="color:#475569;margin:0 0 20px;font-size:14px">Sync tabel database telah ${opts.ok ? 'selesai' : 'gagal'}.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">${tableRows}</table>
    <p style="${MUTED}">Pesan ini dikirim otomatis oleh QueryForge. Tidak perlu membalas email ini.</p>
  </div>
</body>`;
}

/** Fetch all admin users' emails from the DB */
export async function getAdminEmails(): Promise<string[]> {
  const r = await pool.query<{ email: string }>(
    `SELECT u.email
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE r.name = 'Admin' AND u.email IS NOT NULL AND u.email <> ''`
  );
  return r.rows.map(row => row.email).filter(Boolean);
}

/**
 * Send a sync result notification to all admin emails.
 * Always silent — never throws, never blocks the sync result.
 */
export async function sendSyncNotification(opts: {
  tableName: string;
  ok: boolean;
  inserted: number;
  deleted?: number;
  file: string;
  syncedAt?: Date;
  trigger: string;
  error?: string;
}): Promise<void> {
  try {
    const emails = await getAdminEmails();
    if (emails.length === 0) return;
    const html = tmplSyncNotification({ ...opts, syncedAt: opts.syncedAt ?? new Date() });
    const subject = opts.ok
      ? `✅ Sync "${opts.tableName}" berhasil — ${opts.inserted.toLocaleString('id-ID')} baris`
      : `❌ Sync "${opts.tableName}" gagal`;
    await Promise.all(
      emails.map(to => trySendEmail({ to, subject, html }))
    );
  } catch {
    // Notification errors must never propagate
  }
}

export function tmplPasswordChanged(name: string, newPassword: string, loginUrl: string) {
  return `<body style="${BASE_STYLE}">
  <div style="${CARD}">
    <h2 style="color:#0f172a;margin:0 0 4px">Password Anda Telah Direset</h2>
    <p style="color:#475569;margin:0 0 20px">Halo <strong>${name}</strong>, administrator telah mereset password akun QueryForge Anda.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <tr><td style="padding:6px 0;color:#64748b">Password Baru</td><td style="font-family:monospace;font-weight:600">${newPassword}</td></tr>
    </table>
    <a href="${loginUrl}" style="${BTN}">Masuk Sekarang</a>
    <p style="${MUTED}">Disarankan untuk mengganti password setelah login. Jika bukan Anda yang meminta ini, segera hubungi administrator.</p>
  </div>
</body>`;
}
