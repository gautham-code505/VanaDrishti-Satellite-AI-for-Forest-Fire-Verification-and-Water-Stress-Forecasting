export interface DailyBrief {
  date: string;
  greeting: string;
  weather: {
    temperatureCelsius: number;
    humidityPercent: number;
    windSpeedKmh: number;
    windDirection: string;
    sector: string;
  };
  fireRiskLevel: string;
  fireRiskScore: number;
  wildlifeAlertSummary: string;
  patrolSummary: string;
  pendingTasks: string[];
  forestHealthScore: number;
  aiRecommendation: string;
  summaryCached: boolean;
  generatedAt: string;
}
