import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Role, User } from '../types/auth';
import {
  getStoredToken,
  registerAuthHandlers,
  setStoredToken,
} from '../services/apiClient';
import {
  fetchCurrentUser,
  loginWithPassword,
  selectRoleAccount,
} from '../services/authService';

const USER_KEY = 'vanadrishti_user';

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

interface AuthContextValue {
  user: User | null;
  role: Role | null;
  accessToken: string | null;
  authBanner: string | null;
  forbiddenToast: string | null;
  signIn: (username: string) => Promise<User>;
  signInWithPassword: (username: string, password: string) => Promise<User>;
  signOut: (bannerMessage?: string) => void;
  clearBanner: () => void;
  clearForbiddenToast: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [accessToken, setAccessToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<User | null>(() => (getStoredToken() ? readStoredUser() : null));
  const [authBanner, setAuthBanner] = useState<string | null>(null);
  const [forbiddenToast, setForbiddenToast] = useState<string | null>(null);

  const signOut = useCallback((bannerMessage?: string) => {
    setStoredToken(null);
    writeStoredUser(null);
    setAccessToken(null);
    setUser(null);
    setAuthBanner(bannerMessage ?? null);
  }, []);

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
      })
      .catch(() => {
        // 401 is handled by apiClient; offline keeps cached user
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const signIn = useCallback(async (username: string): Promise<User> => {
    const res = await selectRoleAccount(username);
    setStoredToken(res.accessToken);
    writeStoredUser(res.user);
    setAccessToken(res.accessToken);
    setUser(res.user);
    setAuthBanner(null);
    setForbiddenToast(null);
    return res.user;
  }, []);

  const signInWithPassword = useCallback(async (username: string, password: string): Promise<User> => {
    const res = await loginWithPassword(username, password);
    setStoredToken(res.accessToken);
    writeStoredUser(res.user);
    setAccessToken(res.accessToken);
    setUser(res.user);
    setAuthBanner(null);
    setForbiddenToast(null);
    return res.user;
  }, []);

  const clearBanner = useCallback(() => setAuthBanner(null), []);
  const clearForbiddenToast = useCallback(() => setForbiddenToast(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role ?? null,
        accessToken,
        authBanner,
        forbiddenToast,
        signIn,
        signInWithPassword,
        signOut,
        clearBanner,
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
