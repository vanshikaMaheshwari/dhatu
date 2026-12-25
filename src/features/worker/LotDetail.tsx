// One lot, from the worker's side: see offers (best first), accept one or the
// sure (fallback) buyer, then get the receipt and share it to WhatsApp.
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  IconArrowLeft, IconBrandWhatsapp, IconCertificate, IconCheck, IconCircleCheck, IconDownload,
  IconEdit, IconMapPin, IconRefresh, IconShieldCheck, IconTruck, IconX,
} from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { Bi } from '../../components/Bi';
import { ErrorBox, Loading, Warning } from '../../components/States';
import { useAuth } from '../../lib/auth';
import { db } from '../../lib/supabase';
import { logError } from '../../lib/errors';
import { unwrap, useQuery } from '../../lib/useQuery';
import { useCategories, useLocalName } from '../../lib/reference';
import { formatInr } from '../../lib/format';
import { acceptBid, acceptFallback, lotOffers, tradeReceipt, type Offer, type Receipt } from '../../lib/trading';
import { buildReceiptPdf, downloadBlob, receiptFileName, shareReceipt } from '../../lib/receipt';
import { toLotImpact } from '../../lib/impact';
import { ImpactCard } from '../../components/ImpactCard';
import { LotTicket, type LotSummary } from './LotTicket';
import { lotPickup, mapsUrl, whatsappUrl, type Pickup } from '../../lib/pickup';
import { PickupFacts, formatSlot } from '../../components/PickupFacts';

const LOT_COLS = 'id, category, model_text, status, route, fair_estimate_inr, final_price_inr, weight_kg, quantity, is_battery, record_hash, created_at';
const POLL_MS = 20_000;

type Pending = { kind: 'bid'; offer: Offer } | { kind: 'fallback'; name: string; amount: number };

export function LotDetail() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const { profile } = useAuth();
  const categories = useCategories();
  const localName = useLocalName();
  const [justSold, setJustSold] = useState(false);
  const pickupSaved = Boolean((useLocation().state as { pickupSaved?: boolean } | null)?.pickupSaved);

  const lot = useQuery(
    () => unwrap<LotSummary | null>(db().from('lots').select(LOT_COLS).eq('id', id).eq('seller_id', profile!.id).maybeSingle()),
    [id, profile?.id],
  );
  const status = lot.data?.status;

  const back = (
    <Link to="/worker" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }}>
      <IconArrowLeft size={22} aria-hidden="true" />
      {t('common.back')}
    </Link>
  );

  if (lot.loading) return <Screen kind="worker">{back}<Loading /></Screen>;
  if (lot.error !== null) return <Screen kind="worker">{back}<ErrorBox error={lot.error} onRetry={lot.reload} /></Screen>;
  if (!lot.data) return <Screen kind="worker">{back}<div className="info">{t('lot.notFound')}</div></Screen>;

  const catName = localName(categories.data?.find((c) => c.slug === lot.data!.category), lot.data.category);

  return (
    <Screen kind="worker">
      {back}
      <LotTicket lot={lot.data} categoryName={catName} />
      {status === 'listed' && (
        <OffersPanel lotId={id} onSold={() => { setJustSold(true); lot.reload(); }} />
      )}
      {status === 'sold' && <SoldPanel lotId={id} justSold={justSold} pickupSaved={pickupSaved} />}
      {status !== 'listed' && status !== 'sold' && <div className="info">{t('lot.notForSale')}</div>}
    </Screen>
  );
}

