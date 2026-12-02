import { useState, type FormEvent } from 'react';
import { Text, makeStyles } from '@fluentui/react-components';
import {
  ArrowRight20Regular,
  Desktop20Regular,
  Eye20Regular,
  EyeOff20Regular,
  Person20Filled,
  Person48Filled,
  Power20Regular,
} from '@fluentui/react-icons';
import { useAuth } from '../hooks/useAuth';

const useStyles = makeStyles({
  page: {
    position: 'relative',
    width: '100vw',
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundImage: 'url(/images/background-lock.jpg)',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
    overflow: 'hidden',
    color: '#ffffff',
  },
  waveOverlay: {
    position: 'absolute',
    inset: 0,
    backgroundColor: 'rgba(4, 15, 45, 0.22)',
    pointerEvents: 'none',
  },
  centerCard: {
    position: 'relative',
    zIndex: 2,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '16px',
    width: 'min(320px, calc(100vw - 32px))',
  },
  avatarCircle: {
    width: '124px',
    height: '124px',
    borderRadius: '50%',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    backdropFilter: 'blur(12px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#e9eff8',
    boxShadow: '0 8px 32px rgba(0, 0, 0, 0.25)',
  },
  userTitle: {
    fontSize: '24px',
    fontWeight: 600,
    color: '#ffffff',
    letterSpacing: '0.2px',
  },
  form: {
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  inputBox: {
    display: 'flex',
    alignItems: 'center',
    height: '38px',
    backgroundColor: 'rgba(10, 22, 56, 0.72)',
    border: '1px solid rgba(118, 175, 255, 0.55)',
    borderRadius: '4px',
    paddingLeft: '12px',
    paddingRight: '4px',
    boxShadow: '0 2px 10px rgba(0, 0, 0, 0.25)',
  },
  inputField: {
    flex: 1,
    minWidth: 0,
    border: 'none',
    outline: 'none',
    backgroundColor: 'transparent',
    color: '#ffffff',
    fontSize: '14px',
    '::placeholder': {
      color: 'rgba(255, 255, 255, 0.62)',
    },
  },
  iconButton: {
    width: '30px',
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: 'none',
    borderRadius: '3px',
    backgroundColor: 'transparent',
    color: 'rgba(255, 255, 255, 0.85)',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
  },
  errorText: {
    color: '#ffb4b4',
    textAlign: 'center',
  },
  hintText: {
    color: 'rgba(255, 255, 255, 0.65)',
    textAlign: 'center',
    marginTop: '2px',
  },
  bottomLeft: {
    position: 'absolute',
    bottom: '22px',
    left: '22px',
    zIndex: 2,
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  switchUserButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '8px 12px',
    borderRadius: '6px',
    border: '1px solid transparent',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    color: '#ffffff',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.18)',
      borderTopColor: 'rgba(255, 255, 255, 0.24)',
      borderRightColor: 'rgba(255, 255, 255, 0.24)',
      borderBottomColor: 'rgba(255, 255, 255, 0.24)',
      borderLeftColor: 'rgba(255, 255, 255, 0.24)',
    },
  },
  switchUserActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  switchUserAvatar: {
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#ffffff',
    flexShrink: 0,
  },
  bottomRight: {
    position: 'absolute',
    bottom: '22px',
    right: '22px',
    zIndex: 2,
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  trayIcon: {
    width: '34px',
    height: '34px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '4px',
    color: 'rgba(255, 255, 255, 0.85)',
  },
});

export function LoginPage() {
  const styles = useStyles();
  const { login } = useAuth();

  const [otherUserMode, setOtherUserMode] = useState(false);
  const [username, setUsername] = useState('Administrator');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(otherUserMode ? username : 'Administrator', password);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Falha ao autenticar no sistema.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.waveOverlay} />

      <div className={styles.centerCard}>
        <div className={styles.avatarCircle}>
          <Person48Filled style={{ width: '64px', height: '64px' }} />
        </div>

        <Text className={styles.userTitle}>
          {otherUserMode ? 'Outro usuário' : 'Administrator'}
        </Text>

        <form className={styles.form} onSubmit={(e) => void handleSubmit(e)}>
          {otherUserMode && (
            <div className={styles.inputBox}>
              <input
                type="text"
                className={styles.inputField}
                placeholder="Nome de usuário"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoFocus
              />
            </div>
          )}

          <div className={styles.inputBox}>
            <input
              type={showPassword ? 'text' : 'password'}
              className={styles.inputField}
              placeholder="Senha"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus={!otherUserMode}
            />
            <button
              type="button"
              className={styles.iconButton}
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? <EyeOff20Regular /> : <Eye20Regular />}
            </button>
            <button
              type="submit"
              className={styles.iconButton}
              aria-label="Entrar"
              disabled={submitting}
            >
              <ArrowRight20Regular />
            </button>
          </div>

          {error && (
            <Text size={200} className={styles.errorText}>
              {error}
            </Text>
          )}

          <Text size={100} className={styles.hintText}>
            Teste inicial: Administrator / opnserver
          </Text>
        </form>
      </div>

      <div className={styles.bottomLeft}>
        <button
          type="button"
          className={`${styles.switchUserButton} ${
            !otherUserMode ? styles.switchUserActive : ''
          }`}
          onClick={() => {
            setOtherUserMode(false);
            setUsername('Administrator');
            setError(null);
          }}
        >
          <span className={styles.switchUserAvatar}>
            <Person20Filled />
          </span>
          <Text size={200} style={{ color: '#ffffff' }}>
            Administrator
          </Text>
        </button>

        <button
          type="button"
          className={`${styles.switchUserButton} ${
            otherUserMode ? styles.switchUserActive : ''
          }`}
          onClick={() => {
            setOtherUserMode(true);
            setUsername('');
            setPassword('');
            setError(null);
          }}
        >
          <span className={styles.switchUserAvatar}>
            <Person20Filled />
          </span>
          <Text size={200} style={{ color: '#ffffff' }}>
            Trocar usuário
          </Text>
        </button>
      </div>

      <div className={styles.bottomRight}>
        <span className={styles.trayIcon} title="Rede">
          <Desktop20Regular />
        </span>
        <span className={styles.trayIcon} title="Energia">
          <Power20Regular />
        </span>
      </div>
    </div>
  );
}
