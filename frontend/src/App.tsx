import { useEffect } from 'react';
import { AppRoutes } from './routes/AppRoutes';
import { FullscreenRdpBar } from './components/FullscreenRdpBar';
import { I18nProvider } from './i18n/I18nContext';

export function App() {
  useEffect(() => {
    const preventNativeContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };
    window.addEventListener('contextmenu', preventNativeContextMenu);
    return () => {
      window.removeEventListener('contextmenu', preventNativeContextMenu);
    };
  }, []);

  return (
    <I18nProvider>
      <FullscreenRdpBar />
      <AppRoutes />
    </I18nProvider>
  );
}
