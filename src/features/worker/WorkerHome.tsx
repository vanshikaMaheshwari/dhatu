import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconAward, IconCamera, IconChevronRight } from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { Bi } from '../../components/Bi';
import { ErrorBox, Loading } from '../../components/States';
import { useAuth } from '../../lib/auth';
import { db } from '../../lib/supabase';
import { unwrap, useQuery } from '../../lib/useQuery';
import { useCategories, useLocalName } from '../../lib/reference';
import { LotTicket, type LotSummary } from './LotTicket';

export function WorkerHome() {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const categories = useCategories();
  const localName = useLocalName();
  const lots = useQuery(
    () =>
      unwrap<LotSummary[]>(
        db()
          .from('lots')
          .select('id, category, model_text, status, route, fair_estimate_inr, final_price_inr, weight_kg, quantity, is_battery, record_hash, created_at')
          .eq('seller_id', profile!.id)
          .order('created_at', { ascending: false })
          .limit(50),
      ),
    [profile?.id],
  );

  return (
    <Screen
      kind="worker"
      action={
        <Link to="/worker/sell" className="btn btn-primary btn-block">
          <IconCamera size={28} aria-hidden="true" />
          <Bi k="worker.sell" />
        </Link>
      }
    >
      <h1>{t('worker.hello', { name: profile?.display_name ?? '' })}</h1>
      <Link to="/worker/impact" className="choice">
        <span className="icon-tile" aria-hidden="true"><IconAward size={28} /></span>
        <span className="stack" style={{ gap: 2, flex: 1 }}>
          <Bi k="worker.impact" />
          <span className="helper">{t('worker.impactHelp')}</span>
        </span>
        <IconChevronRight size={26} aria-hidden="true" />
      </Link>
      <h2>
        <Bi k="worker.myLots" />
      </h2>
      {lots.loading && <Loading />}
      {lots.error !== null && <ErrorBox error={lots.error} onRetry={lots.reload} />}
      {lots.data && lots.data.length === 0 && <div className="info">{t('worker.noLots')}</div>}
      <div className="stack">
        {lots.data?.map((lot) => (
          <Link key={lot.id} to={`/worker/lots/${lot.id}`} className="ticket-link">
            <LotTicket
              lot={lot}
              categoryName={localName(categories.data?.find((c) => c.slug === lot.category), lot.category)}
            />
          </Link>
        ))}
      </div>
    </Screen>
  );
}
