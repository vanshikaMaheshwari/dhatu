// The buyer's lots to collect: pin + landmark + slot set by the seller after
// the sale. Only this buyer sees them. Marking a lot collected clears the pin.
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconBrandWhatsapp, IconCircleCheck, IconExternalLink, IconMap, IconTruck } from '@tabler/icons-react';
import { ErrorBox, Loading } from '../../components/States';
import { CategoryIcon } from '../../components/CategoryIcon';
import { PickupFacts, formatSlot } from '../../components/PickupFacts';
import { useQuery } from '../../lib/useQuery';
import { logError } from '../../lib/errors';
import { useCategories, useLocalName } from '../../lib/reference';
import { formatKg } from '../../lib/format';
import { mapsUrl, markPickupCollected, myPickups, whatsappUrl, type BuyerPickup, type Pickup } from '../../lib/pickup';

/** Lots still without a pickup point are listed only while the sale is recent. */
const WAITING_DAYS = 3;
const isRelevant = (p: BuyerPickup, now = Date.now()) =>
  p.status !== 'none' || now - new Date(p.sold_at).getTime() < WAITING_DAYS * 86_400_000;

const CityMap = lazy(() => import('../../components/CityMap').then((m) => ({ default: m.CityMap })));

export function PickupList() {
  const { t } = useTranslation();
  const list = useQuery(() => myPickups(), []);
  const items = list.data?.filter((p) => isRelevant(p));

  return (
    <section className="stack" aria-labelledby="pickups-h">
      <h2 id="pickups-h" style={{ margin: 0 }}>
        <IconTruck size={24} aria-hidden="true" style={{ verticalAlign: '-4px' }} /> {t('pickup.listTitle')}
      </h2>
      {list.loading && !list.data && <Loading />}
      {list.error !== null && <ErrorBox error={list.error} onRetry={list.reload} />}
      {items && items.length === 0 && <p className="muted" style={{ margin: 0 }}>{t('pickup.listEmpty')}</p>}
      {items?.map((p) => <PickupCard key={p.lot_id} p={p} onChanged={list.reload} />)}
    </section>
  );
}

function PickupCard({ p: item, onChanged }: { p: BuyerPickup; onChanged: () => void }) {
  const { t, i18n } = useTranslation();
  // Show the server's answer at once; the list reload re-sorts it afterwards.
  const [updated, setUpdated] = useState<Pickup | null>(null);
  const p: BuyerPickup = updated ? { ...item, ...updated } : item;
  const categories = useCategories();
  const localName = useLocalName();
  const [showMap, setShowMap] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const cat = localName(categories.data?.find((c) => c.slug === p.category), p.category);
  const seller = p.other_name ?? t('recycler.seller');

  const collected = async () => {
    setBusy(true);
    setError(null);
    try {
      setUpdated(await markPickupCollected(p.lot_id));
      setShowMap(false);
      onChanged();
    } catch (e) {
      logError('mark collected', e);
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const chip =
    p.status === 'scheduled' ? <span className="chip chip-marigold">{t('pickup.statusScheduled')}</span>
    : p.status === 'collected' ? <span className="chip chip-green"><IconCircleCheck size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> {t('pickup.statusCollected')}</span>
    : <span className="chip">{t('pickup.statusNone')}</span>;

  const message = t('pickup.waBuyerText', {
    receipt: p.receipt_no ?? '', slot: formatSlot(t, i18n.language, p.slot_date, p.slot_part),
  });

  return (
    <article className="card stack" style={{ gap: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong className="row" style={{ flexWrap: 'nowrap' }}>
          <CategoryIcon slug={p.category} size={22} /> {cat} · {t('impact.kg', { v: formatKg(p.weight_kg) })}
        </strong>
        {chip}
      </div>
      <span className="helper">{t('pickup.fromSeller', { name: seller, receipt: p.receipt_no ?? '–' })}</span>

      {p.status === 'none' && <span>{t('pickup.waitingSeller', { ward: p.ward_name ?? '–' })}</span>}

      {p.status === 'scheduled' && (
        <>
          <PickupFacts p={p} />
          {showMap && p.lat !== null && p.lng !== null && (
            <Suspense fallback={<Loading />}>
              <CityMap picked={{ lat: p.lat, lng: p.lng }} center={{ lat: p.lat, lng: p.lng }} zoom={17} height={200}
                label={t('pickup.mapLabel')} />
            </Suspense>
          )}
          <div className="row">
            {p.lat !== null && p.lng !== null && (
              <>
                <button type="button" className="btn btn-secondary" onClick={() => setShowMap((v) => !v)} aria-expanded={showMap}>
                  <IconMap size={20} aria-hidden="true" /> {showMap ? t('pickup.hideMap') : t('pickup.showMap')}
                </button>
                <a className="btn btn-secondary" href={mapsUrl(p.lat, p.lng)} target="_blank" rel="noopener noreferrer">
                  <IconExternalLink size={20} aria-hidden="true" /> {t('pickup.openMaps')}
                </a>
              </>
            )}
            <a className="btn btn-secondary" href={whatsappUrl(message, p.other_phone)} target="_blank" rel="noopener noreferrer">
              <IconBrandWhatsapp size={20} aria-hidden="true" /> {t('pickup.messageSeller')}
            </a>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void collected()}>
              <IconCircleCheck size={20} aria-hidden="true" /> {busy ? t('pickup.saving') : t('pickup.markCollected')}
            </button>
          </div>
          <span className="helper">{t('pickup.clearNote')}</span>
        </>
      )}
      {error !== null && <ErrorBox error={error} />}
    </article>
  );
}
