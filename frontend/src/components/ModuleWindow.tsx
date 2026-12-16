import { useEffect, useRef, useState } from 'react';
import {
  Card,
  Text,
  Title3,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  Dismiss20Regular,
  Square20Regular,
  SquareMultiple20Regular,
  Subtract20Regular,
} from '@fluentui/react-icons';
import { renderModuleContent } from '../modules/moduleRenderer';
import { ErrorBoundary } from './ErrorBoundary';
import type { ExplorerSection } from '../modules/explorer/ExplorerView';
import { getModuleTitle, type OpnModuleDefinition, type OpnModuleId } from '../modules/registry';
import { useI18n } from '../i18n/I18nContext';

interface ModuleWindowProps {
  module: OpnModuleDefinition;
  zIndex: number;
  cascadeIndex: number;
  isFocused: boolean;
  isMinimized: boolean;
  workspaceRef: React.RefObject<HTMLElement | null>;
  onFocus: () => void;
  onMinimize: () => void;
  onClose: () => void;
  onOpenModule?: (
    moduleId: OpnModuleId,
    launchParams?: { filePath?: string }
  ) => void;
  notepadLaunchFile?: { path: string; nonce: number } | null;
  explorerLaunchSection?: {
    section: ExplorerSection;
    path?: string;
    nonce: number;
  } | null;
  onExplorerLocationChange?: (label: string) => void;
  titleOverride?: string;
}

interface WindowDragState {
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

interface WindowResizeState {
  direction: ResizeDirection;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  originWidth: number;
  originHeight: number;
}

const useStyles = makeStyles({
  window: {
    position: 'absolute',
    width: 'min(860px, calc(100vw - 180px))',
    height: 'min(540px, calc(100vh - 120px))',
    display: 'flex',
    flexDirection: 'column',
    padding: 0,
    overflow: 'hidden',
    boxShadow: tokens.shadow64,
  },
  windowMaximized: {
    width: '100%',
    height: '100%',
    borderRadius: 0,
    border: 'none',
  },
  windowUnfocused: {
    boxShadow: tokens.shadow16,
  },
  titleBar: {
    height: '40px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: tokens.spacingHorizontalM,
    paddingRight: 0,
    backgroundColor: tokens.colorNeutralBackground2,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    cursor: 'grab',
    touchAction: 'none',
    ':active': {
      cursor: 'grabbing',
    },
  },
  titleBarMaximized: {
    cursor: 'default',
    ':active': {
      cursor: 'default',
    },
  },
  titleBarUnfocused: {
    backgroundColor: tokens.colorNeutralBackground3,
  },
  titleBarDark: {
    backgroundColor: '#181818',
    borderBottom: 'none',
    color: '#E5E7EB',
  },
  captionButtonDark: {
    color: '#D4D4D4',
    ':hover': {
      backgroundColor: '#2B2B2B',
      color: '#FFFFFF',
    },
  },
  titleLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    pointerEvents: 'none',
  },
  titleActions: {
    display: 'flex',
    alignItems: 'stretch',
    height: '100%',
    gap: 0,
  },
  captionButton: {
    width: '46px',
    height: '100%',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: 'none',
    borderRadius: 0,
    padding: 0,
    backgroundColor: 'transparent',
    color: tokens.colorNeutralForeground1,
    cursor: 'default',
    transitionProperty: 'background-color, color',
    transitionDuration: '100ms',
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground1Hover,
    },
    ':active': {
      backgroundColor: tokens.colorNeutralBackground1Pressed,
    },
  },
  captionCloseButton: {
    ':hover': {
      backgroundColor: '#C42B1C',
      color: '#FFFFFF',
    },
    ':active': {
      backgroundColor: '#B32619',
      color: '#FFFFFF',
    },
  },
  titleIcon: {
    width: '20px',
    height: '20px',
    objectFit: 'contain',
  },
  content: {
    flex: 1,
    padding: tokens.spacingVerticalXL,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
    backgroundColor: tokens.colorNeutralBackground1,
    overflowY: 'auto',
  },
  contentFullBleed: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    overflow: 'hidden',
  },
});

const MAXIMIZED_BY_DEFAULT_MODULES = new Set([
  'explorer',
  'system',
]);

