import { useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  Spinner,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowRight20Regular,
  Desktop20Regular,
  Dismiss20Regular,
  Eye20Regular,
  EyeOff20Regular,
  FullScreenMaximize20Regular,
  FullScreenMaximize24Regular,
  FullScreenMinimize20Regular,
  Person20Filled,
  Person48Filled,
  Power20Regular,
} from '@fluentui/react-icons';
import { useAuth } from '../hooks/useAuth';
import { ApiError } from '../services/apiClient';
import { fetchAppearanceSettings } from '../services/systemService';
import { useI18n } from '../i18n/I18nContext';

const LOCKOUT_STORAGE_KEY = 'opnserver.auth.lockout_until';

function readStoredLockoutSeconds(): number {
  try {
    const raw = window.sessionStorage.getItem(LOCKOUT_STORAGE_KEY);
    if (!raw) return 0;
    const until = Number.parseInt(raw, 10);
    if (!Number.isFinite(until)) return 0;
    const remaining = Math.ceil((until - Date.now()) / 1000);
    return remaining > 0 ? remaining : 0;
  } catch {
    return 0;
  }
}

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
  trayButton: {
    width: '34px',
    height: '34px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '4px',
    border: 'none',
    backgroundColor: 'transparent',
    color: 'rgba(255, 255, 255, 0.85)',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.14)',
      color: '#ffffff',
    },
  },
  fullscreenBackdrop: {
    position: 'fixed',
    inset: 0,
    zIndex: 20,
    backgroundColor: 'rgba(15, 23, 42, 0.42)',
    backdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px',
  },
  fullscreenModal: {
    width: 'min(460px, 100%)',
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: '10px',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    boxShadow: tokens.shadow64,
    color: tokens.colorNeutralForeground1,
  },
  fullscreenTitleBar: {
    height: '40px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: '14px',
    paddingRight: 0,
    backgroundColor: tokens.colorNeutralBackground2,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  fullscreenTitleLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    color: tokens.colorNeutralForeground1,
  },
  fullscreenCloseButton: {
    width: '46px',
    height: '100%',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: 'none',
    backgroundColor: 'transparent',
    color: tokens.colorNeutralForeground1,
    cursor: 'pointer',
    transitionProperty: 'background-color, color',
    transitionDuration: '100ms',
    ':hover': {
      backgroundColor: '#c42b1c',
      color: '#ffffff',
    },
  },
  fullscreenBody: {
    padding: '22px 24px 20px',
    display: 'flex',
    alignItems: 'flex-start',
    gap: '16px',
  },
  fullscreenIconBadge: {
    width: '44px',
    height: '44px',
    borderRadius: '8px',
    backgroundColor: '#eff6fc',
    border: '1px solid #cfe4fa',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#0078d4',
    flexShrink: 0,
  },
  fullscreenTextBlock: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  fullscreenActions: {
    padding: '14px 24px',
    backgroundColor: tokens.colorNeutralBackground2,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: '8px',
    flexWrap: 'wrap',
  },
});

