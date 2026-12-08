import { TokenResponse, User } from '../types/auth';
import { apiRequest } from './apiClient';

export function fetchRoleAccounts(): Promise<User[]> {
  return apiRequest<User[]>('/api/auth/accounts', { skipAuth: true });
}

export function selectRoleAccount(username: string): Promise<TokenResponse> {
  return apiRequest<TokenResponse>('/api/auth/select', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
    skipAuth: true,
  });
}

export function loginWithPassword(username: string, password: string): Promise<TokenResponse> {
  return apiRequest<TokenResponse>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
    skipAuth: true,
  });
}

export function fetchCurrentUser(): Promise<User> {
  return apiRequest<User>('/api/auth/me');
}