export function ModuleWindow({
  module,
  zIndex,
  cascadeIndex,
  isFocused,
  isMinimized,
  workspaceRef,
  onFocus,
  onMinimize,
  onClose,
  onOpenModule,
  notepadLaunchFile,
  explorerLaunchSection,
  onExplorerLocationChange,
  titleOverride,
}: ModuleWindowProps) {
  const styles = useStyles();
  const { language, t } = useI18n();
  const localizedTitle = titleOverride || getModuleTitle(module, language);
  const [terminalStatus, setTerminalStatus] = useState<
    'connected' | 'warning' | 'disconnected'
  >('warning');
  const [showDashboardSplash, setShowDashboardSplash] = useState(
    module.id === 'dashboard'
  );

  useEffect(() => {
    if (module.id !== 'dashboard') return;
    const timer = window.setTimeout(() => setShowDashboardSplash(false), 1200);
    return () => window.clearTimeout(timer);
  }, [module.id]);

  useEffect(() => {
    if (module.id !== 'terminal') return;
    const handleStatus = (event: Event) => {
      const next = (
        event as CustomEvent<{
          status?: 'connected' | 'warning' | 'disconnected';
        }>
      ).detail?.status;
      if (next) {
        setTerminalStatus(next);
      }
    };
    window.addEventListener('opnserver:terminal-status', handleStatus);
    return () =>
      window.removeEventListener('opnserver:terminal-status', handleStatus);
  }, [module.id]);
  const windowRef = useRef<HTMLDivElement | null>(null);
  const offset = (cascadeIndex % 6) * 24;

  const [position, setPosition] = useState(() =>
    module.id === 'dashboard'
      ? { x: 48, y: 20 }
      : { x: 132 + offset, y: 36 + offset }
  );
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [isMaximized, setIsMaximized] = useState(
    MAXIMIZED_BY_DEFAULT_MODULES.has(module.id)
  );
  const [dragState, setDragState] = useState<WindowDragState | null>(null);
  const [resizeState, setResizeState] = useState<WindowResizeState | null>(null);

  useEffect(() => {
    if (!dragState) {
      return;
    }

    function handlePointerMove(event: PointerEvent) {
      const workspaceRect = workspaceRef.current?.getBoundingClientRect();
      const windowRect = windowRef.current?.getBoundingClientRect();

      setDragState((prev) => {
        if (!prev) {
          return null;
        }
        const rawX = prev.originX + (event.clientX - prev.startX);
        const rawY = prev.originY + (event.clientY - prev.startY);

        const maxX = workspaceRect
          ? Math.max(0, workspaceRect.width - (windowRect?.width ?? 320))
          : rawX;
        const maxY = workspaceRect
          ? Math.max(0, workspaceRect.height - 40)
          : rawY;

        setPosition({
          x: Math.min(maxX, Math.max(0, rawX)),
          y: Math.min(maxY, Math.max(0, rawY)),
        });

        return prev;
      });
    }

    function handlePointerUp() {
      setDragState(null);
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [dragState !== null, workspaceRef]);

  useEffect(() => {
    if (!resizeState) {
      return;
    }

    const minWidth = module.id === 'calculator' ? 300 : 420;
    const minHeight = module.id === 'calculator' ? 440 : 300;

    function handlePointerMove(event: PointerEvent) {
      const workspaceRect = workspaceRef.current?.getBoundingClientRect();
      const maxWorkspaceW = workspaceRect?.width ?? window.innerWidth;
      const maxWorkspaceH = workspaceRect?.height ?? window.innerHeight;

      setResizeState((prev) => {
        if (!prev) return null;
        const dx = event.clientX - prev.startX;
        const dy = event.clientY - prev.startY;
        const dir = prev.direction;

        let nextX = prev.originX;
        let nextY = prev.originY;
        let nextW = prev.originWidth;
        let nextH = prev.originHeight;

        if (dir.includes('e')) {
          nextW = Math.min(maxWorkspaceW - prev.originX, Math.max(minWidth, prev.originWidth + dx));
        }
        if (dir.includes('s')) {
          nextH = Math.min(maxWorkspaceH - prev.originY, Math.max(minHeight, prev.originHeight + dy));
        }
        if (dir.includes('w')) {
          const maxShift = prev.originWidth - minWidth;
          const clampedDx = Math.max(-prev.originX, Math.min(maxShift, dx));
          nextX = prev.originX + clampedDx;
          nextW = prev.originWidth - clampedDx;
        }
        if (dir.includes('n')) {
          const maxShift = prev.originHeight - minHeight;
          const clampedDy = Math.max(-prev.originY, Math.min(maxShift, dy));
          nextY = prev.originY + clampedDy;
          nextH = prev.originHeight - clampedDy;
        }

        setPosition({ x: nextX, y: nextY });
        setSize({ width: nextW, height: nextH });
        return prev;
      });
    }

    function handlePointerUp() {
      setResizeState(null);
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [resizeState !== null, module.id, workspaceRef]);

  function startResize(direction: ResizeDirection, event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || isMaximized) return;
    event.stopPropagation();
    event.preventDefault();
    onFocus();
    const rect = windowRef.current?.getBoundingClientRect();
    setResizeState({
      direction,
      startX: event.clientX,
      startY: event.clientY,
      originX: position.x,
      originY: position.y,
      originWidth: rect?.width ?? size?.width ?? (module.id === 'calculator' ? 340 : 860),
      originHeight: rect?.height ?? size?.height ?? (module.id === 'calculator' ? 530 : 540),
    });
  }

  if (module.id === 'dashboard' && showDashboardSplash) {
    return (
      <div
        role="status"
        aria-label={t('Starting Server Manager', 'Iniciando Gerenciador do Servidor')}
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          width: '480px',
          maxWidth: '90vw',
          height: '185px',
          backgroundColor: '#FFFFFF',
          border: '1px solid #4B6996',
          boxShadow: '0 10px 32px rgba(0, 0, 0, 0.26)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '18px',
          zIndex,
          userSelect: 'none',
        }}
      >
        <img
          src="/icons/System/server-rack.svg"
          alt={localizedTitle}
          style={{ width: '48px', height: '48px', flexShrink: 0 }}
          draggable={false}
        />
        <span
          style={{
            fontFamily: "'Segoe UI Light', 'Segoe UI', system-ui, sans-serif",
            fontSize: '26px',
            fontWeight: 300,
            color: '#0072C6',
            letterSpacing: '-0.2px',
          }}
        >
          {localizedTitle}
        </span>
      </div>
    );
  }

  return (
    <Card
      ref={windowRef}
      role="dialog"
      aria-label={localizedTitle}
      data-terminal-window={module.id === 'terminal' ? 'true' : undefined}
      data-terminal-focused={
        module.id === 'terminal' && isFocused && !isMinimized
          ? 'true'
          : undefined
      }
      className={`${styles.window} ${
        isMaximized ? styles.windowMaximized : ''
      } ${!isFocused ? styles.windowUnfocused : ''}`}
      style={{
        top: isMaximized ? '0px' : `${position.y}px`,
        left: isMaximized ? '0px' : `${position.x}px`,
        width: isMaximized
          ? '100%'
          : size
            ? `${size.width}px`
            : module.id === 'calculator'
              ? '340px'
              : module.id === 'dashboard'
                ? 'min(1120px, calc(100vw - 96px))'
                : undefined,
        height: isMaximized
          ? '100%'
          : size
            ? `${size.height}px`
            : module.id === 'calculator'
              ? '530px'
              : module.id === 'dashboard'
                ? 'min(680px, calc(100vh - 96px))'
                : undefined,
        borderRadius: isMaximized ? '0px' : undefined,
        backgroundColor: module.id === 'terminal' ? '#0C0C0C' : undefined,
        borderColor: module.id === 'terminal' ? '#2A2A2A' : undefined,
        gap: module.id === 'dashboard' ? '0px' : undefined,
        zIndex,
        display: isMinimized ? 'none' : 'flex',
      }}
      onPointerDown={(event) => {
        event.stopPropagation();
        onFocus();
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        className={`${styles.titleBar} ${
          isMaximized ? styles.titleBarMaximized : ''
        } ${!isFocused ? styles.titleBarUnfocused : ''} ${
          module.id === 'terminal' ? styles.titleBarDark : ''
        }`}
        style={
          module.id === 'terminal'
            ? { borderBottom: 'none', backgroundColor: '#181818' }
            : module.id === 'dashboard'
              ? { borderBottom: 'none' }
              : undefined
        }
        onPointerDown={(event) => {
          if (event.button !== 0 || isMaximized) {
            return;
          }
          event.stopPropagation();
          onFocus();
          setDragState({
            startX: event.clientX,
            startY: event.clientY,
            originX: position.x,
            originY: position.y,
          });
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          setIsMaximized((prev) => !prev);
        }}
      >
        <div className={styles.titleLeft}>
          {module.iconSrc && (
            <img
              src={module.iconSrc}
              alt={localizedTitle}
              className={styles.titleIcon}
              draggable={false}
            />
          )}
          {module.id === 'terminal' && (
            <span
              title={
                terminalStatus === 'connected'
                  ? 'Conectado e comunicando via PTY'
                  : terminalStatus === 'warning'
                    ? 'Conectando ou com instabilidade na comunicação PTY'
                    : 'Desconectado do PTY'
              }
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                flexShrink: 0,
                backgroundColor:
                  terminalStatus === 'connected'
                    ? '#16C60C'
                    : terminalStatus === 'warning'
                      ? '#F59E0B'
                      : '#EF4444',
                boxShadow:
                  terminalStatus === 'connected'
                    ? '0 0 6px rgba(22, 198, 12, 0.55)'
                    : terminalStatus === 'warning'
                      ? '0 0 6px rgba(245, 158, 11, 0.55)'
                      : '0 0 6px rgba(239, 68, 68, 0.55)',
              }}
            />
          )}
          <Text weight="semibold">{localizedTitle}</Text>
        </div>
        <div
          className={styles.titleActions}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            tabIndex={module.id === 'terminal' ? -1 : undefined}
            className={`${styles.captionButton} ${
              module.id === 'terminal' ? styles.captionButtonDark : ''
            }`}
            aria-label={t(`Minimize ${localizedTitle}`, `Minimizar ${localizedTitle}`)}
            title={t('Minimize', 'Minimizar')}
            onClick={(event) => {
              event.stopPropagation();
              onMinimize();
            }}
          >
            <Subtract20Regular />
          </button>
          <button
            type="button"
            tabIndex={module.id === 'terminal' ? -1 : undefined}
            className={`${styles.captionButton} ${
              module.id === 'terminal' ? styles.captionButtonDark : ''
            }`}
            aria-label={
              isMaximized
                ? t(`Restore ${localizedTitle}`, `Restaurar ${localizedTitle}`)
                : t(`Maximize ${localizedTitle}`, `Maximizar ${localizedTitle}`)
            }
            title={isMaximized ? t('Restore', 'Restaurar') : t('Maximize', 'Maximizar')}
            onClick={(event) => {
              event.stopPropagation();
              setIsMaximized((prev) => !prev);
            }}
          >
            {isMaximized ? <SquareMultiple20Regular /> : <Square20Regular />}
          </button>
          <button
            type="button"
            tabIndex={module.id === 'terminal' ? -1 : undefined}
            className={`${styles.captionButton} ${styles.captionCloseButton} ${
              module.id === 'terminal' ? styles.captionButtonDark : ''
            }`}
            aria-label={t(`Close ${localizedTitle}`, `Fechar ${localizedTitle}`)}
            title={t('Close', 'Fechar')}
            onClick={(event) => {
              event.stopPropagation();
              onClose();
            }}
          >
            <Dismiss20Regular />
          </button>
        </div>
      </div>
      {(() => {
        const content = renderModuleContent({
          module,
          onOpenModule,
          notepadLaunchFile,
          explorerLaunchSection,
          onExplorerLocationChange,
        });

        if (content) {
          return (
            <div className={styles.contentFullBleed}>
              <ErrorBoundary scope="window" moduleName={localizedTitle}>
                {content}
              </ErrorBoundary>
            </div>
          );
        }

        return (
          <div className={styles.content}>
            <Title3>{localizedTitle}</Title3>
            <Text>{module.description}</Text>
            <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
              Módulo estruturado e pronto para implementação isolada e integração com a API REST.
            </Text>
          </div>
        );
      })()}

      {!isMaximized && (
        <>
          <div
            onPointerDown={(e) => startResize('n', e)}
            style={{ position: 'absolute', top: 0, left: '10px', right: '10px', height: '6px', cursor: 'ns-resize', zIndex: 20, touchAction: 'none' }}
          />
          <div
            onPointerDown={(e) => startResize('s', e)}
            style={{ position: 'absolute', bottom: 0, left: '10px', right: '10px', height: '6px', cursor: 'ns-resize', zIndex: 20, touchAction: 'none' }}
          />
          <div
            onPointerDown={(e) => startResize('w', e)}
            style={{ position: 'absolute', left: 0, top: '10px', bottom: '10px', width: '6px', cursor: 'ew-resize', zIndex: 20, touchAction: 'none' }}
          />
          <div
            onPointerDown={(e) => startResize('e', e)}
            style={{ position: 'absolute', right: 0, top: '10px', bottom: '10px', width: '6px', cursor: 'ew-resize', zIndex: 20, touchAction: 'none' }}
          />
          <div
            onPointerDown={(e) => startResize('nw', e)}
            style={{ position: 'absolute', top: 0, left: 0, width: '12px', height: '12px', cursor: 'nwse-resize', zIndex: 21, touchAction: 'none' }}
          />
          <div
            onPointerDown={(e) => startResize('ne', e)}
            style={{ position: 'absolute', top: 0, right: 0, width: '12px', height: '12px', cursor: 'nesw-resize', zIndex: 21, touchAction: 'none' }}
          />
          <div
            onPointerDown={(e) => startResize('sw', e)}
            style={{ position: 'absolute', bottom: 0, left: 0, width: '12px', height: '12px', cursor: 'nesw-resize', zIndex: 21, touchAction: 'none' }}
          />
          <div
            onPointerDown={(e) => startResize('se', e)}
            style={{ position: 'absolute', bottom: 0, right: 0, width: '12px', height: '12px', cursor: 'nwse-resize', zIndex: 21, touchAction: 'none' }}
          />
        </>
      )}
    </Card>
  );
}
