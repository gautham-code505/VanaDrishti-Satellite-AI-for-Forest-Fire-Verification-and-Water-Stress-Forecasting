import { AlertLabel, ReserveName } from '../types/ml';

export const RESERVES: ReserveName[] = [
  'Mudumalai',
  'Sathyamangalam',
  'Anamalai',
  'Bandipur',
  'Nagarhole',
];

export interface AlertLabelStyle {
  text: string;
  badgeClass: string;
  color: string;
  bgColor: string;
  borderColor: string;
}

export const ALERT_LABEL_META: Record<AlertLabel, AlertLabelStyle> = {
  verified: {
    text: 'verified',
    badgeClass: 'badge badge-critical',
    color: '#E4572E',
    bgColor: 'rgba(228, 87, 46, 0.12)',
    borderColor: 'rgba(228, 87, 46, 0.4)',
  },
  uncertain: {
    text: 'uncertain',
    badgeClass: 'badge badge-warning',
    color: '#B86B11',
    bgColor: 'rgba(184, 107, 17, 0.12)',
    borderColor: 'rgba(184, 107, 17, 0.4)',
  },
  likely_false: {
    text: 'likely_false',
    badgeClass: 'badge badge-neutral',
    color: '#8A8F98',
    bgColor: 'rgba(138, 143, 152, 0.14)',
    borderColor: 'rgba(138, 143, 152, 0.4)',
  },
};

function lerp(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

/**
 * Interpolates water blue (#2B7BB9) -> amber (#D9822B) -> fire red (#E4572E) by stress_0_1 in [0, 1].
 */
export function getWaterStressColor(stress: number): string {
  const s = Math.max(0, Math.min(1, stress));
  if (s <= 0.5) {
    const t = s / 0.5;
    const r = lerp(43, 217, t);
    const g = lerp(123, 130, t);
    const b = lerp(185, 43, t);
    return `rgb(${r}, ${g}, ${b})`;
  }
  const t = (s - 0.5) / 0.5;
  const r = lerp(217, 228, t);
  const g = lerp(130, 87, t);
  const b = lerp(43, 46, t);
  return `rgb(${r}, ${g}, ${b})`;
}

export function formatDaysToDry(days: number | null): string {
  if (days === 0) return 'already below half';
  if (days === null) return 'too little water to forecast';
  return `${days} days`;
}

export function formatCiDays(ci: [number, number] | null): string {
  if (ci === null) return 'too little water to forecast';
  return `${ci[0]}–${ci[1]} days`;
}

export function toPercent(prob: number): number {
  return Math.max(0, Math.min(100, Math.round(prob * 100)));
}

export function formatLat(lat: number, decimals = 4): string {
  const dir = lat >= 0 ? 'N' : 'S';
  return `${Math.abs(lat).toFixed(decimals)}° ${dir}`;
}

export function formatLng(lng: number, decimals = 4): string {
  const dir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lng).toFixed(decimals)}° ${dir}`;
}
