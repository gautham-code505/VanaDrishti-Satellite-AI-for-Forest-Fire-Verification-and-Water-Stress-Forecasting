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

export function translateVerdict(
  t: (key: FieldStringKey) => string,
  verdict: string
): string {
  switch (verdict) {
    case 'FIRE':
      return t('fire');
    case 'NO_FIRE':
      return t('noFire');
    case 'CANNOT_REACH':
      return t('cantReach');
    case 'DRY':
      return t('dry');
    case 'LOW':
      return t('low');
    case 'OK':
      return t('ok');
    case 'CLEARED':
      return t('cleared');
    case 'NATURAL':
      return t('natural');
    default:
      return verdict;
  }
}

export function translateEventState(
  t: (key: FieldStringKey) => string,
  state: string
): string {
  switch (state) {
    case 'NEW':
      return t('stateNew');
    case 'ASSIGNED':
      return t('stateAssigned');
    case 'VERIFYING':
      return t('stateVerifying');
    case 'RESOLVED':
      return t('stateResolved');
    case 'FALSE_ALARM':
      return t('stateFalseAlarm');
    case 'MERGED':
      return t('stateMerged');
    case 'EXPIRED':
      return t('stateExpired');
    default:
      return state;
  }
}

export function translateEventFamily(
  t: (key: FieldStringKey) => string,
  family: string
): string {
  switch (family) {
    case 'FIRE':
      return t('familyFire');
    case 'WATER':
      return t('familyWater');
    case 'FOREST':
      return t('familyForest');
    default:
      return family;
  }
}

export function translatePatrolStatus(
  t: (key: FieldStringKey) => string,
  status: string
): string {
  switch (status) {
    case 'SCHEDULED':
      return t('patrolStatusScheduled');
    case 'ACTIVE':
      return t('patrolStatusActive');
    case 'COMPLETED':
      return t('patrolStatusCompleted');
    default:
      return status;
  }
}

export function translateStressDriver(
  t: (key: FieldStringKey) => string,
  comp: string | null | undefined
): string {
  if (!comp) return '—';
  switch (comp) {
    case 'ndmi':
    case 'Vegetation dryness':
      return t('stressNdmi');
    case 'rain':
    case 'Rain shortfall':
      return t('stressRain');
    case 'lst':
    case 'Heat':
      return t('stressLst');
    case 'water':
    case 'Water loss':
      return t('stressWater');
    default:
      return comp;
  }
}

export function translateDaysToDry(
  t: (key: FieldStringKey) => string,
  days: number | null
): string {
  if (days === 0) return t('alreadyBelowHalf');
  if (days === null) return t('tooLittleWater');
  return `${days} ${t('daysUnit')}`;
}

export function translateCiDays(
  t: (key: FieldStringKey) => string,
  ci: [number, number] | null
): string {
  if (ci === null) return t('tooLittleWater');
  return `${ci[0]}–${ci[1]} ${t('daysUnit')}`;
}

export function translateTabLabel(
  t: (key: FieldStringKey) => string,
  tab: string,
  role?: string
): string {
  switch (tab) {
    case 'inbox':
      return t('navInbox');
    case 'reserve-today':
      return t('navReserveToday');
    case 'alert-triage':
      return t('navAlertTriage');
    case 'map':
      return t('navMap');
    case 'incidents':
      return t('navIncidents');
    case 'dispatch':
      return t('navDispatch');
    case 'my-beat':
      return t('navMyBeat');
    case 'patrols':
      return t('navPatrols');
    case 'water-tankers':
      return t('navWaterTankers');
    case 'field-reports':
      return role === 'FIELD_STAFF' ? t('navReportFireWater') : t('navFieldReports');
    case 'model-room':
      return t('navModelRoom');
    case 'hand-check':
      return t('navHandCheck');
    case 'reports':
      return t('navReports');
    case 'users':
      return t('navUsers');
    case 'audit-log':
      return t('navAuditLog');
    case 'settings':
      return t('navSettings');
    default:
      return tab;
  }
}
