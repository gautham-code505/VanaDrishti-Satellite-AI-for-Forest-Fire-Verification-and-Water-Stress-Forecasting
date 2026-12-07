import {
  AlertLabel,
  MlFileStatus,
  MlStatusResponse,
  ReserveName,
  TankerPriorityItem,
  VerifiedAlert,
  WaterGridGeoJSON,
} from '../types/ml';

export type { MlFileStatus, MlStatusResponse };

export interface VerifiedAlertsQuery {
  reserve?: ReserveName;
  from?: string;
  to?: string;
  label?: AlertLabel;
}

export interface WaterGridQuery {
  reserve?: ReserveName;
  week?: string;
}

export interface TankerListQuery {
  reserve?: ReserveName;
  week?: string;
}

function buildQuery(params?: Record<string, string | undefined>): string {
  if (!params) return '';
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      sp.set(key, value);
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function fetchApiJson<T>(url: string, errorPrefix: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`${errorPrefix}: ${detail}`);
  }

  if (!response.ok) {
    let detail = `HTTP ${response.status} ${response.statusText}`.trim();
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body?.detail === 'string' && body.detail.trim().length > 0) {
        detail = body.detail;
      } else if (body?.detail !== undefined) {
        detail = JSON.stringify(body.detail);
      }
    } catch {
      // Response body was not JSON; retain HTTP status detail.
    }
    throw new Error(`${errorPrefix}: ${detail}`);
  }

  try {
    return (await response.json()) as T;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`${errorPrefix}: ${detail}`);
  }
}

export async function loadVerifiedAlerts(
  params?: VerifiedAlertsQuery
): Promise<VerifiedAlert[]> {
  const query = buildQuery(
    params
      ? {
          reserve: params.reserve,
          from: params.from,
          to: params.to,
          label: params.label,
        }
      : undefined
  );
  const data = await fetchApiJson<unknown>(
    `/api/alerts/verified${query}`,
    'Failed to load verified alerts data'
  );
  if (!Array.isArray(data)) {
    throw new Error('Failed to load verified alerts data: Verified alerts payload is not an array.');
  }
  return data as VerifiedAlert[];
}

export async function loadWaterGrid(
  params?: WaterGridQuery
): Promise<WaterGridGeoJSON> {
  const query = buildQuery(
    params
      ? {
          reserve: params.reserve,
          week: params.week,
        }
      : undefined
  );
  const parsed = await fetchApiJson<unknown>(
    `/api/water/stress${query}`,
    'Failed to load water-stress grid'
  );
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as WaterGridGeoJSON).type !== 'FeatureCollection' ||
    !Array.isArray((parsed as WaterGridGeoJSON).features)
  ) {
    throw new Error(
      'Failed to load water-stress grid: Water grid payload is not a valid GeoJSON FeatureCollection.'
    );
  }
  return parsed as WaterGridGeoJSON;
}

export async function loadTankerList(
  params?: TankerListQuery
): Promise<TankerPriorityItem[]> {
  const query = buildQuery(
    params
      ? {
          reserve: params.reserve,
          week: params.week,
        }
      : undefined
  );
  const data = await fetchApiJson<unknown>(
    `/api/water/tankers${query}`,
    'Failed to load water tanker priority list'
  );
  if (!Array.isArray(data)) {
    throw new Error(
      'Failed to load water tanker priority list: Water tanker priority list payload is not an array.'
    );
  }
  return data as TankerPriorityItem[];
}

export async function loadMlStatus(): Promise<MlStatusResponse> {
  return fetchApiJson<MlStatusResponse>(
    '/api/ml/status',
    'Failed to load ML data status'
  );
}
