// After a sale: where and when the buyer collects the lot. Pin (from GPS,
// movable by tapping the map), one landmark line and a time slot. Only the
// buyer of this lot sees it. Works without GPS (landmark + ward).
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  IconArrowLeft, IconCheck, IconClock, IconCurrentLocation, IconMapPin, IconMapPinOff, IconShieldLock,
} from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { Bi } from '../../components/Bi';
import { ErrorBox, Loading } from '../../components/States';
import { CityMap, type MapPoint } from '../../components/CityMap';
import { useQuery } from '../../lib/useQuery';
import { logError } from '../../lib/errors';
import { lotPickup, setLotPickup, slotChoices, type SlotPart } from '../../lib/pickup';
import { getCoords } from './sell/submitLot';

const DELHI: MapPoint = { lat: 28.66, lng: 77.25 };

export function PickupPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const current = useQuery(() => lotPickup(id), [id]);
  const slots = slotChoices();

  const [pin, setPin] = useState<MapPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [landmark, setLandmark] = useState('');
  const [slot, setSlot] = useState<{ date: string; part: SlotPart } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [ready, setReady] = useState(false);

  const locate = async () => {
    setLocating(true);
    const c = await getCoords(10_000);
    setLocating(false);
    if (c) setPin(c);
  };

  // Prefill when changing an existing pickup; otherwise start from GPS.
  useEffect(() => {
    const p = current.data;
    if (!p || ready) return;
    setReady(true);
    if (p.status === 'scheduled') {
      setPin(p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng } : null);
      setLandmark(p.landmark ?? '');
      const match = slots.find((s) => s.date === p.slot_date && s.part === p.slot_part);
      if (match) setSlot({ date: match.date, part: match.part });
    } else {
      void locate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.data]);

  const back = (
    <Link to={`/worker/lots/${id}`} className="btn btn-secondary" style={{ alignSelf: 'flex-start' }}>
      <IconArrowLeft size={22} aria-hidden="true" /> {t('common.back')}
    </Link>
  );

  if (current.loading) return <Screen kind="worker">{back}<Loading /></Screen>;
  if (current.error !== null) return <Screen kind="worker">{back}<ErrorBox error={current.error} onRetry={current.reload} /></Screen>;
  if (current.data?.status === 'collected') {
    return <Screen kind="worker">{back}<div className="success">{t('pickup.collectedBody')}</div></Screen>;
  }

  const p = current.data!;
  const wardCentre = p.ward_lat !== null && p.ward_lng !== null ? { lat: p.ward_lat, lng: p.ward_lng } : DELHI;
  const canSave = landmark.trim().length >= 3 && slot !== null && !busy;

  const save = async () => {
    if (!slot) return;
    setBusy(true);
    setError(null);
    try {
      await setLotPickup(id, { lat: pin?.lat ?? null, lng: pin?.lng ?? null, landmark: landmark.trim(), slotDate: slot.date, slotPart: slot.part });
      navigate(`/worker/lots/${id}`, { state: { pickupSaved: true } });
    } catch (e) {
      logError('set pickup', e);
      setError(e);
      setBusy(false);
    }
  };

  return (
    <Screen kind="worker" action={
      <button type="button" className="btn btn-primary btn-block" disabled={!canSave} onClick={() => void save()}>
        <IconCheck size={28} aria-hidden="true" />
        {busy ? t('pickup.saving') : <Bi k="pickup.save" />}
      </button>
    }>
      {back}
      <h1><Bi k="pickup.title" /></h1>
      <div className="info row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <IconShieldLock size={24} aria-hidden="true" style={{ flexShrink: 0 }} />
        <span>{t('pickup.privacy', { name: p.other_name ?? t('lot.buyer') })}</span>
      </div>

      <div className="stack" style={{ gap: 8 }}>
        <strong><IconMapPin size={22} aria-hidden="true" style={{ verticalAlign: '-4px' }} /> {t('pickup.where')}</strong>
        {locating && <span className="helper">{t('report.locating')}</span>}
        {!locating && pin && <span className="helper">{t('pickup.pinHelp')}</span>}
        {!locating && !pin && <span className="helper">{t('pickup.noPin', { ward: p.ward_name ?? '–' })}</span>}
        <CityMap picked={pin} onPick={setPin} center={pin ?? wardCentre} zoom={pin ? 17 : 14} height={240}
          label={t('pickup.mapLabel')} />
        <div className="row">
          <button type="button" className="btn btn-secondary" onClick={() => void locate()} disabled={locating}>
            <IconCurrentLocation size={24} aria-hidden="true" /> {t('pickup.useGps')}
          </button>
          {pin && (
            <button type="button" className="btn btn-secondary" onClick={() => setPin(null)}>
              <IconMapPinOff size={24} aria-hidden="true" /> {t('pickup.removePin')}
            </button>
          )}
        </div>
      </div>

      <div className="field">
        <label htmlFor="pickup-landmark"><Bi k="pickup.landmark" /></label>
        <input id="pickup-landmark" className="input" maxLength={200} value={landmark} autoComplete="off"
          onChange={(e) => setLandmark(e.target.value)} placeholder={t('pickup.landmarkPlaceholder')} />
        <span className="helper">{t('pickup.voiceTip')}</span>
      </div>

      <div className="stack" style={{ gap: 8 }} role="group" aria-labelledby="pickup-when">
        <strong id="pickup-when"><IconClock size={22} aria-hidden="true" style={{ verticalAlign: '-4px' }} /> <Bi k="pickup.when" /></strong>
        {slots.map((s) => (
          <button key={s.key} type="button" className="choice" aria-pressed={slot?.date === s.date && slot?.part === s.part}
            onClick={() => setSlot({ date: s.date, part: s.part })}>
            <span className="icon-tile" aria-hidden="true"><IconClock size={26} /></span>
            <Bi k={`pickup.slot_${s.day}_${s.part}`} />
          </button>
        ))}
      </div>

      {error !== null && <ErrorBox error={error} />}
    </Screen>
  );
}
