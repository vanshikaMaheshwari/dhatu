// "Good done by this lot": the impact ESTIMATE of one lot, in plain words.
import { useTranslation } from 'react-i18next';
import { IconBattery2, IconFlame, IconLeaf, IconRecycle, type Icon } from '@tabler/icons-react';
import { Bi } from './Bi';
import { formatKg } from '../lib/format';
import type { LotImpact } from '../shared/impact';

function Line({ icon: I, k, value }: { icon: Icon; k: string; value: string }) {
  return (
    <li className="impact-line">
      <span className="icon-tile" aria-hidden="true"><I size={26} /></span>
      <span className="stack" style={{ gap: 0 }}>
        <strong className="impact-value">{value}</strong>
        <Bi k={k} />
      </span>
    </li>
  );
}

export function ImpactCard({ impact, titleKey = 'impact.lotTitle' }: { impact: LotImpact; titleKey?: string }) {
  const { t } = useTranslation();
  return (
    <section className="card stack" aria-labelledby="lot-impact-title">
      <h2 id="lot-impact-title" style={{ margin: 0 }}><Bi k={titleKey} /></h2>
      <ul className="impact-list">
        {impact.basis === 'reuse' ? (
          <Line icon={IconRecycle} k="impact.basis_reuse" value={t('impact.deviceReused')} />
        ) : (
          <Line icon={IconRecycle} k="impact.materials" value={t('impact.kg', { v: formatKg(impact.materials_kg) })} />
        )}
        <Line icon={IconLeaf} k="impact.co2e" value={t('impact.kgCo2', { v: formatKg(impact.co2e_kg) })} />
        {impact.cable_unburnt_kg > 0 && (
          <Line icon={IconFlame} k="impact.cable" value={t('impact.kg', { v: formatKg(impact.cable_unburnt_kg) })} />
        )}
        {impact.battery_kg > 0 && (
          <Line icon={IconBattery2} k="impact.battery" value={t('impact.kg', { v: formatKg(impact.battery_kg) })} />
        )}
      </ul>
      <p className="helper" style={{ margin: 0 }}>{t('impact.estimateNote')}</p>
    </section>
  );
}
