import { useTranslation } from 'react-i18next';
import {
  IconArrowRight, IconBattery2, IconCircleCheck, IconCircleX, IconMinus, IconPlus, IconRecycle, IconRefresh,
  IconTool, IconQuestionMark, IconFlame, IconLeaf, type Icon,
} from '@tabler/icons-react';
import { Bi } from '../../../components/Bi';
import { Warning } from '../../../components/States';
import { estimatePrice, recommendRoute, type Condition, type Route } from '../../../shared/pricing';
import { requiredChecklist } from '../../../shared/safety';
import { computeImpact } from '../../../shared/impact';
import { formatInr, formatKg } from '../../../lib/format';
import type { SellReference } from '../../../lib/pricingData';
import { estimatedWeight, type Draft } from './draft';

interface StepProps {
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
  ref_: SellReference;
  onNext: () => void;
}

function Choice({ icon: I, k, help, pressed, onClick }: { icon: Icon; k: string; help?: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" className="choice" aria-pressed={pressed} onClick={onClick}>
      <span className="icon-tile" aria-hidden="true"><I size={28} /></span>
      <span className="stack" style={{ gap: 2 }}>
        <Bi k={k} />
        {help && <span className="helper">{help}</span>}
      </span>
    </button>
  );
}

function NextButton({ disabled, onClick, k = 'sell.next' }: { disabled?: boolean; onClick: () => void; k?: string }) {
  return (
    <div className="bottom-action">
      <button type="button" className="btn btn-primary btn-block" disabled={disabled} onClick={onClick}>
        <IconArrowRight size={26} aria-hidden="true" />
        <Bi k={k} />
      </button>
    </div>
  );
}

/** Step 2: "Does it work?" asked FIRST; it decides resale vs scrap pricing. */
export function WorksStep({ draft, update, onNext }: StepProps) {
  const { t } = useTranslation();
  const answered = draft.isWorking === true ? draft.condition !== null : draft.isWorking === false ? draft.isRepairable !== null : false;
  return (
    <>
      <h1><Bi k="sell.worksTitle" /></h1>
      <div className="stack">
        <Choice icon={IconCircleCheck} k="sell.worksYes" pressed={draft.isWorking === true}
          onClick={() => update({ isWorking: true, isRepairable: false })} />
        <Choice icon={IconCircleX} k="sell.worksNo" pressed={draft.isWorking === false}
          onClick={() => update({ isWorking: false, condition: null, isRepairable: null })} />
      </div>

      {draft.isWorking === true && (
        <>
          <h2><Bi k="sell.conditionTitle" /></h2>
          <div className="stack">
            {(['good', 'fair', 'poor'] as Condition[]).map((c) => (
              <Choice key={c} icon={c === 'good' ? IconCircleCheck : c === 'fair' ? IconQuestionMark : IconCircleX}
                k={`sell.cond_${c}`} help={t(`sell.cond_${c}_help`)} pressed={draft.condition === c}
                onClick={() => update({ condition: c })} />
            ))}
          </div>
        </>
      )}

      {draft.isWorking === false && (
        <>
          <h2><Bi k="sell.repairTitle" /></h2>
          <div className="stack">
            <Choice icon={IconTool} k="sell.repairMaybe" pressed={draft.isRepairable === true} onClick={() => update({ isRepairable: true })} />
            <Choice icon={IconRecycle} k="sell.repairNo" pressed={draft.isRepairable === false} onClick={() => update({ isRepairable: false })} />
          </div>
        </>
      )}
      <NextButton disabled={!answered} onClick={onNext} />
    </>
  );
}

const ROUTE_ICON: Record<Route, Icon> = { reuse: IconRefresh, repair: IconTool, refurbish: IconRefresh, recycle: IconRecycle };