export function LoginPage() {
  const styles = useStyles();
  const {
    login,
    completeInitialPasswordChange,
    logout,
    mustChangePassword,
    isEnteringDesktop,
    session,
  } = useAuth();
  const { t } = useI18n();

  const [otherUserMode, setOtherUserMode] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lockoutSeconds, setLockoutSeconds] = useState<number>(readStoredLockoutSeconds);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    Boolean(typeof document !== 'undefined' && document.fullscreenElement)
  );
  const [fullscreenPromptDismissed, setFullscreenPromptDismissed] =
    useState(false);
  const [lockWallpaperUrl, setLockWallpaperUrl] = useState(
    '/images/wallpapers/bg02.jpg'
  );
  const [adminAvatarUrl, setAdminAvatarUrl] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchAppearanceSettings('opnserver')
      .then((res) => {
        if (cancelled) return;
        if (res.lockWallpaperUrl) {
          setLockWallpaperUrl(
            res.lockWallpaperUrl === '/images/background-lock.jpg'
              ? '/images/wallpapers/bg02.jpg'
              : res.lockWallpaperUrl
          );
        }
        if (res.adminAvatarUrl || res.avatarUrl) {
          setAdminAvatarUrl(res.adminAvatarUrl || res.avatarUrl || '');
        }
      })
      .catch(() => {
        // Mantém fallback padrão caso o backend esteja offline
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function handleFullscreenChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (lockoutSeconds <= 0) {
      try {
        window.sessionStorage.removeItem(LOCKOUT_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      return;
    }

    const timer = window.setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev <= 1) {
          setError(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [lockoutSeconds]);

  async function handleToggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
      setFullscreenPromptDismissed(true);
    } catch {
      setFullscreenPromptDismissed(true);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (lockoutSeconds > 0) {
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await login(otherUserMode ? username : 'opnserver', password);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 429 || err.retryAfterSeconds)) {
        const seconds = err.retryAfterSeconds ?? 60;
        setLockoutSeconds(seconds);
        setPassword('');
        try {
          window.sessionStorage.setItem(
            LOCKOUT_STORAGE_KEY,
            String(Date.now() + seconds * 1000)
          );
        } catch {
          // Ignore storage errors
        }
        setError(null);
      } else {
        setError(
          err instanceof Error ? err.message : 'Falha ao autenticar no sistema.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleInitialPasswordSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('A nova senha deve ter pelo menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('A confirmação da senha não confere.');
      return;
    }
    setSubmitting(true);
    try {
      await completeInitialPasswordChange(newPassword);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Falha ao atualizar a senha.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className={styles.page}
      style={{ backgroundImage: `url("${lockWallpaperUrl}")` }}
    >
      <div className={styles.waveOverlay} />

      <div className={styles.centerCard}>
        <div className={styles.avatarCircle} style={{ overflow: 'hidden' }}>
          {isEnteringDesktop && adminAvatarUrl ? (
            <img
              src={adminAvatarUrl}
              alt={session?.username ?? 'opnserver'}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                borderRadius: '50%',
              }}
            />
          ) : (
            <Person48Filled style={{ width: '64px', height: '64px' }} />
          )}
        </div>

        <Text className={styles.userTitle}>
          {isEnteringDesktop
            ? (session?.username ?? 'opnserver').replace(/^\.\\/, '')
            : mustChangePassword
            ? t('Change initial password', 'Alterar senha inicial')
            : otherUserMode
            ? t('Other user', 'Outro usuário')
            : 'opnserver'}
        </Text>

        {isEnteringDesktop ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '12px',
              marginTop: '6px',
            }}
          >
            <Spinner
              size="large"
              appearance="inverted"
              aria-label={t('Signing in', 'Iniciando sessão')}
            />
            <Text size={300} style={{ color: 'rgba(255, 255, 255, 0.9)' }}>
              {t('Welcome', 'Bem-vindo')}
            </Text>
          </div>
        ) : mustChangePassword ? (
          <form
            className={styles.form}
            onSubmit={(e) => void handleInitialPasswordSubmit(e)}
          >
            <Text
              size={200}
              style={{
                color: 'rgba(255, 255, 255, 0.88)',
                textAlign: 'center',
                lineHeight: '1.4',
              }}
            >
              {t(
                'For security, set a strong new password for',
                'Por segurança, defina uma nova senha forte para'
              )}{' '}
              <strong>
                {(session?.username ?? 'opnserver').replace(/^\.\\/, '')}
              </strong>{' '}
              {t('before signing in.', 'antes de acessar o painel.')}
            </Text>

            <div className={styles.inputBox}>
              <input
                type={showNewPassword ? 'text' : 'password'}
                className={styles.inputField}
                placeholder={t('New password (min. 8 characters)', 'Nova senha (mín. 8 caracteres)')}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoFocus
              />
              <button
                type="button"
                className={styles.iconButton}
                aria-label={showNewPassword ? t('Hide password', 'Ocultar senha') : t('Show password', 'Mostrar senha')}
                onClick={() => setShowNewPassword((prev) => !prev)}
              >
                {showNewPassword ? <EyeOff20Regular /> : <Eye20Regular />}
              </button>
            </div>

            <div className={styles.inputBox}>
              <input
                type={showNewPassword ? 'text' : 'password'}
                className={styles.inputField}
                placeholder={t('Confirm password', 'Confirmar nova senha')}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
              />
              <button
                type="submit"
                className={styles.iconButton}
                aria-label={t('Confirm new password', 'Confirmar nova senha')}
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
              {t(
                'Use uppercase letters, lowercase letters, and numbers.',
                'Use letras maiúsculas, minúsculas e números.'
              )}
            </Text>

            <Button
              type="button"
              appearance="subtle"
              style={{ color: 'rgba(255, 255, 255, 0.85)' }}
              onClick={() => {
                setNewPassword('');
                setConfirmNewPassword('');
                setError(null);
                logout();
              }}
            >
              {t('Cancel', 'Cancelar e voltar')}
            </Button>
          </form>
        ) : (
          <form className={styles.form} onSubmit={(e) => void handleSubmit(e)}>
            {otherUserMode && (
              <div className={styles.inputBox}>
                <input
                  type="text"
                  className={styles.inputField}
                  placeholder={t('User', 'usuário')}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={submitting || lockoutSeconds > 0}
                  autoFocus
                />
              </div>
            )}

            <div className={styles.inputBox}>
              <input
                type={showPassword ? 'text' : 'password'}
                className={styles.inputField}
                placeholder={t('Password', 'Senha')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting || lockoutSeconds > 0}
                autoFocus={!otherUserMode}
              />
              <button
                type="button"
                className={styles.iconButton}
                aria-label={showPassword ? t('Hide password', 'Ocultar senha') : t('Show password', 'Mostrar senha')}
                disabled={submitting || lockoutSeconds > 0}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? <EyeOff20Regular /> : <Eye20Regular />}
              </button>
              <button
                type="submit"
                className={styles.iconButton}
                aria-label={t('Sign in', 'Entrar')}
                disabled={submitting || lockoutSeconds > 0}
              >
                <ArrowRight20Regular />
              </button>
            </div>

            {lockoutSeconds > 0 && (
              <Text
                size={200}
                role="alert"
                style={{
                  color: '#ffd6a5',
                  textAlign: 'center',
                  lineHeight: '1.4',
                  padding: '8px 10px',
                  borderRadius: '4px',
                  backgroundColor: 'rgba(196, 43, 28, 0.35)',
                  border: '1px solid rgba(255, 180, 180, 0.4)',
                }}
              >
                {t(
                  'Too many failed attempts. Access temporarily locked.',
                  'Muitas tentativas incorretas. Acesso bloqueado temporariamente.'
                )}
                <br />
                {t('Try again in', 'Tente novamente em')} <strong>{lockoutSeconds}s</strong>.
              </Text>
            )}

            {error && (
              <Text size={200} className={styles.errorText}>
                {error}
              </Text>
            )}

            <Text size={100} className={styles.hintText}>
              {otherUserMode
                ? t('Local account (opnadmin group)', 'Conta local (grupo opnadmin)')
                : t('Local account: opnserver', 'Conta local: opnserver')}
            </Text>
          </form>
        )}
      </div>

      <div className={styles.bottomLeft}>
        <button
          type="button"
          className={`${styles.switchUserButton} ${
            !otherUserMode ? styles.switchUserActive : ''
          }`}
          onClick={() => {
            setOtherUserMode(false);
            setUsername('opnserver');
            setError(null);
          }}
        >
          <span className={styles.switchUserAvatar}>
            <Person20Filled />
          </span>
          <Text size={200} style={{ color: '#ffffff' }}>
            opnserver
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
            {t('Other user', 'Trocar usuário')}
          </Text>
        </button>
      </div>

      <div className={styles.bottomRight}>
        <button
          type="button"
          className={styles.trayButton}
          title={isFullscreen ? t('Exit full screen', 'Sair da tela cheia') : t('Full screen', 'Maximizar tela cheia')}
          aria-label={
            isFullscreen ? t('Exit full screen', 'Sair da tela cheia') : t('Full screen', 'Maximizar tela cheia')
          }
          onClick={() => void handleToggleFullscreen()}
        >
          {isFullscreen ? (
            <FullScreenMinimize20Regular />
          ) : (
            <FullScreenMaximize20Regular />
          )}
        </button>
        <span className={styles.trayIcon} title={t('Network', 'Rede')}>
          <Desktop20Regular />
        </span>
        <span className={styles.trayIcon} title={t('Power', 'Energia')}>
          <Power20Regular />
        </span>
      </div>

      {!isFullscreen && !fullscreenPromptDismissed && (
        <div className={styles.fullscreenBackdrop}>
          <div
            className={styles.fullscreenModal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="fullscreen-dialog-title"
          >
            <div className={styles.fullscreenTitleBar}>
              <div className={styles.fullscreenTitleLeft}>
                <FullScreenMaximize20Regular style={{ color: '#0078d4' }} />
                <Text size={200} weight="semibold">
                  {t('OPNServer — Full Screen Mode', 'OPNServer — Modo Tela Cheia')}
                </Text>
              </div>
              <button
                type="button"
                className={styles.fullscreenCloseButton}
                aria-label={t('Close notice', 'Fechar aviso')}
                title={t('Close', 'Fechar')}
                onClick={() => setFullscreenPromptDismissed(true)}
              >
                <Dismiss20Regular />
              </button>
            </div>

            <div className={styles.fullscreenBody}>
              <div className={styles.fullscreenIconBadge}>
                <FullScreenMaximize24Regular />
              </div>
              <div className={styles.fullscreenTextBlock}>
                <Text
                  id="fullscreen-dialog-title"
                  size={400}
                  weight="semibold"
                  style={{ color: tokens.colorNeutralForeground1 }}
                >
                  {t(
                    'For the best experience, switch to full screen',
                    'Para uma melhor experiência, maximize a tela do sistema'
                  )}
                </Text>
                <Text
                  size={200}
                  style={{
                    color: tokens.colorNeutralForeground2,
                    lineHeight: '1.5',
                  }}
                >
                  {t(
                    'The administrative desktop will be displayed in full screen without browser bars.',
                    'A área de trabalho administrativa será exibida em tela cheia, sem barras do navegador.'
                  )}
                </Text>
              </div>
            </div>

            <div className={styles.fullscreenActions}>
              <Button
                appearance="secondary"
                onClick={() => setFullscreenPromptDismissed(true)}
              >
                {t('Not now', 'Agora não')}
              </Button>
              <Button
                appearance="primary"
                icon={<FullScreenMaximize20Regular />}
                onClick={() => void handleToggleFullscreen()}
              >
                {t('Full screen', 'Maximizar')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
