import { EmergencyIncident, DispatchUnit, LocationCoordinates, WeatherTelemetry, SeverityLevel } from '../types/incident';
import { apiRequest, ApiError, NetworkOfflineError } from './apiClient';

export const MOCK_INCIDENTS: EmergencyIncident[] = [
  {
    id: 'INC-2026-0891',
    codeName: 'MUD-MASINAGUDI-FIRE',
    title: 'Masinagudi Buffer Ground Fire in Lantana Scrub',
    severity: 'CRITICAL',
    status: 'ACTIVE',
    timestamp: '2026-03-18T08:45:00Z',
    location: {
      lat: 11.56,
      lng: 76.66,
      sector: 'Mudumalai TR - Masinagudi Range - Dry Thorn Scrub & Lantana',
      altitudeMeters: 880,
    },
    weather: {
      tempCelsius: 36.8,
      humidityPercent: 14,
      windSpeedKmh: 32,
      windDirection: 'ENE',
      droughtIndex: 780,
    },
    aiRisk: {
      riskScorePercent: 68,
      confidenceScore: 0.92,
      primaryFactor: 'Coinciding extreme heat, critically low fuel moisture, high winds, drought stress',
      spreadVector: 'South-Westward spread potential along local wind corridor (ENE direction)',
      recommendedAction: 'Cut a 5 m fire line along the Masinagudi–Moyar road edge and post a watcher crew on the downwind slope.',
      aiExplanation: 'VIIRS detected two adjacent hotspots in dense lantana thickets. Late-March pre-monsoon heat, 14% humidity and gusting easterly winds favour fast surface spread toward the elephant corridor on the Sigur plateau.',
    },
    dispatchedUnitsCount: 4,
    affectedAreaHectares: 62,
  },
  {
    id: 'INC-2026-0892',
    codeName: 'MUD-KARGUDI-SMOULDER',
    title: 'Kargudi Range Leaf-Litter Fire in Dry Deciduous Forest',
    severity: 'WARNING',
    status: 'DISPATCHED',
    timestamp: '2026-03-18T07:20:00Z',
    location: {
      lat: 11.58,
      lng: 76.55,
      sector: 'Mudumalai TR - Kargudi Range - Dry Deciduous Teak with Bamboo Brush',
      altitudeMeters: 960,
    },
    weather: {
      tempCelsius: 33.8,
      humidityPercent: 24,
      windSpeedKmh: 18,
      windDirection: 'NE',
      droughtIndex: 610,
    },
    aiRisk: {
      riskScorePercent: 53,
      confidenceScore: 0.88,
      primaryFactor: 'Coinciding extreme heat, drought stress',
      spreadVector: 'South-Westward spread potential',
      recommendedAction: 'Dispatch the Kargudi anti-poaching watcher team with leaf blowers and beaters to contain the litter fire.',
      aiExplanation: 'A low-intensity surface fire is creeping through dry teak leaf litter and dead bamboo. Moderate winds limit spread, but drying bamboo brush could carry it into the crown if it reaches the stream-side clumps.',
    },
    dispatchedUnitsCount: 2,
    affectedAreaHectares: 12,
  },
  {
    id: 'INC-2026-0893',
    codeName: 'SATHY-DHIMBAM-WATER',
    title: 'Dhimbam Cell Water Stress and Elephant Movement Toward Ghat Road',
    severity: 'MODERATE',
    status: 'ACTIVE',
    timestamp: '2026-03-18T09:05:00Z',
    location: {
      lat: 11.6,
      lng: 77.2,
      sector: 'Sathyamangalam TR - Sathyamangalam Range - Dry Deciduous / Dhimbam Ghat',
      altitudeMeters: 720,
    },
    weather: {
      tempCelsius: 35.6,
      humidityPercent: 22,
      windSpeedKmh: 14,
      windDirection: 'E',
      droughtIndex: 690,
    },
    aiRisk: {
      riskScorePercent: 40,
      confidenceScore: 0.81,
      primaryFactor: 'Coinciding extreme heat, drought stress',
      spreadVector: 'North-Westward spread potential',
      recommendedAction: "Schedule a tanker refill for the cell's artificial waterhole within 7 days and alert ghat-road traffic staff about elephant crossings.",
      aiExplanation: 'Sentinel-2 MNDWI shows open water in this 1 km cell down by about 60% since February, with no rain forecast before the pre-monsoon showers. Elephant herds are moving toward the ghat road in search of water, raising conflict risk.',
    },
    dispatchedUnitsCount: 1,
    affectedAreaHectares: 100,
  },
];

