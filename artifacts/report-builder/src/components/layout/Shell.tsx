import React from "react";
import { Link, useLocation } from "wouter";
import {
  LayoutDashboard, FileText, Plus, Database, LogOut,
  Users, ShieldCheck, Settings, Activity, FolderOpen, PackageOpen,
} from "lucide-react";
import { useAuth, canCreate, isAdmin } from "../../context/AuthContext";

export function Shell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { user, logout } = useAuth();

  const navItems = [
    { href: "/",           label: "Dashboard",        icon: LayoutDashboard },
    { href: "/reports",    label: "Semua Report",      icon: FileText },
    ...(user && (isAdmin(user.role) || user.role === "Manager") ? [
      { href: "/users",    label: "Manajemen User",    icon: Users },
      { href: "/laporan/pemasukan-bahan-baku", label: "Pemasukan BB", icon: PackageOpen },
    ] : []),
    ...(user && isAdmin(user.role) ? [
      { href: "/roles",    label: "Master Role",       icon: ShieldCheck },
      { href: "/db-admin", label: "Kelola Database",   icon: Database },
      { href: "/folders",  label: "Folder Manager",    icon: FolderOpen },
      { href: "/logs",     label: "Log Aktivitas",     icon: Activity },
      { href: "/settings", label: "Pengaturan",        icon: Settings },
    ] : []),
  ];

  const roleBadgeColor: Record<string, string> = {
    Admin:   "bg-red-100 text-red-700",
    Manager: "bg-blue-100 text-blue-700",
    Analyst: "bg-amber-100 text-amber-700",
    Viewer:  "bg-gray-100 text-gray-600",
  };
  const badge = user ? (roleBadgeColor[user.role] ?? "bg-gray-100 text-gray-600") : "";

  return (
    <div className="flex min-h-screen w-full bg-background font-sans text-foreground">
      <aside className="w-64 flex-shrink-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground flex flex-col z-20 shadow-xl">
        {/* Logo */}
        <div className="h-16 flex items-center px-6 font-bold text-xl tracking-tight border-b border-sidebar-border/50">
          <div className="w-8 h-8 rounded bg-primary mr-3 flex items-center justify-center text-primary-foreground shadow-sm">
            <LayoutDashboard size={18} />
          </div>
          QueryForge
        </div>

        {/* Nav */}
        <nav className="flex-1 py-4 flex flex-col gap-0.5 px-3 overflow-y-auto">
          {navItems.map(item => {
            const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
            return (
              <Link key={item.href} href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 ${
                  isActive
                    ? "bg-primary/10 text-primary shadow-sm ring-1 ring-primary/20"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                }`}>
                <item.icon size={17} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* New Report button */}
        {user && canCreate(user.role) && (
          <div className="px-3 pb-2">
            <Link href="/reports/new"
              className="flex items-center justify-center w-full gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-4 py-2.5 rounded-lg text-sm font-semibold transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5">
              <Plus size={18} /> Buat Report
            </Link>
          </div>
        )}

        {/* User info + logout */}
        {user && (
          <div className="p-3 border-t border-sidebar-border/50">
            <div className="flex items-center gap-3 px-2 py-2 rounded-lg">
              <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-primary font-bold text-sm shrink-0">
                {user.name.charAt(0)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-sidebar-foreground truncate">{user.name}</div>
                <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${badge}`}>{user.role}</span>
              </div>
              <button onClick={logout} title="Keluar"
                className="text-sidebar-foreground/50 hover:text-destructive transition-colors shrink-0">
                <LogOut size={16} />
              </button>
            </div>
          </div>
        )}
      </aside>

      <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-background">
        {children}
      </main>
    </div>
  );
}
