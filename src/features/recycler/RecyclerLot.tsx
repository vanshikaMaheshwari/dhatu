// One listed lot from the buyer's side: photos, the tamper-evident record,
// safety checklist, fair estimate and the bid form (80% floor shown here and
// enforced by the server).
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconArrowLeft, IconCertificate, IconCircleCheck, IconGavel, IconAlertTriangle, IconTrash } from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { ErrorBox, Loading, Warning } from '../../components/States';
import { CategoryIcon } from '../../components/CategoryIcon';
import { useAuth } from '../../lib/auth';
import { db } from '../../lib/supabase';
import { logError } from '../../lib/errors';
import { unwrap, useQuery } from '../../lib/useQuery';
import { useCategories, useLocalName, useWards } from '../../lib/reference';
import { formatInr, formatKg, timeAgo } from '../../lib/format';
import { placeBid, withdrawBid } from '../../lib/trading';
import { RecyclerNav } from './RecyclerNav';

interface LotRow {
  id: string;
  category: string;
  model_text: string | null;
  route: string;
  ward_id: string | null;
  weight_kg: string;
  quantity: number;
  is_working: boolean;
  condition: string | null;
  fair_estimate_inr: string;
  pricing_method: string;
  is_battery: boolean;
  is_hazardous: boolean;
  checklist: Record<string, boolean>;
  checklist_complete: boolean;
  listed_at: string;
  status: string;
  record_hash: string;
  prev_hash: string;
  chain_seq: number;
}

