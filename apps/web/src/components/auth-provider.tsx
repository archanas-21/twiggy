'use client';

import * as React from 'react';
import { apiFetch, getStoredToken, setStoredToken } from '@/lib/api';
import type { MeView } from '@/lib/types';

interface AuthContextValue {
  token: string | null;
  me: MeView | null;
  ready: boolean;
  loading: boolean;
  setSession: (token: string) => Promise<void>;
  refresh: () => Promise<void>;
  logout: () => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = React.useState<string | null>(null);
  const [me, setMe] = React.useState<MeView | null>(null);
  const [ready, setReady] = React.useState(false);
  const [loading, setLoading] = React.useState(false);

  const refresh = React.useCallback(async () => {
    const t = getStoredToken();
    if (!t) {
      setToken(null);
      setMe(null);
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<MeView>('/api/me', { token: t });
      setToken(t);
      setMe(data);
    } catch {
      setStoredToken(null);
      setToken(null);
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const t = getStoredToken();
      if (!t) {
        if (!cancelled) setReady(true);
        return;
      }
      setToken(t);
      try {
        const data = await apiFetch<MeView>('/api/me', { token: t });
        if (!cancelled) setMe(data);
      } catch {
        setStoredToken(null);
        if (!cancelled) {
          setToken(null);
          setMe(null);
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setSession = React.useCallback(async (newToken: string) => {
    setStoredToken(newToken);
    setToken(newToken);
    setLoading(true);
    try {
      const data = await apiFetch<MeView>('/api/me', { token: newToken });
      setMe(data);
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = React.useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setMe(null);
  }, []);

  const value = React.useMemo<AuthContextValue>(
    () => ({ token, me, ready, loading, setSession, refresh, logout }),
    [token, me, ready, loading, setSession, refresh, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
