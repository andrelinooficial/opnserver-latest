import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Divider,
  Input,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  Spinner,
  Text,
  makeStyles,
} from '@fluentui/react-components';
import {
  AddCircle20Regular,
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  Delete20Regular,
  Document16Regular,
  Filter20Regular,
  FolderOpen16Regular,
  Info20Regular,
  LockClosed16Regular,
  PanelLeft20Regular,
  Person16Regular,
  Search20Regular,
} from '@fluentui/react-icons';
import { fetchAdPrincipals, type AdPrincipalItem } from '../../services/adService';
import {
  closeSmbSession,
  createFileServerShare,
  deleteFileServerShare,
  fetchAuthorizedFolders,
  fetchFileServerShares,
  fetchSharePermissions,
  fetchSmbSessions,
  saveSharePermissions,
  updateFileServerShare,
  type AuthorizedFolderItem,
  type FileServerShare,
  type FilesystemAclEntry,
  type FilesystemAclPerms,
  type SharePermissionAccess,
  type SharePermissionEntry,
  type SmbOpenFileItem,
  type SmbSessionItem,
} from '../../services/fileServerService';
import { fetchSystemInfo } from '../../services/systemService';
import { useI18n } from '../../i18n/I18nContext';

type TreeNodeKind = 'root' | 'shares' | 'sessions' | 'open-files';
type PropsTab = 'general' | 'share' | 'security';

interface ContextMenuState {
  x: number;
  y: number;
  target: 'share' | 'session';
}

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#FFFFFF',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
  },
  menuBar: {
    height: '24px',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    padding: '0 6px',
    backgroundColor: '#FFFFFF',
    borderBottom: '1px solid #E5E7EB',
    flexShrink: 0,
  },
  menuBarBtn: {
    minWidth: 'auto',
    height: '20px',
    padding: '0 8px',
    fontSize: '12px',
    fontWeight: 400,
    color: '#111827',
    borderRadius: '2px',
  },
  toolbar: {
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    padding: '0 6px',
    backgroundColor: '#F5F6F7',
    borderBottom: '1px solid #D1D5DB',
    flexShrink: 0,
  },
  toolbarBtn: {
    minWidth: '24px',
    width: '24px',
    height: '24px',
    padding: 0,
    borderRadius: '2px',
  },
  body: {
    flex: 1,
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
  },
  treePane: {
    display: 'flex',
    flexDirection: 'column',
    padding: '4px 2px',
    backgroundColor: '#FFFFFF',
    overflowY: 'auto',
    overflowX: 'auto',
    flexShrink: 0,
  },
  resizeHandle: {
    width: '4px',
    cursor: 'col-resize',
    borderLeft: '1px solid #D1D5DB',
    backgroundColor: '#F3F4F6',
    flexShrink: 0,
    touchAction: 'none',
    ':hover': {
      backgroundColor: '#93C5FD',
    },
  },
  treeRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    height: '21px',
    padding: '0 6px',
    borderRadius: '2px',
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: '#111827',
    width: '100%',
    whiteSpace: 'nowrap',
    fontSize: '12px',
    ':hover': {
      backgroundColor: '#E5F3FF',
    },
  },
  treeRowActive: {
    backgroundColor: '#CCE8FF',
    border: '1px solid #99D1FF',
    ':hover': {
      backgroundColor: '#CCE8FF',
    },
  },
  treeChevron: {
    width: '14px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#6B7280',
    flexShrink: 0,
  },
  listPane: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
  },
  filterBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    padding: '4px 10px',
    borderBottom: '1px solid #E5E7EB',
    backgroundColor: '#F9FAFB',
  },
  bannerWrap: {
    padding: '6px 10px 0',
  },
  tableWrap: {
    flex: 1,
    overflow: 'auto',
    backgroundColor: '#FFFFFF',
  },
  mmcTable: {
    minWidth: '100%',
    width: 'max-content',
    borderCollapse: 'collapse',
    fontSize: '12px',
    color: '#111827',
    tableLayout: 'fixed',
  },
  mmcTh: {
    textAlign: 'left',
    fontWeight: 400,
    fontSize: '12px',
    color: '#4B5563',
    padding: '4px 10px 4px 8px',
    borderBottom: '1px solid #E5E7EB',
    borderRight: '1px solid #E5E7EB',
    backgroundColor: '#FFFFFF',
    userSelect: 'none',
    position: 'sticky',
    top: 0,
    zIndex: 1,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  colResizer: {
    position: 'absolute',
    top: 0,
    right: '-3px',
    bottom: 0,
    width: '6px',
    cursor: 'col-resize',
    zIndex: 2,
    touchAction: 'none',
    ':hover': {
      backgroundColor: 'rgba(0, 120, 212, 0.28)',
    },
  },
  mmcTr: {
    height: '22px',
    cursor: 'default',
    ':hover': {
      backgroundColor: '#E5F3FF',
    },
  },
  selectedRow: {
    backgroundColor: '#CCE8FF',
    ':hover': {
      backgroundColor: '#CCE8FF',
    },
  },
  mmcTd: {
    padding: '2px 8px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    verticalAlign: 'middle',
  },
  statusBar: {
    height: '22px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 8px',
    backgroundColor: '#F5F6F7',
    borderTop: '1px solid #D1D5DB',
    color: '#4B5563',
    fontSize: '11px',
    flexShrink: 0,
  },
  contextMenu: {
    position: 'fixed',
    zIndex: 9999,
    minWidth: '220px',
    backgroundColor: '#F2F2F2',
    border: '1px solid #B9B9B9',
    boxShadow: '2px 4px 12px rgba(0, 0, 0, 0.18)',
    padding: '3px 0',
    display: 'flex',
    flexDirection: 'column',
  },
  contextMenuItem: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '5px 24px 5px 14px',
    border: 'none',
    backgroundColor: 'transparent',
    textAlign: 'left',
    fontSize: '12.5px',
    color: '#1F1F1F',
    cursor: 'pointer',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    ':hover': {
      backgroundColor: '#D6E8F8',
    },
    ':disabled': {
      color: '#8E8E8E',
      cursor: 'default',
      ':hover': {
        backgroundColor: 'transparent',
      },
    },
  },
  contextDivider: {
    height: '1px',
    backgroundColor: '#D5D5D5',
    margin: '3px 8px',
  },
  mmcWinTitleBar: {
    height: '30px',
    backgroundColor: '#FFFFFF',
    borderBottom: '1px solid #E5E7EB',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 6px 0 12px',
    cursor: 'move',
    userSelect: 'none',
  },
  mmcWinTitleText: {
    fontSize: '12.5px',
    color: '#111827',
    fontWeight: 400,
  },
  mmcWinCloseBtn: {
    width: '26px',
    height: '24px',
    border: 'none',
    backgroundColor: 'transparent',
    color: '#374151',
    fontSize: '15px',
    lineHeight: '24px',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    ':hover': {
      backgroundColor: '#E81123',
      color: '#FFFFFF',
    },
  },
  mmcWinBody: {
    padding: '12px 14px 14px',
    backgroundColor: '#F0F0F0',
    color: '#111827',
    fontSize: '12px',
  },
  mmcWinLabel: {
    display: 'block',
    fontSize: '12px',
    color: '#111827',
    marginBottom: '4px',
  },
  mmcWinInput: {
    width: '100%',
    height: '24px',
    padding: '2px 6px',
    borderRadius: 0,
    border: '1px solid #7A7A7A',
    backgroundColor: '#FFFFFF',
    color: '#111827',
    fontSize: '12px',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    boxSizing: 'border-box',
    outline: 'none',
    ':focus': {
      border: '1px solid #0078D7',
    },
    ':disabled': {
      backgroundColor: '#F0F0F0',
      color: '#4B5563',
      border: '1px solid #B5B5B5',
    },
  },
  mmcWinSelect: {
    width: '100%',
    height: '24px',
    padding: '1px 6px',
    borderRadius: 0,
    border: '1px solid #7A7A7A',
    backgroundColor: '#FFFFFF',
    color: '#111827',
    fontSize: '12px',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
  },
  mmcWinFooter: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
    marginTop: '14px',
  },
  mmcWinBtn: {
    minWidth: '88px',
    height: '24px',
    padding: '0 12px',
    borderRadius: 0,
    border: '1px solid #ADADAD',
    backgroundColor: '#E1E1E1',
    color: '#111827',
    fontSize: '12px',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#E5F1FB',
      border: '1px solid #0078D7',
    },
    ':disabled': {
      color: '#838383',
      backgroundColor: '#CCCCCC',
      border: '1px solid #BFBFBF',
      cursor: 'default',
    },
  },
  dialogField: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    marginBottom: '10px',
  },
  tabsRow: {
    display: 'flex',
    gap: '2px',
    marginBottom: '-1px',
  },
  tabBtn: {
    height: '24px',
    padding: '0 12px',
    fontSize: '12px',
    border: '1px solid #B5B5B5',
    borderBottom: 'none',
    backgroundColor: '#E1E1E1',
    color: '#374151',
    cursor: 'pointer',
  },
  tabBtnActive: {
    backgroundColor: '#FFFFFF',
    color: '#111827',
    fontWeight: 600,
    borderBottom: '1px solid #FFFFFF',
  },
  tabSurface: {
    backgroundColor: '#FFFFFF',
    border: '1px solid #B5B5B5',
    padding: '12px',
    minHeight: '240px',
  },
  permListBox: {
    border: '1px solid #B5B5B5',
    backgroundColor: '#FFFFFF',
    maxHeight: '140px',
    overflowY: 'auto',
    marginBottom: '8px',
  },
});

