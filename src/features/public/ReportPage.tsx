// Public, no login: report e-waste burning or dumping with a photo and the
// location. 1) what is happening, 2) photo + place, 3) sent.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  IconArrowLeft, IconCamera, IconCircleCheck, IconCurrentLocation, IconFlame, IconMapPin, IconSend, IconTrash,
} from '@tabler/icons-react';
import { Screen } from '../../components/Screen';
import { Bi } from '../../components/Bi';
import { ErrorBox, Warning } from '../../components/States';
import { CityMap, type MapPoint } from '../../components/CityMap';
import { getCoords } from '../worker/sell/submitLot';
import { logError } from '../../lib/errors';
import { preparePhoto, submitReport, type PreparedPhoto, type ReportKind } from '../../lib/reports';

type LocSource = 'gps' | 'photo' | 'map';

export function ReportPage() {
  const { t } = useTranslation();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [kind, setKind] = useState<ReportKind | null>(null);
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [loc, setLoc] = useState<(MapPoint & { source: LocSource }) | null>(null);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sent, setSent] = useState<string | null>(null);

  const locate = async () => {
    setLocating(true);
    const c = await getCoords(10_000);
    setLocating(false);
    if (c) setLoc({ ...c, source: 'gps' });
  };

  useEffect(() => {
    if (step === 1 && !loc) void locate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const p = await preparePhoto(file);
      setPhoto(p);
      if (p.gps && (!loc || loc.source === 'map')) setLoc({ ...p.gps, source: 'photo' });
    } catch (e) {
      logError('report photo', e);
      setError(e);
    }
  };

  const send = async () => {
    if (!kind || !loc) return;
    setBusy(true);
    setError(null);
    try {
      const r = await submitReport({ kind, lat: loc.lat, lng: loc.lng, note, photo: photo?.blob ?? null });
      setSent(r.ref);
      setStep(2);
    } catch (e) {
      logError('submit report', e);
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  if (step === 2 && sent) {
    return (
      <Screen kind="worker" action={<Link to="/" className="btn btn-secondary btn-block"><IconArrowLeft size={26} aria-hidden="true" /><Bi k="report.home" /></Link>}>
        <div className="success pop" role="status">
          <h1 style={{ marginBottom: 4 }}><IconCircleCheck size={30} aria-hidden="true" style={{ verticalAlign: '-6px' }} /> <Bi k="report.sentTitle" /></h1>
          <span>{t('report.sentBody')}</span>
        </div>
        <div className="info">{t('report.ref', { ref: sent })}</div>
      </Screen>
    );
  }

  if (step === 0) {
    return (
      <Screen kind="worker" action={
        <button type="button" className="btn btn-primary btn-block" disabled={!kind} onClick={() => setStep(1)}>
          <Bi k="report.next" />
        </button>
      }>
        <h1><Bi k="report.title" /></h1>
        <p style={{ margin: 0 }}>{t('report.intro')}</p>
        <Warning>{t('report.safety')}</Warning>
        <div className="stack">
          {([['burning', IconFlame], ['dumping', IconTrash]] as const).map(([k, I]) => (
            <button key={k} type="button" className="choice" aria-pressed={kind === k} onClick={() => setKind(k)}>
              <span className="icon-tile" aria-hidden="true"><I size={28} /></span>
              <span className="stack" style={{ gap: 2 }}>
                <Bi k={`report.${k}`} />
                <span className="helper">{t(`report.${k}Help`)}</span>
              </span>
            </button>
          ))}
        </div>
      </Screen>
    );
  }

  return (
    <Screen kind="worker" action={
      <button type="button" className="btn btn-primary btn-block" disabled={!loc || busy} onClick={() => void send()}>
        <IconSend size={26} aria-hidden="true" />
        {busy ? t('report.sending') : <Bi k="report.send" />}
      </button>
    }>
      <button type="button" className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} onClick={() => setStep(0)}>
        <IconArrowLeft size={22} aria-hidden="true" /> {t('common.back')}
      </button>
      <h1><Bi k={kind === 'burning' ? 'report.burning' : 'report.dumping'} /></h1>

      <label className="btn btn-secondary btn-block" style={{ cursor: 'pointer' }}>
        <IconCamera size={26} aria-hidden="true" />
        <Bi k={photo ? 'report.retake' : 'report.photo'} />
        <input type="file" accept="image/*" capture="environment" className="file-input"
          onChange={(e) => void onPhoto(e.target.files?.[0])} />
      </label>
      {photo && <img src={photo.previewUrl} alt={t('report.photoAlt')} className="photo-preview" />}
      <p className="helper" style={{ margin: 0 }}>{t('report.privacy')}</p>

      <div className="stack" style={{ gap: 8 }}>
        <strong><IconMapPin size={22} aria-hidden="true" style={{ verticalAlign: '-4px' }} /> {t('report.where')}</strong>
        {locating && <span className="helper">{t('report.locating')}</span>}
        {loc && <span className="helper">{t(`report.loc_${loc.source}`)}</span>}
        {!locating && !loc && <span className="helper">{t('report.noGps')}</span>}
        <CityMap picked={loc} onPick={(p) => setLoc({ ...p, source: 'map' })} center={loc ?? undefined}
          zoom={loc ? 16 : 12} height={240} label={t('report.mapLabel')} />
        <button type="button" className="btn btn-secondary btn-block" onClick={() => void locate()} disabled={locating}>
          <IconCurrentLocation size={24} aria-hidden="true" /> <Bi k="report.useGps" />
        </button>
      </div>

      <div className="field">
        <label htmlFor="report-note">{t('report.note')}</label>
        <textarea id="report-note" className="input" rows={3} maxLength={500} value={note}
          onChange={(e) => setNote(e.target.value)} placeholder={t('report.notePlaceholder')} />
      </div>

      {error !== null && <ErrorBox error={error} />}
    </Screen>
  );
}
