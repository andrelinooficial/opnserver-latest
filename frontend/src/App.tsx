import { useEffect } from 'react';
import { AppRoutes } from './routes/AppRoutes';
import { FullscreenRdpBar } from './components/FullscreenRdpBar';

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
    <>
      <FullscreenRdpBar />
      <AppRoutes />
    </>
  );
}
