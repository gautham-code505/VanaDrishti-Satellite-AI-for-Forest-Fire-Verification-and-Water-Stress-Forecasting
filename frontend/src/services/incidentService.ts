import { EmergencyIncident, DispatchUnit } from '../types/incident';

export const MOCK_INCIDENTS: EmergencyIncident[] = [
  {
    id: 'INC-2026-0891',
    codeName: 'SIERRA-FIRE-ALPHA',
    title: 'North Ridge Dry Canopy Wildfire',
    severity: 'CRITICAL',
    status: 'ACTIVE',
    timestamp: '2026-08-03T10:15:00Z',
    location: {
      lat: 37.7749,
      lng: -119.4194,
      sector: 'Sector 4B - High Elevation Pine',
      altitudeMeters: 1840,
    },
    weather: {
      tempCelsius: 38.5,
      humidityPercent: 12,
      windSpeedKmh: 42,
      windDirection: 'SSW',
      droughtIndex: 820,
    },
    aiRisk: {
      riskScorePercent: 94,
      confidenceScore: 0.96,
      primaryFactor: 'Low fuel moisture & gusting wind vector',
      spreadVector: 'North-East toward Wildlife Preserve',
      recommendedAction: 'Immediate deployment of Aerial Tanker 04 to establish firebreak along Ridge Pass 12.',
      aiExplanation: 'Satellite thermal anomaly detected rapid heat flux spikes (+450°C). High wind speed coupled with 12% humidity creates extreme crown fire risk.',
    },
    dispatchedUnitsCount: 4,
    affectedAreaHectares: 145,
  },
  {
    id: 'INC-2026-0892',
    codeName: 'PINE-FLARE-BRAVO',
    title: 'East Valley Dry Brush Ignition',
    severity: 'WARNING',
    status: 'DISPATCHED',
    timestamp: '2026-08-03T09:40:00Z',
    location: {
      lat: 37.8101,
      lng: -119.3802,
      sector: 'Sector 2A - Oak Scrub',
      altitudeMeters: 1120,
    },
    weather: {
      tempCelsius: 34.0,
      humidityPercent: 18,
      windSpeedKmh: 24,
      windDirection: 'WNW',
      droughtIndex: 710,
    },
    aiRisk: {
      riskScorePercent: 68,
      confidenceScore: 0.89,
      primaryFactor: 'Scrubland dry fuel ignition from thermal strike',
      spreadVector: 'Eastward along dry creek bed',
      recommendedAction: 'Dispatch Ground Squad Alpha-3 with high-pressure foam units.',
      aiExplanation: 'Moderate wind speed with low humidity. Fire spread is constrained by natural rock barriers on the west side.',
    },
    dispatchedUnitsCount: 2,
    affectedAreaHectares: 32,
  },
  {
    id: 'INC-2026-0893',
    codeName: 'SMOKE-SPOT-CHARLIE',
    title: 'West Watchtower Thermal Anomaly',
    severity: 'MODERATE',
    status: 'ACTIVE',
    timestamp: '2026-08-03T10:02:00Z',
    location: {
      lat: 37.7420,
      lng: -119.5100,
      sector: 'Sector 7C - Conifer Slope',
      altitudeMeters: 2100,
    },
    weather: {
      tempCelsius: 31.2,
      humidityPercent: 22,
      windSpeedKmh: 18,
      windDirection: 'SW',
      droughtIndex: 650,
    },
    aiRisk: {
      riskScorePercent: 42,
      confidenceScore: 0.91,
      primaryFactor: 'Unverified smoke column detected by Sentinel Drone #9',
      spreadVector: 'Stationary slope ascent',
      recommendedAction: 'Reroute Sentinel Drone #9 for multi-spectral FLIR imaging scan.',
      aiExplanation: 'AI pattern recognition identified 87% match for early smoldering stump fire. Low wind reduces immediate threat level.',
    },
    dispatchedUnitsCount: 1,
    affectedAreaHectares: 4,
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

export async function fetchIncidents(): Promise<EmergencyIncident[]> {
  try {
    const res = await fetch('/api/incidents');
    if (res.ok) return await res.json();
  } catch (err) {
    console.warn("FastAPI backend offline. Using frontend mock incident data.", err);
  }
  return MOCK_INCIDENTS;
}

export async function fetchUnits(): Promise<DispatchUnit[]> {
  try {
    const res = await fetch('/api/units');
    if (res.ok) return await res.json();
  } catch (err) {
    console.warn("FastAPI backend offline. Using frontend mock dispatch units.", err);
  }
  return MOCK_DISPATCH_UNITS;
}

export async function triggerEvaluateIncident(id: string): Promise<EmergencyIncident> {
  try {
    const res = await fetch(`/api/incidents/${id}/evaluate`, { method: 'POST' });
    if (res.ok) return await res.json();
  } catch (err) {
    console.error("FastAPI backend offline or error during evaluation:", err);
  }
  const match = MOCK_INCIDENTS.find(i => i.id === id);
  if (!match) throw new Error("Incident not found");
  return match;
}

export async function confirmUnitDispatch(incidentId: string, unitId: string, notes: string): Promise<EmergencyIncident> {
  try {
    const res = await fetch(`/api/incidents/${incidentId}/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unitId, notes })
    });
    if (res.ok) return await res.json();
  } catch (err) {
    console.error("FastAPI backend offline or error during dispatch:", err);
  }
  // Local fallback mutation
  const match = MOCK_INCIDENTS.find(i => i.id === incidentId);
  if (match) {
    match.status = 'DISPATCHED';
    match.dispatchedUnitsCount += 1;
    const u = MOCK_DISPATCH_UNITS.find(unit => unit.id === unitId);
    if (u) {
      u.status = 'DEPLOYED';
      u.assignedIncidentId = incidentId;
    }
  }
  return match || MOCK_INCIDENTS[0];
}

export async function resolveIncident(incidentId: string, outcome: string = 'CONTAINED'): Promise<any> {
  try {
    const res = await fetch(`/api/incidents/${incidentId}/resolve?outcome=${outcome}`, { method: 'POST' });
    if (res.ok) return await res.json();
  } catch (err) {
    console.error("FastAPI backend offline or error during resolution:", err);
  }
  return null;
}

export async function fetchReports(): Promise<any[]> {
  try {
    const res = await fetch('/api/reports');
    if (res.ok) return await res.json();
  } catch (err) {
    console.warn("FastAPI backend offline. Using mock report stats.", err);
  }
  return [];
}