function DraggableMmcWindow({
  open,
  width,
  zIndex = 3000,
  onClose,
  children,
}: {
  open: boolean;
  width: string;
  zIndex?: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const windowRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setOffset({ x: 0, y: 0 });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    function handleOutsidePointerDown(event: PointerEvent) {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (windowRef.current && windowRef.current.contains(target)) return;
      if (
        target.closest('[data-fs-submodal="true"]') ||
        target.closest('[role="listbox"]') ||
        target.closest('.fui-Listbox') ||
        target.closest('.fui-PopoverSurface')
      ) {
        return;
      }
      onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handleOutsidePointerDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handleOutsidePointerDown, true);
    };
  }, [onClose, open]);

  useEffect(() => {
    function handlePointerMove(event: PointerEvent) {
      const drag = dragRef.current;
      if (!drag) return;
      setOffset({
        x: drag.origX + (event.clientX - drag.startX),
        y: drag.origY + (event.clientY - drag.startY),
      });
    }
    function handlePointerUp() {
      dragRef.current = null;
    }
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        ref={windowRef}
        role="dialog"
        aria-modal="false"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const target = event.target as HTMLElement | null;
          if (!target || target.closest('button')) return;
          if (!target.closest('[data-mmc-titlebar="true"]')) return;
          dragRef.current = {
            startX: event.clientX,
            startY: event.clientY,
            origX: offset.x,
            origY: offset.y,
          };
        }}
        style={{
          pointerEvents: 'auto',
          width,
          maxWidth: '94vw',
          borderRadius: 0,
          border: '1px solid #9CA3AF',
          backgroundColor: '#F0F0F0',
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.24)',
          overflow: 'hidden',
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function FileServerView() {
  const styles = useStyles();
  const { t } = useI18n();

  const [selectedNode, setSelectedNode] = useState<TreeNodeKind>('shares');
  const [rootExpanded, setRootExpanded] = useState(true);
  const [treeVisible, setTreeVisible] = useState(true);
  const [treeWidth, setTreeWidth] = useState(235);
  const [resizingTree, setResizingTree] = useState<{ startX: number; startWidth: number } | null>(null);

  const [serverName, setServerName] = useState('OPNSERVER');
  const [serviceStatus, setServiceStatus] = useState('Aguardando');
  const [shares, setShares] = useState<FileServerShare[]>([]);
  const [sessions, setSessions] = useState<SmbSessionItem[]>([]);
  const [openFiles, setOpenFiles] = useState<SmbOpenFileItem[]>([]);
  const [selectedShareName, setSelectedShareName] = useState<string | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  // Column widths
  const [shareColWidths, setShareColWidths] = useState<[number, number, number, number, number, number]>([
    170, 210, 210, 145, 200, 110,
  ]);
  const [resizingCol, setResizingCol] = useState<{
    index: number;
    startX: number;
    startWidth: number;
  } | null>(null);

  // Create Share Window
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPath, setNewPath] = useState('/srv/shares/');
  const [newComment, setNewComment] = useState('');
  const [newBrowseable, setNewBrowseable] = useState(true);
  const [newReadOnly, setNewReadOnly] = useState(false);
  const [newAbe, setNewAbe] = useState(true);
  const [existingFolders, setExistingFolders] = useState<AuthorizedFolderItem[]>([]);

  // Share Properties & Permissions Window
  const [propsShare, setPropsShare] = useState<FileServerShare | null>(null);
  const [propsTab, setPropsTab] = useState<PropsTab>('general');
  const [editComment, setEditComment] = useState('');
  const [editBrowseable, setEditBrowseable] = useState(true);
  const [editReadOnly, setEditReadOnly] = useState(false);
  const [editAbe, setEditAbe] = useState(true);
  const [sharePerms, setSharePerms] = useState<SharePermissionEntry[]>([]);
  const [fsAcls, setFsAcls] = useState<FilesystemAclEntry[]>([]);
  const [aclRecursive, setAclRecursive] = useState(false);
  const [selectedPermIdx, setSelectedPermIdx] = useState<number | null>(null);

  // AD Principal Picker Window
  const [pickerTarget, setPickerTarget] = useState<'share' | 'security' | null>(null);
  const [principals, setPrincipals] = useState<AdPrincipalItem[]>([]);
  const [principalSearch, setPrincipalSearch] = useState('');

  // Confirm Delete Share Window
  const [deleteTarget, setDeleteTarget] = useState<FileServerShare | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [sharesRes, sysRes, sessRes] = await Promise.allSettled([
      fetchFileServerShares(),
      fetchSystemInfo(),
      fetchSmbSessions(),
    ]);

    if (sysRes.status === 'fulfilled' && sysRes.value.hostname) {
      setServerName(sysRes.value.hostname.trim().toUpperCase());
    }

    if (sharesRes.status === 'fulfilled') {
      setShares(sharesRes.value.shares);
      setServiceStatus(sharesRes.value.serviceStatus);
      if (sharesRes.value.serverName) {
        setServerName(sharesRes.value.serverName);
      }
    } else {
      setError(
        sharesRes.reason instanceof Error
          ? sharesRes.reason.message
          : t('Could not query File Server.', 'Não foi possível consultar o File Server.')
      );
    }

    if (sessRes.status === 'fulfilled') {
      setSessions(sessRes.value.sessions);
      setOpenFiles(sessRes.value.openFiles);
    }
    setLoading(false);
  }, [t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!contextMenu) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (contextMenuRef.current && target && contextMenuRef.current.contains(target)) return;
      setContextMenu(null);
    };
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('blur', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!resizingTree) return;
    const onMove = (e: PointerEvent) => {
      setTreeWidth(Math.min(380, Math.max(180, resizingTree.startWidth + (e.clientX - resizingTree.startX))));
    };
    const onUp = () => setResizingTree(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizingTree]);

  useEffect(() => {
    if (!resizingCol) return;
    const onMove = (e: PointerEvent) => {
      const nextWidth = Math.min(600, Math.max(80, resizingCol.startWidth + (e.clientX - resizingCol.startX)));
      setShareColWidths((prev) => {
        const next: [number, number, number, number, number, number] = [...prev];
        next[resizingCol.index] = nextWidth;
        return next;
      });
    };
    const onUp = () => setResizingCol(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizingCol]);

  const selectedShare = useMemo(
    () => shares.find((s) => s.name === selectedShareName) ?? null,
    [shares, selectedShareName]
  );

  const selectedSession = useMemo(
    () => sessions.find((s) => s.sessionId === selectedSessionId) ?? null,
    [sessions, selectedSessionId]
  );

  const filteredShares = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return shares;
    return shares.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.path.toLowerCase().includes(q) ||
        s.comment.toLowerCase().includes(q)
    );
  }, [shares, search]);

  const openCreateShareWindow = async () => {
    setContextMenu(null);
    setActionError(null);
    setNewName('');
    setNewPath('/srv/shares/');
    setNewComment('');
    setNewBrowseable(true);
    setNewReadOnly(false);
    setNewAbe(true);
    setCreateOpen(true);
    try {
      const res = await fetchAuthorizedFolders('/srv/shares');
      setExistingFolders(res.folders);
    } catch {
      setExistingFolders([]);
    }
  };

  const openPropertiesWindow = async (share: FileServerShare, initialTab: PropsTab = 'general') => {
    setContextMenu(null);
    setActionError(null);
    if (share.protected) {
      setInfoNotice(
        t(
          `Share '${share.name}' is an internal AD/system share and cannot be edited.`,
          `O compartilhamento '${share.name}' é interno do AD/sistema e está protegido contra edição.`
        )
      );
      return;
    }
    setPropsShare(share);
    setPropsTab(initialTab);
    setEditComment(share.comment);
    setEditBrowseable(share.browseable);
    setEditReadOnly(share.readOnly);
    setEditAbe(share.abe);
    setAclRecursive(false);
    setSelectedPermIdx(null);
    try {
      const perms = await fetchSharePermissions(share.name);
      setSharePerms(perms.sharePermissions);
      setFsAcls(perms.filesystemAcls);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Falha ao carregar permissões.');
    }
  };

  const openPrincipalPicker = async (target: 'share' | 'security') => {
    setPickerTarget(target);
    setPrincipalSearch('');
    try {
      const list = await fetchAdPrincipals();
      setPrincipals(list);
    } catch {
      setPrincipals([]);
    }
  };

  const handleAddPrincipal = (item: AdPrincipalItem) => {
    const isGroup = item.type === 'Grupo de Segurança';
    const principalName = item.samAccountName || item.name;
    if (pickerTarget === 'share') {
      if (!sharePerms.some((p) => p.principal.toLowerCase() === principalName.toLowerCase())) {
        setSharePerms((prev) => [...prev, { principal: principalName, isGroup, access: 'change' }]);
      }
    } else if (pickerTarget === 'security') {
      if (!fsAcls.some((p) => p.principal.toLowerCase() === principalName.toLowerCase())) {
        setFsAcls((prev) => [...prev, { principal: principalName, isGroup, perms: 'rwx' }]);
      }
    }
    setPickerTarget(null);
  };

  const handleCreateShare = async () => {
    if (!newName.trim()) {
      setActionError(t('Enter the share name.', 'Informe o nome do compartilhamento.'));
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      const targetPath =
        newPath.trim() === '/srv/shares/' || !newPath.trim()
          ? `/srv/shares/${newName.trim().replace(/\$+$/, '')}`
          : newPath.trim();
      await createFileServerShare({
        name: newName.trim(),
        path: targetPath,
        comment: newComment.trim(),
        browseable: newBrowseable && !newName.trim().endsWith('$'),
        readOnly: newReadOnly,
        abe: newAbe,
      });
      setCreateOpen(false);
      setInfoNotice(
        t(
          `Share '${newName.trim()}' created at ${targetPath}.`,
          `Compartilhamento '${newName.trim()}' criado em ${targetPath}.`
        )
      );
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Falha ao criar compartilhamento.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProperties = async () => {
    if (!propsShare) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await updateFileServerShare({
        name: propsShare.name,
        comment: editComment.trim(),
        browseable: editBrowseable && !propsShare.name.endsWith('$'),
        readOnly: editReadOnly,
        abe: editAbe,
      });
      await saveSharePermissions({
        name: propsShare.name,
        sharePermissions: sharePerms,
        filesystemAcls: fsAcls,
        recursive: aclRecursive,
      });
      setPropsShare(null);
      setInfoNotice(
        t(
          `Properties and permissions updated for '${propsShare.name}'.`,
          `Propriedades e permissões atualizadas para '${propsShare.name}'.`
        )
      );
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Falha ao salvar propriedades.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteShare = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await deleteFileServerShare(deleteTarget.name);
      setDeleteTarget(null);
      setInfoNotice(
        t(
          `Share '${deleteTarget.name}' removed from Samba (folder preserved on disk).`,
          `Compartilhamento '${deleteTarget.name}' removido do Samba (pasta preservada no disco).`
        )
      );
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Falha ao remover compartilhamento.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseSession = async (sessionItem: SmbSessionItem) => {
    setContextMenu(null);
    try {
      await closeSmbSession({ clientIp: sessionItem.remoteMachine });
      setInfoNotice(`Sessão de ${sessionItem.username} (${sessionItem.remoteMachine}) encerrada.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao encerrar sessão SMB.');
    }
  };

  const filteredPrincipals = useMemo(() => {
    const q = principalSearch.trim().toLowerCase();
    const onlyUsersGroups = principals.filter((p) => p.type !== 'Computador');
    if (!q) return onlyUsersGroups;
    return onlyUsersGroups.filter(
      (p) => p.name.toLowerCase().includes(q) || p.samAccountName.toLowerCase().includes(q)
    );
  }, [principals, principalSearch]);

  return (
    <div className={styles.root}>
      {/* Barra de Menus MMC */}
      <div className={styles.menuBar}>
        <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
          {t('File', 'Arquivo')}
        </Button>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
              {t('Action', 'Ação')}
            </Button>
          </MenuTrigger>
          <MenuPopover className="opn-mmc-menu-popover">
            <MenuList>
              <MenuItem onClick={() => void openCreateShareWindow()}>
                {t('New Share...', 'Novo Compartilhamento...')}
              </MenuItem>
              <MenuItem
                disabled={!selectedShare || selectedShare.protected}
                onClick={() => selectedShare && void openPropertiesWindow(selectedShare, 'general')}
              >
                {t('Properties / Permissions...', 'Propriedades / Permissões...')}
              </MenuItem>
              <MenuItem
                disabled={!selectedShare || selectedShare.protected}
                onClick={() => {
                  if (selectedShare) {
                    setActionError(null);
                    setDeleteTarget(selectedShare);
                  }
                }}
              >
                {t('Stop Sharing...', 'Parar Compartilhamento...')}
              </MenuItem>
              <MenuItem onClick={() => void loadData()}>{t('Refresh', 'Atualizar')}</MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
        <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
          {t('View', 'Exibir')}
        </Button>
        <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
          {t('Help', 'Ajuda')}
        </Button>
      </div>

      {/* Barra de Ferramentas MMC */}
      <div className={styles.toolbar}>
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowLeft20Regular style={{ color: '#2563EB' }} />}
          aria-label={t('Shares', 'Compartilhamentos')}
          onClick={() => setSelectedNode('shares')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<PanelLeft20Regular style={{ color: '#2563EB' }} />}
          title={t('Show/Hide console tree', 'Mostrar/Ocultar árvore')}
          onClick={() => setTreeVisible((prev) => !prev)}
        />
        <Divider vertical style={{ height: '18px', margin: '0 3px' }} />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular style={{ color: '#16A34A' }} />}
          title={t('Refresh', 'Atualizar')}
          onClick={() => void loadData()}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<AddCircle20Regular style={{ color: '#0078D4' }} />}
          title={t('New Share', 'Novo Compartilhamento')}
          onClick={() => void openCreateShareWindow()}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Delete20Regular style={{ color: '#DC2626' }} />}
          title={t('Stop Sharing', 'Parar Compartilhamento')}
          disabled={!selectedShare || selectedShare.protected}
          onClick={() => {
            if (selectedShare) {
              setActionError(null);
              setDeleteTarget(selectedShare);
            }
          }}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Info20Regular style={{ color: '#2563EB' }} />}
          title={t('Properties & Permissions', 'Propriedades e Permissões')}
          disabled={!selectedShare || selectedShare.protected}
          onClick={() => selectedShare && void openPropertiesWindow(selectedShare, 'share')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Filter20Regular style={{ color: '#4B5563' }} />}
          title={t('Filter shares', 'Filtrar compartilhamentos')}
          onClick={() => setFilterOpen((prev) => !prev)}
        />
      </div>

      {/* Corpo dividido: Árvore Pastas Compartilhadas + Lista */}
      <div className={styles.body}>
        {treeVisible && (
          <>
            <aside className={styles.treePane} style={{ width: `${treeWidth}px` }}>
              <button
                type="button"
                className={`${styles.treeRow} ${selectedNode === 'root' ? styles.treeRowActive : ''}`}
                onClick={() => {
                  setRootExpanded((prev) => !prev);
                  setSelectedNode('root');
                }}
              >
                <span className={styles.treeChevron}>
                  {rootExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                </span>
                <FolderOpen16Regular style={{ color: '#CA8A04', flexShrink: 0 }} />
                <span>{t(`Shared Folders (${serverName})`, `Pastas Compartilhadas (${serverName})`)}</span>
              </button>

              {rootExpanded && (
                <>
                  <button
                    type="button"
                    className={`${styles.treeRow} ${selectedNode === 'shares' ? styles.treeRowActive : ''}`}
                    style={{ paddingLeft: '22px' }}
                    onClick={() => setSelectedNode('shares')}
                  >
                    <span className={styles.treeChevron} />
                    <FolderOpen16Regular style={{ color: '#0078D4', flexShrink: 0 }} />
                    <span>{t('Shares', 'Compartilhamentos')}</span>
                  </button>
                  <button
                    type="button"
                    className={`${styles.treeRow} ${selectedNode === 'sessions' ? styles.treeRowActive : ''}`}
                    style={{ paddingLeft: '22px' }}
                    onClick={() => setSelectedNode('sessions')}
                  >
                    <span className={styles.treeChevron} />
                    <Person16Regular style={{ color: '#16A34A', flexShrink: 0 }} />
                    <span>{t('Sessions', 'Sessões')}</span>
                  </button>
                  <button
                    type="button"
                    className={`${styles.treeRow} ${selectedNode === 'open-files' ? styles.treeRowActive : ''}`}
                    style={{ paddingLeft: '22px' }}
                    onClick={() => setSelectedNode('open-files')}
                  >
                    <span className={styles.treeChevron} />
                    <Document16Regular style={{ color: '#475569', flexShrink: 0 }} />
                    <span>{t('Open Files', 'Arquivos Abertos')}</span>
                  </button>
                </>
              )}
            </aside>
            <div
              className={styles.resizeHandle}
              onPointerDown={(e) => setResizingTree({ startX: e.clientX, startWidth: treeWidth })}
            />
          </>
        )}

        <div
          className={styles.listPane}
          onContextMenu={(event) => {
            if (selectedNode !== 'shares') return;
            event.preventDefault();
            setContextMenu({ x: event.clientX, y: event.clientY, target: 'share' });
          }}
        >
          {filterOpen && (
            <div className={styles.filterBar}>
              <Input
                size="small"
                contentBefore={<Search20Regular />}
                placeholder={t('Filter shares...', 'Filtrar compartilhamentos...')}
                value={search}
                onChange={(_, data) => setSearch(data.value)}
                style={{ width: '240px' }}
              />
              <Button
                size="small"
                appearance="subtle"
                onClick={() => {
                  setSearch('');
                  setFilterOpen(false);
                }}
              >
                {t('Close filter', 'Fechar filtro')}
              </Button>
            </div>
          )}

          {error && (
            <div className={styles.bannerWrap}>
              <MessageBar intent="warning">
                <MessageBarBody>{error}</MessageBarBody>
              </MessageBar>
            </div>
          )}

          {infoNotice && (
            <div className={styles.bannerWrap}>
              <MessageBar intent="info">
                <MessageBarBody>{infoNotice}</MessageBarBody>
              </MessageBar>
            </div>
          )}

          <div className={styles.tableWrap}>
            {selectedNode === 'sessions' ? (
              <table className={styles.mmcTable} aria-label={t('SMB Sessions', 'Sessões SMB')}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: '180px' }}>{t('User', 'Usuário')}</th>
                    <th className={styles.mmcTh} style={{ width: '180px' }}>{t('Computer / IP', 'Computador / IP')}</th>
                    <th className={styles.mmcTh} style={{ width: '140px' }}>{t('Protocol', 'Protocolo')}</th>
                    <th className={styles.mmcTh} style={{ width: '140px' }}>{t('Session ID', 'ID da Sessão')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((sess) => (
                    <tr
                      key={sess.sessionId}
                      className={`${styles.mmcTr} ${selectedSessionId === sess.sessionId ? styles.selectedRow : ''}`}
                      onClick={() => setSelectedSessionId(sess.sessionId)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedSessionId(sess.sessionId);
                        setContextMenu({ x: e.clientX, y: e.clientY, target: 'session' });
                      }}
                    >
                      <td className={styles.mmcTd}>{sess.username || '—'}</td>
                      <td className={styles.mmcTd}>{sess.remoteMachine || sess.hostname || '—'}</td>
                      <td className={styles.mmcTd}>{sess.dialect || 'SMB'}</td>
                      <td className={styles.mmcTd}>{sess.sessionId}</td>
                    </tr>
                  ))}
                  {!loading && sessions.length === 0 && (
                    <tr>
                      <td colSpan={4} style={{ padding: '10px 12px', color: '#6B7280', fontSize: '12px' }}>
                        {t('No active SMB sessions.', 'Nenhuma sessão SMB ativa no momento.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : selectedNode === 'open-files' ? (
              <table className={styles.mmcTable} aria-label={t('Open Files', 'Arquivos Abertos')}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: '280px' }}>{t('Open File', 'Arquivo Aberto')}</th>
                    <th className={styles.mmcTh} style={{ width: '180px' }}>{t('Share', 'Compartilhamento')}</th>
                    <th className={styles.mmcTh} style={{ width: '150px' }}>{t('Accessed By', 'Acessado por')}</th>
                    <th className={styles.mmcTh} style={{ width: '120px' }}>ID</th>
                  </tr>
                </thead>
                <tbody>
                  {openFiles.map((f) => (
                    <tr key={f.fileId} className={styles.mmcTr}>
                      <td className={styles.mmcTd}>{f.filename}</td>
                      <td className={styles.mmcTd}>{f.servicePath}</td>
                      <td className={styles.mmcTd}>{f.username || '—'}</td>
                      <td className={styles.mmcTd}>{f.fileId}</td>
                    </tr>
                  ))}
                  {!loading && openFiles.length === 0 && (
                    <tr>
                      <td colSpan={4} style={{ padding: '10px 12px', color: '#6B7280', fontSize: '12px' }}>
                        {t('No open files in SMB shares.', 'Nenhum arquivo aberto no momento.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              <table className={styles.mmcTable} aria-label={t('Shared Folders', 'Compartilhamentos')}>
                <thead>
                  <tr>
                    {[
                      t('Share Name', 'Nome do Compartilhamento'),
                      t('Folder Path', 'Caminho da Pasta'),
                      t('Network Path (UNC)', 'Caminho de Rede (UNC)'),
                      t('Access Mode', 'Modo'),
                      t('Description', 'Descrição'),
                      'Status',
                    ].map((label, idx) => (
                      <th
                        key={label}
                        className={styles.mmcTh}
                        style={{ width: `${shareColWidths[idx]}px` }}
                      >
                        {label}
                        <span
                          className={styles.colResizer}
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setResizingCol({ index: idx, startX: e.clientX, startWidth: shareColWidths[idx] });
                          }}
                        />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredShares.map((share) => (
                    <tr
                      key={share.name}
                      className={`${styles.mmcTr} ${selectedShareName === share.name ? styles.selectedRow : ''}`}
                      onClick={() => setSelectedShareName(share.name)}
                      onDoubleClick={() => void openPropertiesWindow(share, 'share')}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedShareName(share.name);
                        setContextMenu({ x: e.clientX, y: e.clientY, target: 'share' });
                      }}
                    >
                      <td className={styles.mmcTd}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <FolderOpen16Regular style={{ color: '#0078D4', flexShrink: 0 }} />
                          <span>{share.name}</span>
                          {share.protected && (
                            <LockClosed16Regular
                              style={{ color: '#6B7280', flexShrink: 0 }}
                              title={t('Protected system share', 'Compartilhamento protegido do sistema')}
                            />
                          )}
                        </span>
                      </td>
                      <td className={styles.mmcTd}>{share.path || '—'}</td>
                      <td className={styles.mmcTd}>{share.uncPath}</td>
                      <td className={styles.mmcTd}>
                        {share.readOnly
                          ? t('Read-Only', 'Somente Leitura')
                          : t('Read / Write', 'Leitura / Gravação')}
                        {share.abe ? ' • ABE' : ''}
                      </td>
                      <td className={styles.mmcTd}>{share.comment || '—'}</td>
                      <td className={styles.mmcTd}>
                        {share.existsOnDisk
                          ? t('Active', 'Ativo')
                          : t('Missing folder', 'Pasta ausente')}
                      </td>
                    </tr>
                  ))}
                  {!loading && filteredShares.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ padding: '10px 12px', color: '#6B7280', fontSize: '12px' }}>
                        {t(
                          'No shares configured. Right-click here to create a new share under /srv/shares/.',
                          'Nenhum compartilhamento configurado. Clique com o botão direito para criar um compartilhamento em /srv/shares/.'
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* Barra de status inferior */}
      <div className={styles.statusBar}>
        <Text size={100}>
          {selectedNode === 'sessions'
            ? t(`${sessions.length} active session(s)`, `${sessions.length} sessão(ões) ativa(s)`)
            : selectedNode === 'open-files'
              ? t(`${openFiles.length} open file(s)`, `${openFiles.length} arquivo(s) aberto(s)`)
              : t(`${filteredShares.length} share(s)`, `${filteredShares.length} compartilhamento(s)`)}
        </Text>
        <Text size={100}>
          Samba File Server (SMB/CIFS) • {serviceStatus} • Raiz padrão: /srv/shares
        </Text>
      </div>

      {/* Menu de Contexto */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className={styles.contextMenu}
          style={{
            left: `${Math.min(contextMenu.x, window.innerWidth - 240)}px`,
            top: `${Math.min(contextMenu.y, window.innerHeight - 240)}px`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.target === 'share' ? (
            <>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => void openCreateShareWindow()}
              >
                <span>{t('New Share...', 'Novo Compartilhamento...')}</span>
              </button>
              <div className={styles.contextDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                disabled={!selectedShare || selectedShare.protected}
                onClick={() => selectedShare && void openPropertiesWindow(selectedShare, 'share')}
              >
                <span>{t('Permissions & Properties...', 'Permissões e Propriedades...')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                disabled={!selectedShare || selectedShare.protected}
                onClick={() => {
                  setContextMenu(null);
                  if (selectedShare) {
                    setActionError(null);
                    setDeleteTarget(selectedShare);
                  }
                }}
              >
                <span>{t('Stop Sharing...', 'Parar Compartilhamento...')}</span>
              </button>
              <div className={styles.contextDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setContextMenu(null);
                  void loadData();
                }}
              >
                <span>{t('Refresh', 'Atualizar')}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              className={styles.contextMenuItem}
              disabled={!selectedSession || !selectedSession.remoteMachine}
              onClick={() => selectedSession && void handleCloseSession(selectedSession)}
            >
              <span>{t('Close Session', 'Encerrar Sessão')}</span>
            </button>
          )}
        </div>
      )}

      {/* Janela MMC: Novo Compartilhamento (/srv/shares/*) */}
      <DraggableMmcWindow open={createOpen} width="440px" onClose={() => setCreateOpen(false)}>
        <div className={styles.mmcWinTitleBar} data-mmc-titlebar="true">
          <span className={styles.mmcWinTitleText}>{t('New Share', 'Novo Compartilhamento')}</span>
          <button type="button" className={styles.mmcWinCloseBtn} onClick={() => setCreateOpen(false)}>
            ×
          </button>
        </div>
        <div className={styles.mmcWinBody}>
          {actionError && (
            <MessageBar intent="error" style={{ marginBottom: '10px' }}>
              <MessageBarBody>{actionError}</MessageBarBody>
            </MessageBar>
          )}

          <div className={styles.dialogField}>
            <label className={styles.mmcWinLabel} htmlFor="fs-new-name">
              {t('Share name (use trailing $ for hidden share):', 'Nome do compartilhamento (use $ no final para ocultar):')}
            </label>
            <input
              id="fs-new-name"
              type="text"
              className={styles.mmcWinInput}
              placeholder="Ex.: Financeiro ou Backup$"
              value={newName}
              onChange={(e) => {
                const val = e.target.value;
                setNewName(val);
                const cleanFolder = val.trim().replace(/\$+$/, '');
                setNewPath(cleanFolder ? `/srv/shares/${cleanFolder}` : '/srv/shares/');
              }}
            />
          </div>

          <div className={styles.dialogField}>
            <label className={styles.mmcWinLabel} htmlFor="fs-new-path">
              {t('Folder path (standardized in /srv/shares/):', 'Caminho da pasta (padronizado em /srv/shares/):')}
            </label>
            <input
              id="fs-new-path"
              type="text"
              className={styles.mmcWinInput}
              value={newPath}
              onChange={(e) => setNewPath(e.target.value)}
            />
            {existingFolders.length > 0 && (
              <select
                className={styles.mmcWinSelect}
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    setNewPath(e.target.value);
                  }
                }}
              >
                <option value="">{t('Select existing folder in /srv/shares...', 'Selecionar pasta existente em /srv/shares...')}</option>
                {existingFolders.map((f) => (
                  <option key={f.path} value={f.path}>
                    {f.path}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className={styles.dialogField}>
            <label className={styles.mmcWinLabel} htmlFor="fs-new-comment">
              {t('Description:', 'Descrição:')}
            </label>
            <input
              id="fs-new-comment"
              type="text"
              className={styles.mmcWinInput}
              placeholder="Ex.: Arquivos do setor financeiro"
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <Checkbox
              checked={newBrowseable}
              onChange={(_, d) => setNewBrowseable(Boolean(d.checked))}
              label={t('Visible in network browse (browseable)', 'Visível na rede (browseable)')}
            />
            <Checkbox
              checked={newReadOnly}
              onChange={(_, d) => setNewReadOnly(Boolean(d.checked))}
              label={t('Read-only share', 'Compartilhamento somente leitura')}
            />
            <Checkbox
              checked={newAbe}
              onChange={(_, d) => setNewAbe(Boolean(d.checked))}
              label={t('Enable Access-Based Enumeration (ABE)', 'Habilitar Access-Based Enumeration (ABE)')}
            />
          </div>

          <div className={styles.mmcWinFooter}>
            <button
              type="button"
              className={styles.mmcWinBtn}
              disabled={submitting || !newName.trim()}
              onClick={() => void handleCreateShare()}
            >
              {submitting ? t('Creating...', 'Criando...') : t('OK', 'OK')}
            </button>
            <button type="button" className={styles.mmcWinBtn} onClick={() => setCreateOpen(false)}>
              {t('Cancel', 'Cancelar')}
            </button>
          </div>
        </div>
      </DraggableMmcWindow>

      {/* Janela MMC: Propriedades e Permissões (Geral / Compartilhamento / Segurança) */}
      <DraggableMmcWindow open={Boolean(propsShare)} width="520px" onClose={() => setPropsShare(null)}>
        <div className={styles.mmcWinTitleBar} data-mmc-titlebar="true">
          <span className={styles.mmcWinTitleText}>
            {t(`Properties: ${propsShare?.name ?? ''}`, `Propriedades de ${propsShare?.name ?? ''}`)}
          </span>
          <button type="button" className={styles.mmcWinCloseBtn} onClick={() => setPropsShare(null)}>
            ×
          </button>
        </div>
        <div className={styles.mmcWinBody}>
          {actionError && (
            <MessageBar intent="error" style={{ marginBottom: '10px' }}>
              <MessageBarBody>{actionError}</MessageBarBody>
            </MessageBar>
          )}

          <div className={styles.tabsRow}>
            <button
              type="button"
              className={`${styles.tabBtn} ${propsTab === 'general' ? styles.tabBtnActive : ''}`}
              onClick={() => setPropsTab('general')}
            >
              {t('General', 'Geral')}
            </button>
            <button
              type="button"
              className={`${styles.tabBtn} ${propsTab === 'share' ? styles.tabBtnActive : ''}`}
              onClick={() => {
                setPropsTab('share');
                setSelectedPermIdx(null);
              }}
            >
              {t('Share Permissions', 'Compartilhamento')}
            </button>
            <button
              type="button"
              className={`${styles.tabBtn} ${propsTab === 'security' ? styles.tabBtnActive : ''}`}
              onClick={() => {
                setPropsTab('security');
                setSelectedPermIdx(null);
              }}
            >
              {t('Security (ACLs)', 'Segurança (ACLs)')}
            </button>
          </div>

          <div className={styles.tabSurface}>
            {propsTab === 'general' && (
              <>
                <div className={styles.dialogField}>
                  <label className={styles.mmcWinLabel}>{t('Local path:', 'Caminho no servidor:')}</label>
                  <input type="text" readOnly disabled className={styles.mmcWinInput} value={propsShare?.path ?? ''} />
                </div>
                <div className={styles.dialogField}>
                  <label className={styles.mmcWinLabel}>{t('Network path (UNC):', 'Caminho na rede (UNC):')}</label>
                  <input type="text" readOnly disabled className={styles.mmcWinInput} value={propsShare?.uncPath ?? ''} />
                </div>
                <div className={styles.dialogField}>
                  <label className={styles.mmcWinLabel}>{t('Description:', 'Descrição:')}</label>
                  <input
                    type="text"
                    className={styles.mmcWinInput}
                    value={editComment}
                    onChange={(e) => setEditComment(e.target.value)}
                  />
                </div>
                <Checkbox
                  checked={editBrowseable}
                  onChange={(_, d) => setEditBrowseable(Boolean(d.checked))}
                  label={t('Visible on network (browseable)', 'Visível na rede (browseable)')}
                />
                <Checkbox
                  checked={editReadOnly}
                  onChange={(_, d) => setEditReadOnly(Boolean(d.checked))}
                  label={t('Read-only', 'Somente leitura')}
                />
                <Checkbox
                  checked={editAbe}
                  onChange={(_, d) => setEditAbe(Boolean(d.checked))}
                  label={t('Access-Based Enumeration (ABE)', 'Access-Based Enumeration (ABE)')}
                />
              </>
            )}

            {propsTab === 'share' && (
              <>
                <Text size={200} style={{ display: 'block', marginBottom: '6px' }}>
                  {t('Group or user names (SMB Share):', 'Nomes de grupo ou de usuário (Compartilhamento SMB):')}
                </Text>
                <div className={styles.permListBox}>
                  {sharePerms.map((entry, idx) => (
                    <div
                      key={`${entry.principal}-${idx}`}
                      onClick={() => setSelectedPermIdx(idx)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '4px 8px',
                        fontSize: '12px',
                        cursor: 'pointer',
                        backgroundColor: selectedPermIdx === idx ? '#CCE8FF' : 'transparent',
                      }}
                    >
                      <span>{entry.isGroup ? `@${entry.principal}` : entry.principal}</span>
                      <select
                        className={styles.mmcWinSelect}
                        style={{ width: '150px' }}
                        value={entry.access}
                        onChange={(e) => {
                          const val = e.target.value as SharePermissionAccess;
                          setSharePerms((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, access: val } : item))
                          );
                        }}
                      >
                        <option value="full">{t('Full Control', 'Controle Total')}</option>
                        <option value="change">{t('Change', 'Alteração')}</option>
                        <option value="read">{t('Read', 'Leitura')}</option>
                        <option value="deny">{t('Deny', 'Negar')}</option>
                      </select>
                    </div>
                  ))}
                  {sharePerms.length === 0 && (
                    <div style={{ padding: '8px', color: '#6B7280', fontSize: '12px' }}>
                      {t('No explicit share permissions configured.', 'Nenhuma permissão SMB explícita configurada.')}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className={styles.mmcWinBtn}
                    onClick={() => void openPrincipalPicker('share')}
                  >
                    {t('Add...', 'Adicionar...')}
                  </button>
                  <button
                    type="button"
                    className={styles.mmcWinBtn}
                    disabled={selectedPermIdx === null}
                    onClick={() => {
                      if (selectedPermIdx !== null) {
                        setSharePerms((prev) => prev.filter((_, i) => i !== selectedPermIdx));
                        setSelectedPermIdx(null);
                      }
                    }}
                  >
                    {t('Remove', 'Remover')}
                  </button>
                </div>
              </>
            )}

            {propsTab === 'security' && (
              <>
                <Text size={200} style={{ display: 'block', marginBottom: '6px' }}>
                  {t('Folder ACL permissions (POSIX / Windows):', 'Permissões de pasta (ACL / Segurança):')}
                </Text>
                <div className={styles.permListBox}>
                  {fsAcls.map((entry, idx) => (
                    <div
                      key={`${entry.principal}-${idx}`}
                      onClick={() => setSelectedPermIdx(idx)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '4px 8px',
                        fontSize: '12px',
                        cursor: 'pointer',
                        backgroundColor: selectedPermIdx === idx ? '#CCE8FF' : 'transparent',
                      }}
                    >
                      <span>{entry.isGroup ? `@${entry.principal}` : entry.principal}</span>
                      <select
                        className={styles.mmcWinSelect}
                        style={{ width: '185px' }}
                        value={entry.perms}
                        onChange={(e) => {
                          const val = e.target.value as FilesystemAclPerms;
                          setFsAcls((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, perms: val } : item))
                          );
                        }}
                      >
                        <option value="rwx">{t('Full Control / Modify (rwx)', 'Controle Total / Modificar (rwx)')}</option>
                        <option value="r-x">{t('Read & Execute (r-x)', 'Leitura e Execução (r-x)')}</option>
                        <option value="r--">{t('Read Only (r--)', 'Somente Leitura (r--)')}</option>
                        <option value="-wx">{t('Write Only (-wx)', 'Somente Gravação (-wx)')}</option>
                        <option value="---">{t('No Access (---)', 'Sem Acesso (---)')}</option>
                      </select>
                    </div>
                  ))}
                  {fsAcls.length === 0 && (
                    <div style={{ padding: '8px', color: '#6B7280', fontSize: '12px' }}>
                      {t('No explicit ACL entries loaded.', 'Nenhuma entrada ACL explícita carregada.')}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                  <button
                    type="button"
                    className={styles.mmcWinBtn}
                    onClick={() => void openPrincipalPicker('security')}
                  >
                    {t('Add...', 'Adicionar...')}
                  </button>
                  <button
                    type="button"
                    className={styles.mmcWinBtn}
                    disabled={selectedPermIdx === null}
                    onClick={() => {
                      if (selectedPermIdx !== null) {
                        setFsAcls((prev) => prev.filter((_, i) => i !== selectedPermIdx));
                        setSelectedPermIdx(null);
                      }
                    }}
                  >
                    {t('Remove', 'Remover')}
                  </button>
                </div>
                <Checkbox
                  checked={aclRecursive}
                  onChange={(_, d) => setAclRecursive(Boolean(d.checked))}
                  label={t('Apply ACLs recursively to subfolders and files', 'Aplicar ACLs recursivamente em subpastas e arquivos')}
                />
              </>
            )}
          </div>

          <div className={styles.mmcWinFooter}>
            <button
              type="button"
              className={styles.mmcWinBtn}
              disabled={submitting}
              onClick={() => void handleSaveProperties()}
            >
              {submitting ? t('Saving...', 'Salvando...') : t('OK', 'OK')}
            </button>
            <button type="button" className={styles.mmcWinBtn} onClick={() => setPropsShare(null)}>
              {t('Cancel', 'Cancelar')}
            </button>
          </div>
        </div>
      </DraggableMmcWindow>

      {/* Janela MMC: Selecionar Usuários ou Grupos do AD */}
      <DraggableMmcWindow
        open={Boolean(pickerTarget)}
        width="380px"
        zIndex={3200}
        onClose={() => setPickerTarget(null)}
      >
        <div className={styles.mmcWinTitleBar} data-mmc-titlebar="true">
          <span className={styles.mmcWinTitleText}>
            {t('Select Users or Groups', 'Selecionar Usuários ou Grupos')}
          </span>
          <button type="button" className={styles.mmcWinCloseBtn} onClick={() => setPickerTarget(null)}>
            ×
          </button>
        </div>
        <div className={styles.mmcWinBody} data-fs-submodal="true">
          <div className={styles.dialogField}>
            <label className={styles.mmcWinLabel}>{t('Filter AD users/groups:', 'Filtrar usuários/grupos do AD:')}</label>
            <input
              type="text"
              className={styles.mmcWinInput}
              placeholder="Ex.: Domain Admins, Financeiro..."
              value={principalSearch}
              onChange={(e) => setPrincipalSearch(e.target.value)}
            />
          </div>
          <div className={styles.permListBox} style={{ maxHeight: '190px' }}>
            {filteredPrincipals.map((item) => (
              <div
                key={item.dn}
                onDoubleClick={() => handleAddPrincipal(item)}
                onClick={() => handleAddPrincipal(item)}
                style={{
                  padding: '4px 8px',
                  fontSize: '12px',
                  cursor: 'pointer',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span>{item.samAccountName || item.name}</span>
                <span style={{ color: '#6B7280' }}>{item.type}</span>
              </div>
            ))}
          </div>
          <div className={styles.mmcWinFooter}>
            <button type="button" className={styles.mmcWinBtn} onClick={() => setPickerTarget(null)}>
              {t('Close', 'Fechar')}
            </button>
          </div>
        </div>
      </DraggableMmcWindow>

      {/* Janela MMC: Confirmar Parada de Compartilhamento */}
      <DraggableMmcWindow
        open={Boolean(deleteTarget)}
        width="400px"
        onClose={() => setDeleteTarget(null)}
      >
        <div className={styles.mmcWinTitleBar} data-mmc-titlebar="true">
          <span className={styles.mmcWinTitleText}>{t('Stop Sharing', 'Parar Compartilhamento')}</span>
          <button type="button" className={styles.mmcWinCloseBtn} onClick={() => setDeleteTarget(null)}>
            ×
          </button>
        </div>
        <div className={styles.mmcWinBody}>
          {actionError && (
            <MessageBar intent="error" style={{ marginBottom: '10px' }}>
              <MessageBarBody>{actionError}</MessageBarBody>
            </MessageBar>
          )}
          <Text size={200}>
            {t('Do you want to remove the share', 'Deseja remover o compartilhamento')}{' '}
            <strong>{deleteTarget?.name}</strong>?{' '}
            {t(
              'Files in the server folder will be preserved on disk.',
              'Os arquivos na pasta do servidor serão preservados no disco.'
            )}
          </Text>
          <div className={styles.mmcWinFooter}>
            <button
              type="button"
              className={styles.mmcWinBtn}
              disabled={submitting}
              onClick={() => void handleDeleteShare()}
            >
              {submitting ? t('Removing...', 'Removendo...') : t('Yes', 'Sim')}
            </button>
            <button type="button" className={styles.mmcWinBtn} onClick={() => setDeleteTarget(null)}>
              {t('No', 'Não')}
            </button>
          </div>
        </div>
      </DraggableMmcWindow>
    </div>
  );
}
