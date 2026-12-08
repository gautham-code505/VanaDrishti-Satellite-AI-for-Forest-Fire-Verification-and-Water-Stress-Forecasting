import { apiRequest, NetworkOfflineError } from './apiClient';
import { Beat, Patrol, PatrolAssignment, PatrolRecommendation } from '../types/patrol';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return apiRequest<T>(`/api/patrols${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

export const listBeats = async () => {
  try {
    return await request<Beat[]>('/beats');
  } catch (err) {
    if (err instanceof NetworkOfflineError) return [];
    throw err;
  }
};
export const createBeat = (data: Omit<Beat, 'id' | 'active'>) =>
  request<Beat>('/beats', { method: 'POST', body: JSON.stringify(data) });
export const listPatrols = () => request<Patrol[]>('');
export const createPatrol = (
  data: Pick<Patrol, 'name' | 'officerName' | 'scheduledFor' | 'beatId' | 'notes'>
) => request<Patrol>('', { method: 'POST', body: JSON.stringify(data) });
export const updatePatrol = (
  id: string,
  data: Partial<Pick<Patrol, 'name' | 'officerName' | 'scheduledFor' | 'beatId' | 'notes' | 'status'>>
) => request<Patrol>(`/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
export const assignBeat = (data: Pick<PatrolAssignment, 'patrolId' | 'beatId' | 'notes'>) =>
  request<PatrolAssignment>('/assignments', { method: 'POST', body: JSON.stringify(data) });
export const listPatrolHistory = () => request<Patrol[]>('/history');
export const getPatrolRecommendation = () => request<PatrolRecommendation>('/recommendation');
