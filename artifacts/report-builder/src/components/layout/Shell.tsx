import { Link, useLocation } from "wouter";
import { LayoutDashboard, FileText, Settings, Plus } from "lucide-react";

export function Shell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();

  const navItems = [
    { href: "/", label: "Dashboard", icon: LayoutDashboard },
    { href: "/reports", label: "All Reports", icon: FileText },
  ];

  return (
    <div className="flex min-h-screen w-full bg-background font-sans text-foreground">
      <aside className="w-64 flex-shrink-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground flex flex-col z-20 shadow-xl">
        <div className="h-16 flex items-center px-6 font-bold text-xl tracking-tight border-b border-sidebar-border/50">
          <div className="w-8 h-8 rounded bg-primary mr-3 flex items-center justify-center text-primary-foreground shadow-sm">
            <LayoutDashboard size={18} />
          </div>
          QueryForge
        </div>
        <nav className="flex-1 py-6 flex flex-col gap-2 px-4">
          {navItems.map((item) => {
            const isActive = location === item.href || (item.href !== '/' && location.startsWith(item.href));
            return (
              <Link key={item.href} href={item.href} className={`flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-medium transition-all duration-200 ${isActive ? 'bg-primary/10 text-primary shadow-sm ring-1 ring-primary/20' : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground'}`}>
                <item.icon size={18} />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="p-6 border-t border-sidebar-border/50">
          <Link href="/reports/new" className="flex items-center justify-center w-full gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-4 py-2.5 rounded-lg text-sm font-semibold transition-all shadow-md hover:shadow-lg hover:-translate-y-0.5">
            <Plus size={18} />
            New Report
          </Link>
        </div>
      </aside>
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-background">
        {children}
      </main>
    </div>
  );
}
