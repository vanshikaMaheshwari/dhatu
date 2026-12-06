import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconBattery2, IconCertificate, IconCheck, IconList, IconMapPin, IconMapPinOff, IconPlus } from '@tabler/icons-react';
import { Bi } from '../../../components/Bi';
import { ErrorBox } from '../../../components/States';
import { CategoryIcon } from '../../../components/CategoryIcon';
import { estimatePrice, minimumBid, recommendRoute } from '../../../shared/pricing';
import { formatInr, formatKg } from '../../../lib/format';
import { logError } from '../../../lib/errors';
import { useAuth } from '../../../lib/auth';
import { useLocalName } from '../../../lib/reference';
import type { SellReference } from '../../../lib/pricingData';
import type { Draft } from './draft';
import { getCoords, submitLot, type Coords, type CreatedLot } from './submitLot';

/** Step 5: review and list. */
export function ReviewStep({ draft, ref_, onListed }: { draft: Draft; ref_: SellReference; onListed: (lot: CreatedLot) => void }) {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const localName = useLocalName();
  const [coords, setCoords] = useState<Coords | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const cat = ref_.categories.find((c) => c.slug === draft.category)!;
  const price = estimatePrice(
    { category: cat.slug, modelKey: draft.modelKey, isWorking: draft.isWorking === true, condition: draft.condition, weightKg: draft.weightKg ?? 0, quantity: draft.quantity },
    ref_.tables,
  );
  const route = recommendRoute(cat, draft.isWorking === true, draft.isRepairable === true);

  useEffect(() => {
    let alive = true;
    void getCoords().then((c) => alive && setCoords(c));
    return () => { alive = false; };
  }, []);

  const list = async () => {
    if (!profile) return;
    setBusy(true);
    setError(null);
    try {
      const lot = await submitLot(profile.id, draft, coords ?? null, ref_.source === 'live');
      onListed(lot);
    } catch (e) {
      logError('create lot', e);
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1><Bi k="sell.reviewTitle" /></h1>
      <div className="card stack">
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          {draft.photo ? <img src={draft.photo.previewUrl} alt="" className="photo-thumb" /> : <CategoryIcon slug={cat.slug} />}
          <div>
            <div className="ticket-title">{draft.modelText || localName(cat)}</div>
            <div className="helper">
              {localName(cat)} · {draft.quantity > 1 ? `${draft.quantity} × ` : ''}{formatKg(draft.weightKg)} kg
            </div>
            <span className="chip chip-green">{t(`route.${route}`)}</span>{' '}
            {cat.is_battery && (
              <span className="chip chip-red"><IconBattery2 size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> {t('sell.hazardous')}</span>
            )}
          </div>
        </div>
        <div className="price-band">
          <Bi k="sell.fairPrice" />
          <div className="amount">{formatInr(price.estimateInr)}</div>
        </div>
      </div>

      <p className="row" style={{ flexWrap: 'nowrap' }}>
        {coords ? <IconMapPin size={24} color="var(--green)" aria-hidden="true" /> : <IconMapPinOff size={24} color="var(--muted)" aria-hidden="true" />}
        <span>{coords === undefined ? t('sell.locating') : coords ? t('sell.locationAdded') : t('sell.locationMissing')}</span>
      </p>
      <p className="helper">{t('sell.recordNote')}</p>

      {error !== null && <ErrorBox error={error} onRetry={() => void list()} />}

      <div className="bottom-action">
        <button type="button" className="btn btn-primary btn-block" disabled={busy || coords === undefined} onClick={() => void list()}>
          <IconCheck size={28} aria-hidden="true" />
          {busy ? t('sell.listing') : <Bi k="sell.listLot" />}
        </button>
      </div>
    </>
  );
}

/** Confirmation: the lot is listed with its verified (tamper-evident) record. */
export function DoneStep({ lot, minBidRatio, onAnother }: { lot: CreatedLot; minBidRatio: number; onAnother: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="success pop" role="status">
        <h1 style={{ marginBottom: 4 }}><Bi k="sell.listedTitle" /></h1>
        <span>{t('sell.listedBody')}</span>
      </div>
      <div className="price-band">
        <Bi k="sell.fairPrice" />
        <div className="amount">{formatInr(lot.fair_estimate_inr)}</div>
        <div className="helper" style={{ color: 'var(--ink)' }}>{t('sell.minBid', { amount: formatInr(minimumBid(Number(lot.fair_estimate_inr), minBidRatio)) })}</div>
      </div>
      {!lot.checklist_complete && <p className="helper">{t('sell.checklistIncomplete')}</p>}
      <div className="stack" style={{ gap: 6 }}>
        <strong>
          <IconCertificate size={20} aria-hidden="true" style={{ verticalAlign: '-4px' }} /> {t('worker.record')}
        </strong>
        <div className="hash-full" aria-label={t('worker.record')}>{lot.record_hash}</div>
        <span className="helper">{t('sell.recordExplain')}</span>
      </div>
      <div className="bottom-action stack">
        <Link to="/worker" className="btn btn-primary btn-block">
          <IconList size={26} aria-hidden="true" />
          <Bi k="sell.backToLots" />
        </Link>
        <button type="button" className="btn btn-secondary btn-block" onClick={onAnother}>
          <IconPlus size={26} aria-hidden="true" />
          <Bi k="sell.another" />
        </button>
      </div>
    </>
  );
}
