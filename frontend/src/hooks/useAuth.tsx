import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  changeAdministratorPasswordApi,
  fetchCurrentSessionApi,
  fetchProvisioningStatusApi,
  loginApi,
  logoutApi,
} from '../services/authService';

export interface AuthSession {
  username: string;
  groups: string[];
  authMode?: 'local' | 'samba_ad';
  mustChangePassword?: boolean;
  adProvisioned: boolean;
  initialPasswordChanged: boolean;
  domainName: string | null;
}

interface AuthContextValue {
  session: AuthSession | null;
  isAuthenticated: boolean;
  mustChangePassword: boolean;
  isEnteringDesktop: boolean;
  login: (username: string, password: string) => Promise<void>;
  completeInitialPasswordChange: (newPassword: string) => Promise<void>;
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
  // Mantém a senha atual em memória apenas durante o fluxo obrigatório de troca inicial na LoginPage
  const pendingCurrentPasswordRef = useRef<string>('');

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
        if (!cancelled) {
          setSession(null);
          saveStoredSession(null);
        }
      }
    }
    if (session) {
      void syncSession();
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const enterDesktop = useCallback(async () => {
    setIsEnteringDesktop(true);
    await new Promise<void>((resolve) => {
      window.setTimeout(() => {
        setIsEnteringDesktop(false);
        resolve();
      }, 2500);
    });
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      const resolvedSession = await loginApi(username, password);
      setSession(resolvedSession);
      saveStoredSession(resolvedSession);

      if (resolvedSession.mustChangePassword) {
        pendingCurrentPasswordRef.current = password;
        return;
      }

      pendingCurrentPasswordRef.current = '';
      await enterDesktop();
    },
    [enterDesktop]
  );

  const completeInitialPasswordChange = useCallback(
    async (newPassword: string) => {
      const currentPassword = pendingCurrentPasswordRef.current || 'opnserver';
      const res = await changeAdministratorPasswordApi({
        currentPassword,
        newPassword,
      });
      pendingCurrentPasswordRef.current = '';

      setSession((prev) => {
        if (!prev) {
          return prev;
        }
        const updated: AuthSession = {
          ...prev,
          mustChangePassword: Boolean(res.mustChangePassword ?? false),
          initialPasswordChanged: Boolean(res.initialPasswordChanged ?? true),
        };
        saveStoredSession(updated);
        return updated;
      });

      await enterDesktop();
    },
    [enterDesktop]
  );

  const logout = useCallback(() => {
    pendingCurrentPasswordRef.current = '';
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
        mustChangePassword: Boolean(session?.mustChangePassword),
        isEnteringDesktop,
        login,
        completeInitialPasswordChange,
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
