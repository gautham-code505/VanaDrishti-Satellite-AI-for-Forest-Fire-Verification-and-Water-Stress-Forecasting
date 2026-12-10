import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Role, TokenResponse, User } from '../types/auth';
import {
  getStoredToken,
  registerAuthHandlers,
  setStoredToken,
} from '../services/apiClient';
import {
  fetchCurrentUser,
  loginWithPassword,
} from '../services/authService';
import { clearEventsCaches } from '../services/eventsService';
import { clearDroppedNotices, flushOutbox } from '../services/offlineOutbox';

const USER_KEY = 'vanadrishti_user';
const LAST_USERNAME_KEY = 'vanadrishti_last_username';
const LAST_CACHE_USER_KEY = 'vd_last_cache_user';

function readStoredUser(): User | null {
  try {
    const raw = sessionStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function writeStoredUser(user: User | null): void {
  try {
    if (user) {
      sessionStorage.setItem(USER_KEY, JSON.stringify(user));
    } else {
      sessionStorage.removeItem(USER_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function readLastUsername(): string | null {
  try {
    return sessionStorage.getItem(LAST_USERNAME_KEY);
  } catch {
    return null;
  }
}

function writeLastUsername(username: string | null): void {
  try {
    if (username) {
      sessionStorage.setItem(LAST_USERNAME_KEY, username);
    } else {
      sessionStorage.removeItem(LAST_USERNAME_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

interface AuthContextValue {
  user: User | null;
  role: Role | null;
  accessToken: string | null;
  authBanner: string | null;
  forbiddenToast: string | null;
  preselectedUsername: string | null;
  shouldFocusPassword: boolean;
  signInWithPassword: (username: string, password: string) => Promise<User>;
  completeSession: (res: TokenResponse) => User;
  switchRole: () => void;
  signOut: (bannerMessage?: string) => void;
  clearBanner: () => void;
  clearFocusPassword: () => void;
  clearForbiddenToast: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [accessToken, setAccessToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<User | null>(() => (getStoredToken() ? readStoredUser() : null));
  const [authBanner, setAuthBanner] = useState<string | null>(null);
  const [forbiddenToast, setForbiddenToast] = useState<string | null>(null);
  const [preselectedUsername, setPreselectedUsername] = useState<string | null>(() =>
    readLastUsername()
  );
  const [shouldFocusPassword, setShouldFocusPassword] = useState<boolean>(false);

  const signOut = useCallback((bannerMessage?: string) => {
    void clearEventsCaches();
    void clearDroppedNotices();
    setStoredToken(null);
    writeStoredUser(null);
    setAccessToken(null);
    setUser(null);
    setShouldFocusPassword(false);
    setAuthBanner(bannerMessage ?? 'Signed out');
  }, []);

  const switchRole = useCallback(() => {
    void clearEventsCaches();
    void clearDroppedNotices();
    const currentUsername = user?.username ?? readLastUsername();
    if (currentUsername) {
      writeLastUsername(currentUsername);
      setPreselectedUsername(currentUsername);
    }
    setStoredToken(null);
    writeStoredUser(null);
    setAccessToken(null);
    setUser(null);
    setAuthBanner(null);
    setShouldFocusPassword(true);
  }, [user?.username]);

  useEffect(() => {
    registerAuthHandlers({
      onUnauthorized: (msg) => signOut(msg),
      onForbidden: (detail) => setForbiddenToast(detail),
    });
  }, [signOut]);

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;
    fetchCurrentUser()
      .then((fresh) => {
        if (cancelled) return;
        setUser(fresh);
        writeStoredUser(fresh);
        writeLastUsername(fresh.username);
        setPreselectedUsername(fresh.username);
      })
      .catch(() => {
        // 401 is handled by apiClient; offline keeps cached user
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const completeSession = useCallback((res: TokenResponse): User => {
    try {
      const prevCacheUser = localStorage.getItem(LAST_CACHE_USER_KEY);
      if (prevCacheUser && prevCacheUser !== res.user.id) {
        void clearEventsCaches();
      }
      localStorage.setItem(LAST_CACHE_USER_KEY, res.user.id);
    } catch {
      // ignore storage errors
    }
    setStoredToken(res.accessToken);
    writeStoredUser(res.user);
    writeLastUsername(res.user.username);
    setPreselectedUsername(res.user.username);
    setAccessToken(res.accessToken);
    setUser(res.user);
    setAuthBanner(null);
    setShouldFocusPassword(false);
    setForbiddenToast(null);
    void flushOutbox();
    return res.user;
  }, []);

  const signInWithPassword = useCallback(
    async (username: string, password: string): Promise<User> => {
      const res = await loginWithPassword(username, password);
      return completeSession(res);
    },
    [completeSession]
  );

  const clearBanner = useCallback(() => setAuthBanner(null), []);
  const clearFocusPassword = useCallback(() => setShouldFocusPassword(false), []);
  const clearForbiddenToast = useCallback(() => setForbiddenToast(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role ?? null,
        accessToken,
        authBanner,
        forbiddenToast,
        preselectedUsername,
        shouldFocusPassword,
        signInWithPassword,
        completeSession,
        switchRole,
        signOut,
        clearBanner,
        clearFocusPassword,
        clearForbiddenToast,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
