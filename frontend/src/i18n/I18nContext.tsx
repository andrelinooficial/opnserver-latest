import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  fetchAppearanceSettings,
  updateLanguageSetting,
  type UiLanguage,
} from '../services/systemService';

const LANGUAGE_STORAGE_KEY = 'opnserver.ui.language.v1';

interface I18nContextValue {
  language: UiLanguage;
  isPt: boolean;
  setLanguage: (next: UiLanguage) => void;
  saveSystemLanguage: (username: string, next: UiLanguage) => Promise<void>;
  t: (en: string, pt: string) => string;
}

function readCachedLanguage(): UiLanguage {
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved === 'pt-BR' || saved === 'en-US') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'en-US';
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<UiLanguage>(readCachedLanguage);

  const setLanguage = useCallback((next: UiLanguage) => {
    setLanguageState(next);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
      document.documentElement.lang = next === 'pt-BR' ? 'pt-BR' : 'en-US';
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language === 'pt-BR' ? 'pt-BR' : 'en-US';
  }, [language]);

  useEffect(() => {
    let cancelled = false;
    fetchAppearanceSettings('opnserver')
      .then((res) => {
        if (cancelled) return;
        if (res.language === 'pt-BR' || res.language === 'en-US') {
          setLanguage(res.language);
        }
      })
      .catch(() => {
        // Mantém idioma padrão en-US
      });
    return () => {
      cancelled = true;
    };
  }, [setLanguage]);

  const saveSystemLanguage = useCallback(
    async (username: string, next: UiLanguage) => {
      setLanguage(next);
      await updateLanguageSetting(username, next);
    },
    [setLanguage]
  );

  const t = useCallback(
    (en: string, pt: string) => (language === 'pt-BR' ? pt : en),
    [language]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      isPt: language === 'pt-BR',
      setLanguage,
      saveSystemLanguage,
      t,
    }),
    [language, setLanguage, saveSystemLanguage, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      language: 'en-US',
      isPt: false,
      setLanguage: () => undefined,
      saveSystemLanguage: async () => undefined,
      t: (en: string) => en,
    };
  }
  return ctx;
}
