import { useEffect, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { IconArrowRight, IconCamera, IconCheck, IconPhotoScan, IconScan } from '@tabler/icons-react';
import { Bi } from '../../../components/Bi';
import { ErrorBox } from '../../../components/States';
import { CategoryIcon } from '../../../components/CategoryIcon';
import { processPhoto } from '../../../lib/photo';
import { logError } from '../../../lib/errors';
import { warmUpOcr } from '../../../device-id/ocr';
import type { SellReference } from '../../../lib/pricingData';
import { useLocalName } from '../../../lib/reference';
import type { Draft } from './draft';

interface StepProps {
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
  ref_: SellReference;
}

function PhotoPicker({ id, label, onPick, primary }: { id: string; label: string; onPick: (f: File) => void; primary?: boolean }) {
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) onPick(f);
    e.target.value = '';
  };
  return (
    <label htmlFor={id} className={`btn ${primary ? 'btn-primary' : 'btn-secondary'} btn-block`} style={{ position: 'relative' }}>
      <input id={id} className="file-input" type="file" accept="image/*" capture="environment" onChange={onChange} />
      {primary ? <IconCamera size={28} aria-hidden="true" /> : <IconScan size={26} aria-hidden="true" />}
      <Bi k={label} />
    </label>
  );
}

/** Step 1a: photograph the device (and optionally its label / Settings screen). */
export function PhotoStep({ draft, update, onNext }: StepProps & { onNext: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => warmUpOcr(), []);

  const take = async (file: File, which: 'photo' | 'labelPhoto') => {
    setBusy(true);
    setError(null);
    try {
      const processed = await processPhoto(file);
      update(which === 'photo'
        ? { photo: processed, ocrSource: draft.labelPhoto ? draft.ocrSource : file, guess: null }
        : { labelPhoto: processed, ocrSource: file, guess: null });
    } catch (e) {
      logError('process photo', e);
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1><Bi k="sell.photoTitle" /></h1>
      <p>{t('sell.photoHelp')}</p>
      {draft.photo ? (
        <img src={draft.photo.previewUrl} alt={t('sell.photoAlt')} className="photo-preview" />
      ) : (
        <div className="photo-preview row" style={{ justifyContent: 'center', minHeight: 180 }} aria-hidden="true">
          <IconPhotoScan size={64} color="var(--green)" />
        </div>
      )}
      {error !== null && <ErrorBox error={error} />}
      <PhotoPicker id="photo-main" primary={!draft.photo} label={draft.photo ? 'sell.retake' : 'sell.takePhoto'}
        onPick={(f) => void take(f, 'photo')} />
      {draft.photo && (
        <>
          <p className="helper">{t('sell.labelHelp')}</p>
          {draft.labelPhoto && <img src={draft.labelPhoto.previewUrl} alt={t('sell.labelAlt')} className="photo-thumb" />}
          <PhotoPicker id="photo-label" label={draft.labelPhoto ? 'sell.retakeLabel' : 'sell.addLabel'}
            onPick={(f) => void take(f, 'labelPhoto')} />
        </>
      )}
      <div className="bottom-action">
        <button type="button" className="btn btn-primary btn-block" disabled={!draft.photo || busy} onClick={onNext}>
          <IconArrowRight size={26} aria-hidden="true" />
          {busy ? t('common.loading') : <Bi k="sell.next" />}
        </button>
      </div>
    </>
  );
}

/** Step 1b: the app suggests type + model; the worker confirms or edits. */
export function ConfirmStep({ draft, update, ref_, identifying, onNext }: StepProps & { identifying: boolean; onNext: () => void }) {
  const { t } = useTranslation();
  const localName = useLocalName();
  const models = ref_.models.filter((m) => m.category === draft.category);
  const g = draft.guess;

  const pickCategory = (slug: string) => {
    if (slug === draft.category) return;
    update({ category: slug, modelKey: null, modelText: '', isWorking: null, isRepairable: null, condition: null, checklist: {}, weightKg: null, weightTouched: false });
  };

  return (
    <>
      <h1><Bi k="sell.confirmTitle" /></h1>
      {identifying && <div className="info" role="status">{t('sell.reading')}</div>}
      {!identifying && g && g.confidence >= 0.5 && g.model && (
        <div className="success">
          {t('sell.found', { name: g.model.name })}
          {g.evidence && <div className="helper" style={{ color: 'inherit' }}>{t('sell.foundEvidence', { text: g.evidence })}</div>}
        </div>
      )}
      {!identifying && g && g.confidence > 0 && g.confidence < 0.5 && <div className="info">{t('sell.foundCategoryOnly')}</div>}
      {!identifying && (!g || g.confidence === 0) && <div className="info">{t('sell.notFound')}</div>}

      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={{ fontWeight: 600, marginBottom: 8 }}>{t('sell.whatIsIt')}</legend>
        <div className="cat-grid">
          {ref_.categories.map((c) => (
            <button key={c.slug} type="button" className="choice" aria-pressed={draft.category === c.slug} onClick={() => pickCategory(c.slug)}>
              <CategoryIcon slug={c.slug} size={24} />
              <span>{localName(c)}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {draft.category && models.length > 0 && (
        <div className="field">
          <label htmlFor="model">{t('sell.model')}</label>
          <select id="model" className="input" value={draft.modelKey ?? ''}
            onChange={(e) => {
              const m = models.find((x) => x.key === e.target.value);
              update({ modelKey: m?.key ?? null, modelText: m?.name ?? '' });
            }}>
            <option value="">{t('sell.modelUnknown')}</option>
            {models.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
          </select>
        </div>
      )}
      {draft.category && !draft.modelKey && (
        <div className="field">
          <label htmlFor="model-text">{t('sell.modelText')}</label>
          <input id="model-text" className="input" maxLength={120} value={draft.modelText}
            onChange={(e) => update({ modelText: e.target.value })} />
        </div>
      )}

      <div className="bottom-action">
        <button type="button" className="btn btn-primary btn-block" disabled={!draft.category || identifying} onClick={onNext}>
          <IconCheck size={26} aria-hidden="true" />
          <Bi k="sell.confirm" />
        </button>
      </div>
    </>
  );
}
