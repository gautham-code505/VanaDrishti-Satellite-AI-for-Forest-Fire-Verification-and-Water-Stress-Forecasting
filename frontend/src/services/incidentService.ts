import { EmergencyIncident, DispatchUnit } from '../types/incident';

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
      lat: 11.60,
      lng: 77.20,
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
      recommendedAction: 'Schedule a tanker refill for the cell\'s artificial waterhole within 7 days and alert ghat-road traffic staff about elephant crossings.',
      aiExplanation: 'Sentinel-2 MNDWI shows open water in this 1 km cell down by about 60% since February, with no rain forecast before the pre-monsoon showers. Elephant herds are moving toward the ghat road in search of water, raising conflict risk.',
    },
    dispatchedUnitsCount: 1,
    affectedAreaHectares: 100,
  },
];

export const MOCK_DISPATCH_UNITS: DispatchUnit[] = [
  {
    id: 'UNIT-TANKER-04',
    name: 'Aerial Tanker 04 (Hercules Firebird)',
    type: 'AERIAL_TANKER',
    status: 'DEPLOYED',
    assignedIncidentId: 'INC-2026-0891',
    personnelCount: 3,
    etaMinutes: 6,
  },
  {
    id: 'UNIT-GROUND-A3',
    name: 'Hotshot Crew Alpha-3',
    type: 'GROUND_CREW',
    status: 'DEPLOYED',
    assignedIncidentId: 'INC-2026-0892',
    personnelCount: 18,
    etaMinutes: 12,
  },
  {
    id: 'UNIT-DRONE-PATROL9',
    name: 'Autonomous Sentinel Drone #9',
    type: 'DRONE_PATROL',
    status: 'DEPLOYED',
    assignedIncidentId: 'INC-2026-0893',
    personnelCount: 0,
    etaMinutes: 2,
  },
  {
    id: 'UNIT-COMMAND-01',
    name: 'Mobile Incident Command Center 1',
    type: 'COMMAND_VEHICLE',
    status: 'STANDBY',
    personnelCount: 6,
    etaMinutes: 0,
  },
];

async function extractErrorDetail(res: Response): Promise<string> {
  let detail = `HTTP ${res.status} ${res.statusText}`.trim();
  try {
    const body = (await res.json()) as { detail?: unknown };
    if (typeof body?.detail === 'string' && body.detail.trim()) {
      detail = body.detail;
    } else if (body?.detail !== undefined) {
      detail = JSON.stringify(body.detail);
    }
  } catch {
    // keep status text
  }
  return detail;
}

export async function fetchIncidents(): Promise<EmergencyIncident[]> {
  let res: Response;
  try {
    res = await fetch('/api/incidents');
  } catch (err) {
    console.warn('FastAPI backend offline. Using frontend mock incident data.', err);
    return MOCK_INCIDENTS;
  }
  if (!res.ok) {
    throw new Error(`Failed to load incidents: ${await extractErrorDetail(res)}`);
  }
  return (await res.json()) as EmergencyIncident[];
}

export async function fetchUnits(): Promise<DispatchUnit[]> {
  let res: Response;
  try {
    res = await fetch('/api/units');
  } catch (err) {
    console.warn('FastAPI backend offline. Using frontend mock dispatch units.', err);
    return MOCK_DISPATCH_UNITS;
  }
  if (!res.ok) {
    throw new Error(`Failed to load dispatch units: ${await extractErrorDetail(res)}`);
  }
  return (await res.json()) as DispatchUnit[];
}

export async function triggerEvaluateIncident(id: string): Promise<EmergencyIncident> {
  let res: Response;
  try {
    res = await fetch(`/api/incidents/${id}/evaluate`, { method: 'POST' });
  } catch {
    throw new Error('Backend offline: unable to evaluate incident.');
  }
  if (!res.ok) {
    throw new Error(`Failed to evaluate incident: ${await extractErrorDetail(res)}`);
  }
  return (await res.json()) as EmergencyIncident;
}

export async function confirmUnitDispatch(
  incidentId: string,
  unitId: string,
  notes: string
): Promise<EmergencyIncident> {
  let res: Response;
  try {
    res = await fetch(`/api/incidents/${incidentId}/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unitId, notes }),
    });
  } catch {
    throw new Error('Backend offline: unable to dispatch unit.');
  }
  if (!res.ok) {
    const detail = await extractErrorDetail(res);
    throw new Error(res.status === 409 ? detail : `Failed to dispatch unit: ${detail}`);
  }
  return (await res.json()) as EmergencyIncident;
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
  let res: Response;
  try {
    res = await fetch(`/api/incidents/${incidentId}/resolve?outcome=${encodeURIComponent(outcome)}`, {
      method: 'POST',
    });
  } catch {
    throw new Error('Backend offline: unable to resolve incident.');
  }
  if (!res.ok) {
    throw new Error(`Failed to resolve incident: ${await extractErrorDetail(res)}`);
  }
  return (await res.json()) as AIReportItem;
}

export async function fetchReports(): Promise<AIReportItem[]> {
  let res: Response;
  try {
    res = await fetch('/api/reports');
  } catch (err) {
    console.warn('FastAPI backend offline. Using empty reports list.', err);
    return [];
  }
  if (!res.ok) {
    throw new Error(`Failed to load reports: ${await extractErrorDetail(res)}`);
  }
  return (await res.json()) as AIReportItem[];
}
