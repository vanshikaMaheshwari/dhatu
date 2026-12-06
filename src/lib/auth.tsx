import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { DEMO_ACCOUNTS, type DemoRole } from '../config/demo-accounts';
import { setLanguage } from '../i18n';
import { DEMO_PASSWORD, supabase } from './supabase';
import { logError } from './errors';

export type Role = 'worker' | 'recycler' | 'repairer' | 'officer' | 'auditor';

export interface Profile {
  id: string;
  role: Role;
  display_name: string | null;
  lang: string;
  is_demo: boolean;
  home_ward_id: string | null;
}

export interface Business {
  kind: 'recycler' | 'refurbisher' | 'repairer';
  org_name: string;
  cpcb_reg_no: string | null;
  status: 'pending' | 'approved' | 'rejected';
  accepts_batteries: boolean;
  is_fallback: boolean;
}

export interface SignUpInput {
  email: string;
  password: string;
  role: 'worker' | 'recycler' | 'repairer';
  displayName: string;
  phone?: string;
  lang: string;
  orgName?: string;
  cpcbRegNo?: string;
  businessKind?: 'recycler' | 'refurbisher';
  acceptsBatteries?: boolean;
}

interface AuthState {
  /** undefined while the session is being restored */
  session: Session | null | undefined;
  profile: Profile | null;
  business: Business | null;
  /** true while signing in a demo account and resetting its data */
  busy: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  demoSignIn: (role: DemoRole) => Promise<void>;
  signUp: (input: SignUpInput) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    // Keep this callback synchronous: Supabase warns against awaiting API calls inside it.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;

  const loadProfile = useCallback(async (uid: string | null) => {
    if (!supabase || !uid) {
      setProfile(null);
      setBusiness(null);
      return;
    }
    const [p, b] = await Promise.all([
      supabase.from('profiles').select('id, role, display_name, lang, is_demo, home_ward_id').eq('id', uid).maybeSingle(),
      supabase.from('businesses').select('kind, org_name, cpcb_reg_no, status, accepts_batteries, is_fallback').eq('profile_id', uid).maybeSingle(),
    ]);
    if (p.error) logError('load profile', p.error);
    if (b.error) logError('load business', b.error);
    setProfile((p.data as Profile) ?? null);
    setBusiness((b.data as Business) ?? null);
    if (p.data?.lang) setLanguage(p.data.lang);
  }, []);

  useEffect(() => {
    void loadProfile(userId);
  }, [userId, loadProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('not configured');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }, []);

  const demoSignIn = useCallback(
    async (role: DemoRole) => {
      if (!supabase) throw new Error('not configured');
      const account = DEMO_ACCOUNTS.find((a) => a.role === role);
      if (!account) throw new Error('unknown demo role');
      setBusy(true);
      try {
        const { error } = await supabase.auth.signInWithPassword({ email: account.email, password: DEMO_PASSWORD });
        if (error) throw error;
        // Demo data resets on every login.
        const reset = await supabase.rpc('reset_demo_data');
        if (reset.error) logError('reset demo data', reset.error);
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const signUp = useCallback(async (input: SignUpInput) => {
    if (!supabase) throw new Error('not configured');
    const { data, error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: {
          role: input.role,
          display_name: input.displayName,
          phone: input.phone ?? '',
          lang: input.lang,
          org_name: input.orgName ?? '',
          cpcb_reg_no: input.cpcbRegNo ?? '',
          business_kind: input.businessKind ?? 'recycler',
          accepts_batteries: input.acceptsBatteries ? 'true' : 'false',
        },
      },
    });
    if (error) throw error;
    return { needsConfirmation: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut();
  }, []);

  const refresh = useCallback(() => loadProfile(userId), [loadProfile, userId]);

  const value = useMemo<AuthState>(
    () => ({ session, profile, business, busy, signIn, demoSignIn, signUp, signOut, refresh }),
    [session, profile, business, busy, signIn, demoSignIn, signUp, signOut, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export const HOME_BY_ROLE: Record<Role, string> = {
  worker: '/worker',
  recycler: '/recycler',
  repairer: '/repairer',
  officer: '/city',
  auditor: '/auditor',
};
