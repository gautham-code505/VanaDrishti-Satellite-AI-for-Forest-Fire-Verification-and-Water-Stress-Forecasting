import type { StressComponents, StressLevel } from '../types/events';

export const STRESS_COMPONENT_LABELS: Record<keyof StressComponents, string> = {
  ndmi: 'Vegetation dryness',
  rain: 'Rain shortfall',
  lst: 'Heat',
  water: 'Water loss',
};

export const STRESS_LEVEL_COLOR: Record<StressLevel, string> = {
  normal: '#2B7BB9',
  moderate: '#D9A404',
  high: '#D9822B',
  severe: '#C83E1A',
};

export function formatStressDriver(comp: string | null | undefined): string {
  if (!comp) return '—';
  if (comp in STRESS_COMPONENT_LABELS) {
    return STRESS_COMPONENT_LABELS[comp as keyof StressComponents];
  }
  return comp;
}

export function getTopStressDriverKey(
  components: Partial<StressComponents> | undefined
): keyof StressComponents | null {
  if (!components) return null;
  let bestKey: keyof StressComponents | null = null;
  let bestVal = -1;
  for (const key of ['ndmi', 'rain', 'lst', 'water'] as const) {
    const val = components[key];
    if (typeof val === 'number' && val > bestVal) {
      bestVal = val;
      bestKey = key;
    }
  }
  return bestKey;
}

export function getTopStressDriver(components: Partial<StressComponents> | undefined): string {
  const bestKey = getTopStressDriverKey(components);
  return bestKey ? STRESS_COMPONENT_LABELS[bestKey] : '—';
}
