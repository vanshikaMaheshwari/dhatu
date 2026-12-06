import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { IconArrowLeft } from '@tabler/icons-react';
import { Screen } from '../../../components/Screen';
import { ErrorBox, Loading } from '../../../components/States';
import { useSellReference } from '../../../lib/pricingData';
import { identifyDevice } from '../../../device-id/identifyDevice';
import { tesseractRecognizer } from '../../../device-id/ocr';
import { logError } from '../../../lib/errors';
import { asksIfWorks, EMPTY_DRAFT, PROGRESS, type Draft, type Step } from './draft';
import { ConfirmStep, PhotoStep } from './PhotoSteps';
import { PriceStep, SafetyStep, WorksStep } from './DecisionSteps';
import { DoneStep, ReviewStep } from './FinishSteps';
import type { CreatedLot } from './submitLot';

/**
 * Worker sell flow, one question per screen:
 * photo -> confirm model -> does it work? -> price + route -> safety -> list.
 */
export function SellFlow() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const ref = useSellReference();
  const [step, setStep] = useState<Step>('photo');
  const [history, setHistory] = useState<Step[]>([]);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [identifying, setIdentifying] = useState(false);
  const [created, setCreated] = useState<CreatedLot | null>(null);

  const update = useCallback((patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch })), []);
  const go = (next: Step) => {
    setHistory((h) => [...h, step]);
    setStep(next);
    window.scrollTo(0, 0);
  };
  const back = () => {
    if (!history.length) return navigate('/worker');
    setStep(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
  };

  if (ref.loading) return <Screen kind="worker" progress={0}><Loading /></Screen>;
  if (!ref.data) return <Screen kind="worker"><ErrorBox error={ref.error} onRetry={ref.reload} /></Screen>;
  const reference = ref.data;
  const cat = reference.categories.find((c) => c.slug === draft.category);

  const runIdentify = async () => {
    go('confirm');
    if (draft.guess || !draft.ocrSource) return;
    setIdentifying(true);
    try {
      const guess = await identifyDevice(draft.ocrSource, reference.models, tesseractRecognizer);
      setDraft((d) => ({
        ...d,
        guess,
        category: d.category ?? guess.category,
        modelKey: d.modelKey ?? guess.model?.key ?? null,
        modelText: d.modelText || guess.model?.name || '',
      }));
    } catch (e) {
      logError('identify device', e);
    } finally {
      setIdentifying(false);
    }
  };

  const afterConfirm = () => {
    if (asksIfWorks(cat)) go('works');
    else {
      update({ isWorking: false, isRepairable: false, condition: null });
      go('price');
    }
  };

  const restart = () => {
    setDraft(EMPTY_DRAFT);
    setCreated(null);
    setHistory([]);
    setStep('photo');
  };

  const props = { draft, update, ref_: reference };
  return (
    <Screen kind="worker" progress={PROGRESS[step]}>
      {step !== 'done' && (
        <button type="button" className="btn btn-secondary" style={{ alignSelf: 'flex-start', minHeight: 48 }} onClick={back}>
          <IconArrowLeft size={22} aria-hidden="true" /> {t('common.back')}
        </button>
      )}
      {reference.source === 'bundled' && step !== 'done' && <p className="helper">{t('sell.offlinePrices')}</p>}

      {step === 'photo' && <PhotoStep {...props} onNext={() => void runIdentify()} />}
      {step === 'confirm' && <ConfirmStep {...props} identifying={identifying} onNext={afterConfirm} />}
      {step === 'works' && <WorksStep {...props} onNext={() => go('price')} />}
      {step === 'price' && <PriceStep {...props} onNext={() => go('safety')} />}
      {step === 'safety' && <SafetyStep {...props} onNext={() => go('review')} />}
      {step === 'review' && (
        <ReviewStep draft={draft} ref_={reference} onListed={(lot) => { setCreated(lot); setHistory([]); setStep('done'); }} />
      )}
      {step === 'done' && created && <DoneStep lot={created} minBidRatio={reference.minBidRatio} onAnother={restart} />}
    </Screen>
  );
}
