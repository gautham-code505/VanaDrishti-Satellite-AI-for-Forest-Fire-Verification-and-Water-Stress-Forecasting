import { AuditEntry, User, UserCreatePayload } from '../types/auth';
import { apiRequest } from './apiClient';

export function listUsers(): Promise<User[]> {
  return apiRequest<User[]>('/api/users');
}

export function createUser(payload: UserCreatePayload): Promise<User> {
  return apiRequest<User>('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateUser(
  userId: string,
  payload: { active?: boolean; displayName?: string }
): Promise<User> {
  return apiRequest<User>(`/api/users/${userId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchAuditLog(limit = 100): Promise<AuditEntry[]> {
  return apiRequest<AuditEntry[]>(`/api/audit?limit=${limit}`);
}
