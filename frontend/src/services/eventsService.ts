import { del, get as idbGet, set as idbSet } from 'idb-keyval';
import {
  apiRequest,
  ApiError,
  getStoredToken,
  NetworkOfflineError,
} from './apiClient';
import {
  AttachmentCreatePayload,
  DataSource,
  EventAssignee,
  EventAttachment,
  EventFamily,
  EventPriority,
  EventState,
  EventVerdict,
  EventVerdictValue,
  EventsPageResponse,
  GeoUnit,
  HandCheckItem,
  HandCheckLabel,
  HandCheckProgress,
  InboxEvent,
  InboxEventDetail,
  IngestRun,
  ModelVersion,
  ModelsResponse,
  ModuleInfo,
  MonthlyReport,
  StressGridGeoJSON,
  StressSummaryRow,
} from '../types/events';

export interface EventsQueryParams {
  family?: EventFamily | '';
  state?: EventState | 'open' | '';
  priority?: EventPriority | '';
  reserve?: string;
  since?: string;
  limit?: number;
  offset?: number;
}

export interface EventPatchPayload {
  assigneeId?: string | null;
  priority?: EventPriority;
  priorityReason?: string;
  state?: 'VERIFYING';
}

export interface CreateVerdictPayload {
  verdict: EventVerdictValue;
  note: string;
  clientId: string;
  offlineCreatedAt: string | null;
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      sp.set(k, String(v));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export interface CachedEventsEntry<T = EventsPageResponse> {
  userId: string | null;
  data: T;
  savedAt: string;
}

const EVENTS_CACHE_KEY = 'vd_last_events_cache';
const GEO_UNITS_CACHE_KEY = 'vd_last_geo_units_cache';
const SOURCES_CACHE_KEY = 'vd_last_sources_cache';
const STRESS_GRID_CACHE_KEY = 'vd_last_stress_grid_cache';
const STRESS_SUMMARY_CACHE_KEY = 'vd_last_stress_summary_cache';
const SESSION_USER_KEY = 'vanadrishti_user';

export function getCurrentSessionUserId(): string | null {
  try {
    const raw = sessionStorage.getItem(SESSION_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { id?: string };
    return typeof parsed?.id === 'string' ? parsed.id : null;
  } catch {
    return null;
  }
}

async function writeUserCache<T>(key: string, data: T): Promise<void> {
  const userId = getCurrentSessionUserId();
  if (!userId) return;
  try {
    await idbSet(key, {
      userId,
      data,
      savedAt: new Date().toISOString(),
    } satisfies CachedEventsEntry<T>);
  } catch {
    // ignore idb errors
  }
}

async function readUserCache<T>(key: string): Promise<CachedEventsEntry<T> | null> {
  try {
    const entry = await idbGet<CachedEventsEntry<T>>(key);
    const currentUserId = getCurrentSessionUserId();
    if (!entry || !currentUserId || entry.userId !== currentUserId) {
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}

export async function clearEventsCaches(): Promise<void> {
  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      await window.caches.delete('vd-events-list');
    }
  } catch {
    // ignore cache errors
  }
  try {
    await Promise.all([
      del(EVENTS_CACHE_KEY),
      del(GEO_UNITS_CACHE_KEY),
      del(SOURCES_CACHE_KEY),
      del(STRESS_GRID_CACHE_KEY),
      del(STRESS_SUMMARY_CACHE_KEY),
    ]);
  } catch {
    // ignore idb errors
  }
}

export function getLastCachedEvents(): Promise<CachedEventsEntry<EventsPageResponse> | null> {
  return readUserCache<EventsPageResponse>(EVENTS_CACHE_KEY);
}

export function getLastCachedGeoUnits(): Promise<CachedEventsEntry<GeoUnit[]> | null> {
  return readUserCache<GeoUnit[]>(GEO_UNITS_CACHE_KEY);
}

export function getLastCachedSources(): Promise<CachedEventsEntry<DataSource[]> | null> {
  return readUserCache<DataSource[]>(SOURCES_CACHE_KEY);
}

export function getLastCachedStressGrid(): Promise<CachedEventsEntry<StressGridGeoJSON> | null> {
  return readUserCache<StressGridGeoJSON>(STRESS_GRID_CACHE_KEY);
}

export function getLastCachedStressSummary(): Promise<CachedEventsEntry<StressSummaryRow[]> | null> {
  return readUserCache<StressSummaryRow[]>(STRESS_SUMMARY_CACHE_KEY);
}

export async function fetchEvents(params: EventsQueryParams = {}): Promise<EventsPageResponse> {
  const qs = buildQuery({
    family: params.family || undefined,
    state: params.state || undefined,
    priority: params.priority || undefined,
    reserve: params.reserve || undefined,
    since: params.since || undefined,
    limit: params.limit ?? 25,
    offset: params.offset ?? 0,
  });
  try {
    const res = await apiRequest<EventsPageResponse>(`/api/events${qs}`);
    void writeUserCache(EVENTS_CACHE_KEY, res);
    return res;
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const cached = await getLastCachedEvents();
      if (cached) {
        return cached.data;
      }
      if (import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === '1') {
        const mod = await import('@mocks/mock_events.json');
        const raw = (mod.default ?? mod) as EventsPageResponse;
        let items = raw.items ?? [];
        if (params.family) items = items.filter((e) => e.family === params.family);
        if (params.state === 'open') {
          items = items.filter(
            (e) => e.state === 'NEW' || e.state === 'ASSIGNED' || e.state === 'VERIFYING'
          );
        } else if (params.state) {
          items = items.filter((e) => e.state === params.state);
        } else {
          items = items.filter((e) => e.state !== 'MERGED');
        }
        if (params.priority) items = items.filter((e) => e.priority === params.priority);
        if (params.reserve) items = items.filter((e) => e.reserve === params.reserve);
        if (params.since) items = items.filter((e) => e.observedAt >= params.since!);
        const offset = params.offset ?? 0;
        const limit = params.limit ?? 25;
        return {
          items: items.slice(offset, offset + limit),
          total: items.length,
          isSampleData: true,
        };
      }
      throw new NetworkOfflineError('Offline — no saved data yet');
    }
    throw err;
  }
}

export async function fetchEventDetail(eventId: string): Promise<InboxEventDetail> {
  try {
    return await apiRequest<InboxEventDetail>(`/api/events/${encodeURIComponent(eventId)}`);
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const cached = await getLastCachedEvents();
      const cachedItem = cached?.data.items.find((e) => e.id === eventId);
      if (cachedItem) {
        return {
          ...cachedItem,
          verdicts: [],
          history: [],
          attachments: [],
          isOfflineCopy: true,
        };
      }
      if (import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === '1') {
        const mod = await import('@mocks/mock_event_detail.json');
        const detail = (mod.default ?? mod) as InboxEventDetail;
        return { ...detail, isSampleData: true };
      }
      throw new NetworkOfflineError('Offline — open this event once online to keep a copy');
    }
    throw err;
  }
}