export const MOCK_DISPATCH_UNITS: DispatchUnit[] = [
  {
    id: 'UNIT-TANKER-04',
    name: 'Mi-17 Bambi Bucket Sortie (IAF Sulur)',
    type: 'AERIAL_TANKER',
    status: 'DEPLOYED',
    assignedIncidentId: 'INC-2026-0891',
    personnelCount: 4,
    etaMinutes: 25,
  },
  {
    id: 'UNIT-GROUND-A3',
    name: 'Kargudi Anti-Poaching Watchers',
    type: 'GROUND_CREW',
    status: 'DEPLOYED',
    assignedIncidentId: 'INC-2026-0892',
    personnelCount: 8,
    etaMinutes: 12,
  },
  {
    id: 'UNIT-DRONE-PATROL9',
    name: 'Sathyamangalam Thermal Drone 9',
    type: 'DRONE_PATROL',
    status: 'DEPLOYED',
    assignedIncidentId: 'INC-2026-0893',
    personnelCount: 0,
    etaMinutes: 5,
  },
  {
    id: 'UNIT-COMMAND-01',
    name: 'Theppakadu Range Command Jeep',
    type: 'COMMAND_VEHICLE',
    status: 'STANDBY',
    personnelCount: 4,
    etaMinutes: 0,
  },
];

export async function fetchIncidents(): Promise<EmergencyIncident[]> {
  try {
    return await apiRequest<EmergencyIncident[]>('/api/incidents');
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      console.warn('FastAPI backend offline. Using fallback incident data.', err);
      return MOCK_INCIDENTS;
    }
    throw err;
  }
}

export async function fetchUnits(): Promise<DispatchUnit[]> {
  try {
    return await apiRequest<DispatchUnit[]>('/api/units');
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      console.warn('FastAPI backend offline. Using fallback dispatch units.', err);
      return MOCK_DISPATCH_UNITS;
    }
    throw err;
  }
}

export interface IncidentCreatePayload {
  codeName: string;
  title: string;
  severity: SeverityLevel;
  location: LocationCoordinates;
  weather: WeatherTelemetry;
  affectedAreaHectares: number;
  alertId?: string;
}

export async function createIncident(payload: IncidentCreatePayload): Promise<EmergencyIncident> {
  return apiRequest<EmergencyIncident>('/api/incidents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function triggerEvaluateIncident(id: string): Promise<EmergencyIncident> {
  try {
    return await apiRequest<EmergencyIncident>(`/api/incidents/${id}/evaluate`, {
      method: 'POST',
    });
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      throw new Error('Backend offline: unable to evaluate incident.');
    }
    throw err;
  }
}

export async function confirmUnitDispatch(
  incidentId: string,
  unitId: string,
  notes: string
): Promise<EmergencyIncident> {
  try {
    return await apiRequest<EmergencyIncident>(`/api/incidents/${incidentId}/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unitId, notes }),
    });
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      throw new Error('Backend offline: unable to dispatch unit.');
    }
    if (err instanceof ApiError) {
      throw new Error(err.status === 409 || err.status === 403 ? err.detail : `Failed to dispatch unit: ${err.detail}`);
    }
    throw err;
  }
}

export interface AIReportItem {
  id?: number | null;
  incidentId: string;
  codeName: string;
  generatedAt: string;
  affectedAreaHectares: number;
  outcome: string;
  personnelEngaged: number;
  averageEtaMinutes: number;
  executiveSummary: string;
  dispatchEffectivenessRating: string;
  tacticalAnalysis: string;
  lessonsLearned: string[];
  reforestationRiskLevel: string;
}

export async function resolveIncident(
  incidentId: string,
  outcome: string = 'CONTAINED'
): Promise<AIReportItem> {
  try {
    return await apiRequest<AIReportItem>(
      `/api/incidents/${incidentId}/resolve?outcome=${encodeURIComponent(outcome)}`,
      { method: 'POST' }
    );
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      throw new Error('Backend offline: unable to resolve incident.');
    }
    throw err;
  }
}

export async function fetchReports(): Promise<AIReportItem[]> {
  try {
    return await apiRequest<AIReportItem[]>('/api/reports');
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      console.warn('FastAPI backend offline. Using empty reports list.', err);
      return [];
    }
    throw err;
  }
}
