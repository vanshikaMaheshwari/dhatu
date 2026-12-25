import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AuthProvider, HOME_BY_ROLE, useAuth, type Role } from './lib/auth';
import { supabase } from './lib/supabase';
import { Screen } from './components/Screen';
import { Loading } from './components/States';
import { Landing } from './features/public/Landing';
import { LoginPage } from './features/auth/LoginPage';
import { SignupPage } from './features/auth/SignupPage';
import { WorkerHome } from './features/worker/WorkerHome';
import { RecyclerHome } from './features/recycler/RecyclerHome';
import { RepairerHome } from './features/repairer/RepairerHome';
import { AuditorHome } from './features/auditor/AuditorHome';
import { SellFlow } from './features/worker/sell/SellFlow';
import { LotDetail } from './features/worker/LotDetail';
import { WorkerImpact } from './features/worker/WorkerImpact';
import { RecyclerLot } from './features/recycler/RecyclerLot';
import { RecyclerPurchases } from './features/recycler/RecyclerPurchases';

// The map screens load Leaflet on demand so worker phones never download it.
const OfficerHome = lazy(() => import('./features/city/OfficerHome').then((m) => ({ default: m.OfficerHome })));
const PickupPage = lazy(() => import('./features/worker/PickupPage').then((m) => ({ default: m.PickupPage })));
const ReportPage = lazy(() => import('./features/public/ReportPage').then((m) => ({ default: m.ReportPage })));
const lazyPage = (node: ReactNode) => <Suspense fallback={<Loading />}>{node}</Suspense>;

function NotConfigured() {
  const { t } = useTranslation();
  return (
    <Screen kind="worker">
      <h1>{t('setup.title')}</h1>
      <div className="info">{t('setup.body')}</div>
    </Screen>
  );
}

function FullPageLoading() {
  return (
    <Screen kind="worker">
      <Loading />
    </Screen>
  );
}

/** Signed-in users go to their role's home; the public pages stay reachable when signed out. */
function PublicOnly({ children }: { children: ReactNode }) {
  const { session, profile, busy } = useAuth();
  if (session === undefined) return <FullPageLoading />;
  // Wait for a demo reset to finish before entering the app.
  if (session && profile && !busy) return <Navigate to={HOME_BY_ROLE[profile.role]} replace />;
  if (session) return <FullPageLoading />;
  // Keep the page mounted while signing in, so a failed attempt can show its error.
  return <>{children}</>;
}

function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { session, profile, busy } = useAuth();
  if (session === undefined || busy || (session && !profile)) return <FullPageLoading />;
  if (!session) return <Navigate to="/login" replace />;
  if (profile!.role !== role) return <Navigate to={HOME_BY_ROLE[profile!.role]} replace />;
  return <>{children}</>;
}

export default function App() {
  if (!supabase) return <NotConfigured />;
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<PublicOnly><Landing /></PublicOnly>} />
          <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
          <Route path="/signup" element={<PublicOnly><SignupPage /></PublicOnly>} />
          <Route path="/report" element={lazyPage(<ReportPage />)} />

          <Route path="/worker" element={<RequireRole role="worker"><WorkerHome /></RequireRole>} />
          <Route path="/worker/sell" element={<RequireRole role="worker"><SellFlow /></RequireRole>} />
          <Route path="/worker/lots/:id" element={<RequireRole role="worker"><LotDetail /></RequireRole>} />
          <Route path="/worker/lots/:id/pickup" element={<RequireRole role="worker">{lazyPage(<PickupPage />)}</RequireRole>} />
          <Route path="/worker/impact" element={<RequireRole role="worker"><WorkerImpact /></RequireRole>} />
          <Route path="/recycler" element={<RequireRole role="recycler"><RecyclerHome /></RequireRole>} />
          <Route path="/recycler/lots/:id" element={<RequireRole role="recycler"><RecyclerLot /></RequireRole>} />
          <Route path="/recycler/purchases" element={<RequireRole role="recycler"><RecyclerPurchases /></RequireRole>} />
          <Route path="/repairer" element={<RequireRole role="repairer"><RepairerHome /></RequireRole>} />
          <Route path="/city" element={<RequireRole role="officer">{lazyPage(<OfficerHome />)}</RequireRole>} />
          <Route path="/auditor" element={<RequireRole role="auditor"><AuditorHome /></RequireRole>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
