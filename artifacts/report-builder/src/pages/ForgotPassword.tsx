import React, { useState } from "react";
import { Link } from "wouter";
import { LayoutDashboard, Mail, ArrowLeft, Loader2, CheckCircle } from "lucide-react";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function ForgotPassword() {
  const [email, setEmail]     = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent]       = useState(false);
  const [error, setError]     = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      const r = await fetch(`${BASE}/api/auth/forgot-password`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Terjadi kesalahan");
      setSent(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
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
          <p className="text-muted-foreground mt-1 text-sm">Reset kata sandi Anda</p>
        </div>

        <div className="bg-card border border-card-border rounded-2xl p-8 shadow-lg">
          {sent ? (
            /* Success state */
            <div className="flex flex-col items-center text-center gap-4 py-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center">
                <CheckCircle size={32} className="text-emerald-600" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-foreground">Cek inbox Anda</h2>
                <p className="text-muted-foreground text-sm mt-2 leading-relaxed">
                  Jika email <strong>{email}</strong> terdaftar, kami telah mengirimkan link reset password.
                  Link berlaku selama <strong>24 jam</strong>.
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                Tidak menerima email? Cek folder spam atau hubungi administrator.
              </p>
            </div>
          ) : (
            /* Form */
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-foreground mb-1">Lupa Password</h2>
                <p className="text-sm text-muted-foreground">
                  Masukkan email yang terdaftar pada akun Anda. Kami akan mengirimkan link untuk membuat password baru.
                </p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-foreground mb-1.5">Alamat Email</label>
                <div className="relative">
                  <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="email" value={email} onChange={e => setEmail(e.target.value)}
                    placeholder="email@domain.com" required autoFocus
                    className="w-full pl-9 pr-4 py-2.5 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all"
                  />
                </div>
              </div>

              {error && (
                <div className="bg-destructive/10 border border-destructive/20 text-destructive text-sm px-4 py-2.5 rounded-lg">
                  {error}
                </div>
              )}

              <button type="submit" disabled={loading || !email.trim()}
                className="w-full bg-primary text-primary-foreground py-2.5 rounded-lg font-semibold text-sm hover:bg-primary/90 transition-all shadow-md disabled:opacity-60 flex items-center justify-center gap-2">
                {loading ? <><Loader2 size={16} className="animate-spin" />Mengirim…</> : "Kirim Link Reset"}
              </button>
            </form>
          )}
        </div>

        <div className="flex justify-center mt-6">
          <Link href="/login" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft size={14} /> Kembali ke Login
          </Link>
        </div>
      </div>
    </div>
  );
}
