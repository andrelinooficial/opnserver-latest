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
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  ArrowRight20Regular,
  ArrowUp20Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  Delete20Regular,
  Document20Regular,
  Filter20Regular,
  FolderAdd20Regular,
  KeyReset20Regular,
  PanelLeft20Regular,
  PeopleAdd20Regular,
  PersonAdd20Regular,
  QuestionCircle20Regular,
  Search20Regular,
} from '@fluentui/react-icons';
import {
  createAdOu,
  fetchAdObjects,
  fetchAdOverview,
  type AdContainerNode,
  type AdDirectoryObject,
  type AdObjectType,
} from '../../services/adService';
import { useI18n } from '../../i18n/I18nContext';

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
    width: '250px',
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
    width: '100%',
    whiteSpace: 'nowrap',
    fontSize: '12px',
    color: '#111827',
    ':hover': {
      backgroundColor: '#E5F3FF',
    },
  },
  treeRowSelected: {
    backgroundColor: '#CCE8FF',
    border: '1px solid #99D1FF',
    ':hover': {
      backgroundColor: '#CCE8FF',
    },
  },
  treeChildRow: {
    paddingLeft: '18px',
  },
  treeSubChildRow: {
    paddingLeft: '36px',
  },
  listPane: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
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
  tableWrap: {
    flex: 1,
    overflowY: 'auto',
    backgroundColor: '#FFFFFF',
  },
  mmcTable: {
    width: '100%',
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
    padding: '4px 8px',
    borderBottom: '1px solid #E5E7EB',
    borderRight: '1px solid #E5E7EB',
    backgroundColor: '#FFFFFF',
    userSelect: 'none',
    position: 'sticky',
    top: 0,
    zIndex: 1,
  },
  mmcTr: {
    height: '22px',
    cursor: 'default',
    ':hover': {
      backgroundColor: '#E5F3FF',
    },
  },
  mmcTrSelected: {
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
});

function MmcRootIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h5l1.2 1.5H14.5v8.5h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <rect x="8.5" y="7" width="6" height="6.5" rx="0.8" fill="#FFFFFF" stroke="#1D4ED8" strokeWidth="1" />
      <circle cx="11.5" cy="9.2" r="1.1" fill="#2563EB" />
      <path d="M9.6 12.4c.3-1 3.5-1 3.8 0" stroke="#2563EB" strokeWidth="1" fill="none" />
    </svg>
  );
}

function MmcSavedQueriesIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h5l1.2 1.5H14.5v8.5h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <circle cx="11" cy="10" r="2.2" fill="#FFFFFF" stroke="#374151" strokeWidth="1" />
      <line x1="12.6" y1="11.6" x2="14.5" y2="13.5" stroke="#374151" strokeWidth="1.2" />
    </svg>
  );
}

function MmcDomainIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <polygon points="8,2 14,12.5 2,12.5" fill="#DBEAFE" stroke="#1D4ED8" strokeWidth="1.1" />
      <circle cx="8" cy="2.5" r="1.5" fill="#2563EB" />
      <circle cx="3" cy="12" r="1.5" fill="#16A34A" />
      <circle cx="13" cy="12" r="1.5" fill="#2563EB" />
    </svg>
  );
}

function MmcFolderIcon({ isOu = false }: { isOu?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h4.8l1.2 1.5H14.5v8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <path d="M1.5 5.2h13v7.8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      {isOu && (
        <>
          <rect x="8.5" y="7.5" width="6" height="5.8" rx="0.6" fill="#FFFFFF" stroke="#1E40AF" strokeWidth="0.9" />
          <line x1="9.8" y1="9.4" x2="13.2" y2="9.4" stroke="#2563EB" strokeWidth="0.9" />
          <line x1="9.8" y1="11.2" x2="13.2" y2="11.2" stroke="#2563EB" strokeWidth="0.9" />
        </>
      )}
    </svg>
  );
}

function MmcComputerIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <rect x="1.5" y="2.5" width="9.5" height="7" rx="0.8" fill="#E5E7EB" stroke="#374151" strokeWidth="1" />
      <rect x="2.8" y="3.8" width="6.9" height="4.4" fill="#2563EB" />
      <rect x="4.5" y="9.5" width="3.5" height="1.8" fill="#6B7280" />
      <rect x="3" y="11.3" width="6.5" height="1.2" fill="#4B5563" />
      <rect x="11.5" y="4.5" width="3.2" height="8" rx="0.5" fill="#D1D5DB" stroke="#374151" strokeWidth="0.9" />
      <circle cx="13.1" cy="6.3" r="0.6" fill="#22C55E" />
    </svg>
  );
}

function MmcUserIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <circle cx="8" cy="5.2" r="2.7" fill="#93C5FD" stroke="#1D4ED8" strokeWidth="1" />
      <path d="M3 13.5c.4-2.8 2.4-4.2 5-4.2s4.6 1.4 5 4.2z" fill="#60A5FA" stroke="#1D4ED8" strokeWidth="1" />
    </svg>
  );
}

function MmcGroupIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <circle cx="6" cy="5.5" r="2.2" fill="#86EFAC" stroke="#15803D" strokeWidth="0.9" />
      <path d="M2 13c.3-2.2 1.8-3.4 4-3.4s3.7 1.2 4 3.4z" fill="#4ADE80" stroke="#15803D" strokeWidth="0.9" />
      <circle cx="10.8" cy="6.2" r="1.9" fill="#93C5FD" stroke="#1D4ED8" strokeWidth="0.9" />
      <path d="M8.5 13c.3-1.8 1.3-2.8 2.8-2.8 1.6 0 2.5 1 2.7 2.8z" fill="#60A5FA" stroke="#1D4ED8" strokeWidth="0.9" />
    </svg>
  );
}

function renderAdObjectIcon(type: AdObjectType) {
  if (type === 'Usuário') {
    return <MmcUserIcon />;
  }
  if (type === 'Grupo de Segurança') {
    return <MmcGroupIcon />;
  }
  if (type === 'Computador') {
    return <MmcComputerIcon />;
  }
  return <MmcFolderIcon isOu={type === 'Unidade Organizacional'} />;
}

