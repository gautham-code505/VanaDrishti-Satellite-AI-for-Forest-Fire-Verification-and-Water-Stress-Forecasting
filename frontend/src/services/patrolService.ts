import { Beat, Patrol, PatrolAssignment, PatrolRecommendation, PatrolStatus } from '../types/patrol';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/patrols${path}`, { headers: { 'Content-Type': 'application/json' }, ...init });
  if (!response.ok) throw new Error(`Patrol API error: ${response.status}`);
  return response.status === 204 ? (undefined as T) : response.json();
}

export const listBeats = () => request<Beat[]>('/beats');
export const createBeat = (data: Omit<Beat, 'id' | 'active'>) => request<Beat>('/beats', { method: 'POST', body: JSON.stringify(data) });
export const listPatrols = () => request<Patrol[]>('');
export const createPatrol = (data: Pick<Patrol, 'name' | 'officerName' | 'scheduledFor' | 'beatId' | 'notes'>) => request<Patrol>('', { method: 'POST', body: JSON.stringify(data) });
export const updatePatrol = (id: string, data: Partial<Pick<Patrol, 'name' | 'officerName' | 'scheduledFor' | 'beatId' | 'notes' | 'status'>>) => request<Patrol>(`/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const assignBeat = (data: Pick<PatrolAssignment, 'patrolId' | 'beatId' | 'notes'>) => request<PatrolAssignment>('/assignments', { method: 'POST', body: JSON.stringify(data) });
export const listPatrolHistory = () => request<Patrol[]>('/history');
export const getPatrolRecommendation = () => request<PatrolRecommendation>('/recommendation');
