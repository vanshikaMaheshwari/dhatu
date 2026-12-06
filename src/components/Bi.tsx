import { useTranslation } from 'react-i18next';
import i18n from '../i18n';

/**
 * Bilingual label: the user's language on the first line, English smaller
 * underneath. If the language is English, English only.
 */
export function Bi({ k, values }: { k: string; values?: Record<string, unknown> }) {
  const { t, i18n: inst } = useTranslation();
  const primary = t(k, values);
  if (inst.language === 'en') return <>{primary}</>;
  const english = i18n.getFixedT('en')(k, values);
  return (
    <span className="bi">
      <span>{primary}</span>
      <span className="bi-en" lang="en">
        {english}
      </span>
    </span>
  );
}
