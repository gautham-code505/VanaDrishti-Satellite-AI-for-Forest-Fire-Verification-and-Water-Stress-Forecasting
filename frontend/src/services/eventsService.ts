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
  InboxEvent,
  InboxEventDetail,
  IngestRun,
  ModelVersion,
  ModelsResponse,
  ModuleInfo,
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

export interface CachedEventsEntry {
  userId: string | null;
  data: EventsPageResponse;
  savedAt: string;
}

const EVENTS_CACHE_KEY = 'vd_last_events_cache';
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

export async function clearEventsCaches(): Promise<void> {
  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      await window.caches.delete('vd-events-list');
    }
  } catch {
    // ignore cache errors
  }
  try {
    await del(EVENTS_CACHE_KEY);
  } catch {
    // ignore idb errors
  }
}

export async function getLastCachedEvents(): Promise<CachedEventsEntry | null> {
  try {
    const entry = await idbGet<CachedEventsEntry>(EVENTS_CACHE_KEY);
    const currentUserId = getCurrentSessionUserId();
    if (!entry || !currentUserId || entry.userId !== currentUserId) {
      return null;
    }
    return entry;
  } catch {
    return null;
  }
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
    const userId = getCurrentSessionUserId();
    if (userId) {
      void idbSet(EVENTS_CACHE_KEY, {
        userId,
        data: res,
        savedAt: new Date().toISOString(),
      }).catch(() => undefined);
    }
    return res;
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const cached = await getLastCachedEvents();
      if (cached) {
        return cached.data;
      }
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
      };
    }
    throw err;
  }
}

export async function fetchEventDetail(eventId: string): Promise<InboxEventDetail> {
  try {
    return await apiRequest<InboxEventDetail>(`/api/events/${encodeURIComponent(eventId)}`);
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const mod = await import('@mocks/mock_event_detail.json');
      return (mod.default ?? mod) as InboxEventDetail;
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
    return await apiRequest<GeoUnit[]>(`/api/geo-units${qs}`);
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const mod = await import('@mocks/mock_geo_units.json');
      const all = (mod.default ?? mod) as GeoUnit[];
      return all.filter((u) => u.kind === kind);
    }
    throw err;
  }
}

export async function fetchDataSources(): Promise<DataSource[]> {
  try {
    return await apiRequest<DataSource[]>('/api/sources');
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const mod = await import('@mocks/mock_sources.json');
      return (mod.default ?? mod) as DataSource[];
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
    return await apiRequest<StressGridGeoJSON>(`/api/stress/grid${qs}`);
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      const mod = await import('@mocks/mock_stress_grid.geojson?raw');
      return JSON.parse(mod.default) as StressGridGeoJSON;
    }
    throw err;
  }
}

export async function fetchStressSummary(reserve?: string): Promise<StressSummaryRow[]> {
  const qs = buildQuery({ reserve: reserve || undefined });
  try {
    return await apiRequest<StressSummaryRow[]>(`/api/stress/summary${qs}`);
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
      return [];
    }
    throw err;
  }
}
