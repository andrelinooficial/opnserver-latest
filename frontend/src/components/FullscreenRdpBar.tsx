import { useEffect, useState } from 'react';
import { makeStyles, tokens } from '@fluentui/react-components';
import {
  FullScreenMinimize16Regular,
  Pin16Regular,
  PinOff16Regular,
} from '@fluentui/react-icons';

const useStyles = makeStyles({
  hotZone: {
    position: 'fixed',
    top: 0,
    left: '50%',
    transform: 'translateX(-50%)',
    width: 'min(540px, calc(100vw - 24px))',
    height: '10px',
    zIndex: 9998,
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  hotZoneExpanded: {
    height: '46px',
  },
  bar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '16px',
    width: 'min(500px, calc(100vw - 32px))',
    height: '32px',
    padding: '0 8px 0 10px',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    backdropFilter: 'blur(16px)',
    color: '#1b1b1b',
    border: '1px solid rgba(0, 0, 0, 0.12)',
    borderTop: 'none',
    borderRadius: '0 0 8px 8px',
    boxShadow: tokens.shadow16,
    transitionProperty: 'transform, opacity',
    transitionDuration: '180ms',
    transitionTimingFunction: 'ease-out',
    userSelect: 'none',
  },
  barHidden: {
    transform: 'translateY(-100%)',
    opacity: 0,
    pointerEvents: 'none',
  },
  barVisible: {
    transform: 'translateY(0)',
    opacity: 1,
    pointerEvents: 'auto',
  },
  leftGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  divider: {
    width: '1px',
    height: '14px',
    backgroundColor: 'rgba(0, 0, 0, 0.12)',
  },
  brandGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '12px',
    fontWeight: 600,
    color: '#1b1b1b',
    letterSpacing: '0.15px',
  },
  statusDot: {
    width: '7px',
    height: '7px',
    borderRadius: '50%',
    backgroundColor: '#16a34a',
  },
  actionsGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  iconBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '5px',
    height: '24px',
    padding: '0 8px',
    border: 'none',
    borderRadius: '4px',
    backgroundColor: 'transparent',
    color: '#374151',
    fontSize: '11px',
    fontWeight: 500,
    cursor: 'pointer',
    ':hover': {
      backgroundColor: 'rgba(0, 0, 0, 0.06)',
      color: '#111827',
    },
  },
});

export function FullscreenRdpBar() {
  const styles = useStyles();
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    Boolean(typeof document !== 'undefined' && document.fullscreenElement)
  );
  const [isHovered, setIsHovered] = useState(false);
  const [isPinned, setIsPinned] = useState(false);
  const [peekVisible, setPeekVisible] = useState(false);

  useEffect(() => {
    let peekTimer: number | undefined;

    function handleFullscreenChange() {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) {
        setPeekVisible(true);
        window.clearTimeout(peekTimer);
        peekTimer = window.setTimeout(() => setPeekVisible(false), 2500);
      } else {
        setPeekVisible(false);
        setIsHovered(false);
        setIsPinned(false);
      }
    }

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.clearTimeout(peekTimer);
    };
  }, []);

  if (!isFullscreen) {
    return null;
  }

  const visible = isHovered || isPinned || peekVisible;

  function handleExitFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
  }

  return (
    <div
      className={`${styles.hotZone} ${visible ? styles.hotZoneExpanded : ''}`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div
        className={`${styles.bar} ${visible ? styles.barVisible : styles.barHidden}`}
      >
        <div className={styles.leftGroup}>
          <button
            type="button"
            className={styles.iconBtn}
            title={isPinned ? 'Desafixar barra' : 'Fixar barra'}
            aria-label={isPinned ? 'Desafixar barra' : 'Fixar barra'}
            onClick={() => setIsPinned((prev) => !prev)}
          >
            {isPinned ? <PinOff16Regular /> : <Pin16Regular />}
          </button>
          <span className={styles.divider} />
        </div>

        <div className={styles.brandGroup}>
          <span className={styles.statusDot} />
          <span>OPNServer</span>
        </div>

        <div className={styles.actionsGroup}>
          <button
            type="button"
            className={styles.iconBtn}
            title="Voltar ao estado normal do navegador"
            onClick={handleExitFullscreen}
          >
            <FullScreenMinimize16Regular />
            <span>Restaurar janela</span>
          </button>
        </div>
      </div>
    </div>
  );
}
