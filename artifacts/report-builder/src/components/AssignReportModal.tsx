import React, { useState, useEffect } from 'react';
import { X, UserCheck, Loader2, Check } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

interface User { id: number; name: string; username: string; role: string; }
interface Assignment { user_id: number; name: string; role: string; }

interface Props { reportId: number; reportName: string; onClose: () => void; }

export function AssignReportModal({ reportId, reportName, onClose }: Props) {
  const { user } = useAuth();
  const [users, setUsers]       = useState<User[]>([]);
  const [assigned, setAssigned] = useState<number[]>([]);
  const [saving, setSaving]     = useState(false);
  const [loading, setLoading]   = useState(true);
  const [msg, setMsg]           = useState('');

  useEffect(() => {
    Promise.all([
      fetch(`${BASE}/api/users`, { credentials: 'include' }).then(r => r.json()),
      fetch(`${BASE}/api/reports/${reportId}/assignments`, { credentials: 'include' }).then(r => r.json()),
    ]).then(([allUsers, existingAssignments]: [User[], Assignment[]]) => {
      // Show only non-admin users for assignment
      setUsers(allUsers.filter(u => u.role !== 'Admin'));
      setAssigned(existingAssignments.map(a => a.user_id));
      setLoading(false);
    }).catch(() => setLoading(false));
  }, [reportId]);

  const toggle = (uid: number) =>
    setAssigned(prev => prev.includes(uid) ? prev.filter(x => x !== uid) : [...prev, uid]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`${BASE}/api/reports/${reportId}/assign`, {
        method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userIds: assigned }),
      });
      if (!res.ok) throw new Error('Gagal menyimpan');
      setMsg('Berhasil disimpan!');
      setTimeout(onClose, 800);
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setSaving(false);
    }
  };

  const roleColor: Record<string, string> = {
    Manager: 'bg-blue-100 text-blue-700',
    Analyst: 'bg-amber-100 text-amber-700',
    Viewer:  'bg-gray-100 text-gray-600',
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md flex flex-col max-h-[80vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
              <UserCheck size={18} />
            </div>
            <div>
              <h2 className="font-bold text-foreground text-base">Assign Report</h2>
              <p className="text-xs text-muted-foreground truncate max-w-[220px]">{reportName}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {loading ? (
            <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" /></div>
          ) : users.length === 0 ? (
            <p className="text-center text-muted-foreground py-8 text-sm">Tidak ada user yang tersedia</p>
          ) : users.map(u => {
            const checked = assigned.includes(u.id);
            return (
              <label key={u.id} className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${checked ? 'border-primary/50 bg-primary/5' : 'border-border hover:border-primary/30'}`}>
                <div className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-all ${checked ? 'bg-primary border-primary' : 'border-muted-foreground/40'}`}>
                  {checked && <Check size={12} className="text-primary-foreground" />}
                </div>
                <input type="checkbox" className="sr-only" checked={checked} onChange={() => toggle(u.id)} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-foreground">{u.name}</div>
                  <div className="text-xs text-muted-foreground">@{u.username}</div>
                </div>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${roleColor[u.role] ?? 'bg-gray-100 text-gray-600'}`}>{u.role}</span>
              </label>
            );
          })}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-border flex items-center justify-between gap-3">
          {msg && <p className={`text-sm flex-1 ${msg.includes('Berhasil') ? 'text-emerald-600' : 'text-destructive'}`}>{msg}</p>}
          <div className="flex gap-2 ml-auto">
            <button onClick={onClose} className="px-4 py-2 text-sm font-medium border border-border rounded-lg hover:bg-muted transition-colors">Batal</button>
            <button onClick={save} disabled={saving}
              className="px-4 py-2 text-sm font-semibold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-all disabled:opacity-60 flex items-center gap-2">
              {saving ? <><Loader2 size={14} className="animate-spin" />Menyimpan...</> : 'Simpan Assign'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
