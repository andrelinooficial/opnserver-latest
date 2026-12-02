import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Divider,
  Menu,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  ProgressBar,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  AddCircle20Regular,
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  ArrowRight20Regular,
  ArrowSort20Regular,
  ArrowUp20Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  ClipboardPaste20Regular,
  Copy20Regular,
  Cut20Regular,
  Delete20Regular,
  Desktop20Regular,
  Document20Regular,
  Folder20Filled,
  Folder20Regular,
  Grid20Regular,
  LayoutRowTwo20Regular,
  List20Regular,
  MoreHorizontal20Regular,
  PanelRight20Regular,
  Rename20Regular,
  Search20Regular,
  Server20Filled,
  Server20Regular,
  Settings20Regular,
  Share20Regular,
} from '@fluentui/react-icons';
import { ServiceStatusBadge } from '../../components/ServiceStatusBadge';
import { ModuleIcon } from '../../components/ModuleIcon';
import { useDesktopState } from '../../hooks/useDesktopState';
import {
  OPN_MODULES,
  type OpnModuleDefinition,
  type OpnModuleId,
} from '../registry';
import {
  fetchExplorerDirectory,
  fetchFileServerOverview,
  fetchLinuxDisks,
  type ExplorerEntry,
  type FileServerOverviewResponse,
  type LinuxDiskInfo,
} from '../../services/explorerService';

export type ExplorerSection = 'this-pc' | 'desktop' | 'directory' | 'fileserver';
export type ExplorerViewMode = 'details' | 'large-icons';

const EXPLORER_VIEW_MODE_STORAGE_KEY = 'opnserver.explorer.viewMode.v1';

function loadStoredExplorerViewMode(): ExplorerViewMode {
  try {
    const saved = window.localStorage.getItem(EXPLORER_VIEW_MODE_STORAGE_KEY);
    return saved === 'large-icons' || saved === 'details' ? saved : 'details';
  } catch {
    return 'details';
  }
}

