// The worker's own impact: lots sold, earnings, materials recovered, CO2e
// avoided (ESTIMATE), cable sold unburnt, batteries handed over safely, badges.
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  IconArrowLeft, IconAward, IconBattery2, IconCamera, IconCoin, IconFlame, IconLeaf, IconPackage, IconRecycle,
  IconRefresh, IconShieldCheck, IconStar, type Icon,
} from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { Bi } from '../../components/Bi';
import { ErrorBox, Loading } from '../../components/States';
import { useQuery } from '../../lib/useQuery';
import { workerImpact } from '../../lib/impact';
import { formatInr, formatKg } from '../../lib/format';
import { computeBadges, type BadgeId } from '../../shared/badges';
import { IMPACT_UPDATED } from '../../shared/impact';

const BADGE_ICON: Record<BadgeId, Icon> = {
  first_sale: IconCoin,
  unburnt_cable: IconFlame,
  battery_safe: IconBattery2,
  reuse_first: IconRefresh,
  safety_star: IconShieldCheck,
  ten_lots: IconStar,
};

function Stat({ icon: I, k, value }: { icon: Icon; k: string; value: string }) {
  return (
    <div className="stat">
      <span className="icon-tile" aria-hidden="true"><I size={26} /></span>
      <div className="stack" style={{ gap: 0 }}>
        <strong className="stat-value">{value}</strong>
        <Bi k={k} />
      </div>
    </div>
  );
}

export function WorkerImpact() {
  const { t } = useTranslation();
  const q = useQuery(workerImpact, []);

  return (
    <Screen
      kind="worker"
      action={
        <Link to="/worker" className="btn btn-secondary btn-block">
          <IconArrowLeft size={26} aria-hidden="true" />
          <Bi k="impact.back" />
        </Link>
      }
    >
      <h1><Bi k="impact.title" /></h1>
      {q.loading && <Loading />}
      {q.error !== null && <ErrorBox error={q.error} onRetry={q.reload} />}
      {q.data && q.data.lots_sold === 0 && (
        <div className="info stack">
          <span>{t('impact.noSales')}</span>
          <Link to="/worker/sell" className="btn btn-primary btn-block">
            <IconCamera size={26} aria-hidden="true" />
            <Bi k="worker.sell" />
          </Link>
        </div>
      )}
      {q.data && (
        <>
          <div className="price-band">
            <Bi k="impact.earnings" />
            <div className="amount">{formatInr(q.data.earnings_inr)}</div>
            <div>{t('impact.fromLots', { count: q.data.lots_sold })}</div>
          </div>

          <div className="stat-grid">
            <Stat icon={IconRecycle} k="impact.materials" value={t('impact.kg', { v: formatKg(q.data.materials_kg) })} />
            <Stat icon={IconLeaf} k="impact.co2e" value={t('impact.kgCo2', { v: formatKg(q.data.co2e_kg) })} />
            <Stat icon={IconFlame} k="impact.cable" value={t('impact.kg', { v: formatKg(q.data.cable_unburnt_kg) })} />
            <Stat icon={IconBattery2} k="impact.battery" value={t('impact.kg', { v: formatKg(q.data.battery_kg) })} />
            <Stat icon={IconPackage} k="impact.reused" value={String(q.data.devices_reused)} />
          </div>
          <p className="helper" style={{ margin: 0 }}>{t('impact.estimateNote')}</p>

          <section className="stack" aria-labelledby="badges-title">
            <h2 id="badges-title" style={{ margin: 0 }}>
              <IconAward size={26} aria-hidden="true" style={{ verticalAlign: '-5px' }} /> <Bi k="impact.badgesTitle" />
            </h2>
            <ul className="badge-grid">
              {computeBadges(q.data).map((b) => {
                const I = BADGE_ICON[b.id];
                return (
                  <li key={b.id} className={`badge${b.earned ? ' badge-earned' : ''}`}>
                    <span className="badge-icon" aria-hidden="true"><I size={30} /></span>
                    <strong><Bi k={`impact.badge_${b.id}`} /></strong>
                    <span className="helper">{t(`impact.badge_${b.id}_help`)}</span>
                    <span className="badge-status">
                      {b.earned ? t('impact.earned') : t('impact.progress', { current: formatKg(b.current), target: b.target })}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>

          {Object.keys(q.data.materials).length > 0 && (
            <details className="method">
              <summary>{t('impact.materialsTitle')}</summary>
              <table>
                <tbody>
                  {Object.entries(q.data.materials).sort((a, b) => b[1] - a[1]).map(([m, kg]) => (
                    <tr key={m}>
                      <td>{t(`materials.${m}`, m)}</td>
                      <td className="num">{t('impact.kg', { v: formatKg(kg) })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}

          <details className="method">
            <summary>{t('impact.howTitle')}</summary>
            <p>{t('impact.howBody')}</p>
            <p className="helper">{t('impact.sourcesTodo', { date: IMPACT_UPDATED })}</p>
          </details>
        </>
      )}
    </Screen>
  );
}
