import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import hi from './hi.json';

// English + Hindi are complete. Bengali, Tamil, Telugu, Marathi and Urdu are
// added in milestone 6 as machine drafts marked "needs native review".
export const LANGUAGES = [
  { code: 'hi', label: 'हिन्दी', speech: 'hi-IN', dir: 'ltr' },
  { code: 'en', label: 'English', speech: 'en-IN', dir: 'ltr' },
] as const;

export type LangCode = (typeof LANGUAGES)[number]['code'];
const STORAGE_KEY = 'dhatu.lang';

function storedLang(): LangCode {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (LANGUAGES.some((l) => l.code === v)) return v as LangCode;
  } catch {
    /* storage unavailable: fall through */
  }
  return 'hi'; // Hindi first
}

export function applyDocumentLang(code: string) {
  const lang = LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
  document.documentElement.lang = lang.code;
  document.documentElement.dir = lang.dir;
}

export function setLanguage(code: string) {
  if (!LANGUAGES.some((l) => l.code === code)) return;
  void i18n.changeLanguage(code);
  applyDocumentLang(code);
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* ignore */
  }
}

export function speechLang(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.speech ?? 'en-IN';
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, hi: { translation: hi } },
  lng: storedLang(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});
applyDocumentLang(i18n.language);

export default i18n;
