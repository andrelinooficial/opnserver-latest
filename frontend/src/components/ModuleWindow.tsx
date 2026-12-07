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
import type { ExplorerSection } from '../modules/explorer/ExplorerView';
import type { OpnModuleDefinition, OpnModuleId } from '../modules/registry';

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
}

interface WindowDragState {
  startX: number;
  startY: number;
  originX: number;
  originY: number;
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
  'dashboard',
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
}: ModuleWindowProps) {
  const styles = useStyles();
  const [terminalStatus, setTerminalStatus] = useState<
    'connected' | 'warning' | 'disconnected'
  >('warning');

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

  const [position, setPosition] = useState({
    x: 132 + offset,
    y: 36 + offset,
  });
  const [isMaximized, setIsMaximized] = useState(
    MAXIMIZED_BY_DEFAULT_MODULES.has(module.id)
  );
  const [dragState, setDragState] = useState<WindowDragState | null>(null);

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

  return (
    <Card
      ref={windowRef}
      role="dialog"
      aria-label={module.title}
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
          : module.id === 'calculator'
            ? '340px'
            : undefined,
        height: isMaximized
          ? '100%'
          : module.id === 'calculator'
            ? '530px'
            : undefined,
        borderRadius: isMaximized ? '0px' : undefined,
        backgroundColor: module.id === 'terminal' ? '#0C0C0C' : undefined,
        borderColor: module.id === 'terminal' ? '#2A2A2A' : undefined,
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
              alt={module.title}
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
          <Text weight="semibold">{module.title}</Text>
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
            aria-label={`Minimizar ${module.title}`}
            title="Minimizar"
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
                ? `Restaurar ${module.title}`
                : `Maximizar ${module.title}`
            }
            title={isMaximized ? 'Restaurar' : 'Maximizar'}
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
            aria-label={`Fechar ${module.title}`}
            title="Fechar"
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
        });

        if (content) {
          return <div className={styles.contentFullBleed}>{content}</div>;
        }

        return (
          <div className={styles.content}>
            <Title3>{module.title}</Title3>
            <Text>{module.description}</Text>
            <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
              Módulo estruturado e pronto para implementação isolada e integração com a API REST.
            </Text>
          </div>
        );
      })()}
    </Card>
  );
}
