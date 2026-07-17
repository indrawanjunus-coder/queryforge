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
