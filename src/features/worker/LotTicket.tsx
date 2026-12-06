import { useTranslation } from 'react-i18next';
import { IconBattery2, IconCertificate } from '@tabler/icons-react';
import { CategoryIcon } from '../../components/CategoryIcon';
import { formatInr, formatKg, shortHash } from '../../lib/format';

export interface LotSummary {
  id: string;
  category: string;
  model_text: string | null;
  status: string;
  route: string;
  fair_estimate_inr: number | string;
  final_price_inr: number | string | null;
  weight_kg: number | string;
  quantity: number;
  is_battery: boolean;
  record_hash: string | null;
  created_at: string;
}

/** A lot shown as a sign-painted ticket with its verified-record stamp. */
export function LotTicket({ lot, categoryName }: { lot: LotSummary; categoryName: string }) {
  const { t } = useTranslation();
  const sold = lot.final_price_inr !== null;
  const statusClass = lot.status === 'listed' ? 'chip-marigold' : lot.status === 'cancelled' ? 'chip-red' : 'chip-green';
  return (
    <article className="ticket" aria-label={`${categoryName}, ${t(`status.${lot.status}`)}`}>
      <CategoryIcon slug={lot.category} />
      <div className="stack" style={{ gap: 4, minWidth: 0 }}>
        <div className="ticket-title">{lot.model_text ?? categoryName}</div>
        <div className="row" style={{ gap: 6 }}>
          <span className={`chip ${statusClass}`}>{t(`status.${lot.status}`)}</span>
          <span className="helper">
            {lot.quantity > 1 ? `${lot.quantity} × ` : ''}
            {formatKg(lot.weight_kg)} kg
          </span>
          {lot.is_battery && (
            <span className="chip chip-red">
              <IconBattery2 size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> {t('common.battery')}
            </span>
          )}
        </div>
        <span className="stamp" title={lot.record_hash ?? ''}>
          <IconCertificate size={14} aria-hidden="true" />
          {t('worker.record')} #{shortHash(lot.record_hash)}
        </span>
      </div>
      <span className="ticket-price" aria-label={sold ? t('worker.soldFor') : t('worker.fairPrice')}>
        {formatInr(sold ? lot.final_price_inr : lot.fair_estimate_inr)}
      </span>
    </article>
  );
}
