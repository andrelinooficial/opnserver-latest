import { useCallback, useEffect, useState } from 'react';
import { Button, Text, makeStyles } from '@fluentui/react-components';
import { Warning20Filled } from '@fluentui/react-icons';
import {
  confirmNetworkIpv4,
  fetchPendingIpv4Rollback,
  rollbackNetworkIpv4,
} from '../services/networkService';

const useStyles = makeStyles({
  container: {
    position: 'fixed',
    top: '10px',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: 9999,
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '10px 16px',
    backgroundColor: '#fff4ce',
    border: '1px solid #d97706',
    borderRadius: '6px',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
    maxWidth: 'calc(100vw - 32px)',
    color: '#1f2937',
  },
  icon: {
    color: '#d97706',
    flexShrink: 0,
  },
  textWrap: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  actions: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexShrink: 0,
  },
});

interface PendingState {
  interfaceName: string;
  confirmToken: string;
  targetIp?: string;
  remainingSeconds: number;
}

export const NETWORK_ROLLBACK_EVENT = 'opnserver:network-rollback-updated';

export function NetworkRollbackBanner() {
  const styles = useStyles();
  const [pending, setPending] = useState<PendingState | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const checkPending = useCallback(async () => {
    try {
      const res = await fetchPendingIpv4Rollback();
      if (res.pending && res.confirmToken && (res.remainingSeconds ?? 0) > 0) {
        setPending({
          interfaceName: res.interface || 'rede',
          confirmToken: res.confirmToken,
          targetIp: res.targetIp || undefined,
          remainingSeconds: res.remainingSeconds ?? 120,
        });
      } else {
        setPending(null);
      }
    } catch {
      /* silencioso enquanto a rede pode estar reconectando */
    }
  }, []);

  useEffect(() => {
    void checkPending();
    const onUpdate = () => {
      void checkPending();
    };
    window.addEventListener(NETWORK_ROLLBACK_EVENT, onUpdate);
    return () => {
      window.removeEventListener(NETWORK_ROLLBACK_EVENT, onUpdate);
    };
  }, [checkPending]);

  useEffect(() => {
    if (!pending) {
      return;
    }
    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks += 1;
      if (ticks % 3 === 0) {
        void checkPending();
      }
      setPending((prev) => {
        if (!prev) return null;
        if (prev.remainingSeconds <= 1) {
          window.clearInterval(timer);
          return null;
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pending !== null, checkPending]);

  useEffect(() => {
    if (!feedback) {
      return;
    }
    const t = window.setTimeout(() => setFeedback(null), 6000);
    return () => window.clearTimeout(t);
  }, [feedback]);

  async function handleConfirm() {
    if (!pending) return;
    setBusy(true);
    try {
      const res = await confirmNetworkIpv4(pending.confirmToken);
      setPending(null);
      setFeedback(res.detail || 'Configurações de rede confirmadas e mantidas.');
      window.dispatchEvent(new Event(NETWORK_ROLLBACK_EVENT));
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar; verifique se o tempo expirou.'
      );
      void checkPending();
    } finally {
      setBusy(false);
    }
  }

  async function handleRollback() {
    if (!pending) return;
    setBusy(true);
    try {
      const res = await rollbackNetworkIpv4(pending.confirmToken);
      setPending(null);
      setFeedback(res.detail || 'Configuração de rede anterior restaurada.');
      window.dispatchEvent(new Event(NETWORK_ROLLBACK_EVENT));
    } catch (err) {
      setFeedback(
        err instanceof Error
          ? err.message
          : 'Não foi possível reverter manualmente; aguarde o rollback automático.'
      );
      void checkPending();
    } finally {
      setBusy(false);
    }
  }

  if (!pending && !feedback) {
    return null;
  }

  if (!pending && feedback) {
    return (
      <div className={styles.container} role="status" aria-live="polite">
        <Text size={200} weight="semibold">
          {feedback}
        </Text>
      </div>
    );
  }

  return (
    <div className={styles.container} role="alert" aria-live="assertive">
      <Warning20Filled className={styles.icon} />
      <div className={styles.textWrap}>
        <Text size={200} weight="semibold">
          Alteração de rede pendente em {pending?.interfaceName}
          {pending?.targetIp ? ` (${pending.targetIp})` : ''} — confirme em{' '}
          {pending?.remainingSeconds}s
        </Text>
        <Text size={100}>
          Se você não confirmar, o OPNServer restaurará automaticamente a configuração de rede
          anterior.
        </Text>
      </div>
      <div className={styles.actions}>
        <Button size="small" appearance="primary" disabled={busy} onClick={() => void handleConfirm()}>
          Manter configuração
        </Button>
        <Button size="small" appearance="secondary" disabled={busy} onClick={() => void handleRollback()}>
          Reverter agora
        </Button>
      </div>
    </div>
  );
}
