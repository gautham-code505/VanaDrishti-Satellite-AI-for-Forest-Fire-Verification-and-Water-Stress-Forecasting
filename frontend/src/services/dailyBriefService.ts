import { DailyBrief } from '../types/dailyBrief';

export const FALLBACK_DAILY_BRIEF: DailyBrief = {
  date: new Date().toISOString().slice(0, 10),
  greeting: 'Good Morning, Forest Officer',
  weather: { temperatureCelsius: 38.5, humidityPercent: 12, windSpeedKmh: 42, windDirection: 'SSW', sector: 'Sector 4B - High Elevation Pine' },
  fireRiskLevel: 'CRITICAL',
  fireRiskScore: 94,
  wildlifeAlertSummary: 'Habitat protection watch is active near the northern wildlife preserve.',
  patrolSummary: '4 units deployed or en route; 1 unit on standby.',
  pendingTasks: ['Review SIERRA-FIRE-ALPHA containment line.', 'Confirm aerial tanker availability.'],
  forestHealthScore: 42,
  aiRecommendation: 'Prioritize aerial containment and wildlife-corridor patrols before the next handover.',
  summaryCached: false,
  generatedAt: new Date().toISOString(),
};

export async function fetchDailyBrief(): Promise<DailyBrief> {
  try {
    const response = await fetch('/api/daily-brief');
    if (response.ok) return await response.json();
  } catch (error) {
    console.warn('Daily Brief API unavailable; using demo brief.', error);
  }
  return FALLBACK_DAILY_BRIEF;
}