/** Step 3: quantity, weight, the fair price (with its method) and the recommended route. */
export function PriceStep({ draft, update, ref_, onNext }: StepProps) {
  const { t } = useTranslation();
  const cat = ref_.categories.find((c) => c.slug === draft.category)!;
  const weight = draft.weightTouched ? (draft.weightKg ?? 0) : estimatedWeight(cat, draft.quantity);
  const price = estimatePrice(
    { category: cat.slug, modelKey: draft.modelKey, isWorking: draft.isWorking === true, condition: draft.condition, weightKg: weight, quantity: draft.quantity },
    ref_.tables,
  );
  const route = recommendRoute(cat, draft.isWorking === true, draft.isRepairable === true);
  const RouteIcon = ROUTE_ICON[route];
  const impact = computeImpact({ category: cat.slug, route, weightKg: weight, quantity: draft.quantity }, ref_.impact);

  const setQty = (q: number) => {
    const quantity = Math.min(999, Math.max(1, q));
    update({ quantity });
  };

  return (
    <>
      <h1><Bi k="sell.priceTitle" /></h1>

      <div className="field">
        <span id="qty-label" style={{ fontWeight: 600 }}>{t('sell.quantity')}</span>
        <div className="stepper" role="group" aria-labelledby="qty-label">
          <button type="button" className="btn btn-secondary" aria-label={t('sell.less')} onClick={() => setQty(draft.quantity - 1)}>
            <IconMinus size={26} aria-hidden="true" />
          </button>
          <output aria-live="polite">{draft.quantity}</output>
          <button type="button" className="btn btn-secondary" aria-label={t('sell.more')} onClick={() => setQty(draft.quantity + 1)}>
            <IconPlus size={26} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="field">
        <label htmlFor="weight">{t('sell.weight')}</label>
        <input id="weight" className="input" type="number" inputMode="decimal" min={0.01} max={5000} step={0.01}
          value={draft.weightTouched ? (draft.weightKg ?? '') : weight}
          onChange={(e) => update({ weightKg: e.target.value === '' ? null : Number(e.target.value), weightTouched: true })} />
        {!draft.weightTouched && <span className="helper">{t('sell.weightEstimated')}</span>}
      </div>

      <div className="price-band pop" aria-live="polite">
        <div><Bi k="sell.fairPrice" /></div>
        <div className="amount">{formatInr(price.estimateInr)}</div>
        <div className="helper" style={{ color: 'var(--ink)' }}>
          {t(price.method === 'resale' ? 'sell.methodResale' : 'sell.methodScrap')}
        </div>
      </div>

      <details className="method">
        <summary>{t('sell.howWorkedOut')}</summary>
        {price.breakdown.kind === 'resale' ? (
          <p>
            {t('sell.resaleLine', {
              base: formatInr(price.breakdown.basePriceInr),
              factor: price.breakdown.conditionFactor,
              qty: price.breakdown.quantity,
              source: t(price.breakdown.source === 'model' ? 'sell.sourceModel' : 'sell.sourceCategory'),
            })}
          </p>
        ) : (
          <table>
            <tbody>
              {price.breakdown.materials.filter((m) => m.valueInr > 0).map((m) => (
                <tr key={m.material}>
                  <td>{t(`materials.${m.material}`, m.material)}</td>
                  <td className="num">{m.kg.toFixed(2)} kg × ₹{m.inrPerKg}</td>
                  <td className="num">{formatInr(m.valueInr)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={2}>{t('sell.scrapShare', { share: Math.round(price.breakdown.share * 100) })}</td>
                <td className="num">{formatInr(price.breakdown.grossInr * price.breakdown.share)}</td>
              </tr>
              {price.breakdown.unburntBonusInr > 0 && (
                <tr>
                  <td colSpan={2}>{t('sell.unburntBonus')}</td>
                  <td className="num">+ {formatInr(price.breakdown.unburntBonusInr)}</td>
                </tr>
              )}
              <tr>
                <td colSpan={2}>{t('sell.total')}</td>
                <td className="num"><strong>{formatInr(price.estimateInr)}</strong></td>
              </tr>
            </tbody>
          </table>
        )}
        <p className="helper">{t('sell.sampleData', { date: ref_.pricesUpdated })}</p>
      </details>

      {cat.slug === 'cable' && (
        <div className="success row" style={{ flexWrap: 'nowrap' }}>
          <IconFlame size={24} aria-hidden="true" style={{ flex: 'none' }} />
          <span>{t('sell.unburntTip')}</span>
        </div>
      )}

      <div className="card row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <span className="icon-tile" aria-hidden="true"><RouteIcon size={28} /></span>
        <div>
          <h2 style={{ marginBottom: 4 }}><Bi k={`sell.route_${route}`} /></h2>
          <p style={{ margin: 0 }}>{t(`sell.route_${route}_help`)}</p>
        </div>
      </div>

      {weight > 0 && (
        <p className="helper row" style={{ flexWrap: 'nowrap', margin: 0 }}>
          <IconLeaf size={20} aria-hidden="true" style={{ flex: 'none', color: 'var(--green)' }} />
          {t('sell.impactPreview', { v: formatKg(impact.co2e_kg) })}
        </p>
      )}

      <NextButton disabled={!(weight > 0)} onClick={() => { update({ weightKg: weight }); onNext(); }} />
    </>
  );
}

/** Step 4: short safety checklist. Safe handling and pre-sorting only, never dismantling. */
export function SafetyStep({ draft, update, ref_, onNext }: StepProps) {
  const { t } = useTranslation();
  const cat = ref_.categories.find((c) => c.slug === draft.category)!;
  const items = requiredChecklist(cat);
  const allDone = items.every((k) => draft.checklist[k]);
  return (
    <>
      <h1><Bi k="sell.safetyTitle" /></h1>
      {cat.is_battery && (
        <>
          <Warning>
            <IconBattery2 size={20} aria-hidden="true" style={{ verticalAlign: '-4px' }} /> {t('sell.batteryWarning')}
          </Warning>
          <div className="info">
            <strong>{t('sell.storageTitle')}</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
              <li>{t('sell.storage1')}</li>
              <li>{t('sell.storage2')}</li>
              <li>{t('sell.storage3')}</li>
            </ul>
          </div>
        </>
      )}
      {cat.slug === 'crt_tv' && <Warning>{t('sell.crtWarning')}</Warning>}
      <div className="stack">
        {items.map((k) => (
          <label key={k} className="check-row">
            <input type="checkbox" checked={!!draft.checklist[k]}
              onChange={(e) => update({ checklist: { ...draft.checklist, [k]: e.target.checked } })} />
            <span>{t(`safety.${k}`)}</span>
          </label>
        ))}
      </div>
      {!allDone && <p className="helper">{t('sell.checklistIncomplete')}</p>}
      <NextButton onClick={onNext} />
    </>
  );
}
