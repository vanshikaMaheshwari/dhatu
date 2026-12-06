import type { ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconArrowLeft } from '@tabler/icons-react';
import { AuthProvider, HOME_BY_ROLE, useAuth, type Role } from './lib/auth';
import { supabase } from './lib/supabase';
import { Screen } from './components/Screen';
import { Bi } from './components/Bi';
import { Loading } from './components/States';
import { Landing } from './features/public/Landing';
import { LoginPage } from './features/auth/LoginPage';
import { SignupPage } from './features/auth/SignupPage';
import { WorkerHome } from './features/worker/WorkerHome';
import { RecyclerHome } from './features/recycler/RecyclerHome';
import { RepairerHome } from './features/repairer/RepairerHome';
import { OfficerHome } from './features/city/OfficerHome';
import { AuditorHome } from './features/auditor/AuditorHome';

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

function ComingSoon({ back }: { back: string }) {
  const { t } = useTranslation();
  return (
    <Screen
      kind="worker"
      action={
        <Link to={back} className="btn btn-secondary btn-block">
          <IconArrowLeft size={26} aria-hidden="true" />
          <Bi k="common.back" />
        </Link>
      }
    >
      <div className="info">{t('common.comingSoon')}</div>
    </Screen>
  );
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

          <Route path="/worker" element={<RequireRole role="worker"><WorkerHome /></RequireRole>} />
          <Route path="/worker/sell" element={<RequireRole role="worker"><ComingSoon back="/worker" /></RequireRole>} />
          <Route path="/recycler" element={<RequireRole role="recycler"><RecyclerHome /></RequireRole>} />
          <Route path="/repairer" element={<RequireRole role="repairer"><RepairerHome /></RequireRole>} />
          <Route path="/city" element={<RequireRole role="officer"><OfficerHome /></RequireRole>} />
          <Route path="/auditor" element={<RequireRole role="auditor"><AuditorHome /></RequireRole>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
