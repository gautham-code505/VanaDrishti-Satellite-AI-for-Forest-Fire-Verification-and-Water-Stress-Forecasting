import { apiRequest, NetworkOfflineError } from './apiClient';
import {
  DataSource,
  EventAssignee,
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
    return await apiRequest<EventsPageResponse>(`/api/events${qs}`);
  } catch (err) {
    if (err instanceof NetworkOfflineError) {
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
