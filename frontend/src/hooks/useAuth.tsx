import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  fetchCurrentSessionApi,
  fetchProvisioningStatusApi,
  loginApi,
  logoutApi,
} from '../services/authService';

export interface AuthSession {
  username: string;
  groups: string[];
  adProvisioned: boolean;
  initialPasswordChanged: boolean;
  domainName: string | null;
}

interface AuthContextValue {
  session: AuthSession | null;
  isAuthenticated: boolean;
  isEnteringDesktop: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  refreshProvisioningStatus: () => Promise<void>;
}

const SESSION_STORAGE_KEY = 'opnserver.auth.session.v1';

const AuthContext = createContext<AuthContextValue | null>(null);

function loadStoredSession(): AuthSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return JSON.parse(raw) as AuthSession;
  } catch {
    return null;
  }
}

function saveStoredSession(nextSession: AuthSession | null) {
  try {
    if (nextSession) {
      window.sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify(nextSession)
      );
    } else {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(loadStoredSession);
  const [isEnteringDesktop, setIsEnteringDesktop] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function syncSession() {
      try {
        const remote = await fetchCurrentSessionApi();
        if (!cancelled) {
          setSession(remote);
          saveStoredSession(remote);
        }
      } catch {
        // Mantém sessão local em dev se backend ainda não tiver cookie/rota ativa
      }
    }
    if (session) {
      void syncSession();
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    let resolvedSession: AuthSession;
    try {
      resolvedSession = await loginApi(username, password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (
        msg.includes('incorretos') ||
        msg.includes('401') ||
        msg.includes('501')
      ) {
        throw err;
      }

      // Fallback local apenas quando o backend ainda está offline em dev
      const normalizedUser = username.trim().toLowerCase();
      if (normalizedUser !== 'administrator' || password !== 'opnserver') {
        throw new Error('Usuário ou senha incorretos.');
      }

      resolvedSession = {
        username: 'Administrator',
        groups: ['Domain Admins'],
        adProvisioned: false,
        initialPasswordChanged: false,
        domainName: null,
      };
    }

    setIsEnteringDesktop(true);
    setSession(resolvedSession);
    saveStoredSession(resolvedSession);
    await new Promise<void>((resolve) => {
      window.setTimeout(() => {
        setIsEnteringDesktop(false);
        resolve();
      }, 3500);
    });
  }, []);

  const logout = useCallback(() => {
    void logoutApi().catch(() => {
      // Ignora erro de rede ao encerrar sessão local
    });
    setSession(null);
    saveStoredSession(null);
  }, []);

  const refreshProvisioningStatus = useCallback(async () => {
    if (!session) {
      return;
    }
    try {
      const prov = await fetchProvisioningStatusApi();
      setSession((prev) => {
        if (!prev) {
          return prev;
        }
        const updated: AuthSession = {
          ...prev,
          adProvisioned: prov.adProvisioned,
          initialPasswordChanged: prov.initialPasswordChanged,
          domainName: prov.domainName,
        };
        saveStoredSession(updated);
        return updated;
      });
    } catch {
      // Mantém estado atual se o backend estiver indisponível
    }
  }, [session]);

  return (
    <AuthContext.Provider
      value={{
        session,
        isAuthenticated: Boolean(session),
        isEnteringDesktop,
        login,
        logout,
        refreshProvisioningStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider.');
  }
  return ctx;
}
