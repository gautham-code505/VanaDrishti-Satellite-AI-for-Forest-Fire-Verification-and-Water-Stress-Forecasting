export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

export class NetworkOfflineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkOfflineError';
  }
}

const TOKEN_KEY = 'vanadrishti_token';

type AuthHandlers = {
  onUnauthorized?: (message: string) => void;
  onForbidden?: (detail: string) => void;
};

let authHandlers: AuthHandlers = {};

export function registerAuthHandlers(handlers: AuthHandlers): void {
  authHandlers = handlers;
}

export function getStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

async function extractDetail(res: Response): Promise<string> {
  let detail = `HTTP ${res.status} ${res.statusText}`.trim();
  try {
    const body = (await res.json()) as { detail?: unknown };
    if (typeof body?.detail === 'string' && body.detail.trim()) {
      detail = body.detail;
    } else if (body?.detail !== undefined) {
      detail = JSON.stringify(body.detail);
    }
  } catch {
    // non-JSON response
  }
  return detail;
}

export interface ApiRequestOptions extends RequestInit {
  skipAuth?: boolean;
}

/**
 * Single fetch wrapper used by every service call.
 * - Attaches Authorization: Bearer <token>
 * - 401 -> invokes onUnauthorized (signs out to SignInPage)
 * - 403 -> invokes onForbidden (toast with backend detail)
 * - Network down -> throws NetworkOfflineError (only callers that support offline mocks may catch this)
 */
export async function apiRequest<T>(url: string, options: ApiRequestOptions = {}): Promise<T> {
  const { skipAuth = false, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);

  if (!skipAuth) {
    const token = getStoredToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let response: Response;
  try {
    response = await fetch(url, { ...rest, headers });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new NetworkOfflineError(msg);
  }

  if (!response.ok) {
    const detail = await extractDetail(response);
    if (response.status === 401 && !skipAuth) {
      authHandlers.onUnauthorized?.('Session expired, choose your role again');
    } else if (response.status === 403) {
      authHandlers.onForbidden?.(detail);
    }
    throw new ApiError(response.status, detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
