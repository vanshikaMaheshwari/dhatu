import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconBattery2, IconBuildingStore, IconCircleCheck, IconReceipt } from '@tabler/icons-react';
import { useAuth } from '../../lib/auth';

/** Business badge + tabs shared by the recycler screens. */
export function RecyclerNav() {
  const { t } = useTranslation();
  const { business } = useAuth();
  return (
    <>
      {business && (
        <div className="row">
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
        </div>
      )}
      <nav className="tabs" aria-label={t('recycler.title')}>
        <NavLink to="/recycler" end className="tab">
          <IconBuildingStore size={20} aria-hidden="true" />
          {t('recycler.tabMarket')}
        </NavLink>
        <NavLink to="/recycler/purchases" className="tab">
          <IconReceipt size={20} aria-hidden="true" />
          {t('recycler.tabPurchases')}
        </NavLink>
      </nav>
    </>
  );
}
