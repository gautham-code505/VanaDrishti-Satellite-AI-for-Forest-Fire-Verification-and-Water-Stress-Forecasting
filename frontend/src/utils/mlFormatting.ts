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
    color: '#ef4444',
    bgColor: 'rgba(239, 68, 68, 0.16)',
    borderColor: 'rgba(239, 68, 68, 0.45)',
  },
  uncertain: {
    text: 'uncertain',
    badgeClass: 'badge badge-warning',
    color: '#f59e0b',
    bgColor: 'rgba(245, 158, 11, 0.16)',
    borderColor: 'rgba(245, 158, 11, 0.45)',
  },
  likely_false: {
    text: 'likely_false',
    badgeClass: 'badge badge-neutral',
    color: '#94a3b8',
    bgColor: 'rgba(148, 163, 184, 0.14)',
    borderColor: 'rgba(148, 163, 184, 0.4)',
  },
};

function lerp(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

/**
 * Interpolates green (#10b981) -> amber (#f59e0b) -> red (#ef4444) by stress_0_1 in [0, 1].
 */
export function getWaterStressColor(stress: number): string {
  const s = Math.max(0, Math.min(1, stress));
  if (s <= 0.5) {
    const t = s / 0.5;
    const r = lerp(16, 245, t);
    const g = lerp(185, 158, t);
    const b = lerp(129, 11, t);
    return `rgb(${r}, ${g}, ${b})`;
  }
  const t = (s - 0.5) / 0.5;
  const r = lerp(245, 239, t);
  const g = lerp(158, 68, t);
  const b = lerp(11, 68, t);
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
