import React, { useState, useEffect } from "react";
import {
  Users, Plus, Pencil, Trash2, KeyRound, BookOpen,
  Loader2, X, Search, CheckSquare, Square, ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext";
import { Pagination } from "../components/Pagination";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

interface Role   { id: number; role: string; }
interface User   { id: number; name: string; username: string; email?: string; role: string; role_id: number; }
interface Report { id: number; name: string; description?: string; assigned: boolean; }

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

const ROLE_BADGE: Record<string, string> = {
  Admin:   "bg-red-100 text-red-700",
  Manager: "bg-blue-100 text-blue-700",
  Analyst: "bg-amber-100 text-amber-700",
  Viewer:  "bg-gray-100 text-gray-600",
};

/* ══════════════════════════════════════════════════════════════════════════ */
export default function UserManagement() {
  const { user: me } = useAuth();

  const [users, setUsers]   = useState<User[]>([]);
  const [roles, setRoles]   = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch]   = useState("");
  const [page, setPage]       = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Modals
  const [editUser, setEditUser]     = useState<User | null>(null);  // null = create
  const [showForm, setShowForm]     = useState(false);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [reportTarget, setReportTarget] = useState<User | null>(null);

  // Form state
  const [fName, setFName]         = useState("");
  const [fUsername, setFUsername] = useState("");
  const [fEmail, setFEmail]       = useState("");
  const [fPassword, setFPassword] = useState("");
  const [fRoleId, setFRoleId]     = useState<number>(0);
  const [saving, setSaving]       = useState(false);

  // Reset password
  const [newPwd, setNewPwd]   = useState("");
  const [resetting, setResetting] = useState(false);

  // Report assignment
  const [reports, setReports] = useState<Report[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [savingReports, setSavingReports]   = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [u, r] = await Promise.all([api("GET", "/users"), api("GET", "/roles")]);
      setUsers(u); setRoles(r);
    } catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  /* ── form helpers ──────────────────────────────────────────────────────── */
  const openCreate = () => {
    setEditUser(null); setFName(""); setFUsername(""); setFEmail(""); setFPassword("");
    setFRoleId(roles.find(r => r.role === "Viewer")?.id ?? roles[0]?.id ?? 0);
    setShowForm(true);
  };
  const openEdit = (u: User) => {
    setEditUser(u); setFName(u.name); setFUsername(u.username); setFEmail(u.email ?? ""); setFPassword("");
    setFRoleId(u.role_id); setShowForm(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (editUser) {
        await api("PUT", `/users/${editUser.id}`, { name: fName, username: fUsername, roleId: fRoleId, email: fEmail });
        toast.success("User berhasil diperbarui");
      } else {
        await api("POST", "/users", { name: fName, username: fUsername, password: fPassword, roleId: fRoleId, email: fEmail });
        toast.success("User berhasil dibuat" + (fEmail ? " — email selamat datang terkirim" : ""));
      }
      setShowForm(false); load();
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  const handleDelete = async (u: User) => {
    if (!confirm(`Hapus user "${u.name}"? Semua assignment reportnya juga terhapus.`)) return;
    try {
      await api("DELETE", `/users/${u.id}`);
      toast.success(`User "${u.name}" dihapus`);
      load();
    } catch (e: any) { toast.error(e.message); }
  };

  /* ── reset password ────────────────────────────────────────────────────── */
  const handleReset = async () => {
    if (!resetTarget) return;
    setResetting(true);
    try {
      await api("POST", `/users/${resetTarget.id}/reset-password`, { newPassword: newPwd });
      toast.success(`Password "${resetTarget.name}" berhasil direset`);
      setResetTarget(null); setNewPwd("");
    } catch (e: any) { toast.error(e.message); }
    finally { setResetting(false); }
  };

  /* ── report assignment ─────────────────────────────────────────────────── */
  const openReportAssign = async (u: User) => {
    setReportTarget(u); setLoadingReports(true);
    try {
      const data = await api("GET", `/users/${u.id}/reports`);
      setReports(data);
    } catch (e: any) { toast.error(e.message); }
    finally { setLoadingReports(false); }
  };
  const toggleReport = (id: number) =>
    setReports(p => p.map(r => r.id === id ? { ...r, assigned: !r.assigned } : r));
  const handleSaveReports = async () => {
    if (!reportTarget) return;
    setSavingReports(true);
    try {
      const ids = reports.filter(r => r.assigned).map(r => r.id);
      await api("PUT", `/users/${reportTarget.id}/reports`, { reportIds: ids });
      toast.success("Akses report disimpan");
      setReportTarget(null);
    } catch (e: any) { toast.error(e.message); }
    finally { setSavingReports(false); }
  };

  const filtered = users.filter(u =>
    u.name.toLowerCase().includes(search.toLowerCase()) ||
    u.username.toLowerCase().includes(search.toLowerCase()) ||
    u.role.toLowerCase().includes(search.toLowerCase())
  );
  const totalPages = Math.ceil(filtered.length / pageSize);
  const paged      = filtered.slice((page - 1) * pageSize, page * pageSize);

  /* ══ UI ═══════════════════════════════════════════════════════════════════ */
  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="shrink-0 px-8 pt-8 pb-4 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-3">
            <Users className="text-primary" /> Manajemen User
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Kelola akun, role, dan akses report setiap user
          </p>
        </div>
        {me?.role === "Admin" && (
          <button onClick={openCreate}
            className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-lg font-semibold text-sm shadow hover:bg-primary/90 transition-all">
            <Plus size={16} /> Tambah User
          </button>
        )}
      </div>

      {/* Search */}
      <div className="shrink-0 px-8 pb-4">
        <div className="relative max-w-sm">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
            placeholder="Cari nama, username, role…"
            className="w-full pl-9 pr-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40" />
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-y-auto px-8 pb-8">
        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
        ) : (
          <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="text-left px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Nama</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Username</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Email</th>
                  <th className="text-left px-5 py-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Role</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wide">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paged.map(u => (
                  <tr key={u.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-3.5 font-semibold text-foreground">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center font-bold text-xs shrink-0">
                          {u.name.charAt(0)}
                        </div>
                        {u.name}
                        {u.id === me?.id && <span className="text-[10px] bg-primary/10 text-primary px-1.5 rounded font-medium">Anda</span>}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-muted-foreground text-xs">{u.username}</td>
                    <td className="px-5 py-3.5 text-muted-foreground text-xs">{u.email || <span className="italic opacity-50">—</span>}</td>
                    <td className="px-5 py-3.5">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded ${ROLE_BADGE[u.role] ?? "bg-gray-100 text-gray-600"}`}>
                        {u.role}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        {/* Assign Reports */}
                        <button onClick={() => openReportAssign(u)} title="Kelola akses report"
                          className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-border rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
                          <BookOpen size={12} /> Report
                        </button>
                        {/* Reset Password */}
                        {me?.role === "Admin" && (
                          <button onClick={() => { setResetTarget(u); setNewPwd(""); }} title="Reset password"
                            className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-border rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground">
                            <KeyRound size={12} /> Reset
                          </button>
                        )}
                        {/* Edit */}
                        {me?.role === "Admin" && (
                          <button onClick={() => openEdit(u)} title="Edit user"
                            className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-border rounded-lg hover:bg-muted transition-colors">
                            <Pencil size={12} /> Edit
                          </button>
                        )}
                        {/* Delete */}
                        {me?.role === "Admin" && u.id !== me.id && (
                          <button onClick={() => handleDelete(u)} title="Hapus user"
                            className="flex items-center gap-1 text-xs px-2.5 py-1.5 border border-destructive/30 text-destructive rounded-lg hover:bg-destructive/10 transition-colors">
                            <Trash2 size={12} /> Hapus
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr><td colSpan={5} className="text-center py-10 text-muted-foreground">Tidak ada user ditemukan</td></tr>
                )}
              </tbody>
            </table>
            <div className="px-4">
              <Pagination
                page={page} totalPages={totalPages} total={filtered.length}
                pageSize={pageSize} onPageChange={setPage}
                onPageSizeChange={s => { setPageSize(s); setPage(1); }}
              />
            </div>
          </div>
        )}
      </div>

      {/* ── Create/Edit User Modal ──────────────────────────────────────────── */}
      {showForm && (
        <Modal title={editUser ? `Edit User — ${editUser.name}` : "Tambah User Baru"} onClose={() => setShowForm(false)}>
          <div className="space-y-4 p-6">
            <Field label="Nama Lengkap">
              <input value={fName} onChange={e => setFName(e.target.value)} placeholder="contoh: Budi Santoso"
                className="input" />
            </Field>
            <Field label="Username">
              <input value={fUsername} onChange={e => setFUsername(e.target.value.toLowerCase())} placeholder="contoh: budi.santoso"
                className="input" />
              <p className="text-xs text-muted-foreground mt-1">Huruf kecil, angka, titik, underscore, strip</p>
            </Field>
            <Field label={<>Email <span className="text-muted-foreground font-normal text-xs">(opsional)</span></>}>
              <input type="email" value={fEmail} onChange={e => setFEmail(e.target.value)} placeholder="user@domain.com"
                className="input" />
              <p className="text-xs text-muted-foreground mt-1">Digunakan untuk reset password dan notifikasi email</p>
            </Field>
            {!editUser && (
              <Field label="Password Awal">
                <input type="password" value={fPassword} onChange={e => setFPassword(e.target.value)} placeholder="Min. 6 karakter"
                  className="input" />
              </Field>
            )}
            <Field label="Role">
              <select value={fRoleId} onChange={e => setFRoleId(Number(e.target.value))} className="input">
                {roles.map(r => <option key={r.id} value={r.id}>{r.role}</option>)}
              </select>
            </Field>
          </div>
          <ModalFooter onClose={() => setShowForm(false)}>
            <button onClick={handleSave} disabled={saving || !fName.trim() || !fUsername.trim() || (!editUser && !fPassword.trim())}
              className="btn-primary flex items-center gap-2">
              {saving ? <><Loader2 size={14} className="animate-spin" />Menyimpan…</> : editUser ? "Simpan Perubahan" : "Buat User"}
            </button>
          </ModalFooter>
        </Modal>
      )}

      {/* ── Reset Password Modal ────────────────────────────────────────────── */}
      {resetTarget && (
        <Modal title={`Reset Password — ${resetTarget.name}`} onClose={() => setResetTarget(null)}>
          <div className="p-6 space-y-4">
            <p className="text-sm text-muted-foreground">
              Password lama akan langsung diganti.{" "}
              {resetTarget?.email
                ? <>Email notifikasi akan dikirim ke <strong>{resetTarget.email}</strong>.</>
                : <>User tidak memiliki email — notifikasi tidak akan dikirim.</>
              }
            </p>
            <Field label="Password Baru">
              <input type="password" value={newPwd} onChange={e => setNewPwd(e.target.value)} placeholder="Min. 6 karakter"
                className="input" autoFocus />
            </Field>
          </div>
          <ModalFooter onClose={() => setResetTarget(null)}>
            <button onClick={handleReset} disabled={resetting || newPwd.length < 6}
              className="btn-primary flex items-center gap-2">
              {resetting ? <><Loader2 size={14} className="animate-spin" />Mereset…</> : <><KeyRound size={14} /> Reset Password</>}
            </button>
          </ModalFooter>
        </Modal>
      )}

      {/* ── Report Assignment Modal ─────────────────────────────────────────── */}
      {reportTarget && (
        <Modal title={`Akses Report — ${reportTarget.name}`} onClose={() => setReportTarget(null)} wide>
          <div className="p-6">
            <p className="text-sm text-muted-foreground mb-4">
              Centang report yang boleh diakses oleh <strong>{reportTarget.name}</strong>.{" "}
              {(reportTarget.role === "Admin" || reportTarget.role === "Manager") && (
                <span className="text-amber-600 font-medium">
                  ⚠️ Role {reportTarget.role} sudah otomatis bisa melihat semua report — assignment ini tidak berpengaruh.
                </span>
              )}
            </p>
            {loadingReports ? (
              <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary w-6 h-6" /></div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {/* Select all toggle */}
                <button onClick={() => setReports(p => p.map(r => ({ ...r, assigned: !p.every(x => x.assigned) })))}
                  className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground mb-3 transition-colors">
                  {reports.every(r => r.assigned) ? <CheckSquare size={14} className="text-primary" /> : <Square size={14} />}
                  Pilih Semua
                </button>
                {reports.map(r => (
                  <label key={r.id} className="flex items-start gap-3 p-3 rounded-lg border border-border hover:bg-muted/40 cursor-pointer transition-colors">
                    <input type="checkbox" checked={r.assigned} onChange={() => toggleReport(r.id)} className="mt-0.5 w-4 h-4 accent-primary" />
                    <div>
                      <div className="font-semibold text-sm text-foreground">{r.name}</div>
                      {r.description && <div className="text-xs text-muted-foreground mt-0.5">{r.description}</div>}
                    </div>
                  </label>
                ))}
                {reports.length === 0 && <p className="text-center text-muted-foreground text-sm py-4">Belum ada report</p>}
              </div>
            )}
          </div>
          <ModalFooter onClose={() => setReportTarget(null)}>
            <button onClick={handleSaveReports} disabled={savingReports || loadingReports}
              className="btn-primary flex items-center gap-2">
              {savingReports ? <><Loader2 size={14} className="animate-spin" />Menyimpan…</> : <><ShieldCheck size={14} /> Simpan Akses</>}
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}

/* ── Shared small components ─────────────────────────────────────────────── */
function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className={`bg-card border border-border rounded-2xl shadow-2xl w-full ${wide ? "max-w-lg" : "max-w-md"} max-h-[90vh] flex flex-col overflow-hidden`}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <h2 className="font-bold text-base">{title}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}
function ModalFooter({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="flex justify-end gap-2 px-6 py-4 border-t border-border shrink-0">
      <button onClick={onClose} className="px-4 py-2 text-sm border border-border rounded-lg hover:bg-muted">Batal</button>
      {children}
    </div>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-sm font-semibold mb-1.5 block">{label}</label>
      {children}
    </div>
  );
}
