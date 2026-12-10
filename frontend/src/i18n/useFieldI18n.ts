import { useCallback, useEffect, useState } from 'react';
import en from './en.json';
import ta from './ta.json';
import kn from './kn.json';
import ml from './ml.json';

export type FieldLang = 'en' | 'ta' | 'kn' | 'ml';

export type FieldStringKey = keyof typeof en;

export const FIELD_LANGUAGES: Array<{ code: FieldLang; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'ta', label: 'தமிழ் (Tamil)' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)' },
  { code: 'ml', label: 'മലയാളം (Malayalam)' },
];

const DICT: Record<FieldLang, Record<string, string>> = {
  en,
  ta,
  kn,
  ml,
};

const LANG_KEY = 'vd-lang';
const LANG_EVENT = 'vd-lang-change';

export function getSavedFieldLang(): FieldLang {
  try {
    const val = localStorage.getItem(LANG_KEY);
    if (val === 'en' || val === 'ta' || val === 'kn' || val === 'ml') {
      return val;
    }
  } catch {
    // ignore storage errors
  }
  return 'en';
}

export function setSavedFieldLang(lang: FieldLang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LANG_EVENT, { detail: lang }));
  }
}

export function useFieldI18n() {
  const [lang, setLangState] = useState<FieldLang>(() => getSavedFieldLang());

  useEffect(() => {
    const onChange = () => setLangState(getSavedFieldLang());
    window.addEventListener(LANG_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener(LANG_EVENT, onChange);
      window.removeEventListener('storage', onChange);
    };
  }, []);

  const setLang = useCallback((next: FieldLang) => {
    setSavedFieldLang(next);
    setLangState(next);
  }, []);

  const t = useCallback(
    (key: FieldStringKey): string => {
      return DICT[lang]?.[key] ?? en[key];
    },
    [lang]
  );

  return { lang, setLang, t };
}
