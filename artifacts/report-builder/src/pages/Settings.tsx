import React, { useState, useEffect, useCallback } from "react";
import {
  Settings as SettingsIcon, Mail, Save, TestTube2,
  Loader2, CheckCircle, XCircle, Eye, EyeOff, ToggleLeft, ToggleRight,
  Cloud, Database, RefreshCw, ServerCrash, Wifi, WifiOff,
  HardDriveDownload, Github, AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

interface SmtpConfig {
  host: string; port: number; username: string;
  from_email: string; from_name: string;
  use_tls: boolean; enabled: boolean; has_password: boolean;
}

interface GDriveConfig {
  root_folder_id: string;
  enabled: boolean;
  has_credentials: boolean;
}

interface HanaConfig {
  host: string; port: number; username: string;
  database: string; encrypt: boolean; validate_cert: boolean;
  enabled: boolean; has_password: boolean;
}

async function api(method: string, path: string, body?: any) {
  const r = await fetch(`${BASE}/api${path}`, {
    method, credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 204) return null;
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? "Terjadi kesalahan");
  return data;
}

const InputField = ({
  label, value, onChange, type = "text", placeholder = "", hint = "", disabled = false, suffix = ""
}: {
  label: string; value: string | number; onChange: (v: string) => void;
  type?: string; placeholder?: string; hint?: string; disabled?: boolean; suffix?: string;
}) => (
  <div>
    <label className="text-sm font-semibold mb-1.5 block text-foreground">{label}</label>
    <div className="relative">
      <input type={type} value={value} onChange={e => onChange(e.target.value)}
        placeholder={placeholder} disabled={disabled}
        className="w-full px-3 py-2 border border-border rounded-lg text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:bg-muted disabled:cursor-not-allowed"
      />
      {suffix && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{suffix}</span>}
    </div>
    {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
  </div>
);

export default function Settings() {
  const { user } = useAuth();
  const [loading, setLoading]   = useState(true);
  const [saving, setSaving]     = useState(false);
  const [testing, setTesting]   = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [showPwd, setShowPwd]   = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const [cfg, setCfg] = useState<SmtpConfig>({
    host: "", port: 587, username: "", from_email: "", from_name: "QueryForge",
    use_tls: true, enabled: false, has_password: false,
  });
  const [password, setPassword] = useState("");

  // Google Drive state
  const [gdCfg, setGdCfg] = useState<GDriveConfig>({ root_folder_id: "", enabled: false, has_credentials: false });
  const [gdJson, setGdJson] = useState("");
  const [gdSaving, setGdSaving] = useState(false);
  const [gdTesting, setGdTesting] = useState(false);
  const [gdTestResult, setGdTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [showGdJson, setShowGdJson] = useState(false);

  // SAP HANA state
  const [hanaCfg, setHanaCfg] = useState<HanaConfig>({
    host: "", port: 30015, username: "", database: "",
    encrypt: true, validate_cert: false, enabled: false, has_password: false,
  });
  const [hanaPassword, setHanaPassword] = useState("");
  const [showHanaPwd, setShowHanaPwd] = useState(false);
  const [hanaSaving, setHanaSaving] = useState(false);
  const [hanaTesting, setHanaTesting] = useState(false);
  const [hanaTestResult, setHanaTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  // Backup state
  const [backingUp, setBackingUp] = useState(false);
  const [backupResult, setBackupResult] = useState<{ ok: boolean; msg: string } | null>(null);

  const handleBackup = async () => {
    setBackingUp(true); setBackupResult(null);
    try {
      const r = await api("POST", "/settings/backup", {});
      setBackupResult({ ok: true, msg: r.message });
      toast.success(r.message);
    } catch (e: any) {
      setBackupResult({ ok: false, msg: e.message });
      toast.error(e.message);
    } finally { setBackingUp(false); }
  };

  // DB Status state
  const [dbStatus, setDbStatus] = useState<{
    pg:   { ok: boolean; db_name?: string; host?: string; port?: number; version?: string; location?: string; error?: string };
    hana: { configured: boolean; enabled?: boolean; host?: string; port?: number; username?: string; database?: string | null; has_password?: boolean };
  } | null>(null);
  const [dbStatusLoading, setDbStatusLoading] = useState(false);

  const fetchDbStatus = useCallback(async () => {
    setDbStatusLoading(true);
    try {
      const d = await api("GET", "/settings/db-status");
      setDbStatus(d);
    } catch { /* ignore */ }
    finally { setDbStatusLoading(false); }
  }, []);

  useEffect(() => {
    Promise.all([
      api("GET", "/settings/smtp").then(d => { if (d) setCfg(d); }).catch(() => {}),
      api("GET", "/settings/gdrive").then(d => { if (d) setGdCfg(d); }).catch(() => {}),
      api("GET", "/settings/hana").then(d => { if (d) setHanaCfg(d); }).catch(() => {}),
      fetchDbStatus(),
    ]).finally(() => setLoading(false));
  }, [fetchDbStatus]);

  const set = (key: keyof SmtpConfig, val: any) => setCfg(p => ({ ...p, [key]: val }));

  const handleGdSave = async () => {
    setGdSaving(true);
    try {
      await api("PUT", "/settings/gdrive", {
        rootFolderId: gdCfg.root_folder_id,
        enabled: gdCfg.enabled,
        ...(gdJson.trim() ? { serviceAccountJson: gdJson.trim() } : {}),
      });
      toast.success("Pengaturan Google Drive disimpan");
      setGdJson("");
      setGdCfg(p => ({ ...p, has_credentials: p.has_credentials || gdJson.trim().length > 0 }));
      setGdTestResult(null);
    } catch (e: any) { toast.error(e.message); }
    finally { setGdSaving(false); }
  };

  const handleGdTest = async () => {
    setGdTesting(true); setGdTestResult(null);
    try {
      const r = await api("POST", "/settings/gdrive/test", {});
      setGdTestResult({ ok: true, msg: r.message });
      toast.success(r.message);
    } catch (e: any) {
      setGdTestResult({ ok: false, msg: e.message });
      toast.error(e.message);
    } finally { setGdTesting(false); }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await api("PUT", "/settings/smtp", {
        host: cfg.host, port: cfg.port, username: cfg.username,
        fromEmail: cfg.from_email, fromName: cfg.from_name,
        useTls: cfg.use_tls, enabled: cfg.enabled,
        ...(password.trim() ? { password: password.trim() } : {}),
      });
      toast.success("Pengaturan SMTP disimpan");
      setPassword("");
      setCfg(p => ({ ...p, has_password: p.has_password || password.trim().length > 0 }));
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  const handleTest = async () => {
    if (!testEmail.trim()) { toast.error("Masukkan email tujuan test"); return; }
    setTesting(true); setTestResult(null);
    try {
      const r = await api("POST", "/settings/smtp/test", { testEmail: testEmail.trim() });
      setTestResult({ ok: true, msg: r.message });
      toast.success(r.message);
    } catch (e: any) {
      setTestResult({ ok: false, msg: e.message });
      toast.error(e.message);
    } finally { setTesting(false); }
  };

  const handleHanaSave = async () => {
    setHanaSaving(true);
    try {
      await api("PUT", "/settings/hana", {
        host: hanaCfg.host, port: hanaCfg.port, username: hanaCfg.username,
        database: hanaCfg.database, encrypt: hanaCfg.encrypt,
        validateCert: hanaCfg.validate_cert, enabled: hanaCfg.enabled,
        ...(hanaPassword.trim() ? { password: hanaPassword.trim() } : {}),
      });
      toast.success("Pengaturan SAP HANA disimpan");
      setHanaPassword("");
      setHanaCfg(p => ({ ...p, has_password: p.has_password || hanaPassword.trim().length > 0 }));
      setHanaTestResult(null);
    } catch (e: any) { toast.error(e.message); }
    finally { setHanaSaving(false); }
  };

  const handleHanaTest = async () => {
    setHanaTesting(true); setHanaTestResult(null);
    try {
      const r = await api("POST", "/settings/hana/test", {});
      setHanaTestResult({ ok: true, msg: r.message });
      toast.success(r.message);
    } catch (e: any) {
      setHanaTestResult({ ok: false, msg: e.message });
      toast.error(e.message);
    } finally { setHanaTesting(false); }
  };

  if (user?.role !== "Admin") return (
    <div className="flex h-full items-center justify-center">
      <p className="text-muted-foreground">Halaman ini hanya untuk Admin.</p>
    </div>
  );

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="shrink-0 px-8 pt-8 pb-6 border-b border-border">
        <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-3">
          <SettingsIcon className="text-primary" /> Pengaturan
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">Konfigurasi sistem QueryForge</p>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-2xl mx-auto px-8 py-8 space-y-8">

          {/* ── Backup Card ────────────────────────────────────────────── */}
          <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/20">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-violet-500/10 text-violet-600 flex items-center justify-center">
                  <HardDriveDownload size={18} />
                </div>
                <div>
                  <h2 className="font-bold text-base">Backup Database & Kode</h2>
                  <p className="text-xs text-muted-foreground">pg_dump → commit → push ke GitHub</p>
                </div>
              </div>
              <a href="https://github.com/indrawanjunus-coder/queryforge" target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-muted-foreground transition-all">
                <Github size={13} /> Buka Repo
              </a>
            </div>
            <div className="p-6 space-y-4">
              <div className="rounded-xl border border-border bg-muted/30 p-4 text-sm space-y-1.5 text-muted-foreground">
                <div className="flex gap-2"><span className="text-foreground font-medium min-w-[110px]">Repository:</span> indrawanjunus-coder/queryforge</div>
                <div className="flex gap-2"><span className="text-foreground font-medium min-w-[110px]">Format dump:</span> Plain SQL (.sql), max 30 file</div>
                <div className="flex gap-2"><span className="text-foreground font-medium min-w-[110px]">Folder backup:</span> <code className="text-xs bg-muted px-1.5 py-0.5 rounded">backups/</code></div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex gap-2 text-xs text-amber-700">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                <span>Untuk push otomatis ke GitHub, set secret <strong>GITHUB_TOKEN</strong> (GitHub Personal Access Token dengan izin <em>repo</em>). Tanpa token, dump tetap tersimpan lokal.</span>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button onClick={handleBackup} disabled={backingUp}
                  className="flex items-center gap-2 bg-violet-600 text-white px-5 py-2.5 rounded-lg font-semibold text-sm hover:bg-violet-700 disabled:opacity-60 transition-all shadow">
                  {backingUp
                    ? <><Loader2 size={15} className="animate-spin" />Memproses…</>
                    : <><HardDriveDownload size={15} />Jalankan Backup Sekarang</>}
                </button>
                {backupResult && (
                  <div className={`flex items-center gap-1.5 text-sm font-medium ${backupResult.ok ? "text-emerald-600" : "text-red-600"}`}>
                    {backupResult.ok ? <CheckCircle size={15} /> : <XCircle size={15} />}
                    {backupResult.msg}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── DB Status Card ─────────────────────────────────────────── */}
          <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/20">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
                  <Database size={18} />
                </div>
                <div>
                  <h2 className="font-bold text-base">Status Koneksi Database</h2>
                  <p className="text-xs text-muted-foreground">Cek database yang sedang aktif digunakan</p>
                </div>
              </div>
              <button onClick={fetchDbStatus} disabled={dbStatusLoading}
                className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-muted-foreground transition-all disabled:opacity-50">
                <RefreshCw size={13} className={dbStatusLoading ? "animate-spin" : ""} />
                Refresh
              </button>
            </div>

            <div className="p-6 space-y-4">
              {dbStatusLoading && !dbStatus ? (
                <div className="flex justify-center py-6"><Loader2 className="animate-spin text-primary w-6 h-6" /></div>
              ) : dbStatus ? (
                <>
                  {/* PostgreSQL row */}
                  <div className={`flex items-start gap-4 p-4 rounded-xl border ${
                    dbStatus.pg.ok ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"
                  }`}>
                    <div className={`mt-0.5 shrink-0 ${dbStatus.pg.ok ? "text-emerald-600" : "text-red-500"}`}>
                      {dbStatus.pg.ok ? <CheckCircle size={20} /> : <ServerCrash size={20} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm">PostgreSQL</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          dbStatus.pg.ok ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"
                        }`}>
                          {dbStatus.pg.ok ? (dbStatus.pg.location === "local" ? "🏠 Lokal" : "☁️ Remote / Cloud") : "Gagal"}
                        </span>
                        {dbStatus.pg.ok && <span className="text-xs text-muted-foreground">{dbStatus.pg.version}</span>}
                      </div>
                      {dbStatus.pg.ok ? (
                        <div className="mt-1 text-xs text-muted-foreground space-y-0.5">
                          <div><span className="font-medium text-foreground/70">Host:</span> {dbStatus.pg.host}{dbStatus.pg.port ? `:${dbStatus.pg.port}` : ""}</div>
                          <div><span className="font-medium text-foreground/70">Database:</span> {dbStatus.pg.db_name}</div>
                        </div>
                      ) : (
                        <p className="mt-1 text-xs text-red-600">{dbStatus.pg.error}</p>
                      )}
                    </div>
                  </div>

                  {/* HANA row */}
                  <div className={`flex items-start gap-4 p-4 rounded-xl border ${
                    !dbStatus.hana.configured
                      ? "border-border bg-muted/30"
                      : dbStatus.hana.enabled
                        ? "border-blue-200 bg-blue-50"
                        : "border-amber-200 bg-amber-50"
                  }`}>
                    <div className={`mt-0.5 shrink-0 ${
                      !dbStatus.hana.configured ? "text-muted-foreground"
                        : dbStatus.hana.enabled ? "text-blue-600" : "text-amber-500"
                    }`}>
                      {dbStatus.hana.enabled ? <Wifi size={20} /> : <WifiOff size={20} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm">SAP HANA (AWS)</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          !dbStatus.hana.configured
                            ? "bg-muted text-muted-foreground"
                            : dbStatus.hana.enabled
                              ? "bg-blue-100 text-blue-700"
                              : "bg-amber-100 text-amber-700"
                        }`}>
                          {!dbStatus.hana.configured ? "Belum dikonfigurasi"
                            : dbStatus.hana.enabled ? "☁️ Aktif" : "⚠️ Nonaktif"}
                        </span>
                      </div>
                      {dbStatus.hana.configured && (
                        <div className="mt-1 text-xs text-muted-foreground space-y-0.5">
                          <div><span className="font-medium text-foreground/70">Host:</span> {dbStatus.hana.host}:{dbStatus.hana.port}</div>
                          {dbStatus.hana.database && <div><span className="font-medium text-foreground/70">Tenant DB:</span> {dbStatus.hana.database}</div>}
                          <div><span className="font-medium text-foreground/70">User:</span> {dbStatus.hana.username}</div>
                          <div><span className="font-medium text-foreground/70">Password:</span> {dbStatus.hana.has_password ? "✅ Sudah diset" : "❌ Belum diset"}</div>
                          {!dbStatus.hana.enabled && (
                            <p className="text-amber-600 mt-1">Aktifkan koneksi di kartu SAP HANA di bawah agar dapat digunakan.</p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground text-center py-4">Gagal mengambil status. Klik Refresh untuk coba lagi.</p>
              )}
            </div>
          </div>

          {/* ── SMTP Card ──────────────────────────────────────────────── */}
          <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
            {/* Card header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/20">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Mail size={18} />
                </div>
                <div>
                  <h2 className="font-bold text-base">Konfigurasi SMTP</h2>
                  <p className="text-xs text-muted-foreground">Pengaturan server email keluar</p>
                </div>
              </div>
              {/* Enabled toggle */}
              <button onClick={() => set("enabled", !cfg.enabled)}
                className={`flex items-center gap-2 text-sm font-semibold px-3 py-1.5 rounded-lg transition-all ${
                  cfg.enabled ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground"
                }`}>
                {cfg.enabled
                  ? <><ToggleRight size={18} /> Aktif</>
                  : <><ToggleLeft  size={18} /> Nonaktif</>
                }
              </button>
            </div>

            {loading ? (
              <div className="flex justify-center py-12"><Loader2 className="animate-spin text-primary w-7 h-7" /></div>
            ) : (
              <div className="p-6 space-y-5">
                {/* Host + Port */}
                <div className="grid grid-cols-3 gap-4">
                  <div className="col-span-2">
                    <InputField label="SMTP Host" value={cfg.host}
                      onChange={v => set("host", v)} placeholder="smtp.gmail.com" />
                  </div>
                  <InputField label="Port" value={cfg.port}
                    onChange={v => set("port", parseInt(v) || 587)}
                    placeholder="587" hint="587 (TLS), 465 (SSL), 25" />
                </div>

                {/* Username */}
                <InputField label="Username / Email SMTP" value={cfg.username}
                  onChange={v => set("username", v)} placeholder="user@gmail.com" />

                {/* Password */}
                <div>
                  <label className="text-sm font-semibold mb-1.5 block">
                    Password SMTP {cfg.has_password && <span className="text-xs font-normal text-muted-foreground ml-1">(sudah tersimpan — kosongkan untuk tetap pakai yang lama)</span>}
                  </label>
                  <div className="relative">
                    <input type={showPwd ? "text" : "password"} value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder={cfg.has_password ? "••••••••" : "Masukkan password"}
                      className="w-full px-3 py-2 pr-10 border border-border rounded-lg text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
                    <button type="button" onClick={() => setShowPwd(p => !p)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                      {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                {/* From name + email */}
                <div className="grid grid-cols-2 gap-4">
                  <InputField label="Nama Pengirim" value={cfg.from_name}
                    onChange={v => set("from_name", v)} placeholder="QueryForge" />
                  <InputField label="Email Pengirim" value={cfg.from_email}
                    onChange={v => set("from_email", v)} placeholder="noreply@domain.com" />
                </div>

                {/* TLS toggle */}
                <label className="flex items-center gap-3 cursor-pointer select-none">
                  <div onClick={() => set("use_tls", !cfg.use_tls)}
                    className={`w-10 h-6 rounded-full transition-colors relative shrink-0 ${cfg.use_tls ? "bg-primary" : "bg-muted-foreground/30"}`}>
                    <div className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-all ${cfg.use_tls ? "left-5" : "left-1"}`} />
                  </div>
                  <span className="text-sm font-medium">Gunakan STARTTLS (port 587)</span>
                </label>

                {/* Actions */}
                <div className="flex items-center justify-between pt-2 border-t border-border">
                  <button onClick={handleSave} disabled={saving}
                    className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-lg font-semibold text-sm hover:bg-primary/90 disabled:opacity-60 transition-all shadow">
                    {saving ? <><Loader2 size={15} className="animate-spin" />Menyimpan…</> : <><Save size={15} />Simpan Pengaturan</>}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* ── Google Drive Card ──────────────────────────────────────── */}
          <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/20">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center">
                  <Cloud size={18} />
                </div>
                <div>
                  <h2 className="font-bold text-base">Google Drive</h2>
                  <p className="text-xs text-muted-foreground">Sync data tabel dari folder Google Drive</p>
                </div>
              </div>
              <button onClick={() => setGdCfg(p => ({ ...p, enabled: !p.enabled }))}
                className={`flex items-center gap-2 text-sm font-semibold px-3 py-1.5 rounded-lg transition-all ${
                  gdCfg.enabled ? "bg-blue-100 text-blue-700" : "bg-muted text-muted-foreground"
                }`}>
                {gdCfg.enabled ? <><ToggleRight size={18} /> Aktif</> : <><ToggleLeft size={18} /> Nonaktif</>}
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Status indicator */}
              {gdCfg.has_credentials ? (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
                  <CheckCircle size={15} /> Service account sudah terkonfigurasi — upload JSON baru untuk mengganti
                </div>
              ) : (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-sm">
                  <XCircle size={15} /> Belum ada service account — upload JSON key untuk mengaktifkan GDrive sync
                </div>
              )}

              {/* Service Account JSON */}
              <div>
                <label className="text-sm font-semibold mb-1.5 block">
                  Service Account JSON Key
                  {gdCfg.has_credentials && <span className="text-xs font-normal text-muted-foreground ml-1">(kosongkan untuk tetap pakai yang lama)</span>}
                </label>
                <div className="relative">
                  <textarea
                    value={gdJson}
                    onChange={e => setGdJson(e.target.value)}
                    rows={showGdJson ? 8 : 3}
                    placeholder={'{\n  "type": "service_account",\n  "project_id": "...",\n  ...'}
                    className="w-full px-3 py-2 border border-border rounded-lg text-xs font-mono bg-background focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
                  />
                  <button type="button" onClick={() => setShowGdJson(p => !p)}
                    className="absolute right-2 top-2 text-muted-foreground hover:text-foreground">
                    {showGdJson ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Download dari Google Cloud Console → Service Accounts → Keys → Create Key (JSON).
                  Pastikan service account memiliki akses ke folder root Google Drive.
                </p>
              </div>

              {/* Root Folder ID */}
              <div>
                <label className="text-sm font-semibold mb-1.5 block">Root Folder ID</label>
                <input
                  value={gdCfg.root_folder_id}
                  onChange={e => setGdCfg(p => ({ ...p, root_folder_id: e.target.value }))}
                  placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms"
                  className="w-full px-3 py-2 border border-border rounded-lg text-sm font-mono bg-background focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Salin ID folder dari URL Google Drive: drive.google.com/drive/folders/<strong>ID_DI_SINI</strong>.
                  Subfolder akan dibuat otomatis di sini untuk setiap tabel.
                </p>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-between pt-2 border-t border-border">
                <button onClick={handleGdTest} disabled={gdTesting || !gdCfg.has_credentials}
                  className="flex items-center gap-2 px-4 py-2.5 border border-blue-300 bg-blue-50 text-blue-800 rounded-lg font-semibold text-sm hover:bg-blue-100 disabled:opacity-60 transition-all">
                  {gdTesting ? <><Loader2 size={14} className="animate-spin" />Menguji…</> : <><TestTube2 size={14} />Test Koneksi</>}
                </button>
                <button onClick={handleGdSave} disabled={gdSaving}
                  className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-lg font-semibold text-sm hover:bg-primary/90 disabled:opacity-60 transition-all shadow">
                  {gdSaving ? <><Loader2 size={15} className="animate-spin" />Menyimpan…</> : <><Save size={15} />Simpan</>}
                </button>
              </div>

              {gdTestResult && (
                <div className={`flex items-center gap-2 p-3 rounded-lg text-sm font-medium ${
                  gdTestResult.ok ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-red-50 text-red-700 border border-red-200"
                }`}>
                  {gdTestResult.ok ? <CheckCircle size={16} /> : <XCircle size={16} />}
                  {gdTestResult.msg}
                </div>
              )}
            </div>
          </div>

          {/* ── SAP HANA Card ─────────────────────────────────────────── */}
          <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/20">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center">
                  <Database size={18} />
                </div>
                <div>
                  <h2 className="font-bold text-base">SAP HANA (AWS)</h2>
                  <p className="text-xs text-muted-foreground">Koneksi ke database SAP HANA di AWS</p>
                </div>
              </div>
              <button onClick={() => setHanaCfg(p => ({ ...p, enabled: !p.enabled }))}
                className={`flex items-center gap-2 text-sm font-semibold px-3 py-1.5 rounded-lg transition-all ${
                  hanaCfg.enabled ? "bg-orange-100 text-orange-700" : "bg-muted text-muted-foreground"
                }`}>
                {hanaCfg.enabled ? <><ToggleRight size={18} /> Aktif</> : <><ToggleLeft size={18} /> Nonaktif</>}
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Status */}
              {hanaCfg.has_password ? (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
                  <CheckCircle size={15} /> Kredensial sudah tersimpan — isi password baru untuk mengganti
                </div>
              ) : (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-sm">
                  <XCircle size={15} /> Belum dikonfigurasi — isi semua field lalu simpan
                </div>
              )}

              {/* Host + Port */}
              <div className="grid grid-cols-3 gap-4">
                <div className="col-span-2">
                  <InputField label="Host / IP Address" value={hanaCfg.host}
                    onChange={v => setHanaCfg(p => ({ ...p, host: v }))}
                    placeholder="hana-instance.us-east-1.rds.amazonaws.com" />
                </div>
                <InputField label="Port" value={hanaCfg.port}
                  onChange={v => setHanaCfg(p => ({ ...p, port: parseInt(v) || 30015 }))}
                  hint="Default: 30015" placeholder="30015" />
              </div>

              {/* Username */}
              <InputField label="Username" value={hanaCfg.username}
                onChange={v => setHanaCfg(p => ({ ...p, username: v }))}
                placeholder="SYSTEM" />

              {/* Password */}
              <div>
                <label className="text-sm font-semibold mb-1.5 block">
                  Password {hanaCfg.has_password && <span className="text-xs font-normal text-muted-foreground ml-1">(sudah tersimpan — kosongkan untuk tetap pakai yang lama)</span>}
                </label>
                <div className="relative">
                  <input type={showHanaPwd ? "text" : "password"} value={hanaPassword}
                    onChange={e => setHanaPassword(e.target.value)}
                    placeholder={hanaCfg.has_password ? "••••••••" : "Masukkan password"}
                    className="w-full px-3 py-2 pr-10 border border-border rounded-lg text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
                  <button type="button" onClick={() => setShowHanaPwd(p => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                    {showHanaPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {/* Database (tenant) */}
              <InputField label="Nama Database / Tenant (opsional)" value={hanaCfg.database}
                onChange={v => setHanaCfg(p => ({ ...p, database: v }))}
                placeholder="HXE atau nama tenant — kosongkan untuk system DB"
                hint="Untuk SAP HANA MDC (Multiple Database Containers) di AWS RDS/EC2." />

              {/* Toggles: encrypt + validate_cert */}
              <div className="grid grid-cols-2 gap-4">
                <label className="flex items-center gap-3 cursor-pointer select-none p-3 rounded-lg border border-border bg-muted/30">
                  <div onClick={() => setHanaCfg(p => ({ ...p, encrypt: !p.encrypt }))}
                    className={`w-10 h-6 rounded-full transition-colors relative shrink-0 ${hanaCfg.encrypt ? "bg-primary" : "bg-muted-foreground/30"}`}>
                    <div className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-all ${hanaCfg.encrypt ? "left-5" : "left-1"}`} />
                  </div>
                  <div>
                    <p className="text-sm font-medium">Enkripsi TLS/SSL</p>
                    <p className="text-xs text-muted-foreground">Enkripsi koneksi ke HANA</p>
                  </div>
                </label>
                <label className="flex items-center gap-3 cursor-pointer select-none p-3 rounded-lg border border-border bg-muted/30">
                  <div onClick={() => setHanaCfg(p => ({ ...p, validate_cert: !p.validate_cert }))}
                    className={`w-10 h-6 rounded-full transition-colors relative shrink-0 ${hanaCfg.validate_cert ? "bg-primary" : "bg-muted-foreground/30"}`}>
                    <div className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-all ${hanaCfg.validate_cert ? "left-5" : "left-1"}`} />
                  </div>
                  <div>
                    <p className="text-sm font-medium">Validasi Sertifikat</p>
                    <p className="text-xs text-muted-foreground">Nonaktifkan untuk self-signed cert</p>
                  </div>
                </label>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-between pt-2 border-t border-border">
                <button onClick={handleHanaTest} disabled={hanaTesting || !hanaCfg.has_password}
                  className="flex items-center gap-2 px-4 py-2.5 border border-orange-300 bg-orange-50 text-orange-800 rounded-lg font-semibold text-sm hover:bg-orange-100 disabled:opacity-60 transition-all">
                  {hanaTesting ? <><Loader2 size={14} className="animate-spin" />Menguji…</> : <><TestTube2 size={14} />Test Koneksi</>}
                </button>
                <button onClick={handleHanaSave} disabled={hanaSaving}
                  className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-lg font-semibold text-sm hover:bg-primary/90 disabled:opacity-60 transition-all shadow">
                  {hanaSaving ? <><Loader2 size={15} className="animate-spin" />Menyimpan…</> : <><Save size={15} />Simpan</>}
                </button>
              </div>

              {hanaTestResult && (
                <div className={`flex items-center gap-2 p-3 rounded-lg text-sm font-medium ${
                  hanaTestResult.ok ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-red-50 text-red-700 border border-red-200"
                }`}>
                  {hanaTestResult.ok ? <CheckCircle size={16} /> : <XCircle size={16} />}
                  {hanaTestResult.msg}
                </div>
              )}
            </div>
          </div>

          {/* ── Test SMTP Card ─────────────────────────────────────────── */}
          <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
            <div className="flex items-center gap-3 px-6 py-4 border-b border-border bg-muted/20">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                <TestTube2 size={18} />
              </div>
              <div>
                <h2 className="font-bold text-base">Test Koneksi SMTP</h2>
                <p className="text-xs text-muted-foreground">Kirim email test untuk verifikasi konfigurasi</p>
              </div>
            </div>
            <div className="p-6 space-y-4">
              <div className="flex gap-3">
                <input value={testEmail} onChange={e => setTestEmail(e.target.value)}
                  placeholder="Masukkan alamat email tujuan test"
                  className="flex-1 px-3 py-2 border border-border rounded-lg text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/40" />
                <button onClick={handleTest} disabled={testing || !cfg.host}
                  className="flex items-center gap-2 px-5 py-2.5 border border-amber-300 bg-amber-50 text-amber-800 rounded-lg font-semibold text-sm hover:bg-amber-100 disabled:opacity-60 transition-all whitespace-nowrap">
                  {testing ? <><Loader2 size={14} className="animate-spin" />Mengirim…</> : <><TestTube2 size={14} />Kirim Test</>}
                </button>
              </div>
              {!cfg.host && <p className="text-xs text-muted-foreground">Simpan konfigurasi SMTP terlebih dahulu sebelum test.</p>}
              {testResult && (
                <div className={`flex items-center gap-2 p-3 rounded-lg text-sm font-medium ${
                  testResult.ok ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-red-50 text-red-700 border border-red-200"
                }`}>
                  {testResult.ok ? <CheckCircle size={16} /> : <XCircle size={16} />}
                  {testResult.msg}
                </div>
              )}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
