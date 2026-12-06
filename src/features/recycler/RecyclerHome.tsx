import { useTranslation } from 'react-i18next';
import { IconBattery2, IconCertificate, IconCircleCheck } from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { ErrorBox, Loading, Warning } from '../../components/States';
import { CategoryIcon } from '../../components/CategoryIcon';
import { useAuth } from '../../lib/auth';
import { db } from '../../lib/supabase';
import { unwrap, useQuery } from '../../lib/useQuery';
import { useCategories, useLocalName, useWards } from '../../lib/reference';
import { formatInr, formatKg, shortHash, timeAgo } from '../../lib/format';

interface ListedLot {
  id: string;
  category: string;
  model_text: string | null;
  route: string;
  ward_id: string | null;
  weight_kg: string;
  quantity: number;
  fair_estimate_inr: string;
  is_battery: boolean;
  listed_at: string;
  record_hash: string;
}

export function RecyclerHome() {
  const { t, i18n } = useTranslation();
  const { business } = useAuth();
  const categories = useCategories();
  const wards = useWards();
  const localName = useLocalName();
  const lots = useQuery(
    () =>
      unwrap<ListedLot[]>(
        db()
          .from('lots')
          .select('id, category, model_text, route, ward_id, weight_kg, quantity, fair_estimate_inr, is_battery, listed_at, record_hash')
          .eq('status', 'listed')
          .order('listed_at', { ascending: false })
          .limit(100),
      ),
    [business?.status],
  );

  return (
    <Screen kind="data">
      <div className="row">
        <h1 style={{ margin: 0 }}>{t('recycler.title')}</h1>
        <span className="spacer" />
        {business && (
          <>
            <strong>{business.org_name}</strong>
            <span className={`chip ${business.status === 'approved' ? 'chip-green' : business.status === 'rejected' ? 'chip-red' : 'chip-marigold'}`}>
              {business.status === 'approved' && <IconCircleCheck size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} />}{' '}
              {t(`status.${business.status}`)}
            </span>
            {business.accepts_batteries && (
              <span className="chip">
                <IconBattery2 size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> {t('recycler.batteries')}
              </span>
            )}
          </>
        )}
      </div>

      {business?.status === 'pending' && <div className="info">{t('recycler.pending')}</div>}
      {business?.status === 'rejected' && <Warning>{t('recycler.rejected')}</Warning>}
      {business?.status === 'approved' && <div className="info">{t('recycler.biddingSoon')}</div>}

      {lots.loading && <Loading />}
      {lots.error !== null && <ErrorBox error={lots.error} onRetry={lots.reload} />}
      {lots.data && lots.data.length === 0 && business?.status === 'approved' && <p className="muted">{t('recycler.noLots')}</p>}

      {lots.data && lots.data.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">{t('recycler.colLot')}</th>
                <th scope="col">{t('recycler.colWard')}</th>
                <th scope="col" className="num">{t('recycler.colWeight')}</th>
                <th scope="col" className="num">{t('recycler.colEstimate')}</th>
                <th scope="col">{t('recycler.colListed')}</th>
                <th scope="col">{t('recycler.colRecord')}</th>
              </tr>
            </thead>
            <tbody>
              {lots.data.map((l) => (
                <tr key={l.id}>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <CategoryIcon slug={l.category} size={22} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{l.model_text}</div>
                        <div className="helper">
                          {localName(categories.data?.find((c) => c.slug === l.category), l.category)} · {t(`route.${l.route}`)}
                          {l.is_battery && <> · <span className="chip chip-red">{t('recycler.batteries')}</span></>}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>{localName(wards.data?.find((w) => w.id === l.ward_id), '–')}</td>
                  <td className="num">{formatKg(l.weight_kg)}</td>
                  <td className="num"><strong>{formatInr(l.fair_estimate_inr)}</strong></td>
                  <td>{timeAgo(l.listed_at, i18n.language)}</td>
                  <td>
                    <span className="stamp" title={l.record_hash}>
                      <IconCertificate size={14} aria-hidden="true" />#{shortHash(l.record_hash)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Screen>
  );
}
