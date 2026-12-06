import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCheck, IconFlag, IconX } from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { ErrorBox, Loading } from '../../components/States';
import { db } from '../../lib/supabase';
import { unwrap, useQuery } from '../../lib/useQuery';
import { logError } from '../../lib/errors';

interface PendingBusiness {
  profile_id: string;
  kind: string;
  org_name: string;
  cpcb_reg_no: string | null;
  accepts_batteries: boolean;
  created_at: string;
}

interface Flag {
  kind: string;
  status: string;
}

export function AuditorHome() {
  const { t } = useTranslation();
  const [actionError, setActionError] = useState<unknown>(null);
  const pending = useQuery(
    () =>
      unwrap<PendingBusiness[]>(
        db().from('businesses')
          .select('profile_id, kind, org_name, cpcb_reg_no, accepts_batteries, created_at')
          .eq('status', 'pending')
          .order('created_at'),
      ),
    [],
  );
  const flags = useQuery(() => unwrap<Flag[]>(db().from('flags').select('kind, status').eq('status', 'open')), []);

  const review = async (id: string, status: 'approved' | 'rejected') => {
    setActionError(null);
    const { error } = await db().rpc('review_business', { p_profile_id: id, p_status: status });
    if (error) {
      logError('review business', error);
      setActionError(error);
      return;
    }
    pending.reload();
  };

  const byKind = new Map<string, number>();
  for (const f of flags.data ?? []) byKind.set(f.kind, (byKind.get(f.kind) ?? 0) + 1);

  return (
    <Screen kind="data">
      <h1>{t('auditor.title')}</h1>

      <h2>
        <IconFlag size={20} aria-hidden="true" style={{ verticalAlign: '-3px' }} /> {t('auditor.openFlags')}
      </h2>
      {flags.loading && <Loading />}
      {flags.error !== null && <ErrorBox error={flags.error} onRetry={flags.reload} />}
      {flags.data && (
        <div className="kpis">
          {['duplicate_photo', 'weight_outlier', 'gps_far', 'incomplete_checklist'].map((k) => (
            <div className="kpi" key={k}>
              <div className="value">{byKind.get(k) ?? 0}</div>
              <div className="label">{t(`flags.${k}`)}</div>
            </div>
          ))}
        </div>
      )}

      <h2>{t('auditor.pendingBusinesses')}</h2>
      {actionError !== null && <ErrorBox error={actionError} />}
      {pending.loading && <Loading />}
      {pending.error !== null && <ErrorBox error={pending.error} onRetry={pending.reload} />}
      {pending.data?.length === 0 && <p className="muted">{t('auditor.noPending')}</p>}
      {pending.data && pending.data.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th scope="col">{t('auth.orgName')}</th>
                <th scope="col">{t('auditor.type')}</th>
                <th scope="col">{t('auth.cpcb')}</th>
                <th scope="col">{t('recycler.batteries')}</th>
                <th scope="col"><span className="sr-only">{t('auditor.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {pending.data.map((b) => (
                <tr key={b.profile_id}>
                  <td><strong>{b.org_name}</strong></td>
                  <td>{b.kind}</td>
                  <td>{b.cpcb_reg_no ?? '–'}</td>
                  <td>{b.accepts_batteries ? '✓' : '–'}</td>
                  <td>
                    <div className="row">
                      <button type="button" className="btn btn-primary" onClick={() => void review(b.profile_id, 'approved')}>
                        <IconCheck size={18} aria-hidden="true" /> {t('auditor.approve')}
                      </button>
                      <button type="button" className="btn btn-danger" onClick={() => void review(b.profile_id, 'rejected')}>
                        <IconX size={18} aria-hidden="true" /> {t('auditor.reject')}
                      </button>
                    </div>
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
