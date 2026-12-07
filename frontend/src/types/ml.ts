/**
 * VanaDrishti ML Data Contract types.
 * Mirrors ml/CONTRACT.md exactly — do not invent fields without updating CONTRACT.md first.
 */

export type ReserveName =
  | 'Mudumalai'
  | 'Sathyamangalam'
  | 'Anamalai'
  | 'Bandipur'
  | 'Nagarhole';

export type AlertLabel = 'verified' | 'uncertain' | 'likely_false';

export interface VerifiedAlert {
  id: string;
  lat: number;
  lng: number;
  date: string;
  reserve: ReserveName;
  source: string;
  p_fire: number;
  ci_low: number;
  ci_high: number;
  label: AlertLabel;
  top_reasons: string[];
}

export interface WaterCellProperties {
  cell_id: string;
  reserve: ReserveName;
  week: string;
  stress_0_1: number;
  days_to_dry: number | null;
  ci_days: [number, number] | null;
  n_sources: number;
}

export interface WaterGridPolygonGeometry {
  type: 'Polygon';
  coordinates: number[][][];
}

export interface WaterGridFeature {
  type: 'Feature';
  geometry: WaterGridPolygonGeometry;
  properties: WaterCellProperties;
}

export interface WaterGridGeoJSON {
  type: 'FeatureCollection';
  features: WaterGridFeature[];
}

export interface TankerPriorityItem {
  rank: number;
  cell_id: string;
  reserve: ReserveName;
  days_to_dry: number | null;
  stress_0_1: number;
}

export type MlFileSource = 'real' | 'mock' | 'missing';

export interface MlFileStatus {
  source: MlFileSource;
  file: string | null;
}

export interface MlStatusResponse {
  'alerts_verified.json': MlFileStatus;
  'water_grid.geojson': MlFileStatus;
  'tanker_list.json': MlFileStatus;
  water_week: string | null;
}
