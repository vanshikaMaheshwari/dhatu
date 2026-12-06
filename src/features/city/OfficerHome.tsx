import { useTranslation } from 'react-i18next';
import { Screen } from '../../components/Screen';
import { ErrorBox, Loading } from '../../components/States';
import { db } from '../../lib/supabase';
import { unwrap, useQuery } from '../../lib/useQuery';
import { formatInr } from '../../lib/format';

interface Trade {
  price_inr: string;
  method: 'bid' | 'fallback' | 'repair';
}

// Milestone 1: read-only trade totals prove the officer's access. The ward
// map, outcome split, impact totals and citizen reports arrive in milestone 5.
export function OfficerHome() {
  const { t } = useTranslation();
  const trades = useQuery(() => unwrap<Trade[]>(db().from('trades').select('price_inr, method')), []);
  const reports = useQuery(
    () => unwrap<{ status: string }[]>(db().from('citizen_reports').select('status')),
    [],
  );

  const total = trades.data?.reduce((s, x) => s + Number(x.price_inr), 0) ?? 0;
  const openReports = reports.data?.filter((r) => r.status === 'open').length ?? 0;

  return (
    <Screen kind="data">
      <h1>{t('officer.title')}</h1>
      {(trades.loading || reports.loading) && <Loading />}
      {trades.error !== null && <ErrorBox error={trades.error} onRetry={trades.reload} />}
      {trades.data && (
        <div className="kpis">
          <div className="kpi">
            <div className="value">{trades.data.length}</div>
            <div className="label">{t('officer.trades')}</div>
          </div>
          <div className="kpi">
            <div className="value">{formatInr(total)}</div>
            <div className="label">{t('officer.value')}</div>
          </div>
          <div className="kpi">
            <div className="value">{trades.data.filter((x) => x.method === 'repair').length}</div>
            <div className="label">{t('status.refurbished')}</div>
          </div>
          <div className="kpi">
            <div className="value" style={{ color: 'var(--red)' }}>{openReports}</div>
            <div className="label">{t('officer.openReports')}</div>
          </div>
        </div>
      )}
      <div className="info">{t('officer.mapSoon')}</div>
    </Screen>
  );
}
