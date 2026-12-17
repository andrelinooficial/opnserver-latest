import { Spinner } from '@fluentui/react-components';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { DashboardPage } from '../pages/DashboardPage';
import { LoginPage } from '../pages/LoginPage';
import { NetworkRollbackBanner } from '../components/NetworkRollbackBanner';

export function AppRoutes() {
  const {
    isAuthenticated,
    isCheckingSession,
    mustChangePassword,
    isEnteringDesktop,
  } = useAuth();

  if (isCheckingSession) {
    return (
      <div
        style={{
          width: '100vw',
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#0a1638',
        }}
      >
        <Spinner size="large" appearance="inverted" aria-label="Verificando sessão" />
      </div>
    );
  }

  if (!isAuthenticated || mustChangePassword || isEnteringDesktop) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <>
      <NetworkRollbackBanner />
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
