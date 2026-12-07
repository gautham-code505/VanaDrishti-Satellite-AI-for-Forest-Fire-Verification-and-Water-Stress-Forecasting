import {
  TankerPriorityItem,
  VerifiedAlert,
  WaterGridGeoJSON,
} from '../types/ml';

/**
 * Single data-loading module for ML outputs.
 * Reads ml/outputs/mock_*.{json,geojson} directly via the @mocks alias.
 * On Day 5, swap the body of each loader to fetch('/alerts/verified'),
 * fetch('/water/stress'), and fetch('/water/tankers').
 */

export async function loadVerifiedAlerts(): Promise<VerifiedAlert[]> {
  try {
    const mod = await import('@mocks/mock_alerts_verified.json');
    const data = (mod.default ?? mod) as unknown;
    if (!Array.isArray(data)) {
      throw new Error('Verified alerts payload is not an array.');
    }
    return data as VerifiedAlert[];
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to load verified alerts data (mock_alerts_verified.json): ${detail}`);
  }
}

export async function loadWaterGrid(): Promise<WaterGridGeoJSON> {
  try {
    const mod = await import('@mocks/mock_water_grid.geojson?raw');
    const raw = (mod.default ?? mod) as string;
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      throw new Error('Water grid GeoJSON file is empty.');
    }
    const parsed = JSON.parse(raw) as unknown;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (parsed as WaterGridGeoJSON).type !== 'FeatureCollection' ||
      !Array.isArray((parsed as WaterGridGeoJSON).features)
    ) {
      throw new Error('Water grid payload is not a valid GeoJSON FeatureCollection.');
    }
    return parsed as WaterGridGeoJSON;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to load water-stress grid (mock_water_grid.geojson): ${detail}`);
  }
}

export async function loadTankerList(): Promise<TankerPriorityItem[]> {
  try {
    const mod = await import('@mocks/mock_tanker_list.json');
    const data = (mod.default ?? mod) as unknown;
    if (!Array.isArray(data)) {
      throw new Error('Water tanker priority list payload is not an array.');
    }
    return data as TankerPriorityItem[];
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to load water tanker priority list (mock_tanker_list.json): ${detail}`);
  }
}
