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
import { apiRequest } from '../services/apiClient';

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
  isCheckingSession: boolean;
  mustChangePassword: boolean;
  isEnteringDesktop: boolean;
  login: (username: string, password: string) => Promise<void>;
  completeInitialPasswordChange: (newPassword: string) => Promise<void>;
  logout: () => void;
  refreshProvisioningStatus: () => Promise<void>;
}

const LEGACY_SESSION_STORAGE_KEY = 'opnserver.auth.session.v1';

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [isEnteringDesktop, setIsEnteringDesktop] = useState(false);
  // Mantém a senha atual em memória apenas durante o fluxo obrigatório de troca inicial na LoginPage
  const pendingCurrentPasswordRef = useRef<string>('');

  useEffect(() => {
    try {
      window.sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }

    let cancelled = false;
    async function syncSession() {
      try {
        const remote = await fetchCurrentSessionApi();
        if (!cancelled) {
          setSession(remote);
        }
      } catch {
        if (!cancelled) {
          setSession(null);
        }
      } finally {
        if (!cancelled) {
          setIsCheckingSession(false);
        }
      }
    }
    void syncSession();
    return () => {
      cancelled = true;
    };
  }, []);

  const enterDesktop = useCallback(async (targetUsername?: string) => {
    setIsEnteringDesktop(true);
    try {
      window.sessionStorage.setItem('opnserver.open_dashboard_on_login', '1');
    } catch {
      // Ignore storage errors
    }
    const minDelay = new Promise<void>((resolve) => {
      window.setTimeout(resolve, 2500);
    });

    const prefetchWallpaper = (async () => {
      if (!targetUsername) return;
      try {
        const res = await apiRequest<{ wallpaper_url?: string }>(
          `/system/preferences?username=${encodeURIComponent(targetUsername)}`
        );
        const rawWp = res?.wallpaper_url;
        const nextWallpaper =
          !rawWp || rawWp === '/images/background.jpg'
            ? '/images/wallpapers/bg01.jpg'
            : rawWp;
        try {
          window.sessionStorage.setItem(
            `opnserver.desktop.wallpaper.${targetUsername.toLowerCase()}`,
            nextWallpaper
          );
        } catch {
          // Ignore storage errors
        }
        await new Promise<void>((resolve) => {
          const img = new Image();
          const fallbackTimer = window.setTimeout(resolve, 1500);
          img.onload = () => {
            window.clearTimeout(fallbackTimer);
            resolve();
          };
          img.onerror = () => {
            window.clearTimeout(fallbackTimer);
            resolve();
          };
          img.src = nextWallpaper;
        });
      } catch {
        // Ignore prefetch errors; useDesktopState will fetch on mount
      }
    })();

    await Promise.all([minDelay, prefetchWallpaper]);
    setIsEnteringDesktop(false);
  }, []);

  const login = useCallback(
    async (username: string, password: string) => {
      const resolvedSession = await loginApi(username, password);
      setSession(resolvedSession);

      if (resolvedSession.mustChangePassword) {
        pendingCurrentPasswordRef.current = password;
        return;
      }

      pendingCurrentPasswordRef.current = '';
      await enterDesktop(resolvedSession.username);
    },
    [enterDesktop]
  );

  const completeInitialPasswordChange = useCallback(
    async (newPassword: string) => {
      const currentPassword = pendingCurrentPasswordRef.current;
      if (!currentPassword) {
        setSession(null);
        throw new Error('Sessão expirada durante a troca de senha. Faça login novamente.');
      }
      const res = await changeAdministratorPasswordApi({
        currentPassword,
        newPassword,
      });
      pendingCurrentPasswordRef.current = '';

      setSession((prev) => {
        if (!prev) {
          return prev;
        }
        return {
          ...prev,
          mustChangePassword: Boolean(res.mustChangePassword ?? false),
          initialPasswordChanged: Boolean(res.initialPasswordChanged ?? true),
        };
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
        return {
          ...prev,
          adProvisioned: prov.adProvisioned,
          initialPasswordChanged: prov.initialPasswordChanged,
          domainName: prov.domainName,
        };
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
        isCheckingSession,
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