interface ExplorerViewProps {
  initialSection?: 'this-pc' | 'fileserver';
  onOpenModule?: (moduleId: OpnModuleId) => void;
}

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: tokens.colorNeutralBackground1,
  },
  addressRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    backgroundColor: '#F3F3F3',
    borderBottom: '1px solid #E5E5E5',
  },
  navButtons: {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    flexShrink: 0,
  },
  addressBar: {
    flex: 1,
    minWidth: 0,
    height: '34px',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '0 10px',
    backgroundColor: '#FFFFFF',
    border: '1px solid #E0E0E0',
    borderRadius: '6px',
    overflow: 'hidden',
  },
  addressSeparator: {
    color: '#6B7280',
    display: 'inline-flex',
    alignItems: 'center',
    flexShrink: 0,
  },
  searchBox: {
    width: '270px',
    height: '34px',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '0 10px',
    backgroundColor: '#FFFFFF',
    border: '1px solid #E0E0E0',
    borderRadius: '6px',
    flexShrink: 0,
    ':focus-within': {
      border: '1px solid #0078D4',
    },
  },
  searchNativeInput: {
    flex: 1,
    minWidth: 0,
    border: 'none',
    outline: 'none',
    backgroundColor: 'transparent',
    fontSize: '13px',
    color: tokens.colorNeutralForeground1,
    fontFamily: tokens.fontFamilyBase,
  },
  searchIcon: {
    color: '#6B7280',
    display: 'inline-flex',
    alignItems: 'center',
    flexShrink: 0,
  },
  commandBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '8px 16px',
    minHeight: '46px',
    backgroundColor: '#FFFFFF',
    borderBottom: '1px solid #E5E5E5',
    gap: '12px',
  },
  commandGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  },
  commandIconButton: {
    minWidth: '34px',
    height: '32px',
    paddingLeft: '8px',
    paddingRight: '8px',
  },
  commandActionButton: {
    height: '32px',
    paddingLeft: '10px',
    paddingRight: '10px',
  },
  commandLabelWithChevron: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
  },
  body: {
    flex: 1,
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
  },
  sidebar: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    padding: '10px 8px',
    backgroundColor: tokens.colorNeutralBackground2,
    overflowY: 'auto',
    flexShrink: 0,
  },
  resizeHandle: {
    width: '5px',
    cursor: 'col-resize',
    backgroundColor: 'transparent',
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
    touchAction: 'none',
    ':hover': {
      backgroundColor: tokens.colorBrandStroke2,
    },
  },
  sidebarItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 10px',
    borderRadius: tokens.borderRadiusMedium,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: tokens.colorNeutralForeground1,
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground1Hover,
    },
  },
  sidebarSubItem: {
    paddingLeft: '24px',
  },
  sidebarDivider: {
    height: '1px',
    backgroundColor: tokens.colorNeutralStroke2,
    margin: '4px 8px',
    flexShrink: 0,
  },
  sidebarFooter: {
    marginTop: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    paddingTop: '8px',
  },
  sidebarChevron: {
    color: tokens.colorNeutralForeground3,
    display: 'inline-flex',
    alignItems: 'center',
    flexShrink: 0,
  },
  sidebarItemActive: {
    backgroundColor: tokens.colorNeutralBackground1,
    fontWeight: tokens.fontWeightSemibold,
    boxShadow: tokens.shadow2,
  },
  content: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    padding: '14px 18px',
    gap: '14px',
    overflowY: 'auto',
    minWidth: 0,
  },
  sectionTitleRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  disksGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
    gap: '12px',
  },
  diskCard: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '12px',
    padding: '12px',
    borderRadius: tokens.borderRadiusMedium,
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    backgroundColor: tokens.colorNeutralBackground1,
    cursor: 'pointer',
    textAlign: 'left',
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground2,
    },
  },
  diskIcon: {
    color: tokens.colorBrandForeground1,
    marginTop: '2px',
    flexShrink: 0,
  },
  diskInfo: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    minWidth: 0,
  },
  emptyState: {
    padding: '28px 16px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    border: `1px dashed ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    color: tokens.colorNeutralForeground3,
    textAlign: 'center',
  },
  largeIconsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))',
    gap: '10px',
    alignContent: 'start',
  },
  largeIconTile: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: '6px',
    padding: '10px 6px',
    borderRadius: '4px',
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    cursor: 'default',
    textAlign: 'center',
    color: tokens.colorNeutralForeground1,
    ':hover': {
      backgroundColor: '#EEF5FC',
      border: '1px solid #CCE4F7',
    },
  },
  largeIconTileSelected: {
    backgroundColor: '#CCE4F7',
    border: '1px solid #0078D4',
    ':hover': {
      backgroundColor: '#CCE4F7',
      border: '1px solid #0078D4',
    },
  },
  largeIconLabel: {
    fontSize: '12px',
    lineHeight: '1.3',
    wordBreak: 'break-word',
  },
  statusBar: {
    height: '26px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 12px',
    backgroundColor: tokens.colorNeutralBackground2,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    color: tokens.colorNeutralForeground3,
    flexShrink: 0,
  },
  contextMenu: {
    position: 'fixed',
    zIndex: 9999,
    minWidth: '215px',
    backgroundColor: '#FFFFFF',
    border: '1px solid #D1D5DB',
    borderRadius: '6px',
    boxShadow: tokens.shadow16,
    padding: '4px',
    display: 'flex',
    flexDirection: 'column',
  },
  contextMenuItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 10px',
    borderRadius: '4px',
    border: 'none',
    backgroundColor: 'transparent',
    textAlign: 'left',
    fontSize: '13px',
    color: tokens.colorNeutralForeground1,
    cursor: 'pointer',
    fontFamily: tokens.fontFamilyBase,
    ':hover': {
      backgroundColor: '#EEF4FA',
    },
  },
});

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${mb.toFixed(1)} MB`;
  }
  return `${(mb / 1024).toFixed(1)} GB`;
}

function WinDesktopIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <rect x="2" y="3" width="16" height="11" rx="2" fill="#1890F1" />
      <path d="M2 5C2 3.89543 2.89543 3 4 3H16C17.1046 3 18 3.89543 18 5V9.5C14 8.5 11 11.5 6 10.5C4 10.1 2.8 10.8 2 11.5V5Z" fill="#50C8FF" />
      <rect x="7" y="15" width="6" height="1.5" rx="0.75" fill="#7A869A" />
      <rect x="9" y="14" width="2" height="1.5" fill="#7A869A" />
    </svg>
  );
}

function WinDocumentsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <path d="M4 2.5C4 1.94772 4.44772 1.5 5 1.5H12L16 5.5V17.5C16 18.0523 15.5523 18.5 15 18.5H5C4.44772 18.5 4 18.0523 4 17.5V2.5Z" fill="#7C94B8" />
      <path d="M12 1.5L16 5.5H13C12.4477 5.5 12 5.05228 12 4.5V1.5Z" fill="#B6C6DE" />
      <rect x="6.5" y="8" width="7" height="1.4" rx="0.7" fill="#FFFFFF" />
      <rect x="6.5" y="11" width="7" height="1.4" rx="0.7" fill="#FFFFFF" />
      <rect x="6.5" y="14" width="4.5" height="1.4" rx="0.7" fill="#FFFFFF" />
    </svg>
  );
}

function WinDownloadsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <path d="M10 2.5V13.5M10 13.5L5.5 9M10 13.5L14.5 9" stroke="#109E6B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 16.5H16" stroke="#109E6B" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function WinPicturesIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <rect x="2" y="3" width="16" height="14" rx="2" fill="#0078D4" />
      <circle cx="7" cy="7.5" r="1.5" fill="#FFFFFF" />
      <path d="M3.5 15L8 10L11 13L13.5 10.5L16.5 15H3.5Z" fill="#E6F4FF" />
    </svg>
  );
}

function WinThisPcIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <rect x="2" y="3" width="16" height="11" rx="1.8" fill="#0078D4" />
      <rect x="3.5" y="4.5" width="13" height="8" rx="0.8" fill="#46B8FF" />
      <rect x="8.5" y="14" width="3" height="2" fill="#8A94A6" />
      <rect x="6" y="16" width="8" height="1.5" rx="0.75" fill="#8A94A6" />
    </svg>
  );
}

function WinDriveIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <rect x="2.5" y="11" width="15" height="5" rx="1.2" fill="#AEB6C2" />
      <rect x="3.5" y="12.5" width="9" height="2" rx="0.5" fill="#4A5568" />
      <circle cx="15" cy="13.5" r="1" fill="#22C55E" />
      <rect x="4" y="4.5" width="3" height="3" fill="#0078D4" />
      <rect x="7.8" y="4.5" width="3" height="3" fill="#28A0F5" />
      <rect x="4" y="8.2" width="3" height="2" fill="#0078D4" />
      <rect x="7.8" y="8.2" width="3" height="2" fill="#28A0F5" />
    </svg>
  );
}

export function ExplorerView({
  initialSection = 'this-pc',
  onOpenModule,
}: ExplorerViewProps) {
  const styles = useStyles();
  const { desktopShortcutIds } = useDesktopState();
  const [section, setSection] = useState<ExplorerSection>(initialSection);
  const [currentPath, setCurrentPath] = useState<string>('');
  const [authorizedRoots, setAuthorizedRoots] = useState<string[]>([]);
  const [disks, setDisks] = useState<LinuxDiskInfo[]>([]);
  const [entries, setEntries] = useState<ExplorerEntry[]>([]);
  const [fileServer, setFileServer] = useState<FileServerOverviewResponse | null>(
    null
  );
  const [selectedItemName, setSelectedItemName] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ExplorerViewMode>(
    loadStoredExplorerViewMode
  );
  const [search, setSearch] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(EXPLORER_VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // Ignore storage quota errors
    }
  }, [viewMode]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [thisPcContextMenu, setThisPcContextMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [thisPcExpanded, setThisPcExpanded] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(220);
  const [resizingSidebar, setResizingSidebar] = useState<{
    startX: number;
    startWidth: number;
  } | null>(null);

  useEffect(() => {
    if (!thisPcContextMenu) {
      return;
    }
    const close = () => setThisPcContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setThisPcContextMenu(null);
      }
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [thisPcContextMenu]);

  useEffect(() => {
    if (!resizingSidebar) {
      return;
    }

    function handlePointerMove(event: PointerEvent) {
      setResizingSidebar((prev) => {
        if (!prev) {
          return null;
        }
        const next = prev.startWidth + (event.clientX - prev.startX);
        setSidebarWidth(Math.min(340, Math.max(165, next)));
        return prev;
      });
    }

    function handlePointerUp() {
      setResizingSidebar(null);
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [resizingSidebar !== null]);

  const loadSectionData = useCallback(
    async (targetSection: ExplorerSection, path?: string) => {
      setLoading(true);
      setSelectedItemName(null);
      try {
        if (targetSection === 'desktop') {
          setError(null);
          setLoading(false);
          return;
        }
        if (targetSection === 'this-pc') {
          const diskList = await fetchLinuxDisks();
          setDisks(diskList);
          setError(null);
        } else if (targetSection === 'directory') {
          const targetPath = path ?? currentPath;
          const res = await fetchExplorerDirectory(targetPath);
          setCurrentPath(res.currentPath);
          setAuthorizedRoots(res.authorizedRoots);
          setEntries(res.entries);
          setError(null);
        } else {
          const fsOverview = await fetchFileServerOverview();
          setFileServer(fsOverview);
          setError(null);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível consultar os dados reais no backend.'
        );
      } finally {
        setLoading(false);
      }
    },
    [currentPath]
  );

  useEffect(() => {
    void loadSectionData(section);
  }, [section, loadSectionData]);

  const query = search.trim().toLowerCase();

  const rootDisk = useMemo(
    () => disks.find((d) => d.mountpoint === '/') ?? null,
    [disks]
  );

  const otherFilteredDisks = useMemo(() => {
    const others = disks.filter((d) => d.mountpoint !== '/');
    if (!query) {
      return others;
    }
    return others.filter(
      (d) =>
        d.device.toLowerCase().includes(query) ||
        d.mountpoint.toLowerCase().includes(query)
    );
  }, [disks, query]);

  const showRootDiskCard =
    !query ||
    '/'.includes(query) ||
    'sistema (/)'.includes(query) ||
    'raiz'.includes(query) ||
    Boolean(rootDisk?.device.toLowerCase().includes(query));

  const desktopPrograms = useMemo(() => {
    return desktopShortcutIds
      .map((id) => OPN_MODULES.find((mod) => mod.id === id))
      .filter((mod): mod is OpnModuleDefinition => Boolean(mod));
  }, [desktopShortcutIds]);

  const filteredDesktopPrograms = useMemo(() => {
    if (!query) {
      return desktopPrograms;
    }
    return desktopPrograms.filter(
      (mod) =>
        mod.title.toLowerCase().includes(query) ||
        mod.description.toLowerCase().includes(query)
    );
  }, [desktopPrograms, query]);

  const filteredEntries = useMemo(() => {
    if (!query) {
      return entries;
    }
    return entries.filter((e) => e.name.toLowerCase().includes(query));
  }, [entries, query]);

  const filteredShares = useMemo(() => {
    const shares = fileServer?.shares ?? [];
    if (!query) {
      return shares;
    }
    return shares.filter(
      (s) =>
        s.name.toLowerCase().includes(query) ||
        s.path.toLowerCase().includes(query)
    );
  }, [fileServer, query]);

  const itemCount =
    section === 'this-pc'
      ? (showRootDiskCard ? 1 : 0) + otherFilteredDisks.length
      : section === 'desktop'
        ? filteredDesktopPrograms.length
        : section === 'directory'
          ? filteredEntries.length
          : filteredShares.length;

  function navigateToSection(next: ExplorerSection, path?: string) {
    setSection(next);
    if (path !== undefined) {
      setCurrentPath(path);
    }
  }

  return (
    <div className={styles.root}>
      {/* Barra superior de endereço e busca estilo Windows Explorer */}
      <div className={styles.addressRow}>
        <div className={styles.navButtons}>
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowLeft20Regular />}
            aria-label="Voltar"
            onClick={() => navigateToSection('this-pc')}
          />
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowRight20Regular />}
            aria-label="Avançar"
            disabled
          />
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowUp20Regular />}
            aria-label="Acima"
            disabled={section !== 'directory'}
            onClick={() => navigateToSection('this-pc')}
          />
          <Button
            size="small"
            appearance="subtle"
            icon={
              loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />
            }
            aria-label="Atualizar"
            onClick={() => void loadSectionData(section)}
          />
        </div>

        <div className={styles.addressBar}>
          {section === 'this-pc' && <Desktop20Regular />}
          {section === 'desktop' && <WinDesktopIcon />}
          {section === 'directory' && <Folder20Regular />}
          {section === 'fileserver' && <Server20Regular />}
          <span className={styles.addressSeparator}>
            <ChevronRight16Regular />
          </span>
          <Text size={200} weight="regular">
            {section === 'this-pc' && 'Este Computador'}
            {section === 'desktop' && 'Área de Trabalho'}
            {section === 'directory' && (currentPath || 'Diretórios autorizados')}
            {section === 'fileserver' && 'File Server (Compartilhamentos SMB)'}
          </Text>
          <span className={styles.addressSeparator}>
            <ChevronRight16Regular />
          </span>
        </div>

        <div className={styles.searchBox}>
          <input
            type="text"
            className={styles.searchNativeInput}
            placeholder={`Pesquisar em ${
              section === 'this-pc'
                ? 'Este Computador'
                : section === 'desktop'
                  ? 'Área de Trabalho'
                  : section === 'fileserver'
                    ? 'File Server'
                    : currentPath || 'Diretórios'
            }`}
            aria-label="Pesquisar no Explorer"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <span className={styles.searchIcon}>
            <Search20Regular />
          </span>
        </div>
      </div>

      {/* Barra superior de ações estilo Windows 11 Explorer */}
      <div className={styles.commandBar}>
        <div className={styles.commandGroup}>
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandActionButton}
            icon={<AddCircle20Regular style={{ color: '#0078D4' }} />}
            disabled={section === 'this-pc'}
            title={
              section === 'fileserver' ? 'Novo compartilhamento' : 'Nova pasta'
            }
          >
            <span className={styles.commandLabelWithChevron}>
              <span>Novo</span>
              <ChevronDown16Regular />
            </span>
          </Button>
          <Divider vertical style={{ height: '20px', margin: '0 6px' }} />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<Cut20Regular />}
            aria-label="Recortar"
            title="Recortar"
            disabled={!selectedItemName || section === 'this-pc'}
          />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<Copy20Regular />}
            aria-label="Copiar"
            title="Copiar"
            disabled={!selectedItemName || section === 'this-pc'}
          />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<ClipboardPaste20Regular />}
            aria-label="Colar"
            title="Colar"
            disabled={section === 'this-pc'}
          />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<Rename20Regular />}
            aria-label="Renomear"
            title="Renomear"
            disabled={!selectedItemName || section === 'this-pc'}
          />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<Share20Regular />}
            aria-label="Compartilhar"
            title="Compartilhar"
            disabled={!selectedItemName || section === 'this-pc'}
          />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<Delete20Regular />}
            aria-label="Excluir"
            title="Excluir"
            disabled={!selectedItemName || section === 'this-pc'}
            onClick={() => setConfirmDeleteOpen(true)}
          />
          <Divider vertical style={{ height: '20px', margin: '0 6px' }} />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandActionButton}
            icon={<ArrowSort20Regular style={{ color: '#0078D4' }} />}
          >
            <span className={styles.commandLabelWithChevron}>
              <span>Classificar</span>
              <ChevronDown16Regular />
            </span>
          </Button>
          <Menu
            checkedValues={{ viewMode: [viewMode] }}
            onCheckedValueChange={(_, data) => {
              const selected = data.checkedItems[0];
              if (selected === 'details' || selected === 'large-icons') {
                setViewMode(selected);
              }
            }}
          >
            <MenuTrigger disableButtonEnhancement>
              <Button
                size="small"
                appearance="subtle"
                className={styles.commandActionButton}
                icon={
                  viewMode === 'large-icons' ? (
                    <Grid20Regular style={{ color: '#0078D4' }} />
                  ) : (
                    <LayoutRowTwo20Regular />
                  )
                }
              >
                <span className={styles.commandLabelWithChevron}>
                  <span>Visualizar</span>
                  <ChevronDown16Regular />
                </span>
              </Button>
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                <MenuItemRadio
                  name="viewMode"
                  value="large-icons"
                  icon={<Grid20Regular />}
                >
                  Ícones grandes
                </MenuItemRadio>
                <MenuItemRadio
                  name="viewMode"
                  value="details"
                  icon={<List20Regular />}
                >
                  Detalhes
                </MenuItemRadio>
              </MenuList>
            </MenuPopover>
          </Menu>
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<MoreHorizontal20Regular />}
            aria-label="Mais opções"
            title="Mais opções"
          />
        </div>

        <div className={styles.commandGroup}>
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandActionButton}
            icon={<PanelRight20Regular style={{ color: '#0078D4' }} />}
          >
            Detalhes
          </Button>
        </div>
      </div>

      {/* Corpo com navegação lateral esquerda e área principal */}
      <div className={styles.body}>
        <aside
          className={styles.sidebar}
          style={{ width: `${sidebarWidth}px` }}
        >
          <button
            type="button"
            className={`${styles.sidebarItem} ${
              section === 'desktop' ? styles.sidebarItemActive : ''
            }`}
            onClick={() => navigateToSection('desktop')}
          >
            <WinDesktopIcon />
            <Text size={200}>Área de Trabalho</Text>
          </button>

          <button
            type="button"
            className={`${styles.sidebarItem} ${
              section === 'directory' && currentPath === 'Documentos'
                ? styles.sidebarItemActive
                : ''
            }`}
            onClick={() => navigateToSection('directory', 'Documentos')}
          >
            <WinDocumentsIcon />
            <Text size={200}>Documentos</Text>
          </button>

          <button
            type="button"
            className={`${styles.sidebarItem} ${
              section === 'directory' && currentPath === 'Downloads'
                ? styles.sidebarItemActive
                : ''
            }`}
            onClick={() => navigateToSection('directory', 'Downloads')}
          >
            <WinDownloadsIcon />
            <Text size={200}>Downloads</Text>
          </button>

          <button
            type="button"
            className={`${styles.sidebarItem} ${
              section === 'directory' && currentPath === 'Imagens'
                ? styles.sidebarItemActive
                : ''
            }`}
            onClick={() => navigateToSection('directory', 'Imagens')}
          >
            <WinPicturesIcon />
            <Text size={200}>Imagens</Text>
          </button>

          <div className={styles.sidebarDivider} />

          <button
            type="button"
            className={`${styles.sidebarItem} ${
              section === 'this-pc' ? styles.sidebarItemActive : ''
            }`}
            onClick={() => {
              if (section === 'this-pc') {
                setThisPcExpanded((prev) => !prev);
              } else {
                setThisPcExpanded(true);
                navigateToSection('this-pc');
              }
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              setThisPcContextMenu({
                x: event.clientX,
                y: event.clientY,
              });
            }}
          >
            <span className={styles.sidebarChevron}>
              {thisPcExpanded ? (
                <ChevronDown16Regular />
              ) : (
                <ChevronRight16Regular />
              )}
            </span>
            <WinThisPcIcon />
            <Text size={200}>Este Computador</Text>
          </button>

          {thisPcExpanded && (
            <button
              type="button"
              className={`${styles.sidebarItem} ${styles.sidebarSubItem} ${
                section === 'directory' && currentPath === '/'
                  ? styles.sidebarItemActive
                  : ''
              }`}
              onClick={() => navigateToSection('directory', '/')}
            >
              <span className={styles.sidebarChevron}>
                <ChevronRight16Regular />
              </span>
              <WinDriveIcon />
              <Text size={200}>Sistema (/)</Text>
            </button>
          )}

          {thisPcExpanded &&
            disks
              .filter((disk) => disk.mountpoint !== '/')
              .map((disk) => (
                <button
                  key={disk.mountpoint}
                  type="button"
                  className={`${styles.sidebarItem} ${styles.sidebarSubItem} ${
                    section === 'directory' && currentPath === disk.mountpoint
                      ? styles.sidebarItemActive
                      : ''
                  }`}
                  onClick={() => navigateToSection('directory', disk.mountpoint)}
                >
                  <span className={styles.sidebarChevron}>
                    <ChevronRight16Regular />
                  </span>
                  <WinDriveIcon />
                  <Text size={200}>{disk.mountpoint}</Text>
                </button>
              ))}

          {thisPcExpanded &&
            authorizedRoots.map((rootPath) => (
              <button
                key={rootPath}
                type="button"
                className={`${styles.sidebarItem} ${styles.sidebarSubItem} ${
                  section === 'directory' && currentPath === rootPath
                    ? styles.sidebarItemActive
                    : ''
                }`}
                onClick={() => navigateToSection('directory', rootPath)}
              >
                <span className={styles.sidebarChevron}>
                  <ChevronRight16Regular />
                </span>
                <Folder20Filled style={{ color: '#e6a817', flexShrink: 0 }} />
                <Text size={200}>{rootPath}</Text>
              </button>
            ))}

          <div className={styles.sidebarFooter}>
            <div className={styles.sidebarDivider} />

            <button
              type="button"
              className={`${styles.sidebarItem} ${
                section === 'fileserver' ? styles.sidebarItemActive : ''
              }`}
              onClick={() => navigateToSection('fileserver')}
            >
              <Server20Filled style={{ color: '#038387', flexShrink: 0 }} />
              <Text size={200}>File Server (SMB)</Text>
            </button>
          </div>
        </aside>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Redimensionar painel lateral"
          className={styles.resizeHandle}
          onPointerDown={(event) => {
            event.preventDefault();
            setResizingSidebar({
              startX: event.clientX,
              startWidth: sidebarWidth,
            });
          }}
        />

        <main className={styles.content}>
          {error && (
            <MessageBar intent="warning">
              <MessageBarBody>
                Aguardando integração com o backend FastAPI:{' '}
                {error}
              </MessageBarBody>
            </MessageBar>
          )}

          {section === 'this-pc' && (
            <>
              <div className={styles.sectionTitleRow}>
                <Text weight="semibold" size={300}>
                  Dispositivos e unidades
                </Text>
              </div>

              <div className={styles.disksGrid}>
                {showRootDiskCard && (
                  <button
                    type="button"
                    className={styles.diskCard}
                    onDoubleClick={() => navigateToSection('directory', '/')}
                  >
                    <div style={{ transform: 'scale(1.5)', transformOrigin: 'top left', marginRight: '10px', marginTop: '4px' }}>
                      <WinDriveIcon />
                    </div>
                    <div className={styles.diskInfo}>
                      <Text weight="semibold" size={200}>
                        {rootDisk
                          ? `Sistema (/) (${rootDisk.device})`
                          : 'Sistema (/)'}
                      </Text>
                      <ProgressBar
                        thickness="large"
                        value={rootDisk ? rootDisk.usagePercent / 100 : 0}
                        color={
                          rootDisk && rootDisk.usagePercent >= 90
                            ? 'error'
                            : 'brand'
                        }
                      />
                      <Text
                        size={100}
                        style={{ color: tokens.colorNeutralForeground3 }}
                      >
                        {rootDisk
                          ? `${rootDisk.freeGb.toFixed(1)} GB livres de ${rootDisk.totalGb.toFixed(1)} GB (${rootDisk.filesystem})`
                          : 'Raiz do sistema Linux (aguardando /api/explorer/disks)'}
                      </Text>
                    </div>
                  </button>
                )}

                {otherFilteredDisks.map((disk) => (
                  <button
                    key={disk.mountpoint}
                    type="button"
                    className={styles.diskCard}
                    onDoubleClick={() =>
                      navigateToSection('directory', disk.mountpoint)
                    }
                  >
                    <div style={{ transform: 'scale(1.5)', transformOrigin: 'top left', marginRight: '10px', marginTop: '4px' }}>
                      <WinDriveIcon />
                    </div>
                    <div className={styles.diskInfo}>
                      <Text weight="semibold" size={200}>
                        {disk.mountpoint} ({disk.device})
                      </Text>
                      <ProgressBar
                        thickness="large"
                        value={disk.usagePercent / 100}
                        color={disk.usagePercent >= 90 ? 'error' : 'brand'}
                      />
                      <Text
                        size={100}
                        style={{ color: tokens.colorNeutralForeground3 }}
                      >
                        {disk.freeGb.toFixed(1)} GB livres de{' '}
                        {disk.totalGb.toFixed(1)} GB ({disk.filesystem})
                      </Text>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}

          {section === 'desktop' &&
            (viewMode === 'large-icons' ? (
              filteredDesktopPrograms.length > 0 ? (
                <div className={styles.largeIconsGrid}>
                  {filteredDesktopPrograms.map((mod) => (
                    <button
                      key={mod.id}
                      type="button"
                      className={`${styles.largeIconTile} ${
                        selectedItemName === mod.title
                          ? styles.largeIconTileSelected
                          : ''
                      }`}
                      onClick={() => setSelectedItemName(mod.title)}
                      onDoubleClick={() => onOpenModule?.(mod.id)}
                      title={mod.description}
                    >
                      <ModuleIcon module={mod} size={48} />
                      <span className={styles.largeIconLabel}>{mod.title}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className={styles.emptyState}>
                  <Text size={200}>
                    Nenhum programa encontrado na Área de Trabalho.
                  </Text>
                </div>
              )
            ) : (
              <Table size="small" aria-label="Programas da Área de Trabalho">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Nome</TableHeaderCell>
                    <TableHeaderCell>Tipo</TableHeaderCell>
                    <TableHeaderCell>Descrição</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredDesktopPrograms.map((mod) => (
                    <TableRow
                      key={mod.id}
                      style={{
                        backgroundColor:
                          selectedItemName === mod.title ? '#E5F1FB' : undefined,
                        cursor: 'default',
                      }}
                      onClick={() => setSelectedItemName(mod.title)}
                      onDoubleClick={() => onOpenModule?.(mod.id)}
                    >
                      <TableCell>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '8px',
                          }}
                        >
                          <ModuleIcon module={mod} size={20} />
                          <span>{mod.title}</span>
                        </span>
                      </TableCell>
                      <TableCell>Atalho de aplicativo</TableCell>
                      <TableCell>{mod.description}</TableCell>
                    </TableRow>
                  ))}
                  {filteredDesktopPrograms.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={3}>
                        Nenhum programa encontrado na Área de Trabalho.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            ))}

          {section === 'directory' &&
            (viewMode === 'large-icons' ? (
              filteredEntries.length > 0 ? (
                <div className={styles.largeIconsGrid}>
                  {filteredEntries.map((entry) => (
                    <button
                      key={entry.path}
                      type="button"
                      className={`${styles.largeIconTile} ${
                        selectedItemName === entry.name
                          ? styles.largeIconTileSelected
                          : ''
                      }`}
                      onClick={() => setSelectedItemName(entry.name)}
                      onDoubleClick={() => {
                        if (entry.isDirectory) {
                          void loadSectionData('directory', entry.path);
                        }
                      }}
                    >
                      {entry.isDirectory ? (
                        <Folder20Filled
                          style={{ width: '48px', height: '48px', color: '#E6A817' }}
                        />
                      ) : (
                        <Document20Regular
                          style={{ width: '48px', height: '48px', color: '#475569' }}
                        />
                      )}
                      <span className={styles.largeIconLabel}>{entry.name}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className={styles.emptyState}>
                  <Text size={200}>
                    Nenhum arquivo ou diretório autorizado carregado.
                  </Text>
                </div>
              )
            ) : (
              <Table size="small">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Nome</TableHeaderCell>
                    <TableHeaderCell>Permissões</TableHeaderCell>
                    <TableHeaderCell>Proprietário</TableHeaderCell>
                    <TableHeaderCell>Tamanho</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEntries.map((entry) => (
                    <TableRow
                      key={entry.path}
                      onClick={() => setSelectedItemName(entry.name)}
                      onDoubleClick={() => {
                        if (entry.isDirectory) {
                          void loadSectionData('directory', entry.path);
                        }
                      }}
                    >
                      <TableCell>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          {entry.isDirectory ? (
                            <Folder20Regular />
                          ) : (
                            <Document20Regular />
                          )}
                          {entry.name}
                        </span>
                      </TableCell>
                      <TableCell>{entry.permissions}</TableCell>
                      <TableCell>
                        {entry.owner}:{entry.group}
                      </TableCell>
                      <TableCell>
                        {entry.isDirectory ? '—' : formatBytes(entry.sizeBytes)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {filteredEntries.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4}>
                        Nenhum arquivo ou diretório autorizado carregado.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            ))}

          {section === 'fileserver' && (
            <>
              <div className={styles.sectionTitleRow}>
                <Text weight="semibold" size={300}>
                  Compartilhamentos Samba SMB/CIFS
                </Text>
                <ServiceStatusBadge
                  status={fileServer?.serviceStatus ?? 'Não configurado'}
                />
              </div>

              <Table size="small">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Compartilhamento</TableHeaderCell>
                    <TableHeaderCell>Caminho Linux</TableHeaderCell>
                    <TableHeaderCell>Permissões AD</TableHeaderCell>
                    <TableHeaderCell>Modo</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredShares.map((share) => (
                    <TableRow
                      key={share.name}
                      onClick={() => setSelectedItemName(share.name)}
                    >
                      <TableCell>{share.name}</TableCell>
                      <TableCell>{share.path}</TableCell>
                      <TableCell>
                        {share.allowedGroups.join(', ') || '—'}
                      </TableCell>
                      <TableCell>
                        {share.readOnly ? 'Somente leitura' : 'Leitura e gravação'}
                      </TableCell>
                    </TableRow>
                  ))}
                  {filteredShares.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4}>
                        Nenhum compartilhamento SMB/CIFS carregado.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </>
          )}
        </main>
      </div>

      {/* Barra de status inferior */}
      <div className={styles.statusBar}>
        <Text size={100}>
          {itemCount} {itemCount === 1 ? 'item' : 'itens'}
        </Text>
        <Text size={100}>
          {section === 'fileserver'
            ? 'Samba SMB/CIFS'
            : 'Acesso restrito a diretórios autorizados'}
        </Text>
      </div>

      {thisPcContextMenu && (
        <div
          className={styles.contextMenu}
          style={{
            left: `${Math.min(thisPcContextMenu.x, window.innerWidth - 230)}px`,
            top: `${Math.min(thisPcContextMenu.y, window.innerHeight - 120)}px`,
          }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              setThisPcContextMenu(null);
              setThisPcExpanded(true);
              navigateToSection('this-pc');
            }}
          >
            <WinThisPcIcon />
            <span>Abrir</span>
          </button>
          <div className={styles.sidebarDivider} />
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              setThisPcContextMenu(null);
              onOpenModule?.('system');
            }}
          >
            <Settings20Regular style={{ color: '#0078D4' }} />
            <span>Configurações do sistema</span>
          </button>
        </div>
      )}

      <Dialog
        open={confirmDeleteOpen}
        onOpenChange={(_, data) => {
          if (!data.open) {
            setConfirmDeleteOpen(false);
          }
        }}
      >
        <DialogSurface onClick={(event) => event.stopPropagation()}>
          <DialogBody>
            <DialogTitle>Confirmar exclusão</DialogTitle>
            <DialogContent>
              Deseja realmente remover &quot;{selectedItemName}&quot;? Esta operação será registrada em auditoria.
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setConfirmDeleteOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                appearance="primary"
                onClick={() => setConfirmDeleteOpen(false)}
              >
                Confirmar
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
