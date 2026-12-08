import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconBuildingCommunity, IconBuildingFactory2, IconFlame, IconLogin, IconRecycle, IconUserPlus } from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { Bi } from '../../components/Bi';

export function Landing() {
  const { t } = useTranslation();
  return (
    <Screen
      kind="worker"
      action={
        <div className="stack">
          <Link to="/login" className="btn btn-primary btn-block">
            <IconLogin size={26} aria-hidden="true" />
            <Bi k="landing.signIn" />
          </Link>
          <Link to="/signup" className="btn btn-secondary btn-block">
            <IconUserPlus size={26} aria-hidden="true" />
            <Bi k="landing.createAccount" />
          </Link>
        </div>
      }
    >
      <div className="price-band">
        <div className="amount">{t('app.name')}</div>
        <div style={{ fontSize: 20, fontWeight: 700 }}>{t('app.tagline')}</div>
      </div>
      <p>{t('app.intro')}</p>
      <h2>{t('landing.who')}</h2>
      <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        <li className="row" style={{ flexWrap: 'nowrap' }}>
          <span className="icon-tile" aria-hidden="true"><IconRecycle size={28} /></span>
          <span>{t('landing.forWorker')}</span>
        </li>
        <li className="row" style={{ flexWrap: 'nowrap' }}>
          <span className="icon-tile" aria-hidden="true"><IconBuildingFactory2 size={28} /></span>
          <span>{t('landing.forRecycler')}</span>
        </li>
        <li className="row" style={{ flexWrap: 'nowrap' }}>
          <span className="icon-tile" aria-hidden="true"><IconBuildingCommunity size={28} /></span>
          <span>{t('landing.forCity')}</span>
        </li>
      </ul>
      <Link to="/report" className="choice">
        <span className="icon-tile" aria-hidden="true" style={{ background: 'var(--red-soft)', color: 'var(--red)' }}><IconFlame size={28} /></span>
        <span className="stack" style={{ gap: 2 }}>
          <Bi k="landing.report" />
          <span className="helper">{t('landing.reportHelp')}</span>
        </span>
      </Link>
    </Screen>
  );
}
