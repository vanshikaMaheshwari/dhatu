// When and where a sold lot is collected. Shared by the worker's lot screen
// and the recycler's pickups list.
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { IconClock, IconMapPin, IconMapPinOff } from '@tabler/icons-react';
import type { Pickup } from '../lib/pickup';

export function formatSlot(t: TFunction, lang: string, date: string | null, part: string | null): string {
  if (!date || !part) return '–';
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(y, m - 1, d).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    weekday: 'short', day: 'numeric', month: 'short',
  });
  return t('pickup.slotLabel', { date: day, part: t(`pickup.part_${part}`) });
}

export function PickupFacts({ p }: { p: Pickup }) {
  const { t, i18n } = useTranslation();
  return (
    <dl className="stack" style={{ gap: 6, margin: 0 }}>
      <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <IconClock size={22} aria-hidden="true" style={{ flexShrink: 0 }} />
        <div>
          <dt className="helper">{t('pickup.when')}</dt>
          <dd style={{ margin: 0, fontWeight: 600 }}>{formatSlot(t, i18n.language, p.slot_date, p.slot_part)}</dd>
        </div>
      </div>
      <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        {p.lat !== null ? <IconMapPin size={22} aria-hidden="true" style={{ flexShrink: 0 }} />
          : <IconMapPinOff size={22} aria-hidden="true" style={{ flexShrink: 0 }} />}
        <div>
          <dt className="helper">{t('pickup.landmark')}</dt>
          <dd style={{ margin: 0, fontWeight: 600 }}>{p.landmark ?? '–'}</dd>
          <dd className="helper" style={{ margin: 0 }}>
            {p.lat !== null ? t('pickup.pinShared') : t('pickup.wardOnly', { ward: p.ward_name ?? '–' })}
          </dd>
        </div>
      </div>
    </dl>
  );
}
