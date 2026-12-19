import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Spinner,
  makeStyles,
} from '@fluentui/react-components';
import {
  Dismiss16Regular,
  Shield16Filled,
} from '@fluentui/react-icons';
import { fetchAdPrincipals, type AdPrincipalItem } from '../services/adService';
import {
  fetchExplorerEntryProperties,
  type ExplorerEntryPropertiesResponse,
} from '../services/explorerService';
import {
  createFileServerShare,
  deleteFileServerShare,
  fetchFileServerShares,
  fetchPathAcls,
  fetchSharePermissions,
  savePathAcls,
  saveSharePermissions,
  updateFileServerShare,
  type FileServerShare,
  type FilesystemAclEntry,
  type FilesystemAclPerms,
  type SharePermissionAccess,
  type SharePermissionEntry,
} from '../services/fileServerService';
import { useI18n } from '../i18n/I18nContext';
import { Win11FolderIcon } from './Win11FolderIcon';
import { Win11TextFileIcon } from './Win11TextFileIcon';

interface EntryPropertiesWindowProps {
  targetPath: string | null;
  onClose: () => void;
}

type PropertiesTab = 'general' | 'sharing' | 'security' | 'details';
type PrincipalRole = 'owner' | 'group' | 'others';

const useStyles = makeStyles({
  window: {
    position: 'fixed',
    zIndex: 945,
    width: 'min(386px, calc(100vw - 24px))',
    backgroundColor: '#f0f0f0',
    border: '1px solid #8f8f8f',
    borderRadius: '0',
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.25)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    fontSize: '12px',
    color: '#111827',
  },
  titleBar: {
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 4px 0 10px',
    backgroundColor: '#f5f5f5',
    userSelect: 'none',
    cursor: 'move',
  },
  titleLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    minWidth: 0,
    flex: 1,
  },
  titleText: {
    fontSize: '12px',
    fontWeight: 400,
    color: '#374151',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  tabsBar: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '2px',
    padding: '6px 10px 0',
    backgroundColor: '#f0f0f0',
  },
  tabBtn: {
    height: '22px',
    padding: '0 10px',
    border: '1px solid #d9d9d9',
    borderBottom: 'none',
    backgroundColor: '#f5f5f5',
    color: '#374151',
    fontSize: '12px',
    cursor: 'pointer',
    borderTopLeftRadius: '2px',
    borderTopRightRadius: '2px',
  },
  tabBtnActive: {
    backgroundColor: '#ffffff',
    color: '#111827',
    height: '24px',
    position: 'relative',
    top: '1px',
    zIndex: 2,
    borderBottom: '1px solid #ffffff',
  },
  tabBody: {
    margin: '0 10px',
    padding: '12px',
    backgroundColor: '#ffffff',
    border: '1px solid #d9d9d9',
    height: '385px',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    boxSizing: 'border-box',
  },
  heroRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
  },
  nameBox: {
    flex: 1,
    padding: '4px 7px',
    border: '1px solid #7a7a7a',
    backgroundColor: '#ffffff',
    borderRadius: '1px',
    fontSize: '12px',
    color: '#111827',
    wordBreak: 'break-word',
  },
  divider: {
    height: '1px',
    backgroundColor: '#d9d9d9',
    margin: '0',
  },
  propGrid: {
    display: 'grid',
    gridTemplateColumns: '100px 1fr',
    rowGap: '6px',
    columnGap: '10px',
    alignItems: 'start',
  },
  propLabel: {
    color: '#111827',
  },
  propValue: {
    color: '#111827',
    wordBreak: 'break-word',
  },
  attrCol: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  securityList: {
    border: '1px solid #828790',
    borderRadius: '0',
    backgroundColor: '#ffffff',
    overflow: 'hidden',
  },
  securityRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    width: '100%',
    padding: '3px 8px',
    border: 'none',
    backgroundColor: '#ffffff',
    textAlign: 'left',
    fontSize: '12px',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#e5f3ff',
    },
  },
  securityRowActive: {
    backgroundColor: '#cce8ff',
    ':hover': {
      backgroundColor: '#cce8ff',
    },
  },
  permTable: {
    width: '100%',
    borderCollapse: 'collapse',
    border: '1px solid #828790',
    fontSize: '12px',
  },
  permTh: {
    textAlign: 'left',
    padding: '4px 8px',
    backgroundColor: '#f9fafb',
    borderBottom: '1px solid #e5e7eb',
    fontWeight: 500,
    color: '#4b5563',
  },
  permTd: {
    padding: '4px 8px',
    borderBottom: '1px solid #f3f4f6',
  },
  detailsTable: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '12px',
  },
  detailsTdLabel: {
    width: '125px',
    padding: '5px 6px',
    color: '#4b5563',
    borderBottom: '1px solid #f3f4f6',
    verticalAlign: 'top',
  },
  detailsTdValue: {
    padding: '5px 6px',
    color: '#111827',
    borderBottom: '1px solid #f3f4f6',
    wordBreak: 'break-word',
  },
  footer: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
    padding: '10px',
    backgroundColor: '#f0f0f0',
  },
  winBtn: {
    minWidth: '74px',
    height: '24px',
    padding: '0 12px',
    fontSize: '12px',
    border: '1px solid #adadad',
    borderRadius: '2px',
    backgroundColor: '#e1e1e1',
    color: '#111827',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#e5f1fb',
      borderTopColor: '#0078d7',
      borderRightColor: '#0078d7',
      borderBottomColor: '#0078d7',
      borderLeftColor: '#0078d7',
    },
    ':disabled': {
      color: '#6b7280',
      cursor: 'default',
    },
  },
  groupBox: {
    border: '1px solid #d0d0d0',
    padding: '12px 12px 12px',
    position: 'relative',
    marginTop: '6px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  groupBoxLegend: {
    position: 'absolute',
    top: '-9px',
    left: '8px',
    backgroundColor: '#ffffff',
    padding: '0 4px',
    fontSize: '12px',
    color: '#111827',
  },
  subModalOverlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 980,
    pointerEvents: 'none',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subModalBox: {
    pointerEvents: 'auto',
    width: 'min(430px, calc(100vw - 24px))',
    backgroundColor: '#f0f0f0',
    border: '1px solid #8f8f8f',
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.25)',
    display: 'flex',
    flexDirection: 'column',
    fontSize: '12px',
    color: '#111827',
  },
  subInput: {
    width: '100%',
    height: '24px',
    padding: '2px 6px',
    border: '1px solid #7a7a7a',
    backgroundColor: '#ffffff',
    color: '#111827',
    fontSize: '12px',
    boxSizing: 'border-box',
  },
  subSelect: {
    height: '24px',
    padding: '1px 6px',
    border: '1px solid #7a7a7a',
    backgroundColor: '#ffffff',
    color: '#111827',
    fontSize: '12px',
  },
  permBox: {
    border: '1px solid #828790',
    borderRadius: '0',
    backgroundColor: '#ffffff',
    maxHeight: '130px',
    overflowY: 'auto',
  },
});