export function ActiveDirectoryView() {
  const styles = useStyles();
  const { t } = useI18n();
  const [domainName, setDomainName] = useState<string>('');
  const [containers, setContainers] = useState<AdContainerNode[]>([]);
  const [selectedNodeDn, setSelectedNodeDn] = useState<string>('');
  const [treeVisible, setTreeVisible] = useState(true);
  const [domainExpanded, setDomainExpanded] = useState(true);
  const [savestatesExpanded, setSavestatesExpanded] = useState(false);
  const [objects, setObjects] = useState<AdDirectoryObject[]>([]);
  const [selectedObjectDn, setSelectedObjectDn] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [treeWidth, setTreeWidth] = useState(250);
  const [resizing, setResizing] = useState<{
    startX: number;
    startWidth: number;
  } | null>(null);
  const [createDialog, setCreateDialog] = useState<
    'user' | 'group' | 'ou' | null
  >(null);
  const [expandedOus, setExpandedOus] = useState<Record<string, boolean>>({});
  const [treeContextMenu, setTreeContextMenu] = useState<{
    x: number;
    y: number;
    dn: string;
    label: string;
  } | null>(null);
  const [ouParentDn, setOuParentDn] = useState<string>('domain-root');
  const [ouParentLabel, setOuParentLabel] = useState<string>('');
  const [ouName, setOuName] = useState<string>('');
  const [ouDescription, setOuDescription] = useState<string>('');
  const [ouSubmitting, setOuSubmitting] = useState<boolean>(false);
  const [ouError, setOuError] = useState<string | null>(null);

  function isOuCreatableDn(dn: string): boolean {
    if (!dn) return false;
    return dn === 'domain-root' || dn.toUpperCase().startsWith('OU=');
  }

  function formatDnBreadcrumb(dn: string): string {
    if (!dn || dn === 'domain-root') return domainName || 'domain';
    const ouParts = dn
      .split(',')
      .filter((p) => p.trim().toUpperCase().startsWith('OU='))
      .map((p) => p.split('=', 2)[1]?.trim() ?? '')
      .filter(Boolean)
      .reverse();
    return ouParts.length > 0 ? `${domainName}/${ouParts.join('/')}` : domainName;
  }

  function openCreateOuDialog(parentDn: string, label?: string) {
    if (!isOuCreatableDn(parentDn)) return;
    setTreeContextMenu(null);
    setOuParentDn(parentDn);
    setOuParentLabel(label || formatDnBreadcrumb(parentDn));
    setOuName('');
    setOuDescription('');
    setOuError(null);
    setCreateDialog('ou');
  }

  function nodeExistsInTree(list: AdContainerNode[], dn: string): boolean {
    for (const item of list) {
      if (item.dn === dn) return true;
      if (item.children && item.children.length > 0 && nodeExistsInTree(item.children, dn)) {
        return true;
      }
    }
    return false;
  }

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const overview = await fetchAdOverview();
      setDomainName(overview.domainName);
      setContainers(overview.containers);
      setSelectedNodeDn((prev) => {
        if (prev && (prev === 'domain-root' || prev === 'savestates' || nodeExistsInTree(overview.containers, prev))) {
          return prev;
        }
        const usersNode = overview.containers.find((c) => c.name.toLowerCase() === 'users');
        return usersNode?.dn ?? overview.containers[0]?.dn ?? 'domain-root';
      });
      setError(null);
    } catch (err) {
      setDomainName('');
      setContainers([]);
      setObjects([]);
      setError(
        err instanceof Error
          ? err.message
          : t(
              'Could not connect to Samba 4 AD DC via backend.',
              'Não foi possível conectar ao Samba 4 AD DC via backend.'
            )
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  const loadNodeObjects = useCallback(async (dn: string) => {
    if (!dn) {
      setObjects([]);
      return;
    }
    if (dn === 'savestates') {
      setObjects([]);
      return;
    }
    setLoading(true);
    setSelectedObjectDn(null);
    try {
      const items = await fetchAdObjects(dn);
      setObjects(items);
      setError(null);
    } catch (err) {
      setObjects([]);
      setError(
        err instanceof Error
          ? err.message
          : t(
              'Waiting for Active Directory backend endpoints (/api/ad/objects).',
              'Aguardando endpoints reais do Active Directory (/api/ad/objects).'
            )
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void loadNodeObjects(selectedNodeDn);
  }, [selectedNodeDn, loadNodeObjects]);

  useEffect(() => {
    if (!treeContextMenu) return;
    const closeMenu = () => setTreeContextMenu(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [treeContextMenu]);

  async function handleCreateOuSubmit() {
    const trimmed = ouName.trim();
    if (!trimmed || ouSubmitting) return;
    setOuSubmitting(true);
    setOuError(null);
    try {
      const res = await createAdOu({
        name: trimmed,
        parentDn: ouParentDn,
        description: ouDescription.trim(),
      });
      if (ouParentDn !== 'domain-root') {
        setExpandedOus((prev) => ({ ...prev, [ouParentDn]: true }));
      } else {
        setDomainExpanded(true);
      }
      setCreateDialog(null);
      await loadOverview();
      if (res.dn) {
        setSelectedNodeDn(res.dn);
      } else {
        await loadNodeObjects(ouParentDn);
      }
    } catch (err) {
      setOuError(
        err instanceof Error
          ? err.message
          : t('Could not create Organizational Unit.', 'Não foi possível criar a Unidade Organizacional.')
      );
    } finally {
      setOuSubmitting(false);
    }
  }

  useEffect(() => {
    if (!resizing) {
      return;
    }

    function handlePointerMove(event: PointerEvent) {
      setResizing((prev) => {
        if (!prev) {
          return null;
        }
        const next = prev.startWidth + (event.clientX - prev.startX);
        setTreeWidth(Math.min(400, Math.max(180, next)));
        return prev;
      });
    }

    function handlePointerUp() {
      setResizing(null);
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [resizing !== null]);

  const filteredObjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return objects;
    }
    return objects.filter(
      (obj) =>
        obj.name.toLowerCase().includes(q) ||
        obj.type.toLowerCase().includes(q) ||
        obj.description.toLowerCase().includes(q)
    );
  }, [objects, searchQuery]);

  return (
    <div className={styles.root}>
      {/* Barra de menus clássica estilo MMC */}
      <div className={styles.menuBar}>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" className={styles.menuBarBtn}>
              {t('File', 'Arquivo')}
            </Button>
          </MenuTrigger>
          <MenuPopover className="opn-mmc-menu-popover">
            <MenuList>
              <MenuItem onClick={() => void loadOverview()}>
                {t('Refresh console', 'Atualizar console')}
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>

        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" className={styles.menuBarBtn}>
              {t('Action', 'Ação')}
            </Button>
          </MenuTrigger>
          <MenuPopover className="opn-mmc-menu-popover">
            <MenuList>
              <MenuItem
                icon={<PersonAdd20Regular />}
                onClick={() => setCreateDialog('user')}
              >
                {t('New User', 'Novo Usuário')}
              </MenuItem>
              <MenuItem
                icon={<PeopleAdd20Regular />}
                onClick={() => setCreateDialog('group')}
              >
                {t('New Group', 'Novo Grupo')}
              </MenuItem>
              <MenuItem
                icon={<FolderAdd20Regular />}
                onClick={() => setCreateDialog('ou')}
              >
                {t('New Organizational Unit (OU)', 'Nova Unidade Organizacional (OU)')}
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>

        <Button
          appearance="subtle"
          className={styles.menuBarBtn}
          onClick={() => setSearchOpen((prev) => !prev)}
        >
          {t('View', 'Exibir')}
        </Button>
        <Button appearance="subtle" className={styles.menuBarBtn}>
          {t('Help', 'Ajuda')}
        </Button>
      </div>

      {/* Barra de ferramentas estilo MMC (Usuários e Computadores do AD) */}
      <div className={styles.toolbar}>
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowLeft20Regular />}
          aria-label={t('Back', 'Voltar')}
          onClick={() => setSelectedNodeDn('CN=Users')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowRight20Regular />}
          aria-label={t('Forward', 'Avançar')}
          disabled
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowUp20Regular />}
          aria-label={t('Up one level', 'Um nível acima')}
          onClick={() => setSelectedNodeDn('domain-root')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<PanelLeft20Regular style={{ color: '#2563EB' }} />}
          title={t('Show/Hide console tree', 'Mostrar/Ocultar árvore do console')}
          aria-label={t('Show/Hide tree', 'Mostrar/Ocultar árvore')}
          onClick={() => setTreeVisible((prev) => !prev)}
        />

        <Divider vertical style={{ height: '18px', margin: '0 3px' }} />

        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Delete20Regular style={{ color: '#DC2626' }} />}
          title={t('Delete selected object', 'Excluir objeto selecionado')}
          aria-label={t('Delete', 'Excluir')}
          disabled={!selectedObjectDn}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Document20Regular style={{ color: '#2563EB' }} />}
          title={t('Properties', 'Propriedades')}
          aria-label={t('Properties', 'Propriedades')}
          disabled={!selectedObjectDn}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={
            loading ? (
              <Spinner size="tiny" />
            ) : (
              <ArrowClockwise20Regular style={{ color: '#16A34A' }} />
            )
          }
          title={t('Refresh', 'Atualizar')}
          aria-label={t('Refresh', 'Atualizar')}
          onClick={() => void loadNodeObjects(selectedNodeDn)}
        />

        <Divider vertical style={{ height: '18px', margin: '0 3px' }} />

        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<QuestionCircle20Regular style={{ color: '#2563EB' }} />}
          title={t('Help', 'Ajuda')}
          aria-label={t('Help', 'Ajuda')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<PersonAdd20Regular style={{ color: '#0078D4' }} />}
          title={t('Create a new user in the current container', 'Criar novo usuário no domínio')}
          aria-label={t('New User', 'Novo Usuário')}
          onClick={() => setCreateDialog('user')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<PeopleAdd20Regular style={{ color: '#15803D' }} />}
          title={t('Create a new group in the current container', 'Criar novo grupo')}
          aria-label={t('New Group', 'Novo Grupo')}
          onClick={() => setCreateDialog('group')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<FolderAdd20Regular style={{ color: isOuCreatableDn(selectedNodeDn) ? '#CA8A04' : '#9CA3AF' }} />}
          title={
            isOuCreatableDn(selectedNodeDn)
              ? t('Create a new Organizational Unit', 'Criar nova Unidade Organizacional')
              : t(
                  'OUs can only be created at the forest root or inside another OU',
                  'OUs só podem ser criadas na raiz da floresta ou dentro de outra OU'
                )
          }
          aria-label={t('New OU', 'Nova OU')}
          disabled={!isOuCreatableDn(selectedNodeDn)}
          onClick={() => openCreateOuDialog(selectedNodeDn)}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Filter20Regular style={{ color: '#4B5563' }} />}
          title={t('Filter objects', 'Filtrar objetos')}
          aria-label={t('Filter', 'Filtrar')}
          onClick={() => setSearchOpen((prev) => !prev)}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Search20Regular style={{ color: '#2563EB' }} />}
          title={t('Find objects in Active Directory', 'Localizar objetos no Active Directory')}
          aria-label={t('Find', 'Localizar')}
          onClick={() => setSearchOpen(true)}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<KeyReset20Regular style={{ color: '#B45309' }} />}
          title={t('Reset password', 'Redefinir senha')}
          aria-label={t('Reset password', 'Redefinir senha')}
          disabled={!selectedObjectDn}
        />
      </div>

      {/* Painel dividido: árvore à esquerda e objetos à direita */}
      <div className={styles.body}>
        {treeVisible && (
          <>
            <aside className={styles.treePane} style={{ width: `${treeWidth}px` }}>
              <div className={styles.treeRow}>
                <MmcRootIcon />
                <span>{t('Active Directory Users and Computers', 'Usuários e Computadores do Active Directory')}</span>
              </div>

              <button
                type="button"
                className={`${styles.treeRow} ${styles.treeChildRow} ${
                  selectedNodeDn === 'savestates' ? styles.treeRowSelected : ''
                }`}
                onClick={() => {
                  setSavestatesExpanded((prev) => !prev);
                  setSelectedNodeDn('savestates');
                }}
              >
                {savestatesExpanded ? (
                  <ChevronDown16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                ) : (
                  <ChevronRight16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                )}
                <MmcSavedQueriesIcon />
                <span>{t('Saved Queries', 'Consultas salvas')}</span>
              </button>

              {domainName && (
                <button
                  type="button"
                  className={`${styles.treeRow} ${styles.treeChildRow} ${
                    selectedNodeDn === 'domain-root' ? styles.treeRowSelected : ''
                  }`}
                  onClick={() => {
                    setDomainExpanded((prev) => !prev);
                    setSelectedNodeDn('domain-root');
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setSelectedNodeDn('domain-root');
                    setTreeContextMenu({
                      x: event.clientX,
                      y: event.clientY,
                      dn: 'domain-root',
                      label: domainName,
                    });
                  }}
                >
                  {domainExpanded ? (
                    <ChevronDown16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                  ) : (
                    <ChevronRight16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                  )}
                  <MmcDomainIcon />
                  <span>{domainName}</span>
                </button>
              )}

              {domainExpanded &&
                (() => {
                  const renderContainerNode = (node: AdContainerNode, depth: number) => {
                    const isOu = node.kind === 'dc' || node.dn.toUpperCase().startsWith('OU=');
                    const hasChildren = Boolean(node.children && node.children.length > 0);
                    const isExpanded = Boolean(expandedOus[node.dn]);
                    return (
                      <div key={node.dn}>
                        <button
                          type="button"
                          className={`${styles.treeRow} ${
                            selectedNodeDn === node.dn ? styles.treeRowSelected : ''
                          }`}
                          style={{ paddingLeft: `${36 + depth * 16}px` }}
                          onClick={() => {
                            setSelectedNodeDn(node.dn);
                            if (hasChildren) {
                              setExpandedOus((prev) => ({
                                ...prev,
                                [node.dn]: !prev[node.dn],
                              }));
                            }
                          }}
                          onContextMenu={(event) => {
                            if (!isOu) return;
                            event.preventDefault();
                            event.stopPropagation();
                            setSelectedNodeDn(node.dn);
                            setTreeContextMenu({
                              x: event.clientX,
                              y: event.clientY,
                              dn: node.dn,
                              label: formatDnBreadcrumb(node.dn),
                            });
                          }}
                        >
                          {hasChildren ? (
                            isExpanded ? (
                              <ChevronDown16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                            ) : (
                              <ChevronRight16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                            )
                          ) : (
                            <span style={{ width: '16px', flexShrink: 0 }} />
                          )}
                          <MmcFolderIcon isOu={isOu} />
                          <span>{node.name}</span>
                        </button>
                        {hasChildren &&
                          isExpanded &&
                          node.children!.map((child) => renderContainerNode(child, depth + 1))}
                      </div>
                    );
                  };
                  return containers.map((node) => renderContainerNode(node, 0));
                })()}
            </aside>

            <div
              role="separator"
              aria-orientation="vertical"
              className={styles.resizeHandle}
              onPointerDown={(event) => {
                event.preventDefault();
                setResizing({ startX: event.clientX, startWidth: treeWidth });
              }}
            />
          </>
        )}

        <main className={styles.listPane}>
          {searchOpen && (
            <div className={styles.filterBar}>
              <Input
                size="small"
                style={{ width: '280px' }}
                contentBefore={<Search20Regular />}
                placeholder={t(
                  'Filter by name, type, or description...',
                  'Filtrar por nome, tipo ou descrição...'
                )}
                value={searchQuery}
                onChange={(_, data) => setSearchQuery(data.value)}
              />
              <Button
                size="small"
                appearance="subtle"
                onClick={() => {
                  setSearchQuery('');
                  setSearchOpen(false);
                }}
              >
                {t('Close filter', 'Fechar filtro')}
              </Button>
            </div>
          )}

          {error && (
            <MessageBar intent="warning" style={{ margin: '8px' }}>
              <MessageBarBody>{error}</MessageBarBody>
            </MessageBar>
          )}

          <div className={styles.tableWrap}>
            <table className={styles.mmcTable}>
              <thead>
                <tr>
                  <th className={styles.mmcTh} style={{ width: '32%' }}>
                    {t('Name', 'Nome')}
                  </th>
                  <th className={styles.mmcTh} style={{ width: '24%' }}>
                    {t('Type', 'Tipo')}
                  </th>
                  <th className={styles.mmcTh} style={{ width: '44%' }}>
                    {t('Description', 'Descrição')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredObjects.map((obj) => (
                  <tr
                    key={obj.dn}
                    onClick={() => setSelectedObjectDn(obj.dn)}
                    onDoubleClick={() => {
                      if (obj.type === 'Unidade Organizacional' || obj.type === 'Contêiner') {
                        if (selectedNodeDn !== 'domain-root') {
                          setExpandedOus((prev) => ({ ...prev, [selectedNodeDn]: true }));
                        } else {
                          setDomainExpanded(true);
                        }
                        setSelectedNodeDn(obj.dn);
                      }
                    }}
                    className={`${styles.mmcTr} ${
                      selectedObjectDn === obj.dn ? styles.mmcTrSelected : ''
                    }`}
                  >
                    <td className={styles.mmcTd}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        {renderAdObjectIcon(obj.type)}
                        <span style={obj.enabled === false ? { color: '#6B7280' } : undefined}>
                          {obj.name}
                          {obj.enabled === false ? ` (${t('Disabled', 'Desativado')})` : ''}
                        </span>
                      </span>
                    </td>
                    <td className={styles.mmcTd}>
                      {obj.type === 'Usuário'
                        ? t('User', 'Usuário')
                        : obj.type === 'Grupo de Segurança'
                          ? t('Security Group', 'Grupo de Segurança')
                          : obj.type === 'Computador'
                            ? t('Computer', 'Computador')
                            : obj.type === 'Unidade Organizacional'
                              ? t('Organizational Unit', 'Unidade Organizacional')
                              : obj.type}
                    </td>
                    <td className={styles.mmcTd}>{obj.description || ''}</td>
                  </tr>
                ))}
                {filteredObjects.length === 0 && (
                  <tr>
                    <td
                      colSpan={3}
                      style={{
                        padding: '10px 12px',
                        color: '#6B7280',
                        fontSize: '12px',
                      }}
                    >
                      {selectedNodeDn === 'savestates'
                        ? t(
                            'No saved queries configured.',
                            'Nenhuma consulta salva configurada.'
                          )
                        : t(
                            'No objects displayed in this container. Real users, groups, computers, and OUs will appear after connecting to Samba 4 AD DC.',
                            'Nenhum objeto exibido neste contêiner. Os usuários, grupos, computadores e OUs reais aparecerão após conectar ao Samba 4 AD DC.'
                          )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </main>
      </div>

      <div className={styles.statusBar}>
        <Text size={100}>
          {filteredObjects.length}{' '}
          {filteredObjects.length === 1
            ? t('object', 'objeto')
            : t('objects', 'objetos')}
        </Text>
        <Text size={100}>Samba 4 AD DC • {selectedNodeDn}</Text>
      </div>

      {treeContextMenu && (
        <div
          onClick={(event) => event.stopPropagation()}
          style={{
            position: 'fixed',
            left: `${treeContextMenu.x}px`,
            top: `${treeContextMenu.y}px`,
            minWidth: '220px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #D1D5DB',
            boxShadow: '0 8px 20px rgba(0,0,0,0.18)',
            padding: '4px',
            zIndex: 2500,
          }}
        >
          <button
            type="button"
            onClick={() => openCreateOuDialog(treeContextMenu.dn, treeContextMenu.label)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 10px',
              border: 'none',
              backgroundColor: 'transparent',
              cursor: 'pointer',
              fontSize: '12px',
              color: '#111827',
              textAlign: 'left',
            }}
          >
            <FolderAdd20Regular style={{ color: '#CA8A04', flexShrink: 0 }} />
            <span>
              {t('New Organizational Unit...', 'Nova Unidade Organizacional...')}
            </span>
          </button>
        </div>
      )}

      <Dialog
        open={createDialog !== null}
        onOpenChange={(_, data) => {
          if (!data.open && !ouSubmitting) {
            setCreateDialog(null);
          }
        }}
      >
        <DialogSurface onClick={(event) => event.stopPropagation()}>
          <DialogBody>
            <DialogTitle>
              {createDialog === 'user' &&
                t('New Active Directory User', 'Novo Usuário do Active Directory')}
              {createDialog === 'group' &&
                t('New Security Group', 'Novo Grupo de Segurança')}
              {createDialog === 'ou' &&
                t('New Object - Organizational Unit', 'Novo Objeto - Unidade Organizacional')}
            </DialogTitle>
            <DialogContent>
              {createDialog === 'ou' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '4px' }}>
                  <div style={{ fontSize: '12px', color: '#4B5563' }}>
                    {t('Create in:', 'Criar em:')}{' '}
                    <strong style={{ color: '#111827' }}>{ouParentLabel}</strong>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label style={{ fontSize: '12px', fontWeight: 500, color: '#111827' }}>
                      {t('Name:', 'Nome:')}
                    </label>
                    <Input
                      size="small"
                      value={ouName}
                      onChange={(_, d) => setOuName(d.value)}
                      placeholder={t('e.g. TI, Financeiro, Servidores', 'ex.: TI, Financeiro, Servidores')}
                      autoFocus
                      disabled={ouSubmitting}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && ouName.trim()) {
                          void handleCreateOuSubmit();
                        }
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label style={{ fontSize: '12px', fontWeight: 500, color: '#111827' }}>
                      {t('Description (optional):', 'Descrição (opcional):')}
                    </label>
                    <Input
                      size="small"
                      value={ouDescription}
                      onChange={(_, d) => setOuDescription(d.value)}
                      disabled={ouSubmitting}
                    />
                  </div>
                  {ouError && (
                    <MessageBar intent="error">
                      <MessageBarBody>{ouError}</MessageBarBody>
                    </MessageBar>
                  )}
                </div>
              ) : (
                t(
                  'Form ready to submit to the FastAPI backend (`/api/ad/`), integrating directly with Samba 4 AD DC.',
                  'Formulário pronto para envio ao backend FastAPI (`/api/ad/`), integrando diretamente com o Samba 4 AD DC.'
                )
              )}
            </DialogContent>
            <DialogActions>
              {createDialog === 'ou' ? (
                <>
                  <Button
                    appearance="secondary"
                    disabled={ouSubmitting}
                    onClick={() => setCreateDialog(null)}
                  >
                    {t('Cancel', 'Cancelar')}
                  </Button>
                  <Button
                    appearance="primary"
                    disabled={!ouName.trim() || ouSubmitting}
                    onClick={() => void handleCreateOuSubmit()}
                  >
                    {ouSubmitting ? t('Creating...', 'Criando...') : t('OK', 'Criar')}
                  </Button>
                </>
              ) : (
                <Button
                  appearance="secondary"
                  onClick={() => setCreateDialog(null)}
                >
                  {t('Close', 'Fechar')}
                </Button>
              )}
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