function OffersPanel({ lotId, onSold }: { lotId: string; onSold: () => void }) {
  const { t, i18n } = useTranslation();
  const offers = useQuery(() => lotOffers(lotId), [lotId]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // New offers arrive while the worker waits: check every 20 s (not while confirming).
  const { reload } = offers;
  useEffect(() => {
    if (pending) return;
    const h = window.setInterval(reload, POLL_MS);
    return () => window.clearInterval(h);
  }, [reload, pending]);

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      if (pending.kind === 'bid') await acceptBid(pending.offer.id);
      else await acceptFallback(lotId);
      onSold();
    } catch (e) {
      logError('accept offer', e);
      setError(e);
      setPending(null);
      offers.reload();
    } finally {
      setBusy(false);
    }
  };

  if (offers.loading && !offers.data) return <Loading />;
  if (offers.error !== null && !offers.data) return <ErrorBox error={offers.error} onRetry={offers.reload} />;
  const o = offers.data!;
  const [best, ...rest] = o.bids;
  const time = new Date(o.fallback_at).toLocaleTimeString(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit' });

  if (pending) {
    const name = pending.kind === 'bid' ? pending.offer.org_name : pending.name;
    const amount = pending.kind === 'bid' ? pending.offer.amount_inr : pending.amount;
    return (
      <>
        <h1><Bi k="lot.confirmTitle" /></h1>
        <div className="price-band">
          <Bi k="lot.soldFor" />
          <div className="amount">{formatInr(amount)}</div>
          <div>{name}</div>
        </div>
        <p>{t('lot.confirmBody', { name, amount: formatInr(amount) })}</p>
        <div className="bottom-action stack">
          <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void confirm()}>
            <IconCheck size={28} aria-hidden="true" />
            {busy ? t('lot.selling') : <Bi k="lot.confirmYes" />}
          </button>
          <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => setPending(null)}>
            <IconX size={26} aria-hidden="true" />
            <Bi k="lot.cancel" />
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <h1><Bi k="lot.offersTitle" /></h1>
      {error !== null && <ErrorBox error={error} />}

      {best && (
        <>
          <div className="price-band">
            <Bi k="lot.bestOffer" />
            <div className="amount">{formatInr(best.amount_inr)}</div>
            <OfferBy offer={best} />
          </div>
          {rest.length > 0 && (
            <>
              <h2><Bi k="lot.otherOffers" /></h2>
              <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {rest.map((r) => (
                  <li key={r.id} className="card row" style={{ flexWrap: 'nowrap' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="ticket-title">{formatInr(r.amount_inr)}</div>
                      <OfferBy offer={r} />
                    </div>
                    <button type="button" className="btn btn-secondary" onClick={() => setPending({ kind: 'bid', offer: r })}
                      aria-label={`${t('lot.choose')}: ${r.org_name}, ${formatInr(r.amount_inr)}`}>
                      <IconCheck size={22} aria-hidden="true" />
                      {t('lot.choose')}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="bottom-action">
            <button type="button" className="btn btn-primary btn-block" onClick={() => setPending({ kind: 'bid', offer: best })}>
              <IconCheck size={28} aria-hidden="true" />
              <Bi k="lot.sellBest" />
            </button>
          </div>
        </>
      )}

      {!best && o.fallback?.available && (
        <>
          <div className="card stack">
            <strong className="row"><IconShieldCheck size={24} color="var(--green)" aria-hidden="true" /><Bi k="lot.fallbackTitle" /></strong>
            <span>{t('lot.fallbackBody', { name: o.fallback.org_name, amount: formatInr(o.fallback.price_inr) })}</span>
            <div className="price-band">
              <Bi k="lot.soldFor" />
              <div className="amount">{formatInr(o.fallback.price_inr)}</div>
            </div>
          </div>
          <div className="bottom-action">
            <button type="button" className="btn btn-primary btn-block"
              onClick={() => setPending({ kind: 'fallback', name: o.fallback!.org_name, amount: o.fallback!.price_inr })}>
              <IconShieldCheck size={28} aria-hidden="true" />
              <Bi k="lot.sellFallback" />
            </button>
          </div>
        </>
      )}

      {!best && !o.fallback?.available && (
        <>
          <div className="info" role="status">
            {t('lot.waiting')} {o.fallback ? t('lot.fallbackAt', { time }) : t('lot.noFallback')}
          </div>
          <p className="helper">{t('lot.minPrice', { amount: formatInr(o.min_bid_inr) })}</p>
          <div className="bottom-action">
            <button type="button" className="btn btn-secondary btn-block" onClick={offers.reload} disabled={offers.loading}>
              <IconRefresh size={26} aria-hidden="true" />
              <Bi k="lot.refresh" />
            </button>
          </div>
        </>
      )}
    </>
  );
}

function OfferBy({ offer }: { offer: Offer }) {
  const { t } = useTranslation();
  return (
    <div className="row" style={{ gap: 6 }}>
      <span>{t('lot.from', { name: offer.org_name })}</span>
      <span className="chip chip-green">
        <IconCircleCheck size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> {t('lot.verified')}
      </span>
    </div>
  );
}

function SoldPanel({ lotId, justSold, pickupSaved }: { lotId: string; justSold: boolean; pickupSaved: boolean }) {
  const { t } = useTranslation();
  const receipt = useQuery(() => tradeReceipt(lotId), [lotId]);
  const pickup = useQuery(() => lotPickup(lotId), [lotId]);
  const needsPickup = pickup.data?.status === 'none';
  const [working, setWorking] = useState<'share' | 'download' | null>(null);
  const [error, setError] = useState<unknown>(null);

  const run = async (kind: 'share' | 'download', r: Receipt) => {
    setWorking(kind);
    setError(null);
    try {
      if (kind === 'share') await shareReceipt(r);
      else downloadBlob(await buildReceiptPdf(r), receiptFileName(r));
    } catch (e) {
      logError('receipt', e);
      setError(e);
    } finally {
      setWorking(null);
    }
  };

  if (receipt.loading) return <Loading />;
  if (receipt.error !== null) return <ErrorBox error={receipt.error} onRetry={receipt.reload} />;
  const r = receipt.data!;
  const impact = toLotImpact(r.impact);

  return (
    <>
      {justSold && (
        <div className="success pop" role="status">
          <h1 style={{ marginBottom: 4 }}><Bi k="lot.soldTitle" /></h1>
          <span>{t('lot.soldBody')}</span>
        </div>
      )}
      <div className="price-band">
        <Bi k="lot.soldFor" />
        <div className="amount">{formatInr(r.price_inr)}</div>
      </div>
      <dl className="stack" style={{ gap: 4, margin: 0 }}>
        <dt className="helper">{t('lot.buyer')}</dt>
        <dd style={{ margin: 0, fontWeight: 600 }}>{r.buyer_name}{r.buyer_reg_no ? ` · ${r.buyer_reg_no}` : ''}</dd>
        <dt className="helper">{t('lot.receiptNo')}</dt>
        <dd style={{ margin: 0, fontWeight: 600 }}>{r.receipt_no}</dd>
      </dl>
      <PickupSection pickup={pickup.data ?? null} error={pickup.error} onRetry={pickup.reload}
        lotId={lotId} receiptNo={r.receipt_no} saved={pickupSaved} />
      {r.is_hazardous && <Warning>{t('sell.storage3')}</Warning>}
      {impact && <ImpactCard impact={impact} />}
      <div className="stack" style={{ gap: 6 }}>
        <strong><IconCertificate size={20} aria-hidden="true" style={{ verticalAlign: '-4px' }} /> {t('worker.record')}</strong>
        <div className="hash-full">{r.record_hash}</div>
      </div>
      {error !== null && <ErrorBox error={error} />}
      <div className="bottom-action stack">
        {needsPickup && (
          <Link to={`/worker/lots/${lotId}/pickup`} className="btn btn-primary btn-block">
            <IconMapPin size={28} aria-hidden="true" />
            <Bi k="pickup.set" />
          </Link>
        )}
        <button type="button" className={`btn ${needsPickup ? 'btn-secondary' : 'btn-primary'} btn-block`} disabled={working !== null} onClick={() => void run('share', r)}>
          <IconBrandWhatsapp size={28} aria-hidden="true" />
          {working === 'share' ? t('lot.preparing') : <Bi k="lot.share" />}
        </button>
        <button type="button" className="btn btn-secondary btn-block" disabled={working !== null} onClick={() => void run('download', r)}>
          <IconDownload size={26} aria-hidden="true" />
          {working === 'download' ? t('lot.preparing') : <Bi k="lot.download" />}
        </button>
      </div>
    </>
  );
}

function PickupSection({ pickup, error, onRetry, lotId, receiptNo, saved }: {
  pickup: Pickup | null; error: unknown; onRetry: () => void; lotId: string; receiptNo: string; saved: boolean;
}) {
  const { t, i18n } = useTranslation();
  if (error !== null) return <ErrorBox error={error} onRetry={onRetry} />;
  if (!pickup) return null;

  if (pickup.status === 'collected') {
    return (
      <div className="success row" role="status" style={{ flexWrap: 'nowrap' }}>
        <IconTruck size={26} aria-hidden="true" style={{ flexShrink: 0 }} />
        <span>{t('pickup.collectedBody')}</span>
      </div>
    );
  }

  if (pickup.status === 'none') {
    return (
      <div className="card stack">
        <strong className="row"><IconTruck size={26} color="var(--green)" aria-hidden="true" /><Bi k="pickup.title" /></strong>
        <span>{t('pickup.askBody')}</span>
      </div>
    );
  }

  const message = t('pickup.waText', {
    receipt: receiptNo,
    slot: formatSlot(t, i18n.language, pickup.slot_date, pickup.slot_part),
    landmark: pickup.landmark ?? '',
    map: pickup.lat !== null && pickup.lng !== null ? mapsUrl(pickup.lat, pickup.lng) : (pickup.ward_name ?? ''),
  });

  return (
    <div className="card stack">
      {saved && <div className="success pop" role="status">{t('pickup.savedBody')}</div>}
      <strong className="row"><IconTruck size={26} color="var(--green)" aria-hidden="true" /><Bi k="pickup.scheduledTitle" /></strong>
      <PickupFacts p={pickup} />
      <span className="helper">{t('pickup.onlyBuyer', { name: pickup.other_name ?? t('lot.buyer') })}</span>
      <div className="stack" style={{ gap: 8 }}>
        <a className="btn btn-secondary btn-block" href={whatsappUrl(message, pickup.other_phone)} target="_blank" rel="noopener noreferrer">
          <IconBrandWhatsapp size={26} aria-hidden="true" />
          <Bi k="pickup.messageBuyer" />
        </a>
        <Link to={`/worker/lots/${lotId}/pickup`} className="btn btn-secondary btn-block">
          <IconEdit size={24} aria-hidden="true" />
          <Bi k="pickup.change" />
        </Link>
      </div>
    </div>
  );
}
