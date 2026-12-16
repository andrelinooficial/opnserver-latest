import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Input,
  Menu,
  MenuDivider,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  Text,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  ArrowRight20Regular,
  ClipboardPaste20Regular,
  DataTrending20Regular,
  Desktop20Regular,
  Dismiss20Regular,
  Eye20Regular,
  EyeOff20Regular,
  FolderAdd20Regular,
  FullScreenMaximize20Regular,
  FullScreenMinimize20Regular,
  Image20Regular,
  Key20Regular,
  Person48Filled,
  PinOff20Regular,
  Settings20Regular,
  Warning20Filled,
} from '@fluentui/react-icons';
import { ModuleIcon } from '../components/ModuleIcon';
import { PersonalizationDialog } from '../components/PersonalizationDialog';
import { WindowsConfirmWindow } from '../components/WindowsConfirmWindow';
import { EntryPropertiesWindow } from '../components/EntryPropertiesWindow';
import { Win11FolderIcon } from '../components/Win11FolderIcon';
import { Win11TextFileIcon } from '../components/Win11TextFileIcon';
import type { ExplorerSection } from '../modules/explorer/ExplorerView';
import {
  createExplorerFolder,
  deleteExplorerEntry,
  emptyTrash,
  fetchUserFolder,
  listTrashEntries,
  renameExplorerEntry,
  type ExplorerEntry,
} from '../services/explorerService';
import { StartMenu } from '../components/StartMenu';
import { ModuleWindow } from '../components/ModuleWindow';
import {
  OPN_MODULES,
  getModuleTitle,
  type OpnModuleId,
} from '../modules/registry';
import { useI18n } from '../i18n/I18nContext';
import { changeAdministratorPasswordApi, loginApi } from '../services/authService';
import {
  fetchNetworkInterfaces,
  fetchPendingIpv4Rollback,
} from '../services/networkService';
import { fetchAppearanceSettings } from '../services/systemService';
import { saveServerTextFile } from '../services/notepadService';
import { useAuth } from '../hooks/useAuth';
import {
  findNearestFreeCell,
  getGridBounds,
  gridToPixels,
  pixelsToGrid,
  resolveDesktopPositions,
  useDesktopState,
  type GridPosition,
} from '../hooks/useDesktopState';

interface DragState {
  moduleId: OpnModuleId;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  offsetX: number;
  offsetY: number;
  isDragging: boolean;
  overTaskbar: boolean;
}

interface SelectionBoxState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

const DRAG_THRESHOLD_PX = 5;

const useStyles = makeStyles({
  desktop: {
    position: 'relative',
    width: '100vw',
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    backgroundImage: 'url(/images/background.jpg)',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
    overflow: 'hidden',
  },
  workspace: {
    position: 'relative',
    flex: 1,
    overflow: 'hidden',
  },
  selectionBox: {
    position: 'absolute',
    backgroundColor: 'rgba(0, 120, 212, 0.16)',
    border: '1px dashed rgba(0, 120, 212, 0.85)',
    pointerEvents: 'none',
    zIndex: 50,
  },
  desktopShortcut: {
    position: 'absolute',
    width: '88px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '4px',
    padding: '6px 4px',
    borderRadius: tokens.borderRadiusMedium,
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    touchAction: 'none',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.22)',
      borderTopColor: 'rgba(255, 255, 255, 0.35)',
      borderRightColor: 'rgba(255, 255, 255, 0.35)',
      borderBottomColor: 'rgba(255, 255, 255, 0.35)',
      borderLeftColor: 'rgba(255, 255, 255, 0.35)',
    },
  },
  desktopShortcutSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    borderTopColor: 'rgba(255, 255, 255, 0.5)',
    borderRightColor: 'rgba(255, 255, 255, 0.5)',
    borderBottomColor: 'rgba(255, 255, 255, 0.5)',
    borderLeftColor: 'rgba(255, 255, 255, 0.5)',
  },
  desktopShortcutDragging: {
    opacity: 0.85,
    zIndex: 800,
    pointerEvents: 'none',
    cursor: 'grabbing',
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    boxShadow: tokens.shadow16,
  },
  shortcutIcon: {
    width: '38px',
    height: '38px',
    objectFit: 'contain',
    pointerEvents: 'none',
  },
  shortcutLabel: {
    fontSize: '12px',
    fontWeight: 400,
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    lineHeight: '15px',
    textAlign: 'center',
    color: '#FFFFFF',
    textShadow:
      '-1px 0 1px rgba(0, 0, 0, 0.75), 1px 0 1px rgba(0, 0, 0, 0.75), 0 -1px 1px rgba(0, 0, 0, 0.75), 0 1px 2px rgba(0, 0, 0, 0.95), 1px 2px 3px rgba(0, 0, 0, 0.85)',
    wordBreak: 'break-word',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    maxWidth: '100%',
    pointerEvents: 'none',
  },
  desktopRenameTextarea: {
    width: '100%',
    minWidth: '0',
    maxWidth: '100%',
    boxSizing: 'border-box',
    fontSize: '12px',
    fontFamily: 'inherit',
    color: '#111827',
    backgroundColor: '#FFFFFF',
    border: '1px solid #0078D4',
    borderRadius: '2px',
    padding: '1px 3px',
    outline: 'none',
    textAlign: 'center',
    lineHeight: '1.25',
    resize: 'none',
    overflow: 'hidden',
    wordBreak: 'break-word',
    overflowWrap: 'anywhere',
    display: 'block',
    '::selection': {
      backgroundColor: '#0078D4',
      color: '#FFFFFF',
    },
  },
  taskbar: {
    height: '46px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 0,
    paddingRight: '14px',
    backgroundColor: 'rgba(235, 238, 242, 0.92)',
    backdropFilter: 'blur(12px)',
    borderTop: '1px solid rgba(0, 0, 0, 0.08)',
    zIndex: 900,
    transitionProperty: 'background-color, box-shadow',
    transitionDuration: '120ms',
  },
  taskbarDropTarget: {
    backgroundColor: 'rgba(207, 228, 255, 0.96)',
    boxShadow: `inset 0 2px 0 ${tokens.colorBrandStroke1}`,
  },
  taskbarLeft: {
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  startButton: {
    width: '46px',
    height: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 0,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.65)',
    },
  },
  startButtonActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
  },
  taskbarAppButton: {
    position: 'relative',
    height: '36px',
    minWidth: '38px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    paddingLeft: '10px',
    paddingRight: '10px',
    borderRadius: tokens.borderRadiusMedium,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.65)',
    },
  },
  taskbarAppButtonOpen: {
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
    boxShadow: 'inset 0 -2px 0 rgba(0, 0, 0, 0.28)',
  },
  taskbarAppButtonActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    boxShadow: `inset 0 -2px 0 ${tokens.colorBrandBackground}`,
  },
  taskbarAppButtonStacked: {
    marginRight: '6px',
    boxShadow:
      'inset 0 -2px 0 rgba(0, 0, 0, 0.28), 4px 0 0 -1px rgba(255, 255, 255, 0.72), 5px 0 0 -1px rgba(100, 116, 139, 0.45), 8px 0 0 -2px rgba(255, 255, 255, 0.5), 9px 0 0 -2px rgba(100, 116, 139, 0.3)',
  },
  taskbarAppButtonStackedActive: {
    marginRight: '6px',
    boxShadow: `inset 0 -2px 0 ${tokens.colorBrandBackground}, 4px 0 0 -1px rgba(255, 255, 255, 0.85), 5px 0 0 -1px rgba(100, 116, 139, 0.45), 8px 0 0 -2px rgba(255, 255, 255, 0.55), 9px 0 0 -2px rgba(100, 116, 139, 0.3)`,
  },
  taskbarPreviewWrapper: {
    position: 'fixed',
    bottom: '50px',
    paddingBottom: '8px',
    zIndex: 1300,
  },
  taskbarPreviewPopup: {
    backgroundColor: 'rgba(243, 246, 250, 0.96)',
    backdropFilter: 'blur(20px)',
    border: '1px solid rgba(15, 23, 42, 0.14)',
    borderRadius: '10px',
    boxShadow: '0 14px 36px rgba(15, 23, 42, 0.22)',
    padding: '8px',
    display: 'flex',
    gap: '8px',
    maxWidth: 'calc(100vw - 24px)',
    overflowX: 'auto',
    transformOrigin: 'bottom center',
    animationName: {
      from: {
        opacity: 0,
        transform: 'translateY(14px) scale(0.96)',
      },
      to: {
        opacity: 1,
        transform: 'translateY(0) scale(1)',
      },
    },
    animationDuration: '180ms',
    animationTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
    animationFillMode: 'both',
  },
  taskbarPreviewCard: {
    width: '172px',
    borderRadius: '8px',
    border: '1px solid rgba(148, 163, 184, 0.35)',
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    padding: '8px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    cursor: 'pointer',
    textAlign: 'left',
    transitionProperty: 'background-color, border-color, box-shadow',
    transitionDuration: '120ms',
    ':hover': {
      backgroundColor: '#ffffff',
      border: '1px solid rgba(100, 116, 139, 0.4)',
      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.1)',
    },
  },
  taskbarPreviewCardActive: {
    backgroundColor: '#ffffff',
    border: '1px solid rgba(100, 116, 139, 0.52)',
    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.12)',
  },
  taskbarPreviewCardHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '6px',
  },
  taskbarPreviewCardTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    minWidth: 0,
    flex: 1,
    fontSize: '12px',
    fontWeight: 600,
    color: '#0f172a',
  },
  taskbarPreviewCloseBtn: {
    width: '20px',
    height: '20px',
    borderRadius: '4px',
    border: 'none',
    backgroundColor: 'transparent',
    color: '#64748b',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    flexShrink: 0,
    ':hover': {
      backgroundColor: '#ef4444',
      color: '#ffffff',
    },
  },
  taskbarPreviewThumb: {
    height: '62px',
    borderRadius: '5px',
    backgroundColor: '#f8fafc',
    border: '1px solid #e2e8f0',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '4px',
    padding: '6px',
    color: '#475569',
    fontSize: '11px',
  },
  taskbarPinHint: {
    marginLeft: '8px',
    color: tokens.colorBrandForeground1,
  },
  taskbarIcon: {
    width: '22px',
    height: '22px',
    objectFit: 'contain',
  },
  startIcon: {
    width: '30px',
    height: '30px',
    objectFit: 'contain',
  },
  taskbarRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
  },
  trayButton: {
    width: '30px',
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: tokens.borderRadiusSmall,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.6)',
    },
  },
  clock: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    lineHeight: '14px',
    fontSize: '11px',
    color: '#1b1b1b',
  },
  taskbarContextMenu: {
    position: 'fixed',
    bottom: '50px',
    minWidth: '230px',
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    boxShadow: tokens.shadow16,
    padding: '4px',
    zIndex: 1100,
  },
  desktopContextMenu: {
    position: 'fixed',
    minWidth: '230px',
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    boxShadow: tokens.shadow16,
    padding: '4px',
    zIndex: 1100,
  },
  securityAlertToast: {
    position: 'fixed',
    right: '14px',
    bottom: '60px',
    width: '350px',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    backdropFilter: 'blur(14px)',
    border: '1px solid #D1D5DB',
    borderLeft: '4px solid #D97706',
    borderRadius: '8px',
    boxShadow: tokens.shadow16,
    padding: '12px 14px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    zIndex: 1150,
  },
  securityAlertHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
  },
  securityAlertTitleRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    color: '#92400E',
  },
  securityAlertActions: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: '8px',
    marginTop: '2px',
  },
});

