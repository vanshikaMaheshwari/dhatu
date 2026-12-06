import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  IconBuildingCommunity,
  IconBuildingFactory2,
  IconLogin,
  IconRecycle,
  IconShieldCheck,
  IconTool,
  type Icon,
} from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { Bi } from '../../components/Bi';
import { ErrorBox } from '../../components/States';
import { useAuth } from '../../lib/auth';
import { DEMO_ACCOUNTS, type DemoRole } from '../../config/demo-accounts';
import { logError } from '../../lib/errors';

const ROLE_ICONS: Record<DemoRole, Icon> = {
  worker: IconRecycle,
  recycler: IconBuildingFactory2,
  repairer: IconTool,
  officer: IconBuildingCommunity,
  auditor: IconShieldCheck,
};

export function LoginPage() {
  const { t } = useTranslation();
  const { signIn, demoSignIn, busy } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
    } catch (err) {
      logError('sign in', err);
      setError(err);
    } finally {
      setPending(false);
    }
  };

  const demo = async (role: DemoRole) => {
    setError(null);
    try {
      await demoSignIn(role);
    } catch (err) {
      logError('demo sign in', err);
      setError(err);
    }
  };

  return (
    <Screen kind="worker">
      <h1>
        <Bi k="auth.tryDemo" />
      </h1>
      <p className="helper">{t('auth.demoNote')}</p>
      <div className="stack">
        {DEMO_ACCOUNTS.map((a) => {
          const I = ROLE_ICONS[a.role];
          return (
            <button key={a.role} type="button" className="choice" disabled={busy} onClick={() => void demo(a.role)}>
              <span className="icon-tile" aria-hidden="true"><I size={28} /></span>
              <span className="stack" style={{ gap: 0 }}>
                <Bi k={`roles.${a.role}`} />
                <span className="helper">{a.email}</span>
              </span>
            </button>
          );
        })}
      </div>

      {error !== null && <ErrorBox error={error} />}

      <h2 style={{ marginTop: 12 }}>
        <Bi k="auth.signInTitle" />
      </h2>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="email">{t('auth.email')}</label>
          <input id="email" className="input" type="email" autoComplete="email" required
            value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="password">{t('auth.password')}</label>
          <input id="password" className="input" type="password" autoComplete="current-password" required
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button type="submit" className="btn btn-primary btn-block" disabled={pending || busy}>
          <IconLogin size={26} aria-hidden="true" />
          {pending ? t('auth.signingIn') : <Bi k="auth.signIn" />}
        </button>
      </form>
      <p>
        {t('auth.noAccount')} <Link to="/signup">{t('auth.createAccount')}</Link>
      </p>
    </Screen>
  );
}
