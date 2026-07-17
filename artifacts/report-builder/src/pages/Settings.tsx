import React, { useState, useEffect } from "react";
import {
  Settings as SettingsIcon, Mail, Save, TestTube2,
  Loader2, CheckCircle, XCircle, Eye, EyeOff, ToggleLeft, ToggleRight,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

interface SmtpConfig {
  host: string; port: number; username: string;
  from_email: string; from_name: string;
  use_tls: boolean; enabled: boolean; has_password: boolean;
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

  useEffect(() => {
    (async () => {
      try {
        const data = await api("GET", "/settings/smtp");
        if (data) setCfg(data);
      } catch (e: any) { toast.error(e.message); }
      finally { setLoading(false); }
    })();
  }, []);

  const set = (key: keyof SmtpConfig, val: any) => setCfg(p => ({ ...p, [key]: val }));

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
