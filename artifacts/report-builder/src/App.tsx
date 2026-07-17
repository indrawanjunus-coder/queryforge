import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@radix-ui/react-tooltip';
import { Route, Switch, Router as WouterRouter, useLocation } from 'wouter';
import { Shell } from './components/layout/Shell';
import Dashboard from './pages/Dashboard';
import Reports from './pages/Reports';
import ReportBuilder from './pages/ReportBuilder';
import ReportViewer from './pages/ReportViewer';
import Login from './pages/Login';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import DbAdmin from './pages/DbAdmin';
import FolderManager from './pages/FolderManager';
import UserManagement from './pages/UserManagement';
import RoleMaster from './pages/RoleMaster';
import Settings from './pages/Settings';
import ActivityLog from './pages/ActivityLog';
import LaporanPemasukanBahanBaku from './pages/LaporanPemasukanBahanBaku';
import NotFound from './pages/not-found';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Loader2 } from 'lucide-react';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

function ProtectedRouter() {
  const { user, isLoading } = useAuth();
  const [location] = useLocation();

  // Public routes — accessible without authentication
  if (location.startsWith('/forgot-password')) return <ForgotPassword />;
  if (location.startsWith('/reset-password'))  return <ResetPassword />;

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="animate-spin text-primary w-8 h-8" />
      </div>
    );
  }

  if (!user) return <Login />;

  return (
    <Shell>
      <Switch>
        <Route path="/"                  component={Dashboard} />
        <Route path="/reports"           component={Reports} />
        <Route path="/reports/new"       component={ReportBuilder} />
        <Route path="/reports/:id/edit"  component={ReportBuilder} />
        <Route path="/reports/:id/run"   component={ReportViewer} />
        <Route path="/users"             component={UserManagement} />
        <Route path="/roles"             component={RoleMaster} />
        <Route path="/db-admin"          component={DbAdmin} />
        <Route path="/folders"           component={FolderManager} />
        <Route path="/logs"              component={ActivityLog} />
        <Route path="/settings"          component={Settings} />
        <Route path="/laporan/pemasukan-bahan-baku" component={LaporanPemasukanBahanBaku} />
        <Route                           component={NotFound} />
      </Switch>
    </Shell>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <ProtectedRouter />
          </WouterRouter>
          <Toaster richColors position="top-right" />
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
