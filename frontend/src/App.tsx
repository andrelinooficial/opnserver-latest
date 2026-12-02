import { useEffect } from 'react';
import { AppRoutes } from './routes/AppRoutes';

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

  return <AppRoutes />;
}
