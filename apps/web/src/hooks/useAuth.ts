import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthResponse, PublicUser } from '@krikbuzz/shared';
import { api } from '../lib/api';

const LEGACY_TOKEN_KEY = 'krikbuzz_auth_token';
const LEGACY_USER_KEY = 'krikbuzz_auth_user';
const SILENT_REFRESH_INTERVAL_MS = 12 * 60_000;
const INITIAL_REFRESH_DEDUPE_MS = 2_000;

let inFlightInitialRefresh: Promise<AuthResponse> | null = null;
let recentInitialRefresh: { auth: AuthResponse; at: number } | null = null;

function hasSessionCookieHint(): boolean {
  if (typeof document === 'undefined') return false;
  return document.cookie
    .split(';')
    .some((cookie) => cookie.trim().startsWith('krikbuzz_has_session=1'));
}

function clearRefreshDedupeCache(): void {
  recentInitialRefresh = null;
}

function singleFlightInitialRefresh(): Promise<AuthResponse> {
  if (recentInitialRefresh && Date.now() - recentInitialRefresh.at < INITIAL_REFRESH_DEDUPE_MS) {
    return Promise.resolve(recentInitialRefresh.auth);
  }
  if (!inFlightInitialRefresh) {
    inFlightInitialRefresh = api
      .refresh()
      .then((auth) => {
        recentInitialRefresh = { auth, at: Date.now() };
        return auth;
      })
      .finally(() => {
        inFlightInitialRefresh = null;
      });
  }
  return inFlightInitialRefresh;
}

export interface AuthState {
  token: string | null;
  user: PublicUser | null;
  initializing: boolean;
  login: (email: string, password: string) => Promise<AuthResponse>;
  signup: (email: string, password: string, name: string) => Promise<AuthResponse>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<boolean>;
  clearLocalSession: () => void;
}

export function useAuth(): AuthState {
  // Access tokens are intentionally stored in memory only (never localStorage) to prevent XSS exfiltration.
  // Session continuity across browser reloads relies on the server-issued HttpOnly krikbuzz_rt cookie.
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [initializing, setInitializing] = useState<boolean>(true);
  const tokenRef = useRef<string | null>(null);

  const setSession = useCallback((auth: AuthResponse) => {
    tokenRef.current = auth.token;
    setToken(auth.token);
    setUser(auth.user);
  }, []);

  const clearLocalSession = useCallback(() => {
    clearRefreshDedupeCache();
    tokenRef.current = null;
    setToken(null);
    setUser(null);
  }, []);

  const refreshSession = useCallback(async (): Promise<boolean> => {
    clearRefreshDedupeCache();
    try {
      const auth = await api.refresh();
      setSession(auth);
      return true;
    } catch {
      clearLocalSession();
      return false;
    }
  }, [clearLocalSession, setSession]);

  useEffect(() => {
    // Purge any legacy localStorage JWT artifacts from pre-hardening builds
    try {
      localStorage.removeItem(LEGACY_TOKEN_KEY);
      localStorage.removeItem(LEGACY_USER_KEY);
    } catch {
      // Ignore storage access errors
    }

    let cancelled = false;
    if (!hasSessionCookieHint()) {
      setInitializing(false);
      return () => {
        cancelled = true;
      };
    }

    void singleFlightInitialRefresh()
      .then((auth) => {
        if (!cancelled) {
          setSession(auth);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearLocalSession();
        }
      })
      .finally(() => {
        if (!cancelled) {
          setInitializing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [clearLocalSession, setSession]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(() => {
      void refreshSession();
    }, SILENT_REFRESH_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [token, refreshSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      clearRefreshDedupeCache();
      const auth = await api.login({ email, password });
      setSession(auth);
      return auth;
    },
    [setSession],
  );

  const signup = useCallback(
    async (email: string, password: string, name: string) => {
      clearRefreshDedupeCache();
      const auth = await api.signup({ email, password, name });
      setSession(auth);
      return auth;
    },
    [setSession],
  );

  const logout = useCallback(async () => {
    const activeToken = tokenRef.current;
    clearLocalSession();
    try {
      await api.logout(activeToken);
    } catch {
      // Local state already cleared; ignore network errors during logout
    }
  }, [clearLocalSession]);

  return {
    token,
    user,
    initializing,
    login,
    signup,
    logout,
    refreshSession,
    clearLocalSession,
  };
}
