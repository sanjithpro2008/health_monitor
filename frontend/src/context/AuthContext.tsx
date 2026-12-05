import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as api from '@/services/api';
import { clearSession, loadSession, saveSession, setUnauthorizedHandler } from '@/services/session';
import { socket } from '@/services/socketClient';
import type { AuthUser, Role } from '@/types';

interface AuthState {
  user: AuthUser | null;
  /** True while the stored token is being checked against the backend on first load. */
  checking: boolean;
  signIn: (username: string, password: string) => Promise<AuthUser>;
  signOut: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

/** Landing page of each console. */
export const ROLE_HOME: Record<Role, string> = {
  clinic: '/clinic',
  ambulance: '/ambulance',
  hospital: '/hospital',
  admin: '/admin',
  doctor: '/doctor',
};

export const ROLE_LABEL: Record<Role, string> = {
  clinic: 'Rural Clinic Staff',
  ambulance: 'Ambulance Staff',
  hospital: 'Hospital Staff',
  admin: 'System Administrator',
  doctor: 'Doctor',
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => loadSession()?.user ?? null);
  const [checking, setChecking] = useState<boolean>(() => loadSession() !== null);

  const signOut = useCallback(() => {
    socket.disconnect();
    clearSession();
    setUser(null);
  }, []);

  // Expired token / deactivated account -> back to the login page.
  useEffect(() => {
    setUnauthorizedHandler(signOut);
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  // Re-validate a stored session once (role or active flag may have changed on the server).
  useEffect(() => {
    const session = loadSession();
    if (!session) return;
    let cancelled = false;
    api
      .fetchMe()
      .then(({ user: fresh }) => {
        if (cancelled) return;
        saveSession({ token: session.token, user: fresh });
        setUser(fresh);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // Network errors keep the session (the backend may just be starting); auth errors sign out.
        const msg = err instanceof Error ? err.message : '';
        if (!/reach the backend/i.test(msg)) signOut();
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [signOut]);

  // One realtime connection per signed-in user.
  useEffect(() => {
    if (user) socket.connect();
    else socket.disconnect();
  }, [user]);

  const signIn = useCallback(async (username: string, password: string) => {
    const { token, user: signedIn } = await api.login(username, password);
    saveSession({ token, user: signedIn });
    setUser(signedIn);
    return signedIn;
  }, []);

  const value = useMemo(() => ({ user, checking, signIn, signOut }), [user, checking, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
