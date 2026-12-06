import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconBuildingFactory2, IconRecycle, IconTool, IconUserPlus, type Icon } from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { Bi } from '../../components/Bi';
import { ErrorBox } from '../../components/States';
import { useAuth, type SignUpInput } from '../../lib/auth';
import { logError } from '../../lib/errors';

type SignupRole = SignUpInput['role'];

const OPTIONS: { role: SignupRole; key: string; icon: Icon }[] = [
  { role: 'worker', key: 'auth.asWorker', icon: IconRecycle },
  { role: 'recycler', key: 'auth.asRecycler', icon: IconBuildingFactory2 },
  { role: 'repairer', key: 'auth.asRepairer', icon: IconTool },
];

export function SignupPage() {
  const { t, i18n } = useTranslation();
  const { signUp } = useAuth();
  const [role, setRole] = useState<SignupRole>('worker');
  const [form, setForm] = useState({
    displayName: '', phone: '', email: '', password: '', orgName: '', cpcbRegNo: '',
    businessKind: 'recycler' as 'recycler' | 'refurbisher', acceptsBatteries: false,
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<null | { needsConfirmation: boolean }>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string; checked?: boolean; type?: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.password.length < 8) {
      setError({ code: 'weak_password' });
      return;
    }
    setPending(true);
    setError(null);
    try {
      const r = await signUp({ ...form, role, email: form.email.trim(), lang: i18n.language });
      setDone(r);
    } catch (err) {
      logError('sign up', err);
      setError(err);
    } finally {
      setPending(false);
    }
  };

  if (done) {
    return (
      <Screen kind="worker" action={<Link to="/login" className="btn btn-primary btn-block"><Bi k="auth.signIn" /></Link>}>
        <div className="success pop">{done.needsConfirmation ? t('auth.checkEmail') : t('auth.created')}</div>
        {role !== 'worker' && <p>{t('auth.pendingNote')}</p>}
      </Screen>
    );
  }

  const isBusiness = role !== 'worker';
  return (
    <Screen kind="worker">
      <h1><Bi k="auth.signUpTitle" /></h1>
      <form className="form" onSubmit={submit}>
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 600, marginBottom: 8 }}>{t('auth.iAm')}</legend>
          {OPTIONS.map((o) => (
            <button key={o.role} type="button" className="choice" aria-pressed={role === o.role} onClick={() => setRole(o.role)}>
              <span className="icon-tile" aria-hidden="true"><o.icon size={28} /></span>
              <Bi k={o.key} />
            </button>
          ))}
        </fieldset>

        <div className="field">
          <label htmlFor="name">{t('auth.name')}</label>
          <input id="name" className="input" required maxLength={100} autoComplete="name"
            value={form.displayName} onChange={set('displayName')} />
        </div>
        <div className="field">
          <label htmlFor="phone">{t('auth.phone')}</label>
          <input id="phone" className="input" type="tel" maxLength={20} autoComplete="tel"
            value={form.phone} onChange={set('phone')} />
        </div>

        {isBusiness && (
          <>
            <div className="field">
              <label htmlFor="org">{t('auth.orgName')}</label>
              <input id="org" className="input" required maxLength={200} value={form.orgName} onChange={set('orgName')} />
            </div>
            {role === 'recycler' && (
              <>
                <div className="row">
                  {(['recycler', 'refurbisher'] as const).map((k) => (
                    <button key={k} type="button" className="choice" style={{ flex: 1, minHeight: 56 }}
                      aria-pressed={form.businessKind === k}
                      onClick={() => setForm((f) => ({ ...f, businessKind: k }))}>
                      {t(k === 'recycler' ? 'auth.kindRecycler' : 'auth.kindRefurbisher')}
                    </button>
                  ))}
                </div>
                <div className="field">
                  <label htmlFor="cpcb">{t('auth.cpcb')}</label>
                  <input id="cpcb" className="input" maxLength={50} value={form.cpcbRegNo} onChange={set('cpcbRegNo')} />
                </div>
                <label className="row" style={{ minHeight: 56 }}>
                  <input type="checkbox" style={{ width: 28, height: 28 }} checked={form.acceptsBatteries}
                    onChange={set('acceptsBatteries')} />
                  {t('auth.acceptsBatteries')}
                </label>
              </>
            )}
            <p className="helper">{t('auth.pendingNote')}</p>
          </>
        )}

        <div className="field">
          <label htmlFor="email">{t('auth.email')}</label>
          <input id="email" className="input" type="email" required autoComplete="email"
            value={form.email} onChange={set('email')} />
        </div>
        <div className="field">
          <label htmlFor="password">{t('auth.password')}</label>
          <input id="password" className="input" type="password" required minLength={8} autoComplete="new-password"
            value={form.password} onChange={set('password')} />
        </div>

        {error !== null && <ErrorBox error={error} />}

        <button type="submit" className="btn btn-primary btn-block" disabled={pending}>
          <IconUserPlus size={26} aria-hidden="true" />
          {pending ? t('auth.creating') : <Bi k="auth.create" />}
        </button>
      </form>
      <p>
        {t('auth.haveAccount')} <Link to="/login">{t('auth.signIn')}</Link>
      </p>
    </Screen>
  );
}