export function patchEvent(
  eventId: string,
  payload: EventPatchPayload
): Promise<InboxEvent> {
  return apiRequest<InboxEvent>(`/api/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function postEventVerdict(
  eventId: string,
  payload: CreateVerdictPayload
): Promise<EventVerdict> {
  return apiRequest<EventVerdict>(`/api/events/${encodeURIComponent(eventId)}/verdicts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function postEventAttachment(
  eventId: string,
  payload: AttachmentCreatePayload
): Promise<EventAttachment> {
  return apiRequest<EventAttachment>(
    `/api/events/${encodeURIComponent(eventId)}/attachments`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function fetchAttachmentBlobUrl(attachmentId: string): Promise<string> {
  const token = getStoredToken();
  const res = await fetch(`/api/attachments/${encodeURIComponent(attachmentId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) {
    throw new ApiError(res.status, `Unable to load attachment (${res.status})`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function fetchEventAssignees(eventId: string): Promise<EventAssignee[]> {
  try {
    return await apiRequest<EventAssignee[]>(
      `/api/events/${encodeURIComponent(eventId)}/assignees`
    );
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      return [];
    }
    throw err;
  }
}

export async function fetchGeoUnits(
  kind: 'RESERVE' | 'RANGE' | 'BEAT' = 'RESERVE',
  geometry = true
): Promise<GeoUnit[]> {
  const qs = buildQuery({ kind, geometry });
  try {
    const units = await apiRequest<GeoUnit[]>(`/api/geo-units${qs}`);
    void writeUserCache(GEO_UNITS_CACHE_KEY, units);
    return units;
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const cached = await getLastCachedGeoUnits();
      if (cached) {
        return cached.data.filter((u) => u.kind === kind);
      }
      if (import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === '1') {
        const mod = await import('@mocks/mock_geo_units.json');
        const all = (mod.default ?? mod) as GeoUnit[];
        return all.filter((u) => u.kind === kind);
      }
      throw new NetworkOfflineError('Offline — no saved data');
    }
    throw err;
  }
}

export async function fetchDataSources(): Promise<DataSource[]> {
  try {
    const sources = await apiRequest<DataSource[]>('/api/sources');
    void writeUserCache(SOURCES_CACHE_KEY, sources);
    return sources;
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const cached = await getLastCachedSources();
      if (cached) {
        return cached.data;
      }
      if (import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === '1') {
        const mod = await import('@mocks/mock_sources.json');
        return (mod.default ?? mod) as DataSource[];
      }
      throw new NetworkOfflineError('Offline — no saved data');
    }
    throw err;
  }
}

export async function fetchIngestRuns(limit = 20): Promise<IngestRun[]> {
  const qs = buildQuery({ limit });
  try {
    return await apiRequest<IngestRun[]>(`/api/ingest-runs${qs}`);
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      return [];
    }
    throw err;
  }
}

export async function fetchModels(family = 'FIRE'): Promise<ModelsResponse> {
  const qs = buildQuery({ family });
  try {
    return await apiRequest<ModelsResponse>(`/api/models${qs}`);
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      return { items: [], comparison: null };
    }
    throw err;
  }
}

export function promoteModel(version: string, reason: string): Promise<ModelVersion> {
  return apiRequest<ModelVersion>(
    `/api/models/${encodeURIComponent(version)}/promote`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    }
  );
}

export async function fetchModules(): Promise<ModuleInfo[]> {
  try {
    return await apiRequest<ModuleInfo[]>('/api/modules');
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      return [];
    }
    throw err;
  }
}

export async function fetchStressGrid(reserve?: string): Promise<StressGridGeoJSON> {
  const qs = buildQuery({ reserve: reserve || undefined });
  try {
    const grid = await apiRequest<StressGridGeoJSON>(`/api/stress/grid${qs}`);
    void writeUserCache(STRESS_GRID_CACHE_KEY, grid);
    return grid;
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const cached = await getLastCachedStressGrid();
      if (cached) {
        return cached.data;
      }
      if (import.meta.env.DEV && import.meta.env.VITE_USE_MOCKS === '1') {
        const mod = await import('@mocks/mock_stress_grid.geojson?raw');
        return JSON.parse(mod.default) as StressGridGeoJSON;
      }
      throw new NetworkOfflineError('Offline — no saved data');
    }
    throw err;
  }
}

export async function fetchStressSummary(reserve?: string): Promise<StressSummaryRow[]> {
  const qs = buildQuery({ reserve: reserve || undefined });
  try {
    const summary = await apiRequest<StressSummaryRow[]>(`/api/stress/summary${qs}`);
    void writeUserCache(STRESS_SUMMARY_CACHE_KEY, summary);
    return summary;
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const cached = await getLastCachedStressSummary();
      if (cached) {
        return cached.data;
      }
      throw new NetworkOfflineError('Offline — no saved data');
    }
    throw err;
  }
}

export async function fetchHandCheckNext(family = 'CLEARING'): Promise<HandCheckItem | null> {
  const qs = buildQuery({ family });
  const item = await apiRequest<HandCheckItem | undefined>(`/api/handcheck/next${qs}`);
  return item ?? null;
}

export function fetchHandCheckProgress(family = 'CLEARING'): Promise<HandCheckProgress> {
  const qs = buildQuery({ family });
  return apiRequest<HandCheckProgress>(`/api/handcheck/progress${qs}`);
}

export async function fetchHandCheckChipBlobUrl(
  itemId: string,
  side: 'before' | 'after'
): Promise<string> {
  const token = getStoredToken();
  const res = await fetch(
    `/api/handcheck/items/${encodeURIComponent(itemId)}/chips/${side}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    }
  );
  if (!res.ok) {
    throw new ApiError(res.status, `Unable to load ${side} chip (${res.status})`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export function postHandCheckLabel(
  itemId: string,
  label: HandCheckLabel,
  note: string
): Promise<{ itemId: string; label: HandCheckLabel }> {
  return apiRequest<{ itemId: string; label: HandCheckLabel }>(
    `/api/handcheck/items/${encodeURIComponent(itemId)}/labels`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, note }),
    }
  );
}

export function fetchMonthlyReport(reserve: string, month: string): Promise<MonthlyReport> {
  const qs = buildQuery({ reserve, month, format: 'json' });
  return apiRequest<MonthlyReport>(`/api/reports/monthly${qs}`);
}

export async function downloadMonthlyReportCsv(
  reserve: string,
  month: string
): Promise<string> {
  const qs = buildQuery({ reserve, month, format: 'csv' });
  const token = getStoredToken();
  let res: Response;
  try {
    res = await fetch(`/api/reports/monthly${qs}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  } catch (err) {
    throw new NetworkOfflineError(err instanceof Error ? err.message : 'Offline');
  }
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      // ignore
    }
    throw new ApiError(res.status, detail);
  }
  const cd = res.headers.get('Content-Disposition') || '';
  const match = /filename="?([^";]+)"?/i.exec(cd);
  const filename = match?.[1] || `vanadrishti_${reserve}_${month}.csv`;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
