import React, { useState, useEffect } from "react";
import { ShieldCheck, Plus, Pencil, Trash2, Loader2, X, Users } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/AuthContext";
import { Pagination } from "../components/Pagination";

const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

interface Role { id: number; role: string; desc: string | null; user_count: number; }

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

const SYSTEM_ROLES = ["Admin", "Manager", "Analyst", "Viewer"];
const ROLE_COLOR: Record<string, string> = {
  Admin:   "bg-red-100 text-red-700 border-red-200",
  Manager: "bg-blue-100 text-blue-700 border-blue-200",
  Analyst: "bg-amber-100 text-amber-700 border-amber-200",
  Viewer:  "bg-gray-100 text-gray-600 border-gray-200",
};

export default function RoleMaster() {
  const { user: me } = useAuth();
  const [roles, setRoles]   = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage]       = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [showForm, setShowForm] = useState(false);
  const [editRole, setEditRole] = useState<Role | null>(null);
  const [fName, setFName]     = useState("");
  const [fDesc, setFDesc]     = useState("");
  const [saving, setSaving]   = useState(false);

  const load = async () => {
    setLoading(true);
    try { setRoles(await api("GET", "/roles")); }
    catch (e: any) { toast.error(e.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const openCreate = () => { setEditRole(null); setFName(""); setFDesc(""); setShowForm(true); };
  const openEdit   = (r: Role) => { setEditRole(r); setFName(r.role); setFDesc(r.desc ?? ""); setShowForm(true); };

  const handleSave = async () => {
    setSaving(true);
    try {
      if (editRole) {
        await api("PUT", `/roles/${editRole.id}`, { role: fName, desc: fDesc });
        toast.success("Role berhasil diperbarui");
      } else {
        await api("POST", "/roles", { role: fName, desc: fDesc });
        toast.success("Role berhasil dibuat");
      }
      setShowForm(false); load();
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  const handleDelete = async (r: Role) => {
    if (!confirm(`Hapus role "${r.role}"?`)) return;
    try {
      await api("DELETE", `/roles/${r.id}`);
      toast.success(`Role "${r.role}" dihapus`);
      load();
    } catch (e: any) { toast.error(e.message); }
  };

  /* ═════════════════════════════════════════════════════════════════════════ */
  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="shrink-0 px-8 pt-8 pb-6 flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight flex items-center gap-3">
            <ShieldCheck className="text-primary" /> Master Role
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Kelola daftar role dan deskripsinya
          </p>
        </div>
        {me?.role === "Admin" && (
          <button onClick={openCreate}
            className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-lg font-semibold text-sm shadow hover:bg-primary/90 transition-all">
            <Plus size={16} /> Tambah Role
          </button>
        )}
      </div>

      {/* Role cards */}
      <div className="flex-1 overflow-y-auto px-8 pb-4">
        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="animate-spin text-primary w-8 h-8" /></div>
        ) : (
          <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {roles.slice((page - 1) * pageSize, page * pageSize).map(r => {
              const isSystem = SYSTEM_ROLES.includes(r.role);
              const colorCls = ROLE_COLOR[r.role] ?? "bg-violet-100 text-violet-700 border-violet-200";
              return (
                <div key={r.id}
                  className="bg-card border border-border rounded-xl p-5 shadow-sm hover:shadow-md transition-shadow flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${colorCls}`}>
                        <ShieldCheck size={20} />
                      </div>
                      <div>
                        <div className="font-bold text-base text-foreground">{r.role}</div>
                        {isSystem && (
                          <span className="text-[10px] bg-muted text-muted-foreground px-1.5 py-0.5 rounded font-medium">Sistem</span>
                        )}
                      </div>
                    </div>
                    {me?.role === "Admin" && (
                      <div className="flex gap-1 shrink-0">
                        <button onClick={() => openEdit(r)} title="Edit"
                          className="p-1.5 rounded-lg border border-border hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">
                          <Pencil size={13} />
                        </button>
                        {!isSystem && (
                          <button onClick={() => handleDelete(r)} title="Hapus"
                            className="p-1.5 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 transition-colors">
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="text-sm text-muted-foreground min-h-[36px] leading-relaxed">
                    {r.desc || <span className="italic opacity-50">Tidak ada deskripsi</span>}
                  </p>

                  <div className="flex items-center gap-2 pt-2 border-t border-border text-xs text-muted-foreground">
                    <Users size={13} />
                    <span>{r.user_count} user</span>
                  </div>
                </div>
              );
            })}
          </div>
          <Pagination
            page={page} totalPages={Math.ceil(roles.length / pageSize)} total={roles.length}
            pageSize={pageSize} onPageChange={setPage}
            onPageSizeChange={s => { setPageSize(s); setPage(1); }}
          />
          </>
        )}
      </div>

      {/* Form Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={e => e.target === e.currentTarget && setShowForm(false)}>
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <h2 className="font-bold text-base">{editRole ? `Edit Role — ${editRole.role}` : "Tambah Role Baru"}</h2>
              <button onClick={() => setShowForm(false)} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-sm font-semibold mb-1.5 block">Nama Role</label>
                <input value={fName} onChange={e => setFName(e.target.value)} placeholder="contoh: Supervisor"
                  disabled={editRole ? SYSTEM_ROLES.includes(editRole.role) : false}
                  className="w-full px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:bg-muted disabled:cursor-not-allowed" />
                {editRole && SYSTEM_ROLES.includes(editRole.role) && (
                  <p className="text-xs text-amber-600 mt-1">Nama role sistem tidak bisa diubah</p>
                )}
              </div>
              <div>
                <label className="text-sm font-semibold mb-1.5 block">Deskripsi</label>
                <textarea value={fDesc} onChange={e => setFDesc(e.target.value)} placeholder="Jelaskan hak akses role ini…" rows={3}
                  className="w-full px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none" />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-border">
              <button onClick={() => setShowForm(false)}
                className="px-4 py-2 text-sm border border-border rounded-lg hover:bg-muted">Batal</button>
              <button onClick={handleSave} disabled={saving || !fName.trim()}
                className="px-4 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-60 flex items-center gap-2">
                {saving ? <><Loader2 size={14} className="animate-spin" />Menyimpan…</> : editRole ? "Simpan" : "Buat Role"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