function formatSizeDetailed(
  bytes: number,
  isPt: boolean
): string {
  const exact = bytes.toLocaleString(isPt ? 'pt-BR' : 'en-US');
  if (bytes < 1024) {
    return `${exact} bytes`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB (${exact} bytes)`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB (${exact} bytes)`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB (${exact} bytes)`;
}

const PROTECTED_SYSTEM_ACL_PRINCIPALS = new Set(['opnadmin', 'apiopnserver', 'root']);

function isProtectedSystemAclPrincipal(principal?: string | null): boolean {
  if (!principal) return false;
  return PROTECTED_SYSTEM_ACL_PRINCIPALS.has(principal.trim().toLowerCase());
}

function parseRwxTriple(permString: string, role: PrincipalRole) {
  const offset = role === 'owner' ? 1 : role === 'group' ? 4 : 7;
  const slice = permString.slice(offset, offset + 3);
  return {
    read: slice[0] === 'r',
    write: slice[1] === 'w',
    execute: slice[2] !== '-' && Boolean(slice[2]),
  };
}

function MmcUserIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <circle cx="8" cy="5.2" r="2.7" fill="#93C5FD" stroke="#1D4ED8" strokeWidth="1" />
      <path d="M3 13.5c.4-2.8 2.4-4.2 5-4.2s4.6 1.4 5 4.2z" fill="#60A5FA" stroke="#1D4ED8" strokeWidth="1" />
    </svg>
  );
}

function MmcGroupIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <circle cx="6" cy="5.5" r="2.2" fill="#86EFAC" stroke="#15803D" strokeWidth="0.9" />
      <path d="M2 13c.3-2.2 1.8-3.4 4-3.4s3.7 1.2 4 3.4z" fill="#4ADE80" stroke="#15803D" strokeWidth="0.9" />
      <circle cx="10.8" cy="6.2" r="1.9" fill="#93C5FD" stroke="#1D4ED8" strokeWidth="0.9" />
      <path d="M8.5 13c.3-1.8 1.3-2.8 2.8-2.8 1.6 0 2.5 1 2.7 2.8z" fill="#60A5FA" stroke="#1D4ED8" strokeWidth="0.9" />
    </svg>
  );
}

function DraggableSubWindow({
  open,
  width,
  zIndex,
  onClose,
  children,
}: {
  open: boolean;
  width: string;
  zIndex: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      setOffset({
        x: drag.origX + (event.clientX - drag.startX),
        y: drag.origY + (event.clientY - drag.startY),
      });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex,
        pointerEvents: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="false"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const target = e.target as HTMLElement | null;
          if (!target || target.closest('button')) return;
          if (!target.closest('[data-mmc-titlebar="true"]')) return;
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: offset.x,
            origY: offset.y,
          };
        }}
        style={{
          pointerEvents: 'auto',
          width,
          backgroundColor: '#f0f0f0',
          border: '1px solid #8f8f8f',
          borderRadius: '0',
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
          fontSize: '12px',
          color: '#111827',
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function EntryPropertiesWindow({
  targetPath,
  onClose,
}: EntryPropertiesWindowProps) {
  const styles = useStyles();
  const { isPt, t } = useI18n();
  const [tab, setTab] = useState<PropertiesTab>('general');
  const [propsData, setPropsData] =
    useState<ExplorerEntryPropertiesResponse | null>(null);
  const [matchedShare, setMatchedShare] = useState<FileServerShare | null>(null);
  const [shareModalMode, setShareModalMode] = useState<'simple' | 'advanced' | null>(null);
  const [shareEnabled, setShareEnabled] = useState(false);
  const [shareNameInput, setShareNameInput] = useState('');
  const [shareUserLimit, setShareUserLimit] = useState('99999');
  const [shareCommentInput, setShareCommentInput] = useState('');
  const [shareReadOnly, setShareReadOnly] = useState(false);
  const [shareAbe, setShareAbe] = useState(true);
  const [sharePerms, setSharePerms] = useState<SharePermissionEntry[]>([]);
  const [selectedSharePermIdx, setSelectedSharePermIdx] = useState<number | null>(0);
  const [permissionsModalOpen, setPermissionsModalOpen] = useState(false);
  const [principalPickerOpen, setPrincipalPickerOpen] = useState(false);
  const [adPrincipals, setAdPrincipals] = useState<AdPrincipalItem[]>([]);
  const [pickerContext, setPickerContext] = useState<'share' | 'acl' | 'adv'>('share');
  const [pickerObjectTypes, setPickerObjectTypes] = useState({
    users: true,
    groups: true,
    builtin: true,
  });
  const [pickerTypesOpen, setPickerTypesOpen] = useState(false);
  const [pickerExamplesOpen, setPickerExamplesOpen] = useState(false);
  const [pickerAdvancedOpen, setPickerAdvancedOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerMatches, setPickerMatches] = useState<
    Array<{ principal: string; displayLabel: string; typeLabel: string; isGroup: boolean }>
  >([]);
  const [pickerSelectedPrincipals, setPickerSelectedPrincipals] = useState<string[]>([]);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [shareSaving, setShareSaving] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [pathAcls, setPathAcls] = useState<FilesystemAclEntry[]>([]);
  const [pathInheritanceDisabled, setPathInheritanceDisabled] = useState(false);
  const [aclEditable, setAclEditable] = useState(false);
  const [selectedAclKey, setSelectedAclKey] = useState<string>('owner');
  const [aclEditModalOpen, setAclEditModalOpen] = useState(false);
  const [draftAcls, setDraftAcls] = useState<FilesystemAclEntry[]>([]);
  const [selectedDraftAclIdx, setSelectedDraftAclIdx] = useState<number | null>(null);
  const [aclRecursive, setAclRecursive] = useState(false);
  const [aclSaving, setAclSaving] = useState(false);
  const [aclMsg, setAclMsg] = useState<string | null>(null);
  const [advancedSecurityModalOpen, setAdvancedSecurityModalOpen] = useState(false);
  const [advAcls, setAdvAcls] = useState<FilesystemAclEntry[]>([]);
  const [selectedAdvAclIdx, setSelectedAdvAclIdx] = useState<number | null>(null);
  const [advInheritanceDisabled, setAdvInheritanceDisabled] = useState(false);
  const [advInheritancePromptOpen, setAdvInheritancePromptOpen] = useState(false);
  const [advReplaceChildren, setAdvReplaceChildren] = useState(false);
  const [advSaving, setAdvSaving] = useState(false);
  const [advMsg, setAdvMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState({ x: 200, y: 90 });
  const [drag, setDrag] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (!targetPath) return;
    setTab('general');
    const baseWidth = Math.min(410, window.innerWidth - 24);
    const baseX = Math.max(12, Math.round((window.innerWidth - baseWidth) / 2));
    const baseY = Math.max(24, Math.round((window.innerHeight - 460) / 2));
    setPos({ x: baseX, y: baseY });

    let cancelled = false;
    setLoading(true);
    setError(null);
    setMatchedShare(null);
    setShareModalMode(null);
    setShareMsg(null);
    setAclEditModalOpen(false);
    setAclMsg(null);
    setAdvancedSecurityModalOpen(false);
    setAdvInheritanceDisabled(false);
    setAdvInheritancePromptOpen(false);
    setPathInheritanceDisabled(false);
    setSelectedAclKey('owner');
    void Promise.allSettled([
      fetchExplorerEntryProperties(targetPath),
      fetchFileServerShares(),
      fetchPathAcls(targetPath),
    ])
      .then(([entryRes, sharesRes, aclsRes]) => {
        if (cancelled) return;
        if (entryRes.status === 'fulfilled') {
          const res = entryRes.value;
          setPropsData(res);
          if (sharesRes.status === 'fulfilled' && res.isDirectory) {
            const normTarget = res.path.replace(/\/+$/, '');
            const found =
              sharesRes.value.shares.find(
                (s) => s.path.replace(/\/+$/, '') === normTarget
              ) ?? null;
            setMatchedShare(found);
          }
          if (aclsRes.status === 'fulfilled') {
            setPathAcls(aclsRes.value.acls);
            setAclEditable(aclsRes.value.editable);
            setPathInheritanceDisabled(Boolean(aclsRes.value.inheritanceDisabled));
          } else {
            setPathAcls([]);
            setPathInheritanceDisabled(false);
            setAclEditable(
              res.path.startsWith('/srv/shares/') || res.path.startsWith('/var/lib/samba/sysvol/')
            );
          }
        } else {
          setPropsData(null);
          const err = entryRes.reason;
          setError(
            err instanceof Error
              ? err.message
              : t(
                  'Could not load properties.',
                  'Não foi possível carregar as propriedades.'
                )
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [targetPath, t]);

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const nextX = Math.max(
        8,
        Math.min(window.innerWidth - 160, drag.origX + (e.clientX - drag.startX))
      );
      const nextY = Math.max(
        8,
        Math.min(window.innerHeight - 80, drag.origY + (e.clientY - drag.startY))
      );
      setPos({ x: nextX, y: nextY });
    };
    const onUp = () => setDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [drag]);

  if (!targetPath) {
    return null;
  }

  const displayName = propsData?.name ?? targetPath.split('/').filter(Boolean).pop() ?? targetPath;
  const formatDateTime = (iso?: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(isPt ? 'pt-BR' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  };

  const getTypeLabel = (data: ExplorerEntryPropertiesResponse) => {
    if (data.isDirectory) {
      return t('File folder', 'Pasta de arquivos');
    }
    const ext = data.extension;
    if (ext === '.txt') return t('Text Document (.txt)', 'Documento de Texto (.txt)');
    if (ext === '.iso') return t('Disc Image File (.iso)', 'Arquivo de Imagem de Disco (.iso)');
    if (ext === '.img') return t('Disc Image (.img)', 'Imagem de Disco (.img)');
    if (ext === '.log') return t('Log File (.log)', 'Arquivo de Log (.log)');
    if (ext === '.json') return t('JSON File (.json)', 'Arquivo JSON (.json)');
    if (ext === '.conf' || ext === '.cfg') return t('Configuration File', 'Arquivo de Configuração');
    if (ext) return `${ext.replace('.', '').toUpperCase()} ${t('File', 'Arquivo')} (${ext})`;
    return t('File', 'Arquivo');
  };

  const openShareModal = async (mode: 'simple' | 'advanced') => {
    if (!propsData) return;
    setShareMsg(null);
    setShareModalMode(mode);
    setPermissionsModalOpen(false);
    setPrincipalPickerOpen(false);
    setShareEnabled(mode === 'simple' ? true : Boolean(matchedShare));
    setShareNameInput(matchedShare?.name ?? propsData.name);
    setShareUserLimit('99999');
    setShareCommentInput(matchedShare?.comment ?? '');
    setShareReadOnly(matchedShare?.readOnly ?? false);
    setShareAbe(matchedShare?.abe ?? true);

    const [principalsRes, permsRes] = await Promise.allSettled([
      fetchAdPrincipals(),
      matchedShare ? fetchSharePermissions(matchedShare.name) : Promise.resolve(null),
    ]);
    if (principalsRes.status === 'fulfilled') {
      setAdPrincipals(principalsRes.value.filter((p) => p.type !== 'Computador'));
    }
    if (permsRes.status === 'fulfilled' && permsRes.value && permsRes.value.sharePermissions.length > 0) {
      setSharePerms(
        permsRes.value.sharePermissions.map((item) =>
          item.principal.toLowerCase() === 'domain users' || item.principal.toLowerCase() === 'everyone'
            ? { ...item, principal: 'Todos', isGroup: true }
            : item
        )
      );
      setSelectedSharePermIdx(0);
    } else {
      setSharePerms([{ principal: 'Todos', isGroup: true, access: 'read' }]);
      setSelectedSharePermIdx(0);
    }
  };

  const adDomainLabel = (() => {
    for (const p of adPrincipals) {
      const dcParts = p.dn
        .split(',')
        .map((part) => part.trim())
        .filter((part) => /^DC=/i.test(part))
        .map((part) => part.replace(/^DC=/i, ''));
      if (dcParts.length > 0) {
        return dcParts.join('.');
      }
    }
    return 'opnserver.local';
  })();

  const pickerObjectTypeSummary = (() => {
    const parts: string[] = [];
    if (pickerObjectTypes.users) parts.push(t('Users', 'Usuários'));
    if (pickerObjectTypes.groups) parts.push(t('Groups', 'Grupos'));
    if (pickerObjectTypes.builtin) {
      parts.push(t('Built-in security principals', 'Entidades de segurança interna'));
    }
    if (parts.length === 0) return t('None selected', 'Nenhum selecionado');
    if (parts.length === 1) return parts[0];
    return `${parts.slice(0, -1).join(', ')} ${t('or', 'ou')} ${parts[parts.length - 1]}`;
  })();

  const getPickerCandidates = () => {
    const list: Array<{
      principal: string;
      displayLabel: string;
      searchText: string;
      typeLabel: string;
      isGroup: boolean;
    }> = [];

    if (pickerObjectTypes.builtin) {
      list.push({
        principal: 'Todos',
        displayLabel: `Todos - ${t('Built-in group', 'Grupo padrão')}`,
        searchText: 'todos everyone built-in grupo padrao',
        typeLabel: t('Built-in security principal', 'Entidade de segurança interna'),
        isGroup: true,
      });
    }

    for (const p of adPrincipals) {
      const isUser = p.type === 'Usuário';
      const isGroup = p.type === 'Grupo de Segurança';
      if (isUser && !pickerObjectTypes.users) continue;
      if (isGroup && !pickerObjectTypes.groups) continue;
      if (!isUser && !isGroup) continue;

      const account = p.samAccountName || p.name;
      const displayLabel =
        p.name && account && p.name.toLowerCase() !== account.toLowerCase()
          ? `${p.name} - ${account}`
          : account;

      list.push({
        principal: account,
        displayLabel,
        searchText: `${p.name} ${account} ${p.description ?? ''}`.toLowerCase(),
        typeLabel: isGroup ? t('Group', 'Grupo') : t('User', 'Usuário'),
        isGroup,
      });
    }
    return list;
  };

  const openPrincipalPicker = (context: 'share' | 'acl' | 'adv') => {
    setPickerContext(context);
    setPickerQuery('');
    setPickerMatches([]);
    setPickerSelectedPrincipals([]);
    setPickerError(null);
    setPickerTypesOpen(false);
    setPickerExamplesOpen(false);
    setPickerAdvancedOpen(false);
    setPrincipalPickerOpen(true);

    if (adPrincipals.length === 0) {
      void fetchAdPrincipals()
        .then((res) => {
          setAdPrincipals(res.filter((p) => p.type !== 'Computador'));
        })
        .catch(() => {
          // ignore if AD principals fail to preload
        });
    }
  };

  const handleVerifyObjectNames = () => {
    const tokens = pickerQuery
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (tokens.length === 0) {
      setPickerError(t('Enter at least one name to verify.', 'Digite ao menos um nome para verificar.'));
      setPickerMatches([]);
      return;
    }

    const candidates = getPickerCandidates();
    const matchedList: Array<{
      principal: string;
      displayLabel: string;
      typeLabel: string;
      isGroup: boolean;
    }> = [];
    const seen = new Set<string>();
    const unresolved: string[] = [];
    const autoResolvedTexts: string[] = [];
    const autoSelected: string[] = [];

    for (const token of tokens) {
      const q = token.toLowerCase();
      const exact = candidates.filter(
        (c) => c.principal.toLowerCase() === q || c.displayLabel.toLowerCase() === q
      );
      const hits =
        exact.length > 0
          ? exact
          : candidates.filter((c) => c.searchText.includes(q));

      if (hits.length === 0) {
        unresolved.push(token);
      } else if (hits.length === 1) {
        const hit = hits[0];
        autoResolvedTexts.push(hit.displayLabel);
        autoSelected.push(hit.principal);
      } else {
        autoResolvedTexts.push(token);
        for (const hit of hits) {
          if (!seen.has(hit.principal.toLowerCase())) {
            seen.add(hit.principal.toLowerCase());
            matchedList.push({
              principal: hit.principal,
              displayLabel: hit.displayLabel,
              typeLabel: hit.typeLabel,
              isGroup: hit.isGroup,
            });
          }
        }
      }
    }

    setPickerMatches(matchedList);
    if (autoSelected.length > 0) {
      setPickerSelectedPrincipals(Array.from(new Set(autoSelected)));
    }
    if (autoResolvedTexts.length > 0 && unresolved.length === 0) {
      setPickerQuery(autoResolvedTexts.join('; '));
    }
    if (unresolved.length > 0) {
      setPickerError(
        t(
          `Name not found: "${unresolved.join('", "')}". Check spelling or try part of the name.`,
          `Nome não encontrado: "${unresolved.join('", "')}". Verifique a ortografia ou tente parte do nome.`
        )
      );
    } else {
      setPickerError(null);
    }
  };

  const handleConfirmPrincipalPicker = () => {
    const candidates = getPickerCandidates();
    let targets = pickerSelectedPrincipals;

    if (targets.length === 0 && pickerMatches.length === 1) {
      targets = [pickerMatches[0].principal];
    }

    if (targets.length === 0 && pickerQuery.trim()) {
      const q = pickerQuery.trim().toLowerCase();
      const exact = candidates.find(
        (c) => c.principal.toLowerCase() === q || c.displayLabel.toLowerCase() === q
      );
      if (exact) {
        targets = [exact.principal];
      }
    }

    if (targets.length === 0) return;

    for (const principalName of targets) {
      const found = candidates.find(
        (c) => c.principal.toLowerCase() === principalName.toLowerCase()
      );
      const isGroup = found ? found.isGroup : principalName === 'Todos';

      if (pickerContext === 'acl') {
        setDraftAcls((prev) => {
          if (prev.some((x) => x.principal.toLowerCase() === principalName.toLowerCase())) {
            return prev;
          }
          const next: FilesystemAclEntry[] = [
            ...prev,
            {
              principal: principalName,
              isGroup,
              perms: 'r-x',
            },
          ];
          setSelectedDraftAclIdx(next.length - 1);
          return next;
        });
      } else if (pickerContext === 'adv') {
        setAdvAcls((prev) => {
          if (prev.some((x) => x.principal.toLowerCase() === principalName.toLowerCase())) {
            return prev;
          }
          const next: FilesystemAclEntry[] = [
            ...prev,
            {
              principal: principalName,
              isGroup,
              perms: 'r-x',
            },
          ];
          setSelectedAdvAclIdx(next.length - 1);
          return next;
        });
      } else {
        setSharePerms((prev) => {
          if (prev.some((x) => x.principal.toLowerCase() === principalName.toLowerCase())) {
            return prev;
          }
          const next: SharePermissionEntry[] = [
            ...prev,
            {
              principal: principalName,
              isGroup,
              access: 'read',
            },
          ];
          setSelectedSharePermIdx(next.length - 1);
          return next;
        });
      }
    }

    setPrincipalPickerOpen(false);
  };

  const handleSaveShareModal = async () => {
    if (!propsData) return;
    setShareSaving(true);
    setShareMsg(null);
    try {
      if (matchedShare && !shareEnabled) {
        await deleteFileServerShare(matchedShare.name);
        setMatchedShare(null);
        setShareModalMode(null);
        return;
      }

      const finalName = (matchedShare?.name ?? shareNameInput).trim();
      if (!finalName) {
        setShareMsg(t('Enter the share name.', 'Informe o nome do compartilhamento.'));
        setShareSaving(false);
        return;
      }

      const parsedMax = Number.parseInt(shareUserLimit, 10);
      const maxConnections =
        Number.isFinite(parsedMax) && parsedMax > 0 && parsedMax < 99999 ? parsedMax : undefined;

      if (matchedShare) {
        await updateFileServerShare({
          name: matchedShare.name,
          comment: shareCommentInput.trim(),
          browseable: !matchedShare.name.endsWith('$'),
          readOnly: shareReadOnly,
          abe: shareAbe,
          maxConnections,
        });
      } else {
        await createFileServerShare({
          name: finalName,
          path: propsData.path,
          comment: shareCommentInput.trim(),
          browseable: !finalName.endsWith('$'),
          readOnly: shareReadOnly,
          abe: shareAbe,
          maxConnections,
        });
      }

      const effectivePerms = sharePerms.filter((p) => p.access !== 'none');
      await saveSharePermissions({
        name: finalName,
        sharePermissions: effectivePerms,
        filesystemAcls: matchedShare
          ? undefined
          : effectivePerms
              .filter((p) => p.access !== 'deny')
              .map((p) => ({
                principal: p.principal,
                isGroup: p.isGroup,
                perms: p.access === 'read' ? 'r-x' : 'rwx',
              })),
        recursive: false,
      });

      const refreshed = await fetchFileServerShares();
      const normTarget = propsData.path.replace(/\/+$/, '');
      const updated =
        refreshed.shares.find((s) => s.path.replace(/\/+$/, '') === normTarget) ?? null;
      setMatchedShare(updated);
      setShareModalMode(null);
    } catch (err) {
      setShareMsg(
        err instanceof Error
          ? err.message
          : t('Failed to configure share.', 'Falha ao configurar compartilhamento.')
      );
    } finally {
      setShareSaving(false);
    }
  };

  const openAclEditModal = async () => {
    if (!propsData) return;
    setAclMsg(null);
    setDraftAcls(pathAcls.length > 0 ? [...pathAcls] : []);
    setSelectedDraftAclIdx(pathAcls.length > 0 ? 0 : null);
    setAclRecursive(false);
    setAclEditModalOpen(true);
    try {
      const list = await fetchAdPrincipals();
      setAdPrincipals(list.filter((p) => p.type !== 'Computador'));
    } catch {
      // mantém lista atual
    }
  };

  const handleSavePathAcls = async (closeAfter: boolean) => {
    if (!propsData) return;
    setAclSaving(true);
    setAclMsg(null);
    try {
      await savePathAcls({
        path: propsData.path,
        acls: draftAcls,
        recursive: aclRecursive,
      });
      const updated = await fetchPathAcls(propsData.path);
      setPathAcls(updated.acls);
      if (closeAfter) {
        setAclEditModalOpen(false);
      }
    } catch (err) {
      setAclMsg(
        err instanceof Error
          ? err.message
          : t('Failed to save security permissions.', 'Falha ao salvar permissões de segurança.')
      );
    } finally {
      setAclSaving(false);
    }
  };

  const openAdvancedSecurityModal = async () => {
    if (!propsData) return;
    setAdvMsg(null);
    setAdvAcls(pathAcls.length > 0 ? [...pathAcls] : []);
    setSelectedAdvAclIdx(pathAcls.length > 0 ? 0 : null);
    setAdvInheritanceDisabled(pathInheritanceDisabled);
    setAdvInheritancePromptOpen(false);
    setAdvReplaceChildren(false);
    setAdvancedSecurityModalOpen(true);
    try {
      const list = await fetchAdPrincipals();
      setAdPrincipals(list.filter((p) => p.type !== 'Computador'));
    } catch {
      // mantém lista atual
    }
  };

  const handleSaveAdvancedSecurity = async (closeAfter: boolean) => {
    if (!propsData) return;
    setAdvSaving(true);
    setAdvMsg(null);
    try {
      await savePathAcls({
        path: propsData.path,
        acls: advAcls,
        recursive: advReplaceChildren,
        inheritanceDisabled: advInheritanceDisabled,
      });
      const updated = await fetchPathAcls(propsData.path);
      setPathAcls(updated.acls);
      const nextDisabled = Boolean(updated.inheritanceDisabled ?? advInheritanceDisabled);
      setPathInheritanceDisabled(nextDisabled);
      setAdvInheritanceDisabled(nextDisabled);
      if (closeAfter) {
        setAdvancedSecurityModalOpen(false);
      }
    } catch (err) {
      setAdvMsg(
        err instanceof Error
          ? err.message
          : t('Could not save advanced security settings.', 'Não foi possível salvar as configurações avançadas.')
      );
    } finally {
      setAdvSaving(false);
    }
  };

  const titleText = t(`${displayName} Properties`, `Propriedades de ${displayName}`);

  return (
    <div
      role="dialog"
      aria-label={titleText}
      className={styles.window}
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className={styles.titleBar}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          setDrag({
            startX: e.clientX,
            startY: e.clientY,
            origX: pos.x,
            origY: pos.y,
          });
        }}
      >
        <div className={styles.titleLeft}>
          {propsData?.isDirectory ? (
            <Win11FolderIcon size={16} />
          ) : (
            <Win11TextFileIcon size={16} />
          )}
          <span className={styles.titleText}>{titleText}</span>
        </div>
        <Button
          appearance="subtle"
          size="small"
          icon={<Dismiss16Regular />}
          aria-label={t('Close', 'Fechar')}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
        />
      </div>

      <div className={styles.tabsBar}>
        <button
          type="button"
          className={`${styles.tabBtn} ${tab === 'general' ? styles.tabBtnActive : ''}`}
          onClick={() => setTab('general')}
        >
          {t('General', 'Geral')}
        </button>
        {propsData?.isDirectory && (
          <button
            type="button"
            className={`${styles.tabBtn} ${tab === 'sharing' ? styles.tabBtnActive : ''}`}
            onClick={() => setTab('sharing')}
          >
            {t('Sharing', 'Compartilhamento')}
          </button>
        )}
        <button
          type="button"
          className={`${styles.tabBtn} ${tab === 'security' ? styles.tabBtnActive : ''}`}
          onClick={() => setTab('security')}
        >
          {t('Security', 'Segurança')}
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${tab === 'details' ? styles.tabBtnActive : ''}`}
          onClick={() => setTab('details')}
        >
          {t('Details', 'Detalhes')}
        </button>
      </div>

      <div className={styles.tabBody}>
        {loading ? (
          <Spinner size="small" label={t('Loading properties...', 'Carregando propriedades...')} />
        ) : error ? (
          <div style={{ color: '#b91c1c', backgroundColor: '#fee2e2', padding: '6px 8px', fontSize: '11.5px' }}>
            {error}
          </div>
        ) : propsData ? (
          <>
            {tab === 'general' && (
              <>
                <div className={styles.heroRow}>
                  {propsData.isDirectory ? (
                    <Win11FolderIcon size={36} />
                  ) : (
                    <Win11TextFileIcon size={36} />
                  )}
                  <div className={styles.nameBox}>{propsData.name}</div>
                </div>

                <div className={styles.divider} />

                <div className={styles.propGrid}>
                  <span className={styles.propLabel}>{t('Type:', 'Tipo:')}</span>
                  <span className={styles.propValue}>{getTypeLabel(propsData)}</span>

                  <span className={styles.propLabel}>{t('Location:', 'Local:')}</span>
                  <span className={styles.propValue}>{propsData.parentDir}</span>

                  <span className={styles.propLabel}>{t('Size:', 'Tamanho:')}</span>
                  <span className={styles.propValue}>
                    {formatSizeDetailed(propsData.sizeBytes, isPt)}
                  </span>

                  {propsData.isDirectory && (
                    <>
                      <span className={styles.propLabel}>{t('Contains:', 'Contém:')}</span>
                      <span className={styles.propValue}>
                        {t(
                          `${propsData.containsFiles} Files, ${propsData.containsFolders} Folders`,
                          `${propsData.containsFiles} Arquivos, ${propsData.containsFolders} Pastas`
                        )}
                      </span>
                    </>
                  )}
                </div>

                <div className={styles.divider} />

                <div className={styles.propGrid}>
                  <span className={styles.propLabel}>{t('Created:', 'Criado em:')}</span>
                  <span className={styles.propValue}>{formatDateTime(propsData.createdAt)}</span>
                </div>

                <div className={styles.divider} />

                <div className={styles.propGrid}>
                  <span className={styles.propLabel}>{t('Attributes:', 'Atributos:')}</span>
                  <div className={styles.attrCol}>
                    <Checkbox
                      checked={propsData.readOnly}
                      disabled
                      label={
                        propsData.isDirectory
                          ? t('Read-only (Only applies to files in folder)', 'Somente leitura (arquivos da pasta)')
                          : t('Read-only', 'Somente leitura')
                      }
                    />
                    <Checkbox
                      checked={propsData.hidden}
                      disabled
                      label={t('Hidden', 'Oculto')}
                    />
                  </div>
                </div>
              </>
            )}

            {tab === 'sharing' && propsData.isDirectory && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div className={styles.groupBox}>
                  <span className={styles.groupBoxLegend}>
                    {t(
                      'Network File and Folder Sharing',
                      'Compartilhamento de Arquivos e Pastas para Redes'
                    )}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <Win11FolderIcon size={36} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <span>{displayName}</span>
                      <span style={{ color: '#4b5563' }}>
                        {matchedShare
                          ? t('Shared', 'Compartilhado')
                          : t('Not Shared', 'Não Compartilhado')}
                      </span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <span>{t('Network Path:', 'Caminho de Rede:')}</span>
                    <span style={{ color: '#111827', wordBreak: 'break-all' }}>
                      {matchedShare
                        ? matchedShare.uncPath
                        : t('Not Shared', 'Não Compartilhado')}
                    </span>
                  </div>
                  <div>
                    <button
                      type="button"
                      className={styles.winBtn}
                      disabled={
                        Boolean(matchedShare?.protected) ||
                        !propsData.path.startsWith('/srv/shares/')
                      }
                      onClick={() => void openShareModal('simple')}
                    >
                      {t('Share...', 'Compartilhar...')}
                    </button>
                  </div>
                  {!propsData.path.startsWith('/srv/shares/') && (
                    <span style={{ color: '#6b7280', fontSize: '11px' }}>
                      {t(
                        'Only folders inside /srv/shares/* can be shared via OPNServer.',
                        'Apenas pastas dentro de /srv/shares/* podem ser compartilhadas pelo OPNServer.'
                      )}
                    </span>
                  )}
                </div>

                <div className={styles.groupBox}>
                  <span className={styles.groupBoxLegend}>
                    {t('Advanced Sharing', 'Compartilhamento Avançado')}
                  </span>
                  <span style={{ color: '#111827', lineHeight: 1.4 }}>
                    {t(
                      'Set custom permissions, create multiple shares, and set other advanced sharing options.',
                      'Define permissões personalizadas, cria vários compartilhamentos e define outras opções avançadas de compartilhamento.'
                    )}
                  </span>
                  <div>
                    <button
                      type="button"
                      className={styles.winBtn}
                      disabled={
                        Boolean(matchedShare?.protected) ||
                        !propsData.path.startsWith('/srv/shares/')
                      }
                      onClick={() => void openShareModal('advanced')}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    >
                      <Shield16Filled style={{ color: '#D97706' }} />
                      <span>{t('Advanced Sharing...', 'Compartilhamento Avançado...')}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {tab === 'security' && (() => {
              const baseItems: Array<{
                key: string;
                label: string;
                isGroup: boolean;
                read: boolean;
                write: boolean;
                exec: boolean;
                deny: boolean;
              }> = [
                {
                  key: 'owner',
                  label: `${propsData.owner} (${t('Owner', 'Proprietário')})`,
                  isGroup: false,
                  ...(() => {
                    const p = parseRwxTriple(propsData.permissionsString, 'owner');
                    return { read: p.read, write: p.write, exec: p.execute, deny: false };
                  })(),
                },
                {
                  key: 'group',
                  label: `${propsData.group} (${t('Group', 'Grupo')})`,
                  isGroup: true,
                  ...(() => {
                    const p = parseRwxTriple(propsData.permissionsString, 'group');
                    return { read: p.read, write: p.write, exec: p.execute, deny: false };
                  })(),
                },
                ...pathAcls.map((acl, idx) => ({
                  key: `acl:${idx}`,
                  label: acl.isGroup ? `${acl.principal}` : acl.principal,
                  isGroup: acl.isGroup,
                  read: acl.perms.includes('r'),
                  write: acl.perms.includes('w'),
                  exec: acl.perms.includes('x'),
                  deny: acl.perms === '---',
                })),
              ];
              const activeSecItem =
                baseItems.find((item) => item.key === selectedAclKey) ?? baseItems[0];
              const fullAllow = activeSecItem.read && activeSecItem.write && activeSecItem.exec;

              return (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    height: '100%',
                    minHeight: 0,
                  }}
                >
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                    <span style={{ whiteSpace: 'nowrap', color: '#111827' }}>
                      {t('Object name:', 'Nome do objeto:')}
                    </span>
                    <span
                      style={{
                        wordBreak: 'break-all',
                        color: '#111827',
                        lineHeight: '1.3',
                      }}
                    >
                      {propsData.path}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <span style={{ color: '#111827' }}>
                      {t('Group or user names:', 'Nomes de grupo ou de usuário:')}
                    </span>
                    <div
                      className={styles.securityList}
                      style={{ height: '94px', overflowY: 'auto' }}
                    >
                      {baseItems.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          className={`${styles.securityRow} ${
                            activeSecItem.key === item.key ? styles.securityRowActive : ''
                          }`}
                          onClick={() => setSelectedAclKey(item.key)}
                        >
                          {item.isGroup ? <MmcGroupIcon /> : <MmcUserIcon />}
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {item.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <span style={{ fontSize: '11.5px', color: '#111827' }}>
                      {t('To change permissions, click Edit.', 'Para alterar permissões, clique em Editar.')}
                    </span>
                    <button
                      type="button"
                      className={styles.winBtn}
                      disabled={!aclEditable}
                      onClick={() => void openAclEditModal()}
                    >
                      {t('Edit...', 'Editar...')}
                    </button>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      flex: 1,
                      minHeight: 0,
                      gap: '3px',
                    }}
                  >
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 56px 56px',
                        alignItems: 'center',
                        paddingRight: '14px',
                        fontSize: '12px',
                        color: '#111827',
                      }}
                    >
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {t('Permissions for', 'Permissões para')}{' '}
                        <strong>{activeSecItem.label.split(' ')[0]}</strong>
                      </span>
                      <span style={{ textAlign: 'center' }}>{t('Allow', 'Permitir')}</span>
                      <span style={{ textAlign: 'center' }}>{t('Deny', 'Negar')}</span>
                    </div>
                    <div
                      style={{
                        flex: 1,
                        minHeight: '104px',
                        maxHeight: '132px',
                        overflowY: 'auto',
                        border: '1px solid #828790',
                        backgroundColor: '#ffffff',
                        padding: '2px 0',
                      }}
                    >
                      {[
                        { label: t('Full control', 'Controle total'), allow: fullAllow, deny: activeSecItem.deny },
                        { label: t('Modify', 'Modificar'), allow: fullAllow, deny: activeSecItem.deny },
                        { label: t('Read & execute', 'Ler & executar'), allow: activeSecItem.read && activeSecItem.exec, deny: activeSecItem.deny },
                        { label: t('List folder contents', 'Listar conteúdo da pasta'), allow: activeSecItem.read && activeSecItem.exec, deny: activeSecItem.deny },
                        { label: t('Read', 'Leitura'), allow: activeSecItem.read, deny: activeSecItem.deny },
                        { label: t('Write', 'Gravar'), allow: activeSecItem.write, deny: activeSecItem.deny },
                        { label: t('Special permissions', 'Permissões especiais'), allow: false, deny: false },
                      ].map((row) => (
                        <div
                          key={row.label}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '1fr 56px 56px',
                            alignItems: 'center',
                            padding: '3px 8px',
                            fontSize: '12px',
                            color: '#111827',
                          }}
                        >
                          <span>{row.label}</span>
                          <span style={{ textAlign: 'center', color: '#9ca3af', fontWeight: 700 }}>
                            {row.allow ? '✓' : ''}
                          </span>
                          <span style={{ textAlign: 'center', color: '#9ca3af', fontWeight: 700 }}>
                            {row.deny ? '✓' : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      marginTop: 'auto',
                      paddingTop: '2px',
                    }}
                  >
                    <span style={{ fontSize: '11.5px', color: '#111827', lineHeight: '1.25' }}>
                      {t(
                        'For special permissions or advanced settings, click Advanced.',
                        'Para permissões especiais ou configurações avançadas, clique em Avançadas.'
                      )}
                    </span>
                    <button
                      type="button"
                      className={styles.winBtn}
                      disabled={!aclEditable}
                      onClick={() => void openAdvancedSecurityModal()}
                    >
                      {t('Advanced', 'Avançadas')}
                    </button>
                  </div>
                </div>
              );
            })()}

            {tab === 'details' && (
              <table className={styles.detailsTable}>
                <tbody>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Name', 'Nome')}</td>
                    <td className={styles.detailsTdValue}>{propsData.name}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Type', 'Tipo')}</td>
                    <td className={styles.detailsTdValue}>{getTypeLabel(propsData)}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Format / Ext', 'Formato / Ext.')}</td>
                    <td className={styles.detailsTdValue}>
                      {propsData.extension || (propsData.isDirectory ? t('Folder', 'Pasta') : '—')}
                    </td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>MIME Type</td>
                    <td className={styles.detailsTdValue}>{propsData.mimeType}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Folder path', 'Caminho completo')}</td>
                    <td className={styles.detailsTdValue}>{propsData.path}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Owner', 'Proprietário')}</td>
                    <td className={styles.detailsTdValue}>{propsData.owner}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Group', 'Grupo')}</td>
                    <td className={styles.detailsTdValue}>{propsData.group}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('POSIX Mode', 'Modo POSIX')}</td>
                    <td className={styles.detailsTdValue}>
                      {propsData.permissionsString} ({propsData.permissionsOctal})
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
          </>
        ) : null}
      </div>

      <div className={styles.footer}>
        <button type="button" className={styles.winBtn} onClick={onClose}>
          OK
        </button>
        <button type="button" className={styles.winBtn} onClick={onClose}>
          {t('Cancel', 'Cancelar')}
        </button>
        <button
          type="button"
          className={styles.winBtn}
          disabled
          style={{ color: '#6b7280', cursor: 'default' }}
        >
          {t('Apply', 'Aplicar')}
        </button>
      </div>

      <DraggableSubWindow
        open={Boolean(shareModalMode === 'advanced' && propsData)}
        width="min(370px, calc(100vw - 24px))"
        zIndex={980}
        onClose={() => setShareModalMode(null)}
      >
            <div className={styles.titleBar} data-mmc-titlebar="true">
              <div className={styles.titleLeft}>
                <span className={styles.titleText}>
                  {t('Advanced Sharing', 'Compartilhamento Avançado')}
                </span>
              </div>
              <Button
                appearance="subtle"
                size="small"
                icon={<Dismiss16Regular />}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setShareModalMode(null)}
              />
            </div>

            <div style={{ padding: '12px 14px 12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {shareMsg && (
                <div style={{ color: '#b91c1c', backgroundColor: '#fee2e2', padding: '6px 8px' }}>
                  {shareMsg}
                </div>
              )}

              <Checkbox
                checked={shareEnabled}
                onChange={(_, d) => {
                  const checked = Boolean(d.checked);
                  setShareEnabled(checked);
                  if (checked && !shareNameInput.trim() && propsData) {
                    setShareNameInput(propsData.name);
                  }
                }}
                label={t('Share this folder', 'Compartilhar a pasta')}
              />

              <div className={styles.groupBox} style={{ backgroundColor: '#f0f0f0', marginTop: '4px' }}>
                <span className={styles.groupBoxLegend} style={{ backgroundColor: '#f0f0f0' }}>
                  {t('Settings', 'Configurações')}
                </span>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ color: shareEnabled ? '#111827' : '#6b7280' }}>
                    {t('Share name:', 'Nome do compartilhamento:')}
                  </label>
                  <input
                    type="text"
                    className={styles.subInput}
                    disabled={!shareEnabled || Boolean(matchedShare)}
                    style={{
                      backgroundColor: !shareEnabled || Boolean(matchedShare) ? '#e5e7eb' : '#ffffff',
                    }}
                    value={shareEnabled ? shareNameInput : ''}
                    onChange={(e) => setShareNameInput(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className={styles.winBtn}
                    disabled={!shareEnabled || !matchedShare}
                    onClick={() => setShareEnabled(false)}
                  >
                    {t('Remove', 'Remover')}
                  </button>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                  }}
                >
                  <label style={{ color: shareEnabled ? '#111827' : '#6b7280' }}>
                    {t(
                      'Limit the number of simultaneous users to:',
                      'Limite o número de usuários simultâneos a:'
                    )}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={16777216}
                    className={styles.subInput}
                    style={{
                      width: '68px',
                      backgroundColor: shareEnabled ? '#ffffff' : '#e5e7eb',
                    }}
                    disabled={!shareEnabled}
                    value={shareEnabled ? shareUserLimit : ''}
                    onChange={(e) => setShareUserLimit(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label style={{ color: shareEnabled ? '#111827' : '#6b7280' }}>
                    {t('Comments:', 'Comentários:')}
                  </label>
                  <textarea
                    rows={3}
                    disabled={!shareEnabled}
                    style={{
                      width: '100%',
                      padding: '4px 6px',
                      border: '1px solid #7a7a7a',
                      backgroundColor: shareEnabled ? '#ffffff' : '#e5e7eb',
                      color: '#111827',
                      fontSize: '12px',
                      fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
                      resize: 'none',
                      boxSizing: 'border-box',
                    }}
                    value={shareEnabled ? shareCommentInput : ''}
                    onChange={(e) => setShareCommentInput(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className={styles.winBtn}
                    disabled={!shareEnabled}
                    onClick={() => setPermissionsModalOpen(true)}
                  >
                    {t('Permissions', 'Permissões')}
                  </button>
                  <button
                    type="button"
                    className={styles.winBtn}
                    disabled
                    style={{ color: '#6b7280', cursor: 'default' }}
                  >
                    Cache
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                <button
                  type="button"
                  className={styles.winBtn}
                  disabled={shareSaving || (!shareEnabled && !matchedShare)}
                  onClick={() => void handleSaveShareModal()}
                >
                  {shareSaving ? t('Saving...', 'Salvando...') : 'OK'}
                </button>
                <button
                  type="button"
                  className={styles.winBtn}
                  onClick={() => setShareModalMode(null)}
                >
                  {t('Cancel', 'Cancelar')}
                </button>
                <button
                  type="button"
                  className={styles.winBtn}
                  disabled={shareSaving || (!shareEnabled && !matchedShare)}
                  onClick={() => void handleSaveShareModal()}
                >
                  {t('Apply', 'Aplicar')}
                </button>
              </div>
            </div>
      </DraggableSubWindow>

      <DraggableSubWindow
        open={Boolean((shareModalMode === 'simple' || permissionsModalOpen) && propsData)}
        width="min(390px, calc(100vw - 24px))"
        zIndex={995}
        onClose={() => {
          setPermissionsModalOpen(false);
          if (shareModalMode === 'simple') setShareModalMode(null);
        }}
      >
            <div className={styles.titleBar} data-mmc-titlebar="true">
              <div className={styles.titleLeft}>
                <span className={styles.titleText}>
                  {t(
                    `Permissions for ${shareNameInput || propsData?.name || ''}`,
                    `Permissões para ${shareNameInput || propsData?.name || ''}`
                  )}
                </span>
              </div>
              <Button
                appearance="subtle"
                size="small"
                icon={<Dismiss16Regular />}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => {
                  setPermissionsModalOpen(false);
                  if (shareModalMode === 'simple') setShareModalMode(null);
                }}
              />
            </div>

            <div className={styles.tabsBar} style={{ paddingTop: '6px' }}>
              <button type="button" className={`${styles.tabBtn} ${styles.tabBtnActive}`}>
                {t('Share Permissions', 'Permissões de Compartilhamento')}
              </button>
            </div>

            <div
              style={{
                margin: '0 10px',
                padding: '12px',
                backgroundColor: '#ffffff',
                border: '1px solid #d9d9d9',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {shareMsg && (
                <div style={{ color: '#b91c1c', backgroundColor: '#fee2e2', padding: '6px 8px' }}>
                  {shareMsg}
                </div>
              )}

              <span>{t('Group or user names:', 'Nomes de grupo ou de usuário:')}</span>
              <div className={styles.permBox} style={{ minHeight: '105px' }}>
                {sharePerms.map((entry, idx) => (
                  <button
                    key={`${entry.principal}-${idx}`}
                    type="button"
                    className={`${styles.securityRow} ${
                      selectedSharePermIdx === idx ? styles.securityRowActive : ''
                    }`}
                    onClick={() => setSelectedSharePermIdx(idx)}
                  >
                    {entry.isGroup ? <MmcGroupIcon /> : <MmcUserIcon />}
                    <span>{entry.principal}</span>
                  </button>
                ))}
                {sharePerms.length === 0 && (
                  <div style={{ padding: '8px', color: '#6b7280' }}>
                    {t('No groups or users selected.', 'Nenhum grupo ou usuário selecionado.')}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  className={styles.winBtn}
                  onClick={() => openPrincipalPicker('share')}
                >
                  {t('Add...', 'Adicionar...')}
                </button>
                <button
                  type="button"
                  className={styles.winBtn}
                  disabled={selectedSharePermIdx === null}
                  onClick={() => {
                    if (selectedSharePermIdx === null) return;
                    setSharePerms((prev) => {
                      const next = prev.filter((_, i) => i !== selectedSharePermIdx);
                      setSelectedSharePermIdx(next.length > 0 ? 0 : null);
                      return next;
                    });
                  }}
                >
                  {t('Remove', 'Remover')}
                </button>
              </div>

              {(() => {
                const activePerm =
                  selectedSharePermIdx !== null ? sharePerms[selectedSharePermIdx] ?? null : null;
                const access = activePerm?.access ?? 'read';
                const setAccess = (nextAccess: SharePermissionAccess) => {
                  if (selectedSharePermIdx === null) return;
                  setSharePerms((prev) =>
                    prev.map((item, i) =>
                      i === selectedSharePermIdx ? { ...item, access: nextAccess } : item
                    )
                  );
                };
                return (
                  <div style={{ marginTop: '4px' }}>
                    <div style={{ marginBottom: '4px' }}>
                      {t('Permissions for', 'Permissões para')}{' '}
                      <strong>{activePerm?.principal ?? '—'}</strong>
                    </div>
                    <table className={styles.permTable}>
                      <thead>
                        <tr>
                          <th className={styles.permTh} />
                          <th className={styles.permTh} style={{ width: '68px', textAlign: 'center' }}>
                            {t('Allow', 'Permitir')}
                          </th>
                          <th className={styles.permTh} style={{ width: '68px', textAlign: 'center' }}>
                            {t('Deny', 'Negar')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td className={styles.permTd}>{t('Full Control', 'Controle total')}</td>
                          <td className={styles.permTd} style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              disabled={!activePerm}
                              checked={Boolean(activePerm && access === 'full')}
                              onChange={() => setAccess(access === 'full' ? 'change' : 'full')}
                            />
                          </td>
                          <td className={styles.permTd} style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              disabled={!activePerm}
                              checked={Boolean(activePerm && access === 'deny')}
                              onChange={() => setAccess(access === 'deny' ? 'none' : 'deny')}
                            />
                          </td>
                        </tr>
                        <tr>
                          <td className={styles.permTd}>{t('Change', 'Alteração')}</td>
                          <td className={styles.permTd} style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              disabled={!activePerm}
                              checked={Boolean(activePerm && (access === 'full' || access === 'change'))}
                              onChange={() =>
                                setAccess(access === 'full' || access === 'change' ? 'read' : 'change')
                              }
                            />
                          </td>
                          <td className={styles.permTd} style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              disabled={!activePerm}
                              checked={Boolean(activePerm && access === 'deny')}
                              onChange={() => setAccess(access === 'deny' ? 'none' : 'deny')}
                            />
                          </td>
                        </tr>
                        <tr>
                          <td className={styles.permTd}>{t('Read', 'Leitura')}</td>
                          <td className={styles.permTd} style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              disabled={!activePerm}
                              checked={Boolean(
                                activePerm &&
                                  (access === 'full' || access === 'change' || access === 'read')
                              )}
                              onChange={() =>
                                setAccess(
                                  access === 'full' || access === 'change' || access === 'read'
                                    ? 'none'
                                    : 'read'
                                )
                              }
                            />
                          </td>
                          <td className={styles.permTd} style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              disabled={!activePerm}
                              checked={Boolean(activePerm && access === 'deny')}
                              onChange={() => setAccess(access === 'deny' ? 'none' : 'deny')}
                            />
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </div>

            <div className={styles.footer}>
              <button
                type="button"
                className={styles.winBtn}
                disabled={shareSaving}
                onClick={() => {
                  if (shareModalMode === 'simple') {
                    void handleSaveShareModal();
                  } else if (matchedShare && shareEnabled) {
                    setShareSaving(true);
                    setShareMsg(null);
                    const effectivePerms = sharePerms.filter((p) => p.access !== 'none');
                    void saveSharePermissions({
                      name: matchedShare.name,
                      sharePermissions: effectivePerms,
                    })
                      .then(() => {
                        setPermissionsModalOpen(false);
                      })
                      .catch((err) => {
                        setShareMsg(
                          err instanceof Error
                            ? err.message
                            : t(
                                'Could not save share permissions.',
                                'Não foi possível salvar as permissões do compartilhamento.'
                              )
                        );
                      })
                      .finally(() => {
                        setShareSaving(false);
                      });
                  } else {
                    setPermissionsModalOpen(false);
                  }
                }}
              >
                {shareSaving ? t('Saving...', 'Salvando...') : 'OK'}
              </button>
              <button
                type="button"
                className={styles.winBtn}
                onClick={() => {
                  setPermissionsModalOpen(false);
                  if (shareModalMode === 'simple') setShareModalMode(null);
                }}
              >
                {t('Cancel', 'Cancelar')}
              </button>
            </div>
      </DraggableSubWindow>

      <DraggableSubWindow
        open={principalPickerOpen}
        width="min(460px, calc(100vw - 24px))"
        zIndex={1010}
        onClose={() => setPrincipalPickerOpen(false)}
      >
            <div className={styles.titleBar} data-mmc-titlebar="true">
              <div className={styles.titleLeft}>
                <span className={styles.titleText}>
                  {t(
                    'Select Users, Computers, Service Accounts, or Groups',
                    'Selecionar Usuários, Computadores, Contas de Serviço ou Grupos'
                  )}
                </span>
              </div>
              <Button
                appearance="subtle"
                size="small"
                icon={<Dismiss16Regular />}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setPrincipalPickerOpen(false)}
              />
            </div>

            <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label style={{ color: '#111827' }}>
                  {t('Select this object type:', 'Selecionar este tipo de objeto:')}
                </label>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="text"
                    readOnly
                    className={styles.subInput}
                    style={{ flex: 1, backgroundColor: '#ffffff', color: '#111827' }}
                    value={pickerObjectTypeSummary}
                  />
                  <button
                    type="button"
                    className={styles.winBtn}
                    style={{ minWidth: '106px', whiteSpace: 'nowrap' }}
                    onClick={() => setPickerTypesOpen((prev) => !prev)}
                  >
                    {t('Object Types...', 'Tipos de objeto...')}
                  </button>
                </div>
                {pickerTypesOpen && (
                  <div
                    style={{
                      marginTop: '4px',
                      padding: '8px 10px',
                      backgroundColor: '#ffffff',
                      border: '1px solid #a0a0a0',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '12px',
                    }}
                  >
                    <Checkbox
                      checked={pickerObjectTypes.users}
                      onChange={(_, d) =>
                        setPickerObjectTypes((prev) => ({ ...prev, users: Boolean(d.checked) }))
                      }
                      label={t('Users', 'Usuários')}
                    />
                    <Checkbox
                      checked={pickerObjectTypes.groups}
                      onChange={(_, d) =>
                        setPickerObjectTypes((prev) => ({ ...prev, groups: Boolean(d.checked) }))
                      }
                      label={t('Groups', 'Grupos')}
                    />
                    <Checkbox
                      checked={pickerObjectTypes.builtin}
                      onChange={(_, d) =>
                        setPickerObjectTypes((prev) => ({ ...prev, builtin: Boolean(d.checked) }))
                      }
                      label={t('Built-in security principals', 'Entidades de segurança interna')}
                    />
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label style={{ color: '#111827' }}>
                  {t('From this location:', 'Deste local:')}
                </label>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="text"
                    readOnly
                    className={styles.subInput}
                    style={{ flex: 1, backgroundColor: '#ffffff', color: '#111827' }}
                    value={adDomainLabel}
                  />
                  <button
                    type="button"
                    className={styles.winBtn}
                    style={{ minWidth: '106px', whiteSpace: 'nowrap' }}
                    onClick={() => setPickerError(null)}
                  >
                    {t('Locations...', 'Locais...')}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label style={{ color: '#111827' }}>
                  {t(
                    'Enter the object names to select (',
                    'Digite os nomes de objeto a serem selecionados ('
                  )}
                  <button
                    type="button"
                    onClick={() => setPickerExamplesOpen((prev) => !prev)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      color: '#0066cc',
                      textDecoration: 'underline',
                      cursor: 'pointer',
                      fontSize: 'inherit',
                      fontFamily: 'inherit',
                    }}
                  >
                    {t('examples', 'exemplos')}
                  </button>
                  ):
                </label>

                {pickerExamplesOpen && (
                  <div
                    style={{
                      padding: '6px 8px',
                      backgroundColor: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      color: '#1e3a8a',
                      fontSize: '11.5px',
                    }}
                  >
                    {t(
                      'Examples: andre.lima; André Lima; Domain Users; Todos (separate multiple names with ";")',
                      'Exemplos: andre.lima; André Lima; Domain Users; Todos (separe vários nomes com ";")'
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                  <textarea
                    rows={3}
                    spellCheck={false}
                    value={pickerQuery}
                    onChange={(e) => {
                      setPickerQuery(e.target.value);
                      if (pickerSelectedPrincipals.length > 0) {
                        setPickerSelectedPrincipals([]);
                      }
                      if (pickerError) setPickerError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleVerifyObjectNames();
                      }
                    }}
                    style={{
                      flex: 1,
                      padding: '5px 7px',
                      border: '1px solid #7a7a7a',
                      backgroundColor: '#ffffff',
                      color: '#111827',
                      fontSize: '12px',
                      fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
                      textDecoration:
                        pickerSelectedPrincipals.length > 0 && pickerMatches.length === 0
                          ? 'underline'
                          : 'none',
                      resize: 'vertical',
                      minHeight: '62px',
                      boxSizing: 'border-box',
                    }}
                  />
                  <button
                    type="button"
                    className={styles.winBtn}
                    disabled={!pickerQuery.trim()}
                    style={{
                      minWidth: '106px',
                      whiteSpace: 'nowrap',
                      color: pickerQuery.trim() ? '#111827' : '#6b7280',
                    }}
                    onClick={handleVerifyObjectNames}
                  >
                    {t('Check Names', 'Verificar nomes')}
                  </button>
                </div>
              </div>

              {pickerError && (
                <div
                  style={{
                    color: '#b91c1c',
                    backgroundColor: '#fee2e2',
                    border: '1px solid #fecaca',
                    padding: '6px 8px',
                    fontSize: '11.5px',
                  }}
                >
                  {pickerError}
                </div>
              )}

              {pickerAdvancedOpen && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div
                    className={styles.permBox}
                    style={{ maxHeight: '132px', minHeight: '72px', overflowY: 'auto' }}
                  >
                    {getPickerCandidates()
                      .filter((c) => {
                        const q = pickerQuery.trim().toLowerCase();
                        return !q || c.searchText.includes(q);
                      })
                      .map((item) => {
                        const isChecked = pickerSelectedPrincipals.some(
                          (s) => s.toLowerCase() === item.principal.toLowerCase()
                        );
                        return (
                          <button
                            key={item.principal}
                            type="button"
                            className={`${styles.securityRow} ${
                              isChecked ? styles.securityRowActive : ''
                            }`}
                            onClick={() => {
                              setPickerSelectedPrincipals((prev) => {
                                const next = isChecked
                                  ? prev.filter(
                                      (s) => s.toLowerCase() !== item.principal.toLowerCase()
                                    )
                                  : [...prev, item.principal];
                                const labels = next
                                  .map(
                                    (p) =>
                                      getPickerCandidates().find(
                                        (c) => c.principal.toLowerCase() === p.toLowerCase()
                                      )?.displayLabel ?? p
                                  )
                                  .join('; ');
                                setPickerQuery(labels);
                                return next;
                              });
                            }}
                          >
                            <input
                              type="checkbox"
                              readOnly
                              checked={isChecked}
                              style={{ margin: 0, pointerEvents: 'none' }}
                            />
                            {item.isGroup ? <MmcGroupIcon /> : <MmcUserIcon />}
                            <span style={{ flex: 1, textAlign: 'left' }}>{item.displayLabel}</span>
                            <span style={{ fontSize: '11px', color: '#6b7280' }}>
                              {item.typeLabel}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginTop: '2px',
                }}
              >
                <button
                  type="button"
                  className={styles.winBtn}
                  onClick={() => {
                    setPickerMatches([]);
                    setPickerError(null);
                    setPickerAdvancedOpen((prev) => !prev);
                  }}
                >
                  {t('Advanced...', 'Avançado...')}
                </button>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className={styles.winBtn}
                    disabled={
                      pickerSelectedPrincipals.length === 0 &&
                      !(pickerMatches.length === 1)
                    }
                    onClick={handleConfirmPrincipalPicker}
                  >
                    OK
                  </button>
                  <button
                    type="button"
                    className={styles.winBtn}
                    onClick={() => setPrincipalPickerOpen(false)}
                  >
                    {t('Cancel', 'Cancelar')}
                  </button>
                </div>
              </div>
            </div>
      </DraggableSubWindow>

      <DraggableSubWindow
        open={principalPickerOpen && pickerMatches.length > 1}
        width="min(390px, calc(100vw - 24px))"
        zIndex={1020}
        onClose={() => setPickerMatches([])}
      >
        <div className={styles.titleBar} data-mmc-titlebar="true">
          <div className={styles.titleLeft}>
            <span className={styles.titleText}>
              {t('Multiple Names Found', 'Vários Nomes Encontrados')}
            </span>
          </div>
          <Button
            appearance="subtle"
            size="small"
            icon={<Dismiss16Regular />}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setPickerMatches([])}
          />
        </div>
        <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ color: '#111827' }}>
            {t('Select the matching object:', 'Selecione o objeto correspondente:')}
          </span>
          <div className={styles.permBox} style={{ maxHeight: '150px', overflowY: 'auto' }}>
            {pickerMatches.map((item) => {
              const isChecked = pickerSelectedPrincipals.some(
                (s) => s.toLowerCase() === item.principal.toLowerCase()
              );
              return (
                <button
                  key={item.principal}
                  type="button"
                  className={`${styles.securityRow} ${
                    isChecked ? styles.securityRowActive : ''
                  }`}
                  onClick={() => {
                    setPickerSelectedPrincipals((prev) =>
                      isChecked
                        ? prev.filter((s) => s.toLowerCase() !== item.principal.toLowerCase())
                        : [...prev, item.principal]
                    );
                  }}
                >
                  <input
                    type="checkbox"
                    readOnly
                    checked={isChecked}
                    style={{ margin: 0, pointerEvents: 'none' }}
                  />
                  {item.isGroup ? <MmcGroupIcon /> : <MmcUserIcon />}
                  <span style={{ flex: 1, textAlign: 'left' }}>{item.displayLabel}</span>
                  <span style={{ fontSize: '11px', color: '#6b7280' }}>{item.typeLabel}</span>
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button
              type="button"
              className={styles.winBtn}
              disabled={pickerSelectedPrincipals.length === 0}
              onClick={() => {
                const labels = pickerSelectedPrincipals
                  .map(
                    (p) =>
                      pickerMatches.find((m) => m.principal.toLowerCase() === p.toLowerCase())
                        ?.displayLabel ?? p
                  )
                  .join('; ');
                if (labels) {
                  setPickerQuery(labels);
                }
                setPickerMatches([]);
              }}
            >
              OK
            </button>
            <button
              type="button"
              className={styles.winBtn}
              onClick={() => setPickerMatches([])}
            >
              {t('Cancel', 'Cancelar')}
            </button>
          </div>
        </div>
      </DraggableSubWindow>

      <DraggableSubWindow
        open={Boolean(aclEditModalOpen && propsData)}
        width="min(386px, calc(100vw - 24px))"
        zIndex={1000}
        onClose={() => setAclEditModalOpen(false)}
      >
        <div className={styles.titleBar} data-mmc-titlebar="true">
          <div className={styles.titleLeft}>
            <Win11FolderIcon size={16} />
            <span className={styles.titleText}>
              {t(`Permissions for ${displayName}`, `Permissões para ${displayName}`)}
            </span>
          </div>
          <Button
            appearance="subtle"
            size="small"
            icon={<Dismiss16Regular />}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setAclEditModalOpen(false)}
          />
        </div>

        <div className={styles.tabsBar} style={{ paddingTop: '6px' }}>
          <button type="button" className={`${styles.tabBtn} ${styles.tabBtnActive}`}>
            {t('Security', 'Segurança')}
          </button>
        </div>

        <div
          style={{
            margin: '0 10px',
            padding: '12px',
            minHeight: '385px',
            maxHeight: 'min(520px, calc(100vh - 150px))',
            backgroundColor: '#ffffff',
            border: '1px solid #d9d9d9',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            boxSizing: 'border-box',
            overflowY: 'auto',
          }}
        >
          {aclMsg && (
            <div
              style={{
                color: '#b91c1c',
                backgroundColor: '#fee2e2',
                padding: '6px 8px',
                fontSize: '11.5px',
                lineHeight: '1.35',
                wordBreak: 'break-word',
                flexShrink: 0,
              }}
            >
              {aclMsg}
            </div>
          )}

          <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', flexShrink: 0 }}>
            <span style={{ whiteSpace: 'nowrap' }}>{t('Object name:', 'Nome do objeto:')}</span>
            <span style={{ wordBreak: 'break-all', lineHeight: '1.3' }}>{propsData?.path}</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flexShrink: 0 }}>
            <span>{t('Group or user names:', 'Nomes de grupo ou de usuário:')}</span>
            <div
              className={styles.securityList}
              style={{ height: '94px', overflowY: 'auto' }}
            >
              {draftAcls.map((entry, idx) => (
                <button
                  key={`${entry.principal}-${idx}`}
                  type="button"
                  className={`${styles.securityRow} ${
                    selectedDraftAclIdx === idx ? styles.securityRowActive : ''
                  }`}
                  onClick={() => setSelectedDraftAclIdx(idx)}
                >
                  {entry.isGroup ? <MmcGroupIcon /> : <MmcUserIcon />}
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {entry.principal}
                    {isProtectedSystemAclPrincipal(entry.principal) && (
                      <span style={{ marginLeft: '6px', fontSize: '10.5px', color: '#6b7280' }}>
                        ({t('System', 'Sistema')})
                      </span>
                    )}
                  </span>
                </button>
              ))}
              {draftAcls.length === 0 && (
                <div style={{ padding: '8px', color: '#6b7280' }}>
                  {t('Click Add... to assign AD users or groups.', 'Clique em Adicionar... para incluir usuários ou grupos do AD.')}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexShrink: 0 }}>
            <button
              type="button"
              className={styles.winBtn}
              onClick={() => openPrincipalPicker('acl')}
            >
              {t('Add...', 'Adicionar...')}
            </button>
            <button
              type="button"
              className={styles.winBtn}
              disabled={
                selectedDraftAclIdx === null ||
                isProtectedSystemAclPrincipal(draftAcls[selectedDraftAclIdx]?.principal)
              }
              title={
                selectedDraftAclIdx !== null &&
                isProtectedSystemAclPrincipal(draftAcls[selectedDraftAclIdx]?.principal)
                  ? t(
                      'Required system administrative permission cannot be removed.',
                      'Permissão administrativa obrigatória do sistema não pode ser removida.'
                    )
                  : undefined
              }
              onClick={() => {
                if (selectedDraftAclIdx === null) return;
                if (isProtectedSystemAclPrincipal(draftAcls[selectedDraftAclIdx]?.principal)) return;
                setDraftAcls((prev) => {
                  const next = prev.filter((_, i) => i !== selectedDraftAclIdx);
                  setSelectedDraftAclIdx(next.length > 0 ? 0 : null);
                  return next;
                });
              }}
            >
              {t('Remove', 'Remover')}
            </button>
          </div>

          {(() => {
            const activeAcl =
              selectedDraftAclIdx !== null ? draftAcls[selectedDraftAclIdx] ?? null : null;
            const isLockedSystemAcl = isProtectedSystemAclPrincipal(activeAcl?.principal);
            const perms = isLockedSystemAcl ? 'rwx' : (activeAcl?.perms ?? 'r-x');
            const setPerms = (nextPerms: FilesystemAclPerms) => {
              if (selectedDraftAclIdx === null || isLockedSystemAcl) return;
              setDraftAcls((prev) =>
                prev.map((item, i) => (i === selectedDraftAclIdx ? { ...item, perms: nextPerms } : item))
              );
            };
            return (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  flex: 1,
                  minHeight: 0,
                  gap: '3px',
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 56px 56px',
                    alignItems: 'center',
                    paddingRight: '14px',
                    fontSize: '12px',
                    color: '#111827',
                    flexShrink: 0,
                  }}
                >
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {t('Permissions for', 'Permissões para')}{' '}
                    <strong>{activeAcl?.principal ?? '—'}</strong>
                  </span>
                  <span style={{ textAlign: 'center' }}>{t('Allow', 'Permitir')}</span>
                  <span style={{ textAlign: 'center' }}>{t('Deny', 'Negar')}</span>
                </div>
                <div
                  style={{
                    flex: 1,
                    minHeight: '112px',
                    maxHeight: '150px',
                    overflowY: 'auto',
                    border: '1px solid #828790',
                    backgroundColor: '#ffffff',
                    padding: '2px 0',
                  }}
                >
                  {[
                    {
                      label: t('Full control', 'Controle total'),
                      allow: perms === 'rwx',
                      deny: perms === '---',
                      onAllow: () => setPerms('rwx'),
                    },
                    {
                      label: t('Modify', 'Modificar'),
                      allow: perms === 'rwx',
                      deny: perms === '---',
                      onAllow: () => setPerms('rwx'),
                    },
                    {
                      label: t('Read & execute', 'Ler & executar'),
                      allow: perms === 'rwx' || perms === 'r-x',
                      deny: perms === '---',
                      onAllow: () => setPerms('r-x'),
                    },
                    {
                      label: t('List folder contents', 'Listar conteúdo da pasta'),
                      allow: perms === 'rwx' || perms === 'r-x',
                      deny: perms === '---',
                      onAllow: () => setPerms('r-x'),
                    },
                    {
                      label: t('Read', 'Leitura'),
                      allow: perms === 'rwx' || perms === 'r-x' || perms === 'r--',
                      deny: perms === '---',
                      onAllow: () => setPerms('r--'),
                    },
                    {
                      label: t('Write', 'Gravar'),
                      allow: perms === 'rwx' || perms === '-wx',
                      deny: perms === '---',
                      onAllow: () => setPerms(perms.includes('r') ? 'rwx' : '-wx'),
                    },
                  ].map((row) => (
                    <div
                      key={row.label}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 56px 56px',
                        alignItems: 'center',
                        padding: '3px 8px',
                        fontSize: '12px',
                        color: '#111827',
                      }}
                    >
                      <span>{row.label}</span>
                      <span style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          disabled={!activeAcl || isLockedSystemAcl}
                          checked={Boolean(activeAcl && row.allow)}
                          onChange={row.onAllow}
                        />
                      </span>
                      <span style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          disabled={!activeAcl || isLockedSystemAcl}
                          checked={Boolean(activeAcl && row.deny)}
                          onChange={() => setPerms('---')}
                        />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {propsData?.isDirectory && (
            <div style={{ flexShrink: 0, paddingTop: '2px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <Checkbox
                checked={aclRecursive}
                onChange={(_, d) => setAclRecursive(Boolean(d.checked))}
                label={t('Apply to subfolders and files', 'Aplicar em subpastas e arquivos')}
              />
              <span style={{ fontSize: '11px', color: '#6b7280', paddingLeft: '28px', lineHeight: '1.3' }}>
                {aclRecursive
                  ? t(
                      'Replaces permissions on all existing subfolders and files as well.',
                      'Substitui também as permissões de todas as subpastas e arquivos existentes.'
                    )
                  : t(
                      'Applies to this folder (new items inherit; existing subfolders are preserved).',
                      'Aplica nesta pasta (novos itens herdam; subpastas existentes são preservadas).'
                    )}
              </span>
            </div>
          )}
        </div>

        <div className={styles.footer}>
          <button
            type="button"
            className={styles.winBtn}
            disabled={aclSaving}
            onClick={() => void handleSavePathAcls(true)}
          >
            {aclSaving ? t('Saving...', 'Salvando...') : 'OK'}
          </button>
          <button
            type="button"
            className={styles.winBtn}
            onClick={() => setAclEditModalOpen(false)}
          >
            {t('Cancel', 'Cancelar')}
          </button>
          <button
            type="button"
            className={styles.winBtn}
            disabled={aclSaving}
            onClick={() => void handleSavePathAcls(false)}
          >
            {t('Apply', 'Aplicar')}
          </button>
        </div>
      </DraggableSubWindow>

      <DraggableSubWindow
        open={Boolean(advancedSecurityModalOpen && propsData)}
        width="min(620px, calc(100vw - 24px))"
        zIndex={1005}
        onClose={() => setAdvancedSecurityModalOpen(false)}
      >
        <div className={styles.titleBar} data-mmc-titlebar="true">
          <div className={styles.titleLeft}>
            <Win11FolderIcon size={16} />
            <span className={styles.titleText}>
              {t(
                `Advanced Security Settings for ${displayName}`,
                `Configurações de Segurança Avançadas de ${displayName}`
              )}
            </span>
          </div>
          <Button
            appearance="subtle"
            size="small"
            icon={<Dismiss16Regular />}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setAdvancedSecurityModalOpen(false)}
          />
        </div>

        <div
          style={{
            padding: '10px 14px 6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            backgroundColor: '#f0f0f0',
            fontSize: '12px',
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr', gap: '8px' }}>
            <span style={{ color: '#4b5563' }}>{t('Name:', 'Nome:')}</span>
            <span style={{ wordBreak: 'break-all', color: '#111827' }}>{propsData?.path}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr', gap: '8px' }}>
            <span style={{ color: '#4b5563' }}>{t('Owner:', 'Proprietário:')}</span>
            <span style={{ color: '#111827' }}>
              {propsData?.owner} ({propsData?.group})
            </span>
          </div>
        </div>

        <div className={styles.tabsBar} style={{ paddingTop: '4px' }}>
          <button type="button" className={`${styles.tabBtn} ${styles.tabBtnActive}`}>
            {t('Permissions', 'Permissões')}
          </button>
        </div>

        <div
          style={{
            margin: '0 10px',
            padding: '12px',
            backgroundColor: '#ffffff',
            border: '1px solid #d9d9d9',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          {advMsg && (
            <div style={{ color: '#b91c1c', backgroundColor: '#fee2e2', padding: '6px 8px' }}>
              {advMsg}
            </div>
          )}

          <div style={{ fontSize: '11.5px', color: '#374151' }}>
            {t(
              'Select an entry to modify permissions or manage inheritance for this object.',
              'Selecione uma entrada para modificar permissões ou gerenciar a herança deste objeto.'
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '12px', color: '#111827' }}>
              {t('Permission entries:', 'Entradas de permissão:')}
            </span>
            <div
              style={{
                height: '168px',
                overflowY: 'auto',
                border: '1px solid #828790',
                backgroundColor: '#ffffff',
              }}
            >
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: '12px',
                  tableLayout: 'fixed',
                }}
              >
                <thead>
                  <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e5e7eb' }}>
                    <th style={{ textAlign: 'left', padding: '5px 8px', width: '76px', fontWeight: 500, color: '#4b5563' }}>
                      {t('Type', 'Tipo')}
                    </th>
                    <th style={{ textAlign: 'left', padding: '5px 8px', width: '165px', fontWeight: 500, color: '#4b5563' }}>
                      {t('Principal', 'Entidade de segurança')}
                    </th>
                    <th style={{ textAlign: 'left', padding: '5px 8px', width: '112px', fontWeight: 500, color: '#4b5563' }}>
                      {t('Access', 'Acesso')}
                    </th>
                    <th style={{ textAlign: 'left', padding: '5px 8px', width: '110px', fontWeight: 500, color: '#4b5563' }}>
                      {t('Inherited from', 'Herdado de')}
                    </th>
                    <th style={{ textAlign: 'left', padding: '5px 8px', fontWeight: 500, color: '#4b5563' }}>
                      {t('Applies to', 'Aplicável a')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {advAcls.map((entry, idx) => {
                    const isSelected = selectedAdvAclIdx === idx;
                    const isDeny = entry.perms === '---';
                    const accessLabel =
                      entry.perms === 'rwx'
                        ? t('Full control', 'Controle total')
                        : entry.perms === 'r-x'
                        ? t('Read & execute', 'Ler e executar')
                        : entry.perms === 'r--'
                        ? t('Read', 'Leitura')
                        : entry.perms === '-wx'
                        ? t('Write', 'Gravar')
                        : entry.perms === '--x'
                        ? t('Traverse folder (--x)', 'Travessia (--x)')
                        : t('Deny', 'Negar');
                    return (
                      <tr
                        key={`${entry.principal}-${idx}`}
                        onClick={() => setSelectedAdvAclIdx(idx)}
                        style={{
                          backgroundColor: isSelected ? '#cce8ff' : '#ffffff',
                          cursor: 'pointer',
                          borderBottom: '1px solid #f1f5f9',
                        }}
                      >
                        <td style={{ padding: '4px 8px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {isDeny ? t('Deny', 'Negar') : t('Allow', 'Permitir')}
                        </td>
                        <td style={{ padding: '4px 8px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                            {entry.isGroup ? <MmcGroupIcon /> : <MmcUserIcon />}
                            <span>{entry.principal}</span>
                          </span>
                        </td>
                        <td style={{ padding: '4px 8px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {accessLabel}
                        </td>
                        <td style={{ padding: '4px 8px', color: '#4b5563', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {advInheritanceDisabled ? t('None', 'Nenhum') : t('Parent folder', 'Pasta pai')}
                        </td>
                        <td style={{ padding: '4px 8px', color: '#4b5563', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {propsData?.isDirectory
                            ? t('This folder, subfolders and files', 'Esta pasta, subpastas e arquivos')
                            : t('This file only', 'Somente este arquivo')}
                        </td>
                      </tr>
                    );
                  })}
                  {advAcls.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ padding: '14px', textAlign: 'center', color: '#6b7280' }}>
                        {t('No explicit ACL entries. Click Add to include users or groups.', 'Nenhuma entrada ACL explícita. Clique em Adicionar para incluir usuários ou grupos.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={styles.winBtn}
              onClick={() => openPrincipalPicker('adv')}
            >
              {t('Add', 'Adicionar')}
            </button>
            <button
              type="button"
              className={styles.winBtn}
              disabled={
                selectedAdvAclIdx === null ||
                isProtectedSystemAclPrincipal(advAcls[selectedAdvAclIdx]?.principal)
              }
              title={
                selectedAdvAclIdx !== null &&
                isProtectedSystemAclPrincipal(advAcls[selectedAdvAclIdx]?.principal)
                  ? t(
                      'Required system administrative permission cannot be removed.',
                      'Permissão administrativa obrigatória do sistema não pode ser removida.'
                    )
                  : undefined
              }
              onClick={() => {
                if (selectedAdvAclIdx === null) return;
                if (isProtectedSystemAclPrincipal(advAcls[selectedAdvAclIdx]?.principal)) return;
                setAdvAcls((prev) => {
                  const next = prev.filter((_, i) => i !== selectedAdvAclIdx);
                  setSelectedAdvAclIdx(next.length > 0 ? 0 : null);
                  return next;
                });
              }}
            >
              {t('Remove', 'Remover')}
            </button>
            <button
              type="button"
              className={styles.winBtn}
              disabled={
                selectedAdvAclIdx === null ||
                isProtectedSystemAclPrincipal(advAcls[selectedAdvAclIdx]?.principal)
              }
              onClick={() => {
                if (selectedAdvAclIdx === null) return;
                if (isProtectedSystemAclPrincipal(advAcls[selectedAdvAclIdx]?.principal)) return;
                const order: FilesystemAclPerms[] = ['r-x', 'rwx', 'r--', '-wx', '---'];
                setAdvAcls((prev) =>
                  prev.map((item, idx) => {
                    if (idx !== selectedAdvAclIdx) return item;
                    const nextIdx = (order.indexOf(item.perms) + 1) % order.length;
                    return { ...item, perms: order[nextIdx] };
                  })
                );
              }}
            >
              {t('Cycle access', 'Alterar acesso')}
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              paddingTop: '2px',
            }}
          >
            <button
              type="button"
              className={styles.winBtn}
              onClick={() => {
                if (advInheritanceDisabled) {
                  setAdvInheritanceDisabled(false);
                } else {
                  setAdvInheritancePromptOpen(true);
                }
              }}
            >
              {advInheritanceDisabled
                ? t('Enable inheritance', 'Habilitar herança')
                : t('Disable inheritance', 'Desabilitar herança')}
            </button>
            <span style={{ fontSize: '11.5px', color: '#4b5563' }}>
              {advInheritanceDisabled
                ? t('Inheritance disabled (local)', 'Herança desabilitada (local)')
                : t('Inheritance active', 'Herança ativa')}
            </span>
          </div>

          {propsData?.isDirectory && (
            <Checkbox
              checked={advReplaceChildren}
              onChange={(_, d) => setAdvReplaceChildren(Boolean(d.checked))}
              label={t(
                'Replace all child object permission entries with inheritable permission entries from this object',
                'Substituir todas as entradas de permissão de objetos filho por entradas de permissão herdáveis desse objeto'
              )}
            />
          )}
        </div>

        <div className={styles.footer}>
          <button
            type="button"
            className={styles.winBtn}
            disabled={advSaving}
            onClick={() => void handleSaveAdvancedSecurity(true)}
          >
            {advSaving ? t('Saving...', 'Salvando...') : 'OK'}
          </button>
          <button
            type="button"
            className={styles.winBtn}
            onClick={() => setAdvancedSecurityModalOpen(false)}
          >
            {t('Cancel', 'Cancelar')}
          </button>
          <button
            type="button"
            className={styles.winBtn}
            disabled={advSaving}
            onClick={() => void handleSaveAdvancedSecurity(false)}
          >
            {t('Apply', 'Aplicar')}
          </button>
        </div>
      </DraggableSubWindow>

      <DraggableSubWindow
        open={Boolean(advancedSecurityModalOpen && advInheritancePromptOpen)}
        width="min(450px, calc(100vw - 24px))"
        zIndex={1015}
        onClose={() => setAdvInheritancePromptOpen(false)}
      >
        <div className={styles.titleBar} data-mmc-titlebar="true">
          <div className={styles.titleLeft}>
            <Shield16Filled style={{ color: '#0078D4' }} />
            <span className={styles.titleText}>
              {t('Block Inheritance', 'Bloquear Herança')}
            </span>
          </div>
          <Button
            appearance="subtle"
            size="small"
            icon={<Dismiss16Regular />}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setAdvInheritancePromptOpen(false)}
          />
        </div>

        <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', backgroundColor: '#ffffff' }}>
          <div style={{ fontWeight: 600, fontSize: '12.5px', color: '#111827' }}>
            {t(
              'What would you like to do with the current inherited permissions?',
              'O que você deseja fazer com as permissões herdadas atuais?'
            )}
          </div>
          <div style={{ fontSize: '11.5px', color: '#4b5563', lineHeight: '1.35' }}>
            {t(
              'You can convert inherited permissions into explicit permissions on this folder, or remove all inherited permissions (preserving required OPNServer system admin access).',
              'Você pode converter as permissões herdadas em permissões explícitas nesta pasta ou remover todas as permissões herdadas (preservando o acesso administrativo obrigatório do OPNServer).'
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setAdvInheritanceDisabled(true);
              setAdvInheritancePromptOpen(false);
            }}
            style={{
              textAlign: 'left',
              padding: '9px 10px',
              border: '1px solid #cbd5e1',
              borderRadius: '3px',
              backgroundColor: '#f8fafc',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            <span style={{ fontWeight: 600, fontSize: '12px', color: '#0f172a' }}>
              {t(
                'Convert inherited permissions into explicit permissions on this object.',
                'Converter permissões herdadas em permissões explícitas neste objeto.'
              )}
            </span>
            <span style={{ fontSize: '11px', color: '#475569' }}>
              {t(
                'Keeps current user and group entries so you can edit or remove only specific ones.',
                'Mantém os usuários e grupos atuais na lista para você editar ou remover apenas os desejados.'
              )}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAdvAcls((prev) => {
                const kept = prev.filter((item) => isProtectedSystemAclPrincipal(item.principal));
                setSelectedAdvAclIdx(kept.length > 0 ? 0 : null);
                return kept;
              });
              setAdvInheritanceDisabled(true);
              setAdvInheritancePromptOpen(false);
            }}
            style={{
              textAlign: 'left',
              padding: '9px 10px',
              border: '1px solid #fecaca',
              borderRadius: '3px',
              backgroundColor: '#fef2f2',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            <span style={{ fontWeight: 600, fontSize: '12px', color: '#991b1b' }}>
              {t(
                'Remove all inherited permissions from this object.',
                'Remover todas as permissões herdadas deste objeto.'
              )}
            </span>
            <span style={{ fontSize: '11px', color: '#7f1d1d' }}>
              {t(
                'Clears inherited user/group entries, keeping only mandatory OPNServer system administrators.',
                'Limpa as entradas herdadas de usuários e grupos, mantendo apenas os administradores obrigatórios do sistema.'
              )}
            </span>
          </button>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '2px' }}>
            <button
              type="button"
              className={styles.winBtn}
              onClick={() => setAdvInheritancePromptOpen(false)}
            >
              {t('Cancel', 'Cancelar')}
            </button>
          </div>
        </div>
      </DraggableSubWindow>
    </div>
  );
}
