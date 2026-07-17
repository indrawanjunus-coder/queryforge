import React, { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { LayoutDashboard, Eye, EyeOff, ArrowLeft, Loader2, CheckCircle, XCircle, KeyRound } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

type State = "validating" | "invalid" | "form" | "success";

export default function ResetPassword() {
  const [, setLocation] = useLocation();
  const token = new URLSearchParams(window.location.search).get("token") ?? "";

  const [state, setState]         = useState<State>("validating");
  const [userName, setUserName]   = useState("");
  const [invalidReason, setInvalidReason] = useState("");

  const [newPwd, setNewPwd]       = useState("");
  const [confirmPwd, setConfirm]  = useState("");
  const [showPwd, setShowPwd]     = useState(false);
  const [error, setError]         = useState("");
  const [submitting, setSubmitting] = useState(false);

  /* Validate token on mount */
  useEffect(() => {
    if (!token) { setState("invalid"); setInvalidReason("Token tidak ditemukan di URL"); return; }
    fetch(`${BASE}/api/auth/validate-reset-token/${encodeURIComponent(token)}`, { credentials: "include" })
      .then(r => r.json())
      .then(d => {
        if (d.valid) { setUserName(d.name); setState("form"); }
        else         { setInvalidReason(d.reason ?? "Link tidak valid"); setState("invalid"); }
      })
      .catch(() => { setInvalidReason("Gagal memverifikasi link"); setState("invalid"); });
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (newPwd.length < 6)      { setError("Password minimal 6 karakter"); return; }
    if (newPwd !== confirmPwd)  { setError("Konfirmasi password tidak cocok"); return; }

    setSubmitting(true);
    try {
      const r = await fetch(`${BASE}/api/auth/reset-password`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: newPwd }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Terjadi kesalahan");
      setState("success");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="flex flex-col items-center mb-10">
          <div className="w-14 h-14 rounded-2xl bg-primary flex items-center justify-center text-primary-foreground shadow-lg mb-4">
            <LayoutDashboard size={28} />
          </div>
          <h1 className="text-3xl font-extrabold text-foreground tracking-tight">QueryForge</h1>
          <p className="text-muted-foreground mt-1 text-sm">Buat password baru</p>
        </div>

        <div className="bg-card border border-card-border rounded-2xl p-8 shadow-lg">
          {/* Validating */}
          {state === "validating" && (
            <div className="flex flex-col items-center py-8 gap-3 text-muted-foreground">
              <Loader2 size={32} className="animate-spin text-primary" />
              <p className="text-sm">Memverifikasi link reset…</p>
            </div>
          )}

          {/* Invalid token */}
          {state === "invalid" && (
            <div className="flex flex-col items-center text-center gap-4 py-4">
              <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center">
                <XCircle size={32} className="text-red-500" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-foreground">Link Tidak Valid</h2>
                <p className="text-muted-foreground text-sm mt-2">{invalidReason}</p>
              </div>
              <Link href="/forgot-password"
                className="text-sm text-primary hover:underline font-medium">
                Minta link reset baru →
              </Link>
            </div>
          )}

          {/* Form */}
          {state === "form" && (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-foreground mb-1">
                  Halo, {userName} 👋
                </h2>
                <p className="text-sm text-muted-foreground">
                  Buat password baru untuk akun Anda. Gunakan minimal 6 karakter.
                </p>
              </div>

              {/* New password */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-1.5">Password Baru</label>
                <div className="relative">
                  <KeyRound size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type={showPwd ? "text" : "password"} value={newPwd}
                    onChange={e => setNewPwd(e.target.value)}
                    placeholder="Min. 6 karakter" required autoFocus
                    className="w-full pl-9 pr-10 py-2.5 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all"
                  />
                  <button type="button" onClick={() => setShowPwd(p => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                    {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {/* Confirm */}
              <div>
                <label className="block text-sm font-semibold text-foreground mb-1.5">Konfirmasi Password</label>
                <input
                  type={showPwd ? "text" : "password"} value={confirmPwd}
                  onChange={e => setConfirm(e.target.value)}
                  placeholder="Ulangi password baru" required
                  className={`w-full px-4 py-2.5 bg-background border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 transition-all ${
                    confirmPwd && confirmPwd !== newPwd ? "border-destructive" : "border-border"
                  }`}
                />
                {confirmPwd && confirmPwd !== newPwd && (
                  <p className="text-xs text-destructive mt-1">Password tidak cocok</p>
                )}
              </div>

              {error && (
                <div className="bg-destructive/10 border border-destructive/20 text-destructive text-sm px-4 py-2.5 rounded-lg">
                  {error}
                </div>
              )}

              <button type="submit" disabled={submitting || !newPwd || !confirmPwd}
                className="w-full bg-primary text-primary-foreground py-2.5 rounded-lg font-semibold text-sm hover:bg-primary/90 transition-all shadow-md disabled:opacity-60 flex items-center justify-center gap-2">
                {submitting ? <><Loader2 size={16} className="animate-spin" />Menyimpan…</> : "Simpan Password Baru"}
              </button>
            </form>
          )}

          {/* Success */}
          {state === "success" && (
            <div className="flex flex-col items-center text-center gap-4 py-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center">
                <CheckCircle size={32} className="text-emerald-600" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-foreground">Password Berhasil Diubah!</h2>
                <p className="text-muted-foreground text-sm mt-2">
                  Password baru Anda sudah aktif. Silakan login menggunakan password baru.
                </p>
              </div>
              <Link href="/"
                className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-6 py-2.5 rounded-lg font-semibold text-sm hover:bg-primary/90 transition-all shadow">
                Masuk Sekarang →
              </Link>
            </div>
          )}
        </div>

        {state !== "success" && (
          <div className="flex justify-center mt-6">
            <Link href="/" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft size={14} /> Kembali ke Login
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
