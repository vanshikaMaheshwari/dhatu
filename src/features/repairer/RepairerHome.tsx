import { useTranslation } from 'react-i18next';
import { Screen } from '../../components/Screen';
import { Bi } from '../../components/Bi';
import { ErrorBox, Loading } from '../../components/States';
import { CategoryIcon } from '../../components/CategoryIcon';
import { useAuth } from '../../lib/auth';
import { db } from '../../lib/supabase';
import { unwrap, useQuery } from '../../lib/useQuery';

interface Job {
  id: string;
  status: string;
  completed_at: string | null;
  lot: { category: string; model_text: string | null } | null;
}

export function RepairerHome() {
  const { t } = useTranslation();
  const { profile, business } = useAuth();
  const jobs = useQuery(
    () =>
      unwrap<Job[]>(
        db()
          .from('repair_jobs')
          .select('id, status, completed_at, lot:lots(category, model_text)')
          .eq('repairer_id', profile!.id)
          .order('created_at', { ascending: false }),
      ),
    [profile?.id],
  );

  return (
    <Screen kind="worker">
      <h1><Bi k="repairer.title" /></h1>
      {business?.status === 'pending' && <div className="info">{t('recycler.pending')}</div>}
      {jobs.loading && <Loading />}
      {jobs.error !== null && <ErrorBox error={jobs.error} onRetry={jobs.reload} />}
      {jobs.data?.length === 0 && <div className="info">{t('repairer.noJobs')}</div>}
      <div className="stack">
        {jobs.data?.map((j) => (
          <article key={j.id} className="ticket" style={{ gridTemplateColumns: 'auto 1fr' }}>
            <CategoryIcon slug={j.lot?.category ?? ''} />
            <div>
              <div className="ticket-title">{j.lot?.model_text ?? '–'}</div>
              <span className="chip chip-green">{t(`status.${j.status === 'refurbished' ? 'refurbished' : 'in_repair'}`)}</span>
            </div>
          </article>
        ))}
      </div>
    </Screen>
  );
}
