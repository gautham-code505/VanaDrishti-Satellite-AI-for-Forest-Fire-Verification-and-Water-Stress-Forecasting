import { DailyBrief } from '../types/dailyBrief';
import { apiRequest, NetworkOfflineError } from './apiClient';

export const FALLBACK_DAILY_BRIEF: DailyBrief = {
  date: new Date().toISOString().slice(0, 10),
  greeting: 'Good Morning, Forest Officer',
  weather: {
    temperatureCelsius: 36.8,
    humidityPercent: 14,
    windSpeedKmh: 32,
    windDirection: 'ENE',
    sector: 'Mudumalai TR - Masinagudi Range',
  },
  fireRiskLevel: 'CRITICAL',
  fireRiskScore: 68,
  wildlifeAlertSummary: 'Elephant movement watch is active near Dhimbam Ghat and the Sigur corridor.',
  patrolSummary: '4 units deployed or en route; 1 unit on standby.',
  pendingTasks: [
    'Review MUD-MASINAGUDI-FIRE containment line.',
    'Schedule water tanker refill for Dhimbam cell.',
  ],
  forestHealthScore: 54,
  aiRecommendation:
    'Prioritize fireline cutting along Masinagudi–Moyar road and inspect high-stress water cells in Mudumalai.',
  summaryCached: false,
  generatedAt: new Date().toISOString(),
};

export async function fetchDailyBrief(): Promise<DailyBrief> {
  try {
    return await apiRequest<DailyBrief>('/api/daily-brief');
  } catch (error) {
    if (error instanceof NetworkOfflineError) {
      console.warn('Daily Brief API offline; using fallback brief.', error);
      return FALLBACK_DAILY_BRIEF;
    }
    throw error;
  }
}
