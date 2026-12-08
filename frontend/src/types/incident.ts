export type SeverityLevel = 'CRITICAL' | 'WARNING' | 'MODERATE' | 'LOW';

export interface LocationCoordinates {
  lat: number;
  lng: number;
  sector: string;
  altitudeMeters: number;
}

export interface WeatherTelemetry {
  tempCelsius: number;
  humidityPercent: number;
  windSpeedKmh: number;
  windDirection: string;
  droughtIndex: number;
}

export interface AIRiskAnalysis {
  riskScorePercent: number;
  confidenceScore: number;
  confidenceMethod?: 'conformal' | 'data_completeness' | string | null;
  confidenceInterval?: number[] | null;
  confidenceLabel?: string | null;
  matchedAlertId?: string | null;
  method?: string;
  primaryFactor: string;
  spreadVector: string;
  recommendedAction: string;
  aiExplanation: string;
}

export interface EmergencyIncident {
  id: string;
  codeName: string;
  title: string;
  severity: SeverityLevel;
  status: 'ACTIVE' | 'DISPATCHED' | 'CONTAINED' | 'RESOLVED';
  timestamp: string;
  location: LocationCoordinates;
  weather: WeatherTelemetry;
  aiRisk: AIRiskAnalysis;
  dispatchedUnitsCount: number;
  affectedAreaHectares: number;
}

export interface DispatchUnit {
  id: string;
  name: string;
  type: 'GROUND_CREW' | 'AERIAL_TANKER' | 'DRONE_PATROL' | 'COMMAND_VEHICLE';
  status: 'DEPLOYED' | 'STANDBY' | 'EN_ROUTE';
  assignedIncidentId?: string;
  personnelCount: number;
  etaMinutes: number;
}
