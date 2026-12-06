import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconLogout } from '@tabler/icons-react';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { LANGUAGES, setLanguage } from '../i18n';
import { ReadAloudButton } from './ReadAloud';

interface Props {
  /** worker = big, loud, one action per screen; data = calmer, denser */
  kind: 'worker' | 'data';
  children: ReactNode;
  /** Bottom-pinned primary action (worker screens). */
  action?: ReactNode;
  /** Sell-flow step (0-4) shown as filled/empty segments: photo, works?, price, safety, sell. */
  progress?: number;
}

const STEP_KEYS = ['sell.stepPhoto', 'sell.stepWorks', 'sell.stepPrice', 'sell.stepSafety', 'sell.stepSell'];

export function Screen({ kind, children, action, progress }: Props) {
  const { t, i18n } = useTranslation();
  const { session, profile, signOut } = useAuth();

  const changeLang = (code: string) => {
    setLanguage(code);
    if (profile && supabase) void supabase.from('profiles').update({ lang: code }).eq('id', profile.id);
  };

  return (
    <div className={`app screen-${kind}`}>
      <header className="header">
        <div className="header-inner">
          <Link to="/" className="brand" aria-label="Dhatu home">
            {t('app.name')}
          </Link>
          {kind === 'worker' && <ReadAloudButton />}
          <label className="sr-only" htmlFor="lang-select">
            {t('common.language')}
          </label>
          <select
            id="lang-select"
            className="lang-select"
            value={i18n.language}
            onChange={(e) => changeLang(e.target.value)}
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          {session && (
            <button type="button" className="header-btn" onClick={() => void signOut()} aria-label={t('common.signOut')}>
              <IconLogout size={22} aria-hidden="true" />
              <span className="sr-only">{t('common.signOut')}</span>
            </button>
          )}
        </div>
        {progress !== undefined && (
          <div className="steps" role="progressbar" aria-valuemin={1} aria-valuemax={5} aria-valuenow={progress + 1}
            aria-valuetext={`${progress + 1} / 5: ${t(STEP_KEYS[progress])}`}>
            {STEP_KEYS.map((k, i) => (
              <span key={k} className={`step ${i <= progress ? 'step-done' : ''}`} title={t(k)} />
            ))}
          </div>
        )}
      </header>
      <main className="page" id="main">
        {children}
        {action && <div className="bottom-action">{action}</div>}
      </main>
    </div>
  );
}