export function RecyclerLot() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation();
  const { business, profile } = useAuth();
  const categories = useCategories();
  const wards = useWards();
  const localName = useLocalName();

  const lot = useQuery(
    () => unwrap<LotRow | null>(
      db().from('lots')
        .select('id, category, model_text, route, ward_id, weight_kg, quantity, is_working, condition, fair_estimate_inr, pricing_method, is_battery, is_hazardous, checklist, checklist_complete, listed_at, status, record_hash, prev_hash, chain_seq')
        .eq('id', id).maybeSingle()),
    [id],
  );
  const floor = useQuery(
    () => lot.data
      ? unwrap<number>(db().rpc('min_bid_for', { p_fair: Number(lot.data.fair_estimate_inr) }))
      : Promise.resolve(0),
    [lot.data?.id],
  );
  const myBid = useQuery(
    () => unwrap<{ amount_inr: string } | null>(
      db().from('bids').select('amount_inr').eq('lot_id', id).eq('recycler_id', profile!.id).eq('status', 'active').maybeSingle()),
    [id, profile?.id],
  );
  const photos = useQuery(async () => {
    const rows = await unwrap<{ storage_path: string; kind: string }[]>(
      db().from('lot_photos').select('storage_path, kind').eq('lot_id', id).order('kind'));
    if (rows.length === 0) return [];
    const { data, error } = await db().storage.from('lot-photos').createSignedUrls(rows.map((r) => r.storage_path), 600);
    if (error) throw error;
    return (data ?? []).flatMap((d, i) => (d.signedUrl ? [{ url: d.signedUrl, kind: rows[i].kind }] : []));
  }, [id]);

  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<string | null>(null);

  const back = (
    <Link to="/recycler" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }}>
      <IconArrowLeft size={20} aria-hidden="true" />
      {t('common.back')}
    </Link>
  );

  if (lot.loading) return <Screen kind="data">{back}<Loading /></Screen>;
  if (lot.error !== null) return <Screen kind="data">{back}<ErrorBox error={lot.error} onRetry={lot.reload} /></Screen>;
  const l = lot.data;
  if (!l || l.status !== 'listed') return <Screen kind="data">{back}<div className="info">{t('errors.DH003')}</div></Screen>;

  const cat = categories.data?.find((c) => c.slug === l.category);
  const min = floor.data ?? 0;
  const current = myBid.data ? Number(myBid.data.amount_inr) : null;
  const canBid = business?.status === 'approved';
  const value = amount === '' ? '' : Number(amount);
  const tooLow = value !== '' && min > 0 && value < min;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (value === '' || tooLow) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const r = await placeBid(l.id, value);
      setDone(t('recycler.bidPlaced', { amount: formatInr(r.amount_inr) }));
      setAmount('');
      myBid.reload();
    } catch (err) {
      logError('place bid', err);
      setError(err);
      lot.reload();
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await withdrawBid(l.id);
      setDone(t('recycler.bidWithdrawn'));
      myBid.reload();
    } catch (err) {
      logError('withdraw bid', err);
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const checklistKeys = Object.keys(l.checklist ?? {});

  return (
    <Screen kind="data">
      {back}
      <RecyclerNav />
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <CategoryIcon slug={l.category} />
        <div>
          <h1 style={{ margin: 0 }}>{l.model_text ?? localName(cat, l.category)}</h1>
          <div className="helper">
            {localName(cat, l.category)} · {t(`route.${l.route}`)} · {localName(wards.data?.find((w) => w.id === l.ward_id), '–')} ·{' '}
            {t('recycler.listedAgo', { ago: timeAgo(l.listed_at, i18n.language) })}
          </div>
        </div>
      </div>

      {l.is_hazardous && <Warning>{t('recycler.hazardous')}</Warning>}

      <div className="detail-grid">
        <section className="stack" aria-labelledby="lot-info">
          <h2 id="lot-info" className="sr-only">{t('recycler.lotTitle')}</h2>
          <div className="kpis">
            <div className="kpi"><div className="value">{l.quantity > 1 ? `${l.quantity} × ` : ''}{formatKg(l.weight_kg)}</div><div className="label">{t('recycler.colWeight')}</div></div>
            <div className="kpi"><div className="value">{t(l.is_working ? 'sell.worksYes' : 'sell.worksNo')}</div><div className="label">{t('sell.worksTitle')}</div></div>
          </div>

          <h3>{t('recycler.photos')}</h3>
          {photos.loading && <Loading />}
          {photos.error !== null && <ErrorBox error={photos.error} onRetry={photos.reload} />}
          {photos.data && photos.data.length === 0 && <p className="muted">{t('recycler.noPhotos')}</p>}
          {photos.data && photos.data.length > 0 && (
            <div className="photo-grid">
              {photos.data.map((p, i) => <img key={i} src={p.url} alt={`${t('recycler.photos')} ${i + 1} (${p.kind})`} />)}
            </div>
          )}

          <h3>
            {t('recycler.checklist')}:{' '}
            <span className={`chip ${l.checklist_complete ? 'chip-green' : 'chip-marigold'}`}>
              {l.checklist_complete ? t('recycler.checklistDone') : t('recycler.checklistMissing')}
            </span>
          </h3>
          <ul className="stack" style={{ gap: 4, paddingLeft: 0, listStyle: 'none', margin: 0 }}>
            {checklistKeys.map((k) => (
              <li key={k} className="row" style={{ flexWrap: 'nowrap' }}>
                {l.checklist[k]
                  ? <IconCircleCheck size={18} color="var(--green)" aria-label={t('recycler.checklistDone')} />
                  : <IconAlertTriangle size={18} color="var(--red)" aria-label={t('recycler.checklistMissing')} />}
                <span>{t(`safety.${k}`)}</span>
              </li>
            ))}
          </ul>

          <div className="ticket" style={{ display: 'block' }}>
            <strong><IconCertificate size={18} aria-hidden="true" style={{ verticalAlign: '-3px' }} /> {t('recycler.record')}</strong>
            <div className="helper">{t('recycler.recordSeq', { seq: l.chain_seq })}</div>
            <div className="hash-full">{l.record_hash}</div>
            <div className="helper">{t('recycler.prevHash')}: <code>{l.prev_hash.slice(0, 16)}…</code></div>
          </div>
        </section>

        <section className="card stack" aria-labelledby="bid-title">
          <h2 id="bid-title" style={{ margin: 0 }}>{t('recycler.bid')}</h2>
          <div className="price-band">
            <div>{t('recycler.fairEstimate')}</div>
            <div className="amount">{formatInr(l.fair_estimate_inr)}</div>
            <div>{t('recycler.minBid')}: <strong>{min ? formatInr(min) : '…'}</strong></div>
          </div>
          {current !== null && <div className="success">{t('recycler.currentBid', { amount: formatInr(current) })}</div>}
          {done && <div className="success" role="status">{done}</div>}
          {error !== null && <ErrorBox error={error} />}
          {!canBid && business?.status === 'pending' && <div className="info">{t('recycler.pending')}</div>}
          {canBid && (
            <form className="stack bid-form" onSubmit={(e) => void submit(e)} noValidate>
              <label className="field">
                <span>{t('recycler.yourBid')}</span>
                <input
                  className="input" type="number" inputMode="numeric" min={min || undefined} step={1}
                  value={amount} placeholder={min ? String(Math.max(min, current ?? 0)) : ''}
                  onChange={(e) => setAmount(e.target.value)}
                  aria-invalid={tooLow} aria-describedby="bid-help" required
                />
                <span id="bid-help" className="helper" style={tooLow ? { color: 'var(--red)' } : undefined}>
                  {tooLow ? t('recycler.belowMin', { amount: formatInr(min) }) : t('recycler.minBid') + ': ' + formatInr(min)}
                </span>
              </label>
              <button type="submit" className="btn btn-primary" disabled={busy || value === '' || tooLow}>
                <IconGavel size={20} aria-hidden="true" />
                {current !== null ? t('recycler.updateBid') : t('recycler.placeBid')}
              </button>
              {current !== null && (
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void withdraw()}>
                  <IconTrash size={20} aria-hidden="true" />
                  {t('recycler.withdraw')}
                </button>
              )}
            </form>
          )}
        </section>
      </div>
    </Screen>
  );
}
