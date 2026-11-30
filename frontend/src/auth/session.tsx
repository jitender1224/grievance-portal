import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Role } from '@grievance/shared';
import { ApiError, renewCsrf, setOnUnauthenticated } from '../api/client';
import { auth, type UserDto } from '../api/endpoints';

interface Session {
  user: UserDto | null;
  loading: boolean;
  login: (mobile: string, password: string) => Promise<UserDto>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

/** Session state from GET /api/auth/me. The cookie is the session; nothing is stored in the browser (A2). */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      setUser((await auth.me()).user);
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) throw err;
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setOnUnauthenticated(() => setUser(null));
    auth
      .me()
      .then((r) => setUser(r.user), () => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const value = useMemo<Session>(
    () => ({
      user,
      loading,
      reload,
      async login(mobile, password) {
        const { user: u } = await auth.login(mobile, password);
        await renewCsrf();
        setUser(u);
        return u;
      },
      async logout() {
        try {
          await auth.logout();
        } finally {
          await renewCsrf().catch(() => undefined);
          setUser(null);
        }
      },
    }),
    [user, loading, reload],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}

export const HOME_FOR: Record<Role, string> = { CITIZEN: '/citizen', OFFICER: '/officer', ADMIN: '/admin' };