function formatSystemClock(date: Date) {
  const time = date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
  const day = date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'America/Sao_Paulo',
  });
  return { time, day };
}

export function DesktopLayout() {
  const styles = useStyles();
  const workspaceRef = useRef<HTMLElement | null>(null);
  const taskbarRef = useRef<HTMLElement | null>(null);
  const startMenuRef = useRef<HTMLDivElement | null>(null);
  const startButtonRef = useRef<HTMLButtonElement | null>(null);

  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const [selectedIcons, setSelectedIcons] = useState<OpnModuleId[]>([]);
  const [shouldOpenDashboardOnMount] = useState<boolean>(() => {
    try {
      return (
        window.sessionStorage.getItem('opnserver.open_dashboard_on_login') ===
        '1'
      );
    } catch {
      return false;
    }
  });
  const [openOrder, setOpenOrder] = useState<string[]>(() =>
    shouldOpenDashboardOnMount ? ['dashboard'] : []
  );
  const [zOrder, setZOrder] = useState<string[]>(() =>
    shouldOpenDashboardOnMount ? ['dashboard'] : []
  );

  useEffect(() => {
    if (shouldOpenDashboardOnMount) {
      try {
        window.sessionStorage.removeItem('opnserver.open_dashboard_on_login');
      } catch {
        // Ignore storage errors
      }
    }
  }, [shouldOpenDashboardOnMount]);
  const [minimizedIds, setMinimizedIds] = useState<string[]>([]);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [selectionBox, setSelectionBox] = useState<SelectionBoxState | null>(
    null
  );
  const [taskbarMenuPos, setTaskbarMenuPos] = useState<{ x: number } | null>(null);
  const [desktopMenuPos, setDesktopMenuPos] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [desktopClipboard, setDesktopClipboard] = useState<{
    operation: 'copy' | 'cut';
    moduleId: OpnModuleId;
    title: string;
  } | null>(null);
  const [desktopWallpaperDialogOpen, setDesktopWallpaperDialogOpen] =
    useState(false);
  const [desktopFolderPath, setDesktopFolderPath] = useState(
    '/home/opnserver/Área de Trabalho'
  );
  const [desktopEntries, setDesktopEntries] = useState<ExplorerEntry[]>([]);
  const [selectedEntryPaths, setSelectedEntryPaths] = useState<string[]>([]);
  const [entryRenameTarget, setEntryRenameTarget] =
    useState<ExplorerEntry | null>(null);
  const [entryRenameInput, setEntryRenameInput] = useState('');
  const entryRenameInputRef = useRef<HTMLTextAreaElement | null>(null);
  const entryRenameLockRef = useRef(false);
  const [pendingNewFolder, setPendingNewFolder] = useState<{
    parentPath: string;
    gridPos: GridPosition;
  } | null>(null);
  const [pendingNewFolderInput, setPendingNewFolderInput] = useState('');
  const pendingNewFolderRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingNewFolderLockRef = useRef(false);
  const [entryDragState, setEntryDragState] = useState<{
    path: string;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    offsetX: number;
    offsetY: number;
    isDragging: boolean;
  } | null>(null);
  const { language, t } = useI18n();
  const [now, setNow] = useState(() => new Date());
  const [serverIpSummary, setServerIpSummary] = useState<string>(
    t('Checking server IP...', 'Consultando IP do servidor...')
  );

  useEffect(() => {
    let cancelled = false;
    async function refreshNetworkIp() {
      try {
        const list = await fetchNetworkInterfaces();
        if (cancelled) {
          return;
        }
        const active = list.filter((i) => i.connected && i.ipAddress);
        if (active.length > 0) {
          setServerIpSummary(
            `${t('Server IP', 'IP do servidor')}: ${active
              .map((i) => `${i.ipAddress} (${i.name})`)
              .join(' • ')}`
          );
        } else {
          setServerIpSummary(
            t('Network disconnected (no active IPv4)', 'Rede desconectada (sem IPv4 ativo)')
          );
        }
      } catch {
        if (!cancelled) {
          setServerIpSummary(t('Network Settings', 'Configurações de Rede'));
        }
      }
    }

    void fetchPendingIpv4Rollback()
      .then((res) => {
        if (!cancelled && res.pending && (res.remainingSeconds ?? 0) > 0) {
          handleOpenModule('network');
        }
      })
      .catch(() => {
        /* silencioso */
      });

    void refreshNetworkIp();
    const timer = window.setInterval(() => {
      void fetchPendingIpv4Rollback()
      .then((res) => {
        if (!cancelled && res.pending && (res.remainingSeconds ?? 0) > 0) {
          handleOpenModule('network');
        }
      })
      .catch(() => {
        /* silencioso */
      });

    void refreshNetworkIp();
    }, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const { session, logout, refreshProvisioningStatus } = useAuth();
  const [passwordAlertVisible, setPasswordAlertVisible] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [screenLocked, setScreenLocked] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockShowPassword, setUnlockShowPassword] = useState(false);
  const [unlockSubmitting, setUnlockSubmitting] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [lockWallpaperUrl, setLockWallpaperUrl] = useState('/images/wallpapers/bg01.jpg');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordFeedback, setPasswordFeedback] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  // Exibe alerta periódico a cada 5 minutos no canto inferior direito enquanto a senha inicial não for alterada
  useEffect(() => {
    if (!session || session.initialPasswordChanged) {
      setPasswordAlertVisible(false);
      return;
    }

    setPasswordAlertVisible(true);
    const intervalId = window.setInterval(() => {
      void refreshProvisioningStatus();
      setPasswordAlertVisible(true);
    }, 5 * 60 * 1000);

    return () => window.clearInterval(intervalId);
  }, [session?.username, session?.initialPasswordChanged, refreshProvisioningStatus]);

  async function handleSubmitPasswordChange() {
    setPasswordError(null);
    setPasswordFeedback(null);
    if (!currentPassword || !newPassword) {
      setPasswordError('Preencha a senha atual e a nova senha.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('A confirmação da nova senha não confere.');
      return;
    }

    setSavingPassword(true);
    try {
      const res = await changeAdministratorPasswordApi({
        currentPassword,
        newPassword,
      });
      setPasswordFeedback(res.detail);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      await refreshProvisioningStatus();
    } catch (err) {
      setPasswordError(
        err instanceof Error
          ? err.message
          : 'Não foi possível alterar a senha neste momento.'
      );
    } finally {
      setSavingPassword(false);
    }
  }
  const {
    desktopShortcutIds,
    positions,
    entryPositions: desktopEntryPositions,
    pinnedModules,
    wallpaperUrl,
    startMenuStyle,
    updateWallpaper,
    updateEntryPositions: setDesktopEntryPositions,
    moveIcon,
    addDesktopShortcut,
    removeDesktopShortcuts,
    pinToTaskbar,
    unpinFromTaskbar,
    refreshDesktopState,
  } = useDesktopState();

  const [workspaceSize, setWorkspaceSize] = useState<{
    width: number;
    height: number;
  }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? Math.max(200, window.innerHeight - 48) : 720,
  }));

  useEffect(() => {
    const el = workspaceRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setWorkspaceSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const resolvedPositions = useMemo(
    () =>
      resolveDesktopPositions(
        positions,
        desktopShortcutIds,
        workspaceSize.width,
        workspaceSize.height
      ),
    [positions, desktopShortcutIds, workspaceSize.width, workspaceSize.height]
  );

  const desktopShortcuts = useMemo(
    () =>
      desktopShortcutIds
        .map((id) => OPN_MODULES.find((mod) => mod.id === id))
        .filter((mod): mod is NonNullable<typeof mod> => Boolean(mod)),
    [desktopShortcutIds]
  );

  const focusedWindowId = useMemo(() => {
    for (let i = zOrder.length - 1; i >= 0; i -= 1) {
      if (!minimizedIds.includes(zOrder[i])) {
        return zOrder[i];
      }
    }
    return null;
  }, [zOrder, minimizedIds]);

  const taskbarModules = useMemo(() => {
    const ids = [...pinnedModules];
    openOrder.forEach((winId) => {
      const modId: OpnModuleId =
        winId === 'explorer' || winId.startsWith('explorer-')
          ? 'explorer'
          : (winId as OpnModuleId);
      if (!ids.includes(modId)) {
        ids.push(modId);
      }
    });
    return ids
      .map((id) => OPN_MODULES.find((mod) => mod.id === id))
      .filter((mod): mod is NonNullable<typeof mod> => Boolean(mod));
  }, [pinnedModules, openOrder]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setStartMenuOpen(false);
        setTaskbarMenuPos(null);
        setDesktopMenuPos(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (!dragState) {
      return;
    }

    function handlePointerMove(event: PointerEvent) {
      const workspaceRect = workspaceRef.current?.getBoundingClientRect();
      const taskbarRect = taskbarRef.current?.getBoundingClientRect();

      setDragState((prev) => {
        if (!prev) {
          return null;
        }
        const deltaX = event.clientX - prev.startX;
        const deltaY = event.clientY - prev.startY;
        const movedEnough =
          prev.isDragging || Math.hypot(deltaX, deltaY) >= DRAG_THRESHOLD_PX;

        const nextX = workspaceRect
          ? event.clientX - workspaceRect.left - prev.offsetX
          : prev.currentX;
        const nextY = workspaceRect
          ? event.clientY - workspaceRect.top - prev.offsetY
          : prev.currentY;

        const isOverTaskbar = Boolean(
          taskbarRect &&
            event.clientY >= taskbarRect.top &&
            event.clientY <= taskbarRect.bottom &&
            event.clientX >= taskbarRect.left &&
            event.clientX <= taskbarRect.right
        );

        return {
          ...prev,
          currentX: nextX,
          currentY: nextY,
          isDragging: movedEnough,
          overTaskbar: movedEnough && isOverTaskbar,
        };
      });
    }

    function handlePointerUp() {
      setDragState((prev) => {
        if (!prev) {
          return null;
        }
        if (prev.isDragging) {
          if (prev.overTaskbar) {
            pinToTaskbar(prev.moduleId);
          } else if (workspaceRef.current) {
            const rect = workspaceRef.current.getBoundingClientRect();
            const targetCell = pixelsToGrid(
              prev.currentX,
              prev.currentY,
              rect.width,
              rect.height
            );
            moveIcon(
              prev.moduleId,
              targetCell,
              resolvedPositions[prev.moduleId]
            );
          }
        }
        return null;
      });
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [dragState !== null, moveIcon, pinToTaskbar, resolvedPositions]);

  useEffect(() => {
    if (!selectionBox) {
      return;
    }

    function handlePointerMove(event: PointerEvent) {
      const workspaceRect = workspaceRef.current?.getBoundingClientRect();
      if (!workspaceRect) {
        return;
      }

      const clampedX = Math.min(
        workspaceRect.width,
        Math.max(0, event.clientX - workspaceRect.left)
      );
      const clampedY = Math.min(
        workspaceRect.height,
        Math.max(0, event.clientY - workspaceRect.top)
      );

      setSelectionBox((prev) => {
        if (!prev) {
          return null;
        }
        const left = Math.min(prev.startX, clampedX);
        const top = Math.min(prev.startY, clampedY);
        const right = Math.max(prev.startX, clampedX);
        const bottom = Math.max(prev.startY, clampedY);

        if (right - left >= 4 || bottom - top >= 4) {
          const intersectingShortcuts = desktopShortcuts
            .filter((shortcut) => {
              const pos = resolvedPositions[shortcut.id] ?? { col: 0, row: 0 };
              const coords = gridToPixels(
                pos,
                workspaceSize.width,
                workspaceSize.height
              );
              const iconRight = coords.x + 88;
              const iconBottom = coords.y + 82;
              return (
                coords.x < right &&
                iconRight > left &&
                coords.y < bottom &&
                iconBottom > top
              );
            })
            .map((shortcut) => shortcut.id);

          const entryPosMap = resolvedEntryPositionsRef.current;
          const intersectingEntries = desktopEntries
            .filter((entry) => {
              const pos = entryPosMap[entry.path] ?? { col: 1, row: 0 };
              const coords = gridToPixels(
                pos,
                workspaceSize.width,
                workspaceSize.height
              );
              const iconRight = coords.x + 88;
              const iconBottom = coords.y + 82;
              return (
                coords.x < right &&
                iconRight > left &&
                coords.y < bottom &&
                iconBottom > top
              );
            })
            .map((entry) => entry.path);

          setSelectedIcons(intersectingShortcuts);
          setSelectedEntryPaths(intersectingEntries);
        }

        return {
          ...prev,
          currentX: clampedX,
          currentY: clampedY,
        };
      });
    }

    function handlePointerUp() {
      setSelectionBox(null);
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [
    selectionBox !== null,
    desktopShortcuts,
    desktopEntries,
    resolvedPositions,
    workspaceSize,
  ]);

  useEffect(() => {
    if (!startMenuOpen) {
      return;
    }

    function handleOutsidePointerDown(event: PointerEvent) {
      const target = event.target as HTMLElement | null;
      if (!target) {
        return;
      }
      if (
        startMenuRef.current?.contains(target) ||
        startButtonRef.current?.contains(target) ||
        target.closest('[role="menu"]')
      ) {
        return;
      }
      setStartMenuOpen(false);
    }

    window.addEventListener('pointerdown', handleOutsidePointerDown, true);
    return () => {
      window.removeEventListener('pointerdown', handleOutsidePointerDown, true);
    };
  }, [startMenuOpen]);

  const { time, day } = formatSystemClock(now);

  function focusWindow(windowId: string) {
    setMinimizedIds((prev) => prev.filter((id) => id !== windowId));
    setZOrder((prev) => [...prev.filter((id) => id !== windowId), windowId]);
    setStartMenuOpen(false);
    setTaskbarMenuPos(null);
    setDesktopMenuPos(null);
    setExplorerPreviewAnchor(null);
  }

  function openExplorerWindow(
    section: ExplorerSection,
    path?: string,
    initialTitle?: string
  ) {
    if (section === 'trash') {
      const existingTrashId = openOrder.find(
        (id) =>
          (id === 'explorer' || id.startsWith('explorer-')) &&
          explorerInstances[id]?.launchSection.section === 'trash'
      );
      if (existingTrashId) {
        focusWindow(existingTrashId);
        setSelectedIcons(['trash']);
        return;
      }
    }

    explorerSeqRef.current += 1;
    const windowId = `explorer-${Date.now()}-${explorerSeqRef.current}`;
    const fallbackTitle =
      section === 'trash'
        ? t('Recycle Bin', 'Lixeira')
        : section === 'fileserver'
        ? 'File Server'
        : section === 'directory' && path
        ? path.split('/').filter(Boolean).pop() ?? path
        : t('This PC', 'Este Computador');

    setExplorerInstances((prev) => ({
      ...prev,
      [windowId]: {
        windowId,
        locationTitle: initialTitle || fallbackTitle,
        launchSection: {
          section,
          path,
          nonce: Date.now(),
        },
      },
    }));
    setOpenOrder((prev) => [...prev, windowId]);
    focusWindow(windowId);
    setSelectedIcons([section === 'trash' ? 'trash' : 'explorer']);
  }

  function handleOpenModule(
    moduleId: OpnModuleId,
    launchParams?: { filePath?: string; preserveExplorerSection?: boolean }
  ) {
    if (moduleId === 'trash') {
      openExplorerWindow('trash', undefined, t('Recycle Bin', 'Lixeira'));
      return;
    }
    if (moduleId === 'explorer') {
      openExplorerWindow('this-pc', undefined, t('This PC', 'Este Computador'));
      return;
    }
    if (moduleId === 'notepad') {
      if (launchParams?.filePath) {
        setNotepadLaunchFile({
          path: launchParams.filePath,
          nonce: Date.now(),
        });
      } else if (!openOrder.includes('notepad')) {
        setNotepadLaunchFile(null);
      }
    }
    setOpenOrder((prev) => (prev.includes(moduleId) ? prev : [...prev, moduleId]));
    focusWindow(moduleId);
    setSelectedIcons([moduleId]);
    setStartMenuOpen(false);
    setTaskbarMenuPos(null);
    setDesktopMenuPos(null);
  }

  const [notepadLaunchFile, setNotepadLaunchFile] = useState<{
    path: string;
    nonce: number;
  } | null>(null);
  const explorerSeqRef = useRef(0);
  const [explorerInstances, setExplorerInstances] = useState<
    Record<
      string,
      {
        windowId: string;
        locationTitle: string;
        launchSection: {
          section: ExplorerSection;
          path?: string;
          nonce: number;
        };
      }
    >
  >({});
  const [explorerPreviewAnchor, setExplorerPreviewAnchor] = useState<{
    left: number;
  } | null>(null);
  const explorerPreviewTimerRef = useRef<number | null>(null);
  const explorerPreviewOpenTimerRef = useRef<number | null>(null);
  const [trashHasItems, setTrashHasItems] = useState(false);
  const [confirmEmptyTrashOpen, setConfirmEmptyTrashOpen] = useState(false);
  const [emptyingTrash, setEmptyingTrash] = useState(false);
  const [entryPropertiesPath, setEntryPropertiesPath] = useState<string | null>(null);

  const resolvedEntryPositionsRef = useRef<Record<string, GridPosition>>({});
  const loadDesktopFolderEntries = useCallback(async () => {
    try {
      const res = await fetchUserFolder('desktop', session?.username);
      setDesktopFolderPath(res.currentPath);
      setDesktopEntries(res.entries);
    } catch {
      // Ignore if backend is offline
    }
  }, [session?.username]);

  useEffect(() => {
    void loadDesktopFolderEntries();
    const handleFsChanged = () => {
      void loadDesktopFolderEntries();
    };
    window.addEventListener('opnserver:desktop-fs-changed', handleFsChanged);
    return () =>
      window.removeEventListener(
        'opnserver:desktop-fs-changed',
        handleFsChanged
      );
  }, [loadDesktopFolderEntries]);

  useEffect(() => {
    if (!entryRenameTarget) return;
    const timer = window.setTimeout(() => {
      const input = entryRenameInputRef.current;
      if (!input) return;
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
      input.focus();
      if (!entryRenameTarget.isDirectory) {
        const lastDot = entryRenameTarget.name.lastIndexOf('.');
        if (lastDot > 0) {
          input.setSelectionRange(0, lastDot);
          return;
        }
      }
      input.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [entryRenameTarget]);

  useEffect(() => {
    const input = entryRenameInputRef.current;
    if (input) {
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    }
  }, [entryRenameInput]);

  const commitDesktopEntryRename = useCallback(async () => {
    if (entryRenameLockRef.current || !entryRenameTarget) return;
    entryRenameLockRef.current = true;
    const trimmed = entryRenameInput.trim();
    if (!trimmed || trimmed === entryRenameTarget.name) {
      setEntryRenameTarget(null);
      return;
    }
    try {
      const res = await renameExplorerEntry(entryRenameTarget.path, trimmed);
      setDesktopEntryPositions((prev) => {
        const existingPos = prev[entryRenameTarget.path];
        if (!existingPos) return prev;
        const next = { ...prev };
        delete next[entryRenameTarget.path];
        next[res.path] = existingPos;
        return next;
      });
      setEntryRenameTarget(null);
      await loadDesktopFolderEntries();
      window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
    } catch {
      setEntryRenameTarget(null);
    }
  }, [entryRenameInput, entryRenameTarget, loadDesktopFolderEntries]);

  const resolvedEntryPositions = useMemo(() => {
    const { maxCol, maxRow } = getGridBounds(
      workspaceSize.width,
      workspaceSize.height
    );
    const occupied = new Set<string>(
      Object.values(resolvedPositions)
        .filter((pos): pos is GridPosition => Boolean(pos))
        .map((pos) => `${pos.col}:${pos.row}`)
    );
    const resolved: Record<string, GridPosition> = {};
    const deferred: ExplorerEntry[] = [];

    for (const entry of desktopEntries) {
      const saved = desktopEntryPositions[entry.path];
      if (
        saved &&
        saved.col >= 0 &&
        saved.col <= maxCol &&
        saved.row >= 0 &&
        saved.row <= maxRow &&
        !occupied.has(`${saved.col}:${saved.row}`)
      ) {
        resolved[entry.path] = saved;
        occupied.add(`${saved.col}:${saved.row}`);
      } else {
        deferred.push(entry);
      }
    }

    for (const entry of deferred) {
      const defaultPos =
        entry.name === 'log-install.txt'
          ? { col: 0, row: Math.max(0, maxRow - 1) }
          : { col: 1, row: 0 };
      const desired = desktopEntryPositions[entry.path] ?? defaultPos;
      const free = findNearestFreeCell(desired, occupied, maxCol, maxRow);
      resolved[entry.path] = free;
      occupied.add(`${free.col}:${free.row}`);
    }

    return resolved;
  }, [
    desktopEntries,
    desktopEntryPositions,
    resolvedPositions,
    workspaceSize.height,
    workspaceSize.width,
  ]);

  resolvedEntryPositionsRef.current = resolvedEntryPositions;

  const deleteSelectedDesktopItems = useCallback(
    async (fallbackShortcutId?: OpnModuleId, fallbackEntryPath?: string) => {
      const clickedInSelection =
        (fallbackShortcutId && selectedIcons.includes(fallbackShortcutId)) ||
        (fallbackEntryPath && selectedEntryPaths.includes(fallbackEntryPath));
      const useCurrentSelection =
        (!fallbackShortcutId && !fallbackEntryPath) || clickedInSelection;

      const shortcutIdsToRemove = (
        useCurrentSelection
          ? selectedIcons
          : fallbackShortcutId
          ? [fallbackShortcutId]
          : []
      ).filter((id) => id !== 'trash');

      const entryPathsToDelete = useCurrentSelection
        ? selectedEntryPaths
        : fallbackEntryPath
        ? [fallbackEntryPath]
        : [];

      const entriesToDelete = desktopEntries.filter(
        (entry) => entryPathsToDelete.includes(entry.path) && !entry.protected
      );

      if (shortcutIdsToRemove.length > 0) {
        removeDesktopShortcuts(shortcutIdsToRemove);
      }

      if (entriesToDelete.length > 0) {
        for (const target of entriesToDelete) {
          await deleteExplorerEntry(target.path, false);
        }
        await loadDesktopFolderEntries();
        const trashRes = await listTrashEntries();
        setTrashHasItems(trashRes.items.length > 0);
        window.dispatchEvent(
          new CustomEvent('opnserver:trash-changed', {
            detail: { count: trashRes.items.length },
          })
        );
        window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
      }

      setSelectedIcons([]);
      setSelectedEntryPaths([]);
    },
    [
      desktopEntries,
      loadDesktopFolderEntries,
      removeDesktopShortcuts,
      selectedEntryPaths,
      selectedIcons,
    ]
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Delete') return;
      if (entryRenameTarget || pendingNewFolder) return;
      if (selectedIcons.length === 0 && selectedEntryPaths.length === 0) return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (focusedWindowId !== null) return;
      event.preventDefault();
      void deleteSelectedDesktopItems().catch(() => {});
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    deleteSelectedDesktopItems,
    entryRenameTarget,
    focusedWindowId,
    pendingNewFolder,
    selectedEntryPaths.length,
    selectedIcons.length,
  ]);

  useEffect(() => {
    if (!pendingNewFolder) return;
    const timer = window.setTimeout(() => {
      const input = pendingNewFolderRef.current;
      if (!input) return;
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
      input.focus();
      input.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pendingNewFolder]);

  useEffect(() => {
    const input = pendingNewFolderRef.current;
    if (input) {
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    }
  }, [pendingNewFolderInput]);

  const startInlineNewFolder = useCallback(
    (clickX?: number, clickY?: number) => {
      const existingNames = new Set(
        desktopEntries.map((entry) => entry.name.toLowerCase())
      );
      const baseFolderName = t('New folder', 'Nova pasta');
      let defaultName = baseFolderName;
      let counter = 2;
      while (existingNames.has(defaultName.toLowerCase())) {
        defaultName = `${baseFolderName} (${counter})`;
        counter += 1;
      }

      const { maxCol, maxRow } = getGridBounds(
        workspaceSize.width,
        workspaceSize.height
      );
      const occupied = new Set<string>([
        ...Object.values(resolvedPositions)
          .filter((pos): pos is GridPosition => Boolean(pos))
          .map((pos) => `${pos.col}:${pos.row}`),
        ...Object.values(resolvedEntryPositions).map(
          (pos) => `${pos.col}:${pos.row}`
        ),
      ]);
      const rect = workspaceRef.current?.getBoundingClientRect();
      const desired =
        typeof clickX === 'number' && typeof clickY === 'number' && rect
          ? pixelsToGrid(
              clickX - rect.left,
              clickY - rect.top,
              rect.width,
              rect.height
            )
          : { col: 1, row: 0 };
      const freePos = findNearestFreeCell(desired, occupied, maxCol, maxRow);

      pendingNewFolderLockRef.current = false;
      setSelectedIcons([]);
      setSelectedEntryPaths([]);
      setPendingNewFolder({ parentPath: desktopFolderPath, gridPos: freePos });
      setPendingNewFolderInput(defaultName);
    },
    [
      desktopEntries,
      desktopFolderPath,
      resolvedEntryPositions,
      resolvedPositions,
      t,
      workspaceSize.height,
      workspaceSize.width,
    ]
  );

  const commitInlineNewFolder = useCallback(async () => {
    if (pendingNewFolderLockRef.current || !pendingNewFolder) return;
    pendingNewFolderLockRef.current = true;
    const trimmed = pendingNewFolderInput.trim();
    if (!trimmed) {
      setPendingNewFolder(null);
      return;
    }
    try {
      const created = await createExplorerFolder({
        parentPath: pendingNewFolder.parentPath,
        folderName: trimmed,
      });
      setDesktopEntryPositions((prev) => ({
        ...prev,
        [created.path]: pendingNewFolder.gridPos,
      }));
      setPendingNewFolder(null);
      setSelectedEntryPaths([created.path]);
      await loadDesktopFolderEntries();
      window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
    } catch {
      setPendingNewFolder(null);
    }
  }, [
    loadDesktopFolderEntries,
    pendingNewFolder,
    pendingNewFolderInput,
  ]);

  const createDesktopTextFile = useCallback(
    async (clickX?: number, clickY?: number) => {
      if (!desktopFolderPath) return;
      const existingNames = new Set(
        desktopEntries.map((entry) => entry.name.toLowerCase())
      );
      const baseFileName = t('New Text Document', 'Novo Documento de Texto');
      let fileName = `${baseFileName}.txt`;
      let counter = 2;
      while (existingNames.has(fileName.toLowerCase())) {
        fileName = `${baseFileName} (${counter}).txt`;
        counter += 1;
      }

      const { maxCol, maxRow } = getGridBounds(
        workspaceSize.width,
        workspaceSize.height
      );
      const occupied = new Set<string>([
        ...Object.values(resolvedPositions)
          .filter((pos): pos is GridPosition => Boolean(pos))
          .map((pos) => `${pos.col}:${pos.row}`),
        ...Object.values(resolvedEntryPositions).map(
          (pos) => `${pos.col}:${pos.row}`
        ),
      ]);
      const rect = workspaceRef.current?.getBoundingClientRect();
      const desired =
        typeof clickX === 'number' && typeof clickY === 'number' && rect
          ? pixelsToGrid(
              clickX - rect.left,
              clickY - rect.top,
              rect.width,
              rect.height
            )
          : { col: 1, row: 0 };
      const freePos = findNearestFreeCell(desired, occupied, maxCol, maxRow);

      const sep = desktopFolderPath.endsWith('/') ? '' : '/';
      const targetPath = `${desktopFolderPath}${sep}${fileName}`;
      try {
        const res = await saveServerTextFile({
          path: targetPath,
          content: '',
          lineEnding: 'LF',
        });
        setDesktopEntryPositions((prev) => ({
          ...prev,
          [res.path]: freePos,
        }));
        setSelectedIcons([]);
        setSelectedEntryPaths([res.path]);
        await loadDesktopFolderEntries();
        window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
      } catch {
        // Ignore errors
      }
    },
    [
      desktopEntries,
      desktopFolderPath,
      loadDesktopFolderEntries,
      resolvedEntryPositions,
      resolvedPositions,
      setDesktopEntryPositions,
      t,
      workspaceSize.height,
      workspaceSize.width,
    ]
  );

  useEffect(() => {
    if (!entryDragState) return;
    function handlePointerMove(event: PointerEvent) {
      const workspaceRect = workspaceRef.current?.getBoundingClientRect();
      setEntryDragState((prev) => {
        if (!prev) return null;
        const deltaX = event.clientX - prev.startX;
        const deltaY = event.clientY - prev.startY;
        const movedEnough =
          prev.isDragging || Math.hypot(deltaX, deltaY) >= DRAG_THRESHOLD_PX;
        return {
          ...prev,
          currentX: workspaceRect
            ? event.clientX - workspaceRect.left - prev.offsetX
            : prev.currentX,
          currentY: workspaceRect
            ? event.clientY - workspaceRect.top - prev.offsetY
            : prev.currentY,
          isDragging: movedEnough,
        };
      });
    }
    function handlePointerUp() {
      setEntryDragState((prev) => {
        if (!prev) return null;
        if (prev.isDragging && workspaceRef.current) {
          const rect = workspaceRef.current.getBoundingClientRect();
          const targetCell = pixelsToGrid(
            prev.currentX,
            prev.currentY,
            rect.width,
            rect.height
          );
          setDesktopEntryPositions((old) => ({
            ...old,
            [prev.path]: targetCell,
          }));
        }
        return null;
      });
    }
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [entryDragState !== null]);

  useEffect(() => {
    const syncTrash = () => {
      void listTrashEntries()
        .then((res) => setTrashHasItems(res.items.length > 0))
        .catch(() => {});
    };
    syncTrash();
    const handleTrashEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ count?: number }>).detail;
      if (typeof detail?.count === 'number') {
        setTrashHasItems(detail.count > 0);
      } else {
        syncTrash();
      }
    };
    window.addEventListener('opnserver:trash-changed', handleTrashEvent);
    return () =>
      window.removeEventListener('opnserver:trash-changed', handleTrashEvent);
  }, []);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    Boolean(typeof document !== 'undefined' && document.fullscreenElement)
  );
  const [showWatermark, setShowWatermark] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem('opnserver.desktop.watermark.v1');
      return stored === null ? true : stored !== '0';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    let cancelled = false;
    fetchAppearanceSettings()
      .then((res) => {
        if (!cancelled && typeof res.showWatermark === 'boolean') {
          setShowWatermark(res.showWatermark);
          try {
            window.localStorage.setItem(
              'opnserver.desktop.watermark.v1',
              res.showWatermark ? '1' : '0'
            );
          } catch {
            // Ignore storage errors
          }
        }
      })
      .catch(() => {});

    function handleWatermarkUpdate(event: Event) {
      const custom = event as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setShowWatermark(custom.detail);
        try {
          window.localStorage.setItem(
            'opnserver.desktop.watermark.v1',
            custom.detail ? '1' : '0'
          );
        } catch {
          // Ignore storage errors
        }
      }
    }
    window.addEventListener('opnserver:watermark-updated', handleWatermarkUpdate);
    return () => {
      cancelled = true;
      window.removeEventListener(
        'opnserver:watermark-updated',
        handleWatermarkUpdate
      );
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

  function handleToggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  function handleShowDesktop() {
    setMinimizedIds(openOrder);
    setTaskbarMenuPos(null);
  }

  const openExplorerIds = useMemo(
    () => openOrder.filter((id) => id === 'explorer' || id.startsWith('explorer-')),
    [openOrder]
  );

  function cancelExplorerPreviewTimers() {
    if (explorerPreviewTimerRef.current !== null) {
      window.clearTimeout(explorerPreviewTimerRef.current);
      explorerPreviewTimerRef.current = null;
    }
    if (explorerPreviewOpenTimerRef.current !== null) {
      window.clearTimeout(explorerPreviewOpenTimerRef.current);
      explorerPreviewOpenTimerRef.current = null;
    }
  }

  function cancelExplorerPreviewClose() {
    if (explorerPreviewTimerRef.current !== null) {
      window.clearTimeout(explorerPreviewTimerRef.current);
      explorerPreviewTimerRef.current = null;
    }
  }

  function scheduleExplorerPreviewClose() {
    cancelExplorerPreviewTimers();
    explorerPreviewTimerRef.current = window.setTimeout(() => {
      setExplorerPreviewAnchor(null);
    }, 180);
  }

  function handleMinimizeWindow(windowId: string) {
    setMinimizedIds((prev) =>
      prev.includes(windowId) ? prev : [...prev, windowId]
    );
  }

  function handleCloseWindow(windowId: string) {
    setOpenOrder((prev) => prev.filter((id) => id !== windowId));
    setZOrder((prev) => prev.filter((id) => id !== windowId));
    setMinimizedIds((prev) => prev.filter((id) => id !== windowId));
    if (windowId === 'notepad') {
      setNotepadLaunchFile(null);
    }
    if (windowId === 'explorer' || windowId.startsWith('explorer-')) {
      setExplorerInstances((prev) => {
        const next = { ...prev };
        delete next[windowId];
        return next;
      });
    }
  }

  function handleCloseAllExplorerWindows() {
    setOpenOrder((prev) =>
      prev.filter((id) => id !== 'explorer' && !id.startsWith('explorer-'))
    );
    setZOrder((prev) =>
      prev.filter((id) => id !== 'explorer' && !id.startsWith('explorer-'))
    );
    setMinimizedIds((prev) =>
      prev.filter((id) => id !== 'explorer' && !id.startsWith('explorer-'))
    );
    setExplorerInstances({});
    setExplorerPreviewAnchor(null);
  }

  function handleTaskbarButtonClick(
    moduleId: OpnModuleId,
    buttonEl?: HTMLButtonElement | null
  ) {
    if (moduleId === 'explorer') {
      if (openExplorerIds.length === 0) {
        openExplorerWindow('this-pc', undefined, t('This PC', 'Este Computador'));
        return;
      }
      if (openExplorerIds.length === 1) {
        const onlyId = openExplorerIds[0];
        if (focusedWindowId === onlyId) {
          handleMinimizeWindow(onlyId);
        } else {
          focusWindow(onlyId);
        }
        return;
      }
      if (buttonEl) {
        const rect = buttonEl.getBoundingClientRect();
        const estWidth = Math.min(
          window.innerWidth - 24,
          openExplorerIds.length * 180 + 16
        );
        const idealLeft = rect.left + rect.width / 2 - estWidth / 2;
        const clampedLeft = Math.max(
          12,
          Math.min(window.innerWidth - estWidth - 12, idealLeft)
        );
        setExplorerPreviewAnchor((prev) => (prev ? null : { left: clampedLeft }));
        return;
      }
      const topExplorer =
        [...zOrder]
          .reverse()
          .find((id) => id === 'explorer' || id.startsWith('explorer-')) ??
        openExplorerIds[openExplorerIds.length - 1];
      focusWindow(topExplorer);
      return;
    }

    const isOpen = openOrder.includes(moduleId);
    if (!isOpen) {
      handleOpenModule(moduleId);
      return;
    }

    if (focusedWindowId === moduleId) {
      handleMinimizeWindow(moduleId);
    } else {
      focusWindow(moduleId);
    }
  }

  return (
    <div
      className={styles.desktop}
      style={{
        backgroundColor: '#0B1120',
        backgroundImage: wallpaperUrl ? `url("${wallpaperUrl}")` : undefined,
      }}
      onClick={() => {
        setStartMenuOpen(false);
        setTaskbarMenuPos(null);
        setDesktopMenuPos(null);
      }}
    >
      <main
        ref={workspaceRef}
        className={styles.workspace}
        onPointerDown={(event) => {
          if (event.button !== 0 || event.target !== event.currentTarget) {
            return;
          }
          const workspaceRect = event.currentTarget.getBoundingClientRect();
          const startX = event.clientX - workspaceRect.left;
          const startY = event.clientY - workspaceRect.top;
          setSelectedIcons([]);
          setSelectedEntryPaths([]);
          setStartMenuOpen(false);
          setTaskbarMenuPos(null);
          setDesktopMenuPos(null);
          setSelectionBox({
            startX,
            startY,
            currentX: startX,
            currentY: startY,
          });
        }}
        onContextMenu={(event) => {
          if (event.target !== event.currentTarget) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          setStartMenuOpen(false);
          setTaskbarMenuPos(null);
          const clampedX = Math.min(event.clientX, window.innerWidth - 245);
          const clampedY = Math.min(event.clientY, window.innerHeight - 170);
          setDesktopMenuPos({
            x: Math.max(8, clampedX),
            y: Math.max(8, clampedY),
          });
        }}
      >
        {desktopShortcuts.map((shortcut) => {
          const isBeingDragged =
            dragState?.moduleId === shortcut.id && dragState.isDragging;
          const gridPos = resolvedPositions[shortcut.id] ?? { col: 0, row: 0 };
          const coords = isBeingDragged
            ? { x: dragState.currentX, y: dragState.currentY }
            : gridToPixels(gridPos, workspaceSize.width, workspaceSize.height);
          const isSelected = selectedIcons.includes(shortcut.id);
          const isPinned = pinnedModules.includes(shortcut.id);

          return (
            <Menu key={shortcut.id} openOnContext>
              <MenuTrigger disableButtonEnhancement>
                <button
                  type="button"
                  title={getModuleTitle(shortcut, language)}
                  style={{
                    left: `${coords.x}px`,
                    top: `${coords.y}px`,
                    opacity:
                      desktopClipboard?.operation === 'cut' &&
                      desktopClipboard.moduleId === shortcut.id
                        ? 0.55
                        : undefined,
                  }}
                  className={`${styles.desktopShortcut} ${
                    isSelected ? styles.desktopShortcutSelected : ''
                  } ${isBeingDragged ? styles.desktopShortcutDragging : ''}`}
                  onPointerDown={(event) => {
                    if (event.button !== 0) {
                      return;
                    }
                    event.stopPropagation();
                    const buttonRect = event.currentTarget.getBoundingClientRect();
                    if (event.ctrlKey || event.metaKey) {
                      setSelectedIcons((prev) =>
                        prev.includes(shortcut.id)
                          ? prev.filter((id) => id !== shortcut.id)
                          : [...prev, shortcut.id]
                      );
                    } else if (!selectedIcons.includes(shortcut.id)) {
                      setSelectedIcons([shortcut.id]);
                      setSelectedEntryPaths([]);
                    }
                    setStartMenuOpen(false);
                    setTaskbarMenuPos(null);
                    setDragState({
                      moduleId: shortcut.id,
                      startX: event.clientX,
                      startY: event.clientY,
                      currentX: coords.x,
                      currentY: coords.y,
                      offsetX: event.clientX - buttonRect.left,
                      offsetY: event.clientY - buttonRect.top,
                      isDragging: false,
                      overTaskbar: false,
                    });
                  }}
                  onContextMenu={() => {
                    if (!selectedIcons.includes(shortcut.id)) {
                      setSelectedIcons([shortcut.id]);
                      setSelectedEntryPaths([]);
                    }
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                  }}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    handleOpenModule(shortcut.id);
                  }}
                >
                  <ModuleIcon
                    module={shortcut}
                    size={38}
                    className={styles.shortcutIcon}
                    trashHasItems={
                      shortcut.id === 'trash' ? trashHasItems : false
                    }
                  />
                  <span className={styles.shortcutLabel}>
                    {getModuleTitle(shortcut, language)}
                  </span>
                </button>
              </MenuTrigger>
              <MenuPopover
                style={{
                  backgroundColor: '#F9F9F9',
                  border: '1px solid #D4D4D4',
                  borderRadius: '4px',
                  padding: '4px',
                  minWidth: '195px',
                }}
              >
                <MenuList>
                  <MenuItem
                    style={{ fontWeight: 600, fontSize: '12.5px' }}
                    onClick={() => handleOpenModule(shortcut.id)}
                  >
                    {t('Open', 'Abrir')}
                  </MenuItem>
                  {shortcut.id === 'trash' ? (
                    <>
                      <MenuDivider />
                      <MenuItem
                        style={{ fontSize: '12.5px' }}
                        disabled={!trashHasItems}
                        onClick={() => setConfirmEmptyTrashOpen(true)}
                      >
                        {t('Empty Recycle Bin', 'Esvaziar Lixeira')}
                      </MenuItem>
                    </>
                  ) : (
                    <>
                      <MenuDivider />
                      <MenuItem
                        style={{ fontSize: '12.5px' }}
                        onClick={() =>
                          isPinned
                            ? unpinFromTaskbar(shortcut.id)
                            : pinToTaskbar(shortcut.id)
                        }
                      >
                        {isPinned
                          ? t('Unpin from taskbar', 'Desafixar da barra de tarefas')
                          : t('Pin to taskbar', 'Fixar na barra de tarefas')}
                      </MenuItem>
                      <MenuDivider />
                      <MenuItem
                        style={{ fontSize: '12.5px' }}
                        onClick={() =>
                          setDesktopClipboard({
                            operation: 'cut',
                            moduleId: shortcut.id,
                            title: getModuleTitle(shortcut, language),
                          })
                        }
                      >
                        {t('Cut', 'Recortar')}
                      </MenuItem>
                      <MenuItem
                        style={{ fontSize: '12.5px' }}
                        onClick={() =>
                          setDesktopClipboard({
                            operation: 'copy',
                            moduleId: shortcut.id,
                            title: getModuleTitle(shortcut, language),
                          })
                        }
                      >
                        {t('Copy', 'Copiar')}
                      </MenuItem>
                      <MenuDivider />
                      <MenuItem
                        style={{ fontSize: '12.5px' }}
                        onClick={() => {
                          void deleteSelectedDesktopItems(shortcut.id).catch(
                            () => {}
                          );
                        }}
                      >
                        {selectedIcons.filter((id) => id !== 'trash').length +
                          selectedEntryPaths.length >
                          1 && selectedIcons.includes(shortcut.id)
                          ? t(
                              `Delete selected (${
                                selectedIcons.filter((id) => id !== 'trash')
                                  .length + selectedEntryPaths.length
                              })`,
                              `Excluir selecionados (${
                                selectedIcons.filter((id) => id !== 'trash')
                                  .length + selectedEntryPaths.length
                              })`
                            )
                          : t('Remove shortcut', 'Remover atalho')}
                      </MenuItem>
                    </>
                  )}
                </MenuList>
              </MenuPopover>
            </Menu>
          );
        })}

        {desktopEntries.map((entry) => {
          const isBeingDragged =
            entryDragState?.path === entry.path && entryDragState.isDragging;
          const gridPos = resolvedEntryPositions[entry.path] ?? {
            col: 1,
            row: 0,
          };
          const coords = isBeingDragged
            ? { x: entryDragState.currentX, y: entryDragState.currentY }
            : gridToPixels(
                gridPos,
                workspaceSize.width,
                workspaceSize.height
              );
          const isSelected = selectedEntryPaths.includes(entry.path);
          const isRenaming = entryRenameTarget?.path === entry.path;

          const openEntry = () => {
            if (entry.isDirectory) {
              openExplorerWindow('directory', entry.path, entry.name);
            } else {
              handleOpenModule('notepad', { filePath: entry.path });
            }
          };

          return (
            <Menu key={entry.path} openOnContext>
              <MenuTrigger disableButtonEnhancement>
                <button
                  type="button"
                  title={entry.name}
                  style={{
                    left: `${coords.x}px`,
                    top: `${coords.y}px`,
                  }}
                  className={`${styles.desktopShortcut} ${
                    isSelected ? styles.desktopShortcutSelected : ''
                  } ${isBeingDragged ? styles.desktopShortcutDragging : ''}`}
                  onPointerDown={(event) => {
                    if (event.button !== 0 || isRenaming) return;
                    event.stopPropagation();
                    const buttonRect =
                      event.currentTarget.getBoundingClientRect();
                    if (event.ctrlKey || event.metaKey) {
                      setSelectedEntryPaths((prev) =>
                        prev.includes(entry.path)
                          ? prev.filter((p) => p !== entry.path)
                          : [...prev, entry.path]
                      );
                    } else if (!selectedEntryPaths.includes(entry.path)) {
                      setSelectedEntryPaths([entry.path]);
                      setSelectedIcons([]);
                    }
                    setStartMenuOpen(false);
                    setTaskbarMenuPos(null);
                    setEntryDragState({
                      path: entry.path,
                      startX: event.clientX,
                      startY: event.clientY,
                      currentX: coords.x,
                      currentY: coords.y,
                      offsetX: event.clientX - buttonRect.left,
                      offsetY: event.clientY - buttonRect.top,
                      isDragging: false,
                    });
                  }}
                  onContextMenu={() => {
                    if (!selectedEntryPaths.includes(entry.path)) {
                      setSelectedEntryPaths([entry.path]);
                      setSelectedIcons([]);
                    }
                  }}
                  onClick={(event) => event.stopPropagation()}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    if (!isRenaming) openEntry();
                  }}
                >
                  {entry.isDirectory ? (
                    <Win11FolderIcon size={38} />
                  ) : (
                    <Win11TextFileIcon size={38} />
                  )}
                  {isRenaming ? (
                    <textarea
                      ref={entryRenameInputRef}
                      rows={1}
                      value={entryRenameInput}
                      className={styles.desktopRenameTextarea}
                      onChange={(event) =>
                        setEntryRenameInput(
                          event.target.value.replace(/[\r\n]+/g, '')
                        )
                      }
                      onBlur={() => {
                        void commitDesktopEntryRename();
                      }}
                      onClick={(event) => event.stopPropagation()}
                      onDoubleClick={(event) => event.stopPropagation()}
                      onMouseDown={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                      onContextMenu={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          void commitDesktopEntryRename();
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          entryRenameLockRef.current = true;
                          setEntryRenameTarget(null);
                        }
                      }}
                    />
                  ) : (
                    <span className={styles.shortcutLabel}>{entry.name}</span>
                  )}
                </button>
              </MenuTrigger>
              <MenuPopover
                style={{
                  backgroundColor: '#F9F9F9',
                  border: '1px solid #D4D4D4',
                  borderRadius: '4px',
                  padding: '4px',
                  minWidth: '195px',
                }}
              >
                <MenuList>
                  <MenuItem
                    style={{ fontWeight: 600, fontSize: '12.5px' }}
                    onClick={openEntry}
                  >
                    {t('Open', 'Abrir')}
                  </MenuItem>
                  {!entry.protected && (
                    <>
                      <MenuDivider />
                      <MenuItem
                        style={{ fontSize: '12.5px' }}
                        onClick={() => {
                          entryRenameLockRef.current = false;
                          setEntryRenameTarget(entry);
                          setEntryRenameInput(entry.name);
                        }}
                      >
                        {t('Rename', 'Renomear')}
                      </MenuItem>
                      <MenuItem
                        style={{ fontSize: '12.5px' }}
                        onClick={() => {
                          void deleteSelectedDesktopItems(
                            undefined,
                            entry.path
                          ).catch(() => {});
                        }}
                      >
                        {selectedIcons.filter((id) => id !== 'trash').length +
                          selectedEntryPaths.length >
                          1 && selectedEntryPaths.includes(entry.path)
                          ? t(
                              `Delete selected (${
                                selectedIcons.filter((id) => id !== 'trash')
                                  .length + selectedEntryPaths.length
                              })`,
                              `Excluir selecionados (${
                                selectedIcons.filter((id) => id !== 'trash')
                                  .length + selectedEntryPaths.length
                              })`
                            )
                          : t('Delete', 'Excluir')}
                      </MenuItem>
                    </>
                  )}
                  <MenuDivider />
                  <MenuItem
                    style={{ fontSize: '12.5px' }}
                    onClick={() => setEntryPropertiesPath(entry.path)}
                  >
                    {t('Properties', 'Propriedades')}
                  </MenuItem>
                </MenuList>
              </MenuPopover>
            </Menu>
          );
        })}

        {pendingNewFolder &&
          (() => {
            const coords = gridToPixels(
              pendingNewFolder.gridPos,
              workspaceSize.width,
              workspaceSize.height
            );
            return (
              <div
                style={{
                  left: `${coords.x}px`,
                  top: `${coords.y}px`,
                }}
                className={`${styles.desktopShortcut} ${styles.desktopShortcutSelected}`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
              >
                <Win11FolderIcon size={38} />
                <textarea
                  ref={pendingNewFolderRef}
                  rows={1}
                  value={pendingNewFolderInput}
                  className={styles.desktopRenameTextarea}
                  onChange={(event) =>
                    setPendingNewFolderInput(
                      event.target.value.replace(/[\r\n]+/g, '')
                    )
                  }
                  onBlur={() => {
                    void commitInlineNewFolder();
                  }}
                  onClick={(event) => event.stopPropagation()}
                  onMouseDown={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                  onContextMenu={(event) => event.stopPropagation()}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void commitInlineNewFolder();
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      pendingNewFolderLockRef.current = true;
                      setPendingNewFolder(null);
                    }
                  }}
                />
              </div>
            );
          })()}

        {selectionBox && (
          <div
            className={styles.selectionBox}
            style={{
              left: `${Math.min(selectionBox.startX, selectionBox.currentX)}px`,
              top: `${Math.min(selectionBox.startY, selectionBox.currentY)}px`,
              width: `${Math.abs(selectionBox.currentX - selectionBox.startX)}px`,
              height: `${Math.abs(selectionBox.currentY - selectionBox.startY)}px`,
            }}
          />
        )}

        {openOrder.map((windowId, cascadeIndex) => {
          const isExplorerWin =
            windowId === 'explorer' || windowId.startsWith('explorer-');
          const resolvedModuleId: OpnModuleId = isExplorerWin
            ? 'explorer'
            : (windowId as OpnModuleId);
          const mod = OPN_MODULES.find((item) => item.id === resolvedModuleId);
          if (!mod) {
            return null;
          }
          const stackPosition = zOrder.indexOf(windowId);
          const zIndex = 200 + (stackPosition >= 0 ? stackPosition : 0);
          const explorerInst = isExplorerWin
            ? explorerInstances[windowId]
            : undefined;

          return (
            <ModuleWindow
              key={windowId}
              module={mod}
              zIndex={zIndex}
              cascadeIndex={cascadeIndex}
              isFocused={focusedWindowId === windowId}
              isMinimized={minimizedIds.includes(windowId)}
              workspaceRef={workspaceRef}
              onFocus={() => focusWindow(windowId)}
              onMinimize={() => handleMinimizeWindow(windowId)}
              onClose={() => handleCloseWindow(windowId)}
              onOpenModule={handleOpenModule}
              notepadLaunchFile={
                mod.id === 'notepad' ? notepadLaunchFile : undefined
              }
              explorerLaunchSection={
                isExplorerWin ? explorerInst?.launchSection ?? null : undefined
              }
              titleOverride={
                isExplorerWin && explorerInst?.locationTitle
                  ? `${explorerInst.locationTitle} — ${getModuleTitle(mod, language)}`
                  : undefined
              }
              onExplorerLocationChange={
                isExplorerWin
                  ? (label) => {
                      setExplorerInstances((prev) => {
                        const cur = prev[windowId];
                        if (!cur || cur.locationTitle === label) return prev;
                        return {
                          ...prev,
                          [windowId]: { ...cur, locationTitle: label },
                        };
                      });
                    }
                  : undefined
              }
            />
          );
        })}
        {showWatermark && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              right: '18px',
              bottom: '12px',
              zIndex: 1,
              pointerEvents: 'none',
              userSelect: 'none',
              textAlign: 'right',
              color: 'rgba(255, 255, 255, 0.88)',
              textShadow:
                '0 1px 3px rgba(0, 0, 0, 0.75), 0 0 8px rgba(0, 0, 0, 0.35)',
              fontSize: '12px',
              lineHeight: '1.4',
            }}
          >
            <div style={{ fontWeight: 500 }}>OPNServer Ver. 1.0.0</div>
            <div>{t('Developed by: Andrelino Lima', 'Desenvolvido por: Andrelino Lima')}</div>
            <div>https://opnserver.com.br</div>
          </div>
        )}
      </main>

      {startMenuOpen && (
        <StartMenu
          menuRef={startMenuRef}
          username={session?.username ?? 'opnserver'}
          menuStyle={startMenuStyle}
          desktopShortcutIds={desktopShortcutIds}
          pinnedModules={pinnedModules}
          onSelectModule={handleOpenModule}
          onSendToDesktop={(moduleId) => addDesktopShortcut(moduleId)}
          onPinToTaskbar={(moduleId) => pinToTaskbar(moduleId)}
          onLockScreen={() => {
            setStartMenuOpen(false);
            setUnlockPassword('');
            setUnlockShowPassword(false);
            setUnlockError(null);
            setScreenLocked(true);
            void fetchAppearanceSettings()
              .then((res) => {
                if (res.lockWallpaperUrl) {
                  setLockWallpaperUrl(res.lockWallpaperUrl);
                }
              })
              .catch(() => {});
          }}
          onSwitchUser={() => {
            setStartMenuOpen(false);
            logout();
          }}
          onPowerAction={() => {
            setStartMenuOpen(false);
            handleOpenModule('system');
          }}
        />
      )}

      {desktopMenuPos && (
        <div
          className={styles.desktopContextMenu}
          style={{ left: `${desktopMenuPos.x}px`, top: `${desktopMenuPos.y}px` }}
          onClick={(event) => event.stopPropagation()}
        >
          <MenuList>
            <MenuItem
              icon={<ArrowClockwise20Regular />}
              onClick={() => {
                setDesktopMenuPos(null);
                void refreshDesktopState();
                void loadDesktopFolderEntries();
              }}
            >
              {t('Refresh', 'Atualizar')}
            </MenuItem>
            <MenuItem
              icon={<ClipboardPaste20Regular />}
              disabled={!desktopClipboard}
              onClick={() => {
                if (!desktopClipboard || !workspaceRef.current) {
                  setDesktopMenuPos(null);
                  return;
                }
                const rect = workspaceRef.current.getBoundingClientRect();
                const targetCell = pixelsToGrid(
                  desktopMenuPos.x - rect.left,
                  desktopMenuPos.y - rect.top,
                  rect.width,
                  rect.height
                );
                addDesktopShortcut(desktopClipboard.moduleId);
                moveIcon(desktopClipboard.moduleId, targetCell);
                if (desktopClipboard.operation === 'cut') {
                  setDesktopClipboard(null);
                }
                setDesktopMenuPos(null);
              }}
            >
              {desktopClipboard
                ? t(
                    `Paste (${desktopClipboard.title})`,
                    `Colar (${desktopClipboard.title})`
                  )
                : t('Paste', 'Colar')}
            </MenuItem>
            <MenuDivider />
            <MenuItem
              icon={<Image20Regular />}
              onClick={() => {
                setDesktopMenuPos(null);
                setDesktopWallpaperDialogOpen(true);
              }}
            >
              {t('Change wallpaper', 'Trocar papel de parede')}
            </MenuItem>
            <MenuItem
              icon={<FolderAdd20Regular />}
              onClick={() => {
                const menuX = desktopMenuPos.x;
                const menuY = desktopMenuPos.y;
                setDesktopMenuPos(null);
                startInlineNewFolder(menuX, menuY);
              }}
            >
              {t('New folder', 'Criar nova pasta')}
            </MenuItem>
            <MenuItem
              icon={<Win11TextFileIcon size={18} />}
              onClick={() => {
                const menuX = desktopMenuPos.x;
                const menuY = desktopMenuPos.y;
                setDesktopMenuPos(null);
                void createDesktopTextFile(menuX, menuY);
              }}
            >
              {t('New text document', 'Novo documento de texto')}
            </MenuItem>
            <MenuItem
              icon={<Settings20Regular />}
              onClick={() => handleOpenModule('system')}
            >
              {t('System settings', 'Configurações do sistema')}
            </MenuItem>
          </MenuList>
        </div>
      )}

      {taskbarMenuPos && (
        <div
          className={styles.taskbarContextMenu}
          style={{ left: `${taskbarMenuPos.x}px` }}
          onClick={(event) => event.stopPropagation()}
        >
          <MenuList>
            <MenuItem
              icon={<DataTrending20Regular />}
              onClick={() => handleOpenModule('task-manager')}
            >
              {t('Task Manager', 'Gerenciador de Tarefas')}
            </MenuItem>
            <MenuItem
              icon={<Desktop20Regular />}
              onClick={handleShowDesktop}
            >
              {t('Show desktop', 'Mostrar área de trabalho')}
            </MenuItem>
            <MenuItem
              icon={<Settings20Regular />}
              onClick={() => handleOpenModule('system')}
            >
              {t('Taskbar settings', 'Configurações da barra de tarefas')}
            </MenuItem>
          </MenuList>
        </div>
      )}

      {passwordAlertVisible && session && !session.initialPasswordChanged && (
        <aside
          role="status"
          aria-live="polite"
          className={styles.securityAlertToast}
          onClick={(event) => event.stopPropagation()}
        >
          <div className={styles.securityAlertHeader}>
            <div className={styles.securityAlertTitleRow}>
              <Warning20Filled style={{ color: '#D97706', flexShrink: 0 }} />
              <Text weight="semibold" size={200}>
                Aviso de Segurança — Senha Inicial
              </Text>
            </div>
            <Button
              size="small"
              appearance="subtle"
              aria-label="Fechar aviso"
              onClick={() => setPasswordAlertVisible(false)}
            >
              ×
            </Button>
          </div>
          <Text size={200} style={{ color: '#374151' }}>
            Você está usando a senha inicial do usuário{' '}
            <strong>{session.username}</strong>. Altere a senha assim que possível
            para proteger o servidor.
          </Text>
          <div className={styles.securityAlertActions}>
            <Button
              size="small"
              appearance="secondary"
              onClick={() => setPasswordAlertVisible(false)}
            >
              Lembrar em 5 min
            </Button>
            <Button
              size="small"
              appearance="primary"
              icon={<Key20Regular />}
              onClick={() => {
                setPasswordError(null);
                setPasswordFeedback(null);
                setChangePasswordOpen(true);
              }}
            >
              Alterar senha
            </Button>
          </div>
        </aside>
      )}

      <Dialog
        open={changePasswordOpen}
        onOpenChange={(_, data) => {
          if (!data.open) {
            setChangePasswordOpen(false);
          }
        }}
      >
        <DialogSurface onClick={(event) => event.stopPropagation()}>
          <DialogBody>
            <DialogTitle>
              {t('Change password for user opnserver', 'Alterar senha do usuário opnserver')}
            </DialogTitle>
            <DialogContent>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '6px' }}>
                <Text size={200}>
                  {t(
                    'This change will be applied directly to Samba 4 AD DC once the domain is provisioned.',
                    'Esta alteração será aplicada diretamente no Samba 4 AD DC assim que o domínio estiver provisionado.'
                  )}
                </Text>
                {passwordError && (
                  <MessageBar intent="warning">
                    <MessageBarBody>{passwordError}</MessageBarBody>
                  </MessageBar>
                )}
                {passwordFeedback && (
                  <MessageBar intent="success">
                    <MessageBarBody>{passwordFeedback}</MessageBarBody>
                  </MessageBar>
                )}
                <Input
                  type="password"
                  placeholder={t('Current password', 'Senha atual')}
                  value={currentPassword}
                  onChange={(_, d) => setCurrentPassword(d.value)}
                />
                <Input
                  type="password"
                  placeholder={t(
                    'New password (min. 8 chars, upper, lower, and number)',
                    'Nova senha (mín. 8 caracteres, maiúscula, minúscula e número)'
                  )}
                  value={newPassword}
                  onChange={(_, d) => setNewPassword(d.value)}
                />
                <Input
                  type="password"
                  placeholder={t('Confirm new password', 'Confirmar nova senha')}
                  value={confirmNewPassword}
                  onChange={(_, d) => setConfirmNewPassword(d.value)}
                />
              </div>
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setChangePasswordOpen(false)}
              >
                {t('Close', 'Fechar')}
              </Button>
              <Button
                appearance="primary"
                disabled={savingPassword}
                onClick={() => void handleSubmitPasswordChange()}
              >
                {savingPassword
                  ? t('Saving...', 'Salvando...')
                  : t('Change password', 'Alterar senha')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      <WindowsConfirmWindow
        open={confirmEmptyTrashOpen}
        title={t('Empty Recycle Bin', 'Esvaziar Lixeira')}
        message={t(
          'Are you sure you want to permanently delete all items from the Recycle Bin? This action cannot be undone.',
          'Tem certeza que deseja esvaziar a Lixeira e excluir permanentemente todos os itens? Esta ação não pode ser revertida.'
        )}
        confirmLabel={
          emptyingTrash
            ? t('Emptying...', 'Esvaziando...')
            : t('Yes', 'Sim')
        }
        cancelLabel={t('No', 'Não')}
        busy={emptyingTrash}
        onCancel={() => {
          if (!emptyingTrash) setConfirmEmptyTrashOpen(false);
        }}
        onConfirm={() => {
          setEmptyingTrash(true);
          void emptyTrash()
            .then(() => {
              setTrashHasItems(false);
              setConfirmEmptyTrashOpen(false);
              window.dispatchEvent(
                new CustomEvent('opnserver:trash-changed', {
                  detail: { count: 0 },
                })
              );
            })
            .catch(() => {
              setConfirmEmptyTrashOpen(false);
            })
            .finally(() => {
              setEmptyingTrash(false);
            });
        }}
      />

      <EntryPropertiesWindow
        targetPath={entryPropertiesPath}
        onClose={() => setEntryPropertiesPath(null)}
      />

      {explorerPreviewAnchor && openExplorerIds.length > 0 && (
        <div
          className={styles.taskbarPreviewWrapper}
          style={{ left: `${explorerPreviewAnchor.left}px` }}
          onMouseEnter={cancelExplorerPreviewClose}
          onMouseLeave={scheduleExplorerPreviewClose}
          onClick={(event) => event.stopPropagation()}
        >
          <div className={styles.taskbarPreviewPopup}>
            {openExplorerIds.map((winId) => {
              const inst = explorerInstances[winId];
              const label =
                inst?.locationTitle || t('This PC', 'Este Computador');
              const isCardFocused = focusedWindowId === winId;
              const isCardMinimized = minimizedIds.includes(winId);
              return (
                <div
                  key={winId}
                  role="button"
                  tabIndex={0}
                  className={`${styles.taskbarPreviewCard} ${
                    isCardFocused ? styles.taskbarPreviewCardActive : ''
                  }`}
                  onClick={() => focusWindow(winId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      focusWindow(winId);
                    }
                  }}
                >
                  <div className={styles.taskbarPreviewCardHeader}>
                    <div className={styles.taskbarPreviewCardTitle}>
                      <Win11FolderIcon size={16} />
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={label}
                      >
                        {label}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={styles.taskbarPreviewCloseBtn}
                      aria-label={t(`Close ${label}`, `Fechar ${label}`)}
                      title={t('Close', 'Fechar')}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleCloseWindow(winId);
                      }}
                    >
                      <Dismiss20Regular style={{ width: '14px', height: '14px' }} />
                    </button>
                  </div>
                  <div className={styles.taskbarPreviewThumb}>
                    <Win11FolderIcon size={26} />
                    <span
                      style={{
                        maxWidth: '100%',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {isCardMinimized
                        ? `${label} (${t('Minimized', 'Minimizado')})`
                        : label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <footer
        ref={taskbarRef}
        className={`${styles.taskbar} ${
          dragState?.overTaskbar ? styles.taskbarDropTarget : ''
        }`}
        onClick={(event) => {
          event.stopPropagation();
          setTaskbarMenuPos(null);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setStartMenuOpen(false);
          const clampedX = Math.min(event.clientX, window.innerWidth - 245);
          setTaskbarMenuPos({ x: Math.max(8, clampedX) });
        }}
      >
        <div className={styles.taskbarLeft}>
          <button
            ref={startButtonRef}
            type="button"
            className={`${styles.startButton} ${
              startMenuOpen ? styles.startButtonActive : ''
            }`}
            aria-label={t('Open Start menu', 'Abrir menu iniciar')}
            aria-expanded={startMenuOpen}
            onClick={() => setStartMenuOpen((prev) => !prev)}
          >
            <img
              src="/icons/icon-logo/icon-flow-square-32.svg"
              alt={t('Start', 'Iniciar')}
              className={styles.startIcon}
              draggable={false}
            />
          </button>

          {taskbarModules.map((mod) => {
            const isPinned = pinnedModules.includes(mod.id);
            const isExplorerGroup = mod.id === 'explorer';
            const isOpen = isExplorerGroup
              ? openExplorerIds.length > 0
              : openOrder.includes(mod.id);
            const isStacked = isExplorerGroup && openExplorerIds.length > 1;
            const isFocused = isExplorerGroup
              ? Boolean(
                  focusedWindowId &&
                    (focusedWindowId === 'explorer' ||
                      focusedWindowId.startsWith('explorer-'))
                )
              : focusedWindowId === mod.id;
            const modTitle = getModuleTitle(mod, language);

            const button = (
              <button
                key={mod.id}
                type="button"
                title={isOpen && isExplorerGroup ? undefined : modTitle}
                aria-pressed={isFocused}
                className={`${styles.taskbarAppButton} ${
                  isOpen ? styles.taskbarAppButtonOpen : ''
                } ${isFocused ? styles.taskbarAppButtonActive : ''} ${
                  isStacked
                    ? isFocused
                      ? styles.taskbarAppButtonStackedActive
                      : styles.taskbarAppButtonStacked
                    : ''
                }`}
                onClick={(event) => {
                  cancelExplorerPreviewTimers();
                  handleTaskbarButtonClick(mod.id, event.currentTarget);
                }}
                onMouseEnter={(event) => {
                  if (isExplorerGroup && openExplorerIds.length > 0) {
                    cancelExplorerPreviewTimers();
                    const rect = event.currentTarget.getBoundingClientRect();
                    const estWidth = Math.min(
                      window.innerWidth - 24,
                      openExplorerIds.length * 180 + 16
                    );
                    const idealLeft = rect.left + rect.width / 2 - estWidth / 2;
                    const clampedLeft = Math.max(
                      12,
                      Math.min(window.innerWidth - estWidth - 12, idealLeft)
                    );
                    if (explorerPreviewAnchor) {
                      setExplorerPreviewAnchor({ left: clampedLeft });
                    } else {
                      explorerPreviewOpenTimerRef.current = window.setTimeout(() => {
                        setExplorerPreviewAnchor({ left: clampedLeft });
                      }, 1000);
                    }
                  }
                }}
                onMouseLeave={() => {
                  if (isExplorerGroup) {
                    scheduleExplorerPreviewClose();
                  }
                }}
                onContextMenu={(event) => {
                  event.stopPropagation();
                  cancelExplorerPreviewTimers();
                  setTaskbarMenuPos(null);
                  setDesktopMenuPos(null);
                  setExplorerPreviewAnchor(null);
                }}
              >
                <ModuleIcon
                  module={mod}
                  size={22}
                  className={styles.taskbarIcon}
                />
                {isOpen && (
                  <Text size={200} weight={isFocused ? 'semibold' : 'regular'}>
                    {isStacked ? `${modTitle} (${openExplorerIds.length})` : modTitle}
                  </Text>
                )}
              </button>
            );

            if (!isPinned && !isOpen) {
              return button;
            }

            return (
              <Menu key={mod.id} openOnContext>
                <MenuTrigger disableButtonEnhancement>{button}</MenuTrigger>
                <MenuPopover>
                  <MenuList>
                    {isExplorerGroup && (
                      <MenuItem
                        icon={<FolderAdd20Regular />}
                        onClick={() =>
                          openExplorerWindow(
                            'this-pc',
                            undefined,
                            t('This PC', 'Este Computador')
                          )
                        }
                      >
                        {t('New window', 'Nova janela')}
                      </MenuItem>
                    )}
                    {isPinned && (
                      <MenuItem
                        icon={<PinOff20Regular />}
                        onClick={() => unpinFromTaskbar(mod.id)}
                      >
                        {t('Unpin from taskbar', 'Desafixar da barra de tarefas')}
                      </MenuItem>
                    )}
                    {isOpen && (
                      <MenuItem
                        icon={<Dismiss20Regular />}
                        onClick={() =>
                          isExplorerGroup
                            ? openExplorerIds.length > 1
                              ? handleCloseAllExplorerWindows()
                              : handleCloseWindow(openExplorerIds[0])
                            : handleCloseWindow(mod.id)
                        }
                      >
                        {isExplorerGroup && openExplorerIds.length > 1
                          ? t('Close all windows', 'Fechar todas as janelas')
                          : t('Close window', 'Fechar')}
                      </MenuItem>
                    )}
                  </MenuList>
                </MenuPopover>
              </Menu>
            );
          })}

          {dragState?.overTaskbar && (
            <Text size={200} weight="semibold" className={styles.taskbarPinHint}>
              {t('Drop to pin to taskbar', 'Solte para fixar na barra')}
            </Text>
          )}
        </div>

        <div className={styles.taskbarRight}>
          <Tooltip
            content={
              isFullscreen
                ? t('Exit full screen', 'Sair da tela cheia')
                : t('Enter full screen', 'Maximizar tela cheia')
            }
            relationship="label"
          >
            <button
              type="button"
              className={styles.trayButton}
              style={{ color: '#475569' }}
              aria-label={
                isFullscreen
                  ? t('Exit full screen', 'Sair da tela cheia')
                  : t('Enter full screen', 'Maximizar tela cheia')
              }
              onClick={handleToggleFullscreen}
            >
              {isFullscreen ? (
                <FullScreenMinimize20Regular />
              ) : (
                <FullScreenMaximize20Regular />
              )}
            </button>
          </Tooltip>
          <Menu openOnContext>
            <MenuTrigger disableButtonEnhancement>
              <Tooltip content={serverIpSummary} relationship="label">
                <button
                  type="button"
                  className={styles.trayButton}
                  aria-label={serverIpSummary}
                  onContextMenu={(event) => {
                    event.stopPropagation();
                    setTaskbarMenuPos(null);
                    setDesktopMenuPos(null);
                  }}
                >
                  <img
                    src="/icons/interface/ethernet-connected.svg"
                    alt={t('Network', 'Rede')}
                    className={styles.taskbarIcon}
                    draggable={false}
                  />
                </button>
              </Tooltip>
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                <MenuItem
                  icon={<Settings20Regular />}
                  onClick={() => handleOpenModule('network')}
                >
                  {t('Open Network & Internet settings', 'Abrir configurações de rede')}
                </MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>

          <div className={styles.clock} aria-label={t('Server date and time', 'Data e hora do servidor')}>
            <span>{time}</span>
            <span>{day}</span>
          </div>
        </div>
      </footer>
      <PersonalizationDialog
        open={desktopWallpaperDialogOpen}
        mode="desktop-only"
        onClose={() => setDesktopWallpaperDialogOpen(false)}
        onDesktopWallpaperChanged={(nextUrl) => updateWallpaper(nextUrl)}
      />

      {screenLocked && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('Lock screen', 'Tela de bloqueio')}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundImage: `url("${lockWallpaperUrl || wallpaperUrl || '/images/wallpapers/bg01.jpg'}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.52)',
              backdropFilter: 'blur(22px)',
            }}
          />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!unlockPassword || unlockSubmitting) return;
              setUnlockError(null);
              setUnlockSubmitting(true);
              const userToUnlock = (session?.username ?? 'opnserver').replace(/^\.\\/, '');
              void loginApi(userToUnlock, unlockPassword)
                .then(() => {
                  setScreenLocked(false);
                  setUnlockPassword('');
                  setUnlockError(null);
                })
                .catch((err) => {
                  setUnlockError(
                    err instanceof Error
                      ? err.message
                      : t('Incorrect password.', 'Senha incorreta.')
                  );
                })
                .finally(() => {
                  setUnlockSubmitting(false);
                });
            }}
            style={{
              position: 'relative',
              zIndex: 1,
              width: 'min(320px, calc(100vw - 32px))',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '14px',
            }}
          >
            <div
              style={{
                width: '104px',
                height: '104px',
                borderRadius: '50%',
                backgroundColor: 'rgba(255, 255, 255, 0.18)',
                border: '1px solid rgba(255, 255, 255, 0.35)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Person48Filled style={{ width: '58px', height: '58px' }} />
            </div>

            <Text
              size={500}
              weight="semibold"
              style={{ color: '#ffffff', textShadow: '0 2px 8px rgba(0,0,0,0.35)' }}
            >
              {(session?.username ?? 'opnserver').replace(/^\.\\/, '')}
            </Text>

            <div
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                backgroundColor: 'rgba(15, 23, 42, 0.65)',
                border: '1px solid rgba(255, 255, 255, 0.35)',
                borderRadius: '6px',
                padding: '4px 6px 4px 10px',
                gap: '4px',
              }}
            >
              <input
                type={unlockShowPassword ? 'text' : 'password'}
                autoFocus
                placeholder={t('Password', 'Senha')}
                value={unlockPassword}
                disabled={unlockSubmitting}
                onChange={(e) => {
                  setUnlockPassword(e.target.value);
                  if (unlockError) setUnlockError(null);
                }}
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: '#ffffff',
                  fontSize: '13px',
                  padding: '6px 0',
                }}
              />
              <button
                type="button"
                aria-label={
                  unlockShowPassword
                    ? t('Hide password', 'Ocultar senha')
                    : t('Show password', 'Mostrar senha')
                }
                onClick={() => setUnlockShowPassword((prev) => !prev)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'rgba(255, 255, 255, 0.85)',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                {unlockShowPassword ? <EyeOff20Regular /> : <Eye20Regular />}
              </button>
              <button
                type="submit"
                aria-label={t('Unlock', 'Desbloquear')}
                disabled={unlockSubmitting || !unlockPassword}
                style={{
                  border: 'none',
                  background: 'rgba(255, 255, 255, 0.16)',
                  borderRadius: '4px',
                  color: '#ffffff',
                  cursor: unlockSubmitting || !unlockPassword ? 'default' : 'pointer',
                  padding: '5px 7px',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <ArrowRight20Regular />
              </button>
            </div>

            {unlockError && (
              <Text
                size={200}
                style={{
                  color: '#fecaca',
                  textAlign: 'center',
                  backgroundColor: 'rgba(185, 28, 28, 0.55)',
                  padding: '6px 10px',
                  borderRadius: '4px',
                  width: '100%',
                }}
              >
                {unlockError}
              </Text>
            )}

            <button
              type="button"
              onClick={() => {
                setScreenLocked(false);
                logout();
              }}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'rgba(255, 255, 255, 0.85)',
                fontSize: '12px',
                cursor: 'pointer',
                textDecoration: 'underline',
                marginTop: '4px',
              }}
            >
              {t('Switch user', 'Trocar usuário')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
