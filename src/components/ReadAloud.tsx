import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconPlayerStop, IconVolume } from '@tabler/icons-react';
import { speechLang } from '../i18n';

/** Speaks the screen's main text (Web Speech API). Hidden if unsupported. */
export function ReadAloudButton() {
  const { t, i18n } = useTranslation();
  const [speaking, setSpeaking] = useState(false);
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => () => {
    if (supported) window.speechSynthesis.cancel();
  }, [supported]);

  if (!supported) return null;

  const toggle = () => {
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      return;
    }
    // Read the main content, skipping the English sub-labels to avoid reading everything twice.
    const main = document.getElementById('main');
    if (!main) return;
    const clone = main.cloneNode(true) as HTMLElement;
    if (i18n.language !== 'en') clone.querySelectorAll('.bi-en').forEach((n) => n.remove());
    clone.querySelectorAll('[aria-hidden="true"], .stamp').forEach((n) => n.remove());
    const text = clone.innerText.replace(/\s+/g, ' ').trim();
    if (!text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = speechLang(i18n.language);
    u.rate = 0.95;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    synth.cancel();
    synth.speak(u);
    setSpeaking(true);
  };

  const label = speaking ? t('common.stopReading') : t('common.readAloud');
  return (
    <button type="button" className="header-btn" onClick={toggle} aria-label={label} aria-pressed={speaking}>
      {speaking ? <IconPlayerStop size={22} aria-hidden="true" /> : <IconVolume size={22} aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
}
