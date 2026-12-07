import { DailyBrief } from '../types/dailyBrief';

export const FALLBACK_DAILY_BRIEF: DailyBrief = {
  date: new Date().toISOString().slice(0, 10),
  greeting: 'Good Morning, Forest Officer',
  weather: { temperatureCelsius: 36.8, humidityPercent: 14, windSpeedKmh: 32, windDirection: 'ENE', sector: 'Mudumalai TR - Masinagudi Range' },
  fireRiskLevel: 'CRITICAL',
  fireRiskScore: 68,
  wildlifeAlertSummary: 'Elephant movement watch is active near Dhimbam Ghat and the Sigur corridor.',
  patrolSummary: '4 units deployed or en route; 1 unit on standby.',
  pendingTasks: ['Review MUD-MASINAGUDI-FIRE containment line.', 'Schedule water tanker refill for Dhimbam cell.'],
  forestHealthScore: 54,
  aiRecommendation: 'Prioritize fireline cutting along Masinagudi–Moyar road and inspect high-stress water cells in Mudumalai.',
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
