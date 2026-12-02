import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from 'react';

export interface AuthSession {
  username: string;
  groups: string[];
  mustChangePassword: boolean;
}

interface AuthContextValue {
  session: AuthSession | null;
  isAuthenticated: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(loadStoredSession);

  const login = useCallback(async (username: string, password: string) => {
    const normalizedUser = username.trim().toLowerCase();
    // Credencial temporária de teste da interface (README.md §5.4) até integração com FastAPI + Samba AD
    if (normalizedUser !== 'administrator' || password !== 'opnserver') {
      throw new Error('Usuário ou senha incorretos.');
    }

    const nextSession: AuthSession = {
      username: 'Administrator',
      groups: ['Domain Admins'],
      mustChangePassword: false,
    };

    setSession(nextSession);
    try {
      window.sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify(nextSession)
      );
    } catch {
      // Ignore storage errors
    }
  }, []);

  const logout = useCallback(() => {
    setSession(null);
    try {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        isAuthenticated: Boolean(session),
        login,
        logout,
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
