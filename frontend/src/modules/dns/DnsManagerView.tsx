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
  Dropdown,
  Input,
  Label,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  Option,
  Spinner,
  Text,
  makeStyles,
} from '@fluentui/react-components';
import {
  AddCircle20Regular,
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  ArrowRight20Regular,
  ArrowUp20Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  Delete20Regular,
  Desktop16Filled,
  Document16Regular,
  Filter20Regular,
  Info20Regular,
  Mail16Regular,
  PanelLeft20Regular,
  Search20Regular,
  Server16Filled,
} from '@fluentui/react-icons';
import {
  createDnsRecord,
  createDnsZone,
  deleteDnsRecord,
  fetchDnsOverview,
  fetchDnsZoneRecords,
  type DnsOverviewResponse,
  type DnsRecord,
  type DnsRecordType,
  type DnsZone,
  type DnsZoneKind,
} from '../../services/dnsService';
import { useI18n } from '../../i18n/I18nContext';

type TreeSelection =
  | { kind: 'root' }
  | { kind: 'server' }
  | { kind: 'forward-folder' }
  | { kind: 'reverse-folder' }
  | { kind: 'trust-folder' }
  | { kind: 'conditional-folder' }
  | { kind: 'zone'; zone: DnsZone };

interface ContextMenuState {
  x: number;
  y: number;
  target: 'zone-or-list' | 'folder';
  folderKind?: DnsZoneKind;
}

const SAMBA_RECORD_TYPES: Array<{
  type: DnsRecordType;
  label: string;
  description: string;
}> = [
  { type: 'A', label: 'Host (A)', description: 'Mapeia nome para endereço IPv4' },
  { type: 'AAAA', label: 'Host IPv6 (AAAA)', description: 'Mapeia nome para endereço IPv6' },
  { type: 'CNAME', label: 'Alias (CNAME)', description: 'Apelido para outro nome FQDN' },
  { type: 'MX', label: 'Mail Exchanger (MX)', description: 'Servidor de correio do domínio' },
  { type: 'TXT', label: 'Texto (TXT)', description: 'SPF, DKIM, verificação ou metadados' },
  { type: 'NS', label: 'Name Server (NS)', description: 'Servidor de nomes autoritativo' },
  { type: 'SRV', label: 'Service Location (SRV)', description: 'Localização de serviços AD/LDAP/Kerberos' },
  { type: 'PTR', label: 'Pointer (PTR)', description: 'Resolução reversa IP para nome' },
];

const RECORD_TYPE_DISPLAY: Record<DnsRecordType, string> = {
  A: 'Host (A)',
  AAAA: 'Host (AAAA)',
  CNAME: 'Alias (CNAME)',
  MX: 'Mail Exchanger (MX)',
  NS: 'Name Server (NS)',
  TXT: 'Text (TXT)',
  SRV: 'Service Location (SRV)',
  PTR: 'Pointer (PTR)',
  SOA: 'Start of Authority (SOA)',
};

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
    minWidth: '240px',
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
  dialogField: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    marginBottom: '10px',
  },
});

function DnsMmcRootIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <circle cx="8" cy="4" r="2.8" fill="#2563EB" stroke="#1E3A8A" strokeWidth="0.8" />
      <path d="M6.5 2.8c.8-.4 1.8-.1 2.2.8.3.7-.3 1.5.2 2 .4.3.8.1 1-.3" stroke="#4ADE80" strokeWidth="1" fill="none" />
      <rect x="6.2" y="8" width="3.6" height="2.6" fill="#FFFFFF" stroke="#4B5563" strokeWidth="0.8" />
      <rect x="3.2" y="11.5" width="3.6" height="2.6" fill="#FFFFFF" stroke="#4B5563" strokeWidth="0.8" />
      <rect x="9.2" y="11.5" width="3.6" height="2.6" fill="#FFFFFF" stroke="#4B5563" strokeWidth="0.8" />
    </svg>
  );
}

function DnsMmcServerIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <rect x="4" y="1.5" width="8" height="13" rx="0.8" fill="#E5E7EB" stroke="#4B5563" strokeWidth="1" />
      <line x1="5.5" y1="4" x2="10.5" y2="4" stroke="#6B7280" strokeWidth="1" />
      <line x1="5.5" y1="6.2" x2="10.5" y2="6.2" stroke="#6B7280" strokeWidth="1" />
      <circle cx="10" cy="11.8" r="1" fill="#22C55E" />
    </svg>
  );
}

function DnsMmcFolderIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h4.8l1.2 1.5H14.5v8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <path d="M1.5 5.2h13v7.8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
    </svg>
  );
}

function DnsMmcZoneIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h4.8l1.2 1.5H14.5v8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <rect x="8.5" y="7" width="6" height="6.5" rx="0.6" fill="#FFFFFF" stroke="#374151" strokeWidth="0.9" />
      <line x1="9.8" y1="9.2" x2="13.2" y2="9.2" stroke="#2563EB" strokeWidth="0.9" />
      <line x1="9.8" y1="11.2" x2="13.2" y2="11.2" stroke="#6B7280" strokeWidth="0.9" />
    </svg>
  );
}

function renderRecordIcon(type: DnsRecordType) {
  if (type === 'MX') {
    return <Mail16Regular style={{ color: '#0078D4' }} />;
  }
  if (type === 'NS' || type === 'SOA') {
    return <Server16Filled style={{ color: '#475569' }} />;
  }
  if (type === 'A' || type === 'AAAA' || type === 'PTR') {
    return <Desktop16Filled style={{ color: '#0078D4' }} />;
  }
  return <Document16Regular style={{ color: '#475569' }} />;
}

export function DnsManagerView() {
  const styles = useStyles();
  const { t } = useI18n();
  const [overview, setOverview] = useState<DnsOverviewResponse | null>(null);
  const [records, setRecords] = useState<DnsRecord[]>([]);
  const [selection, setSelection] = useState<TreeSelection>({ kind: 'forward-folder' });
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [dnsExpanded, setDnsExpanded] = useState(true);
  const [serverExpanded, setServerExpanded] = useState(true);
  const [forwardExpanded, setForwardExpanded] = useState(false);
  const [reverseExpanded, setReverseExpanded] = useState(false);
  const [treeVisible, setTreeVisible] = useState(true);
  const [filterOpen, setFilterOpen] = useState(false);

  const [treeWidth, setTreeWidth] = useState(255);
  const [resizingTree, setResizingTree] = useState<{
    startX: number;
    startWidth: number;
  } | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  // Create Record Dialog state
  const [recordDialogOpen, setRecordDialogOpen] = useState(false);
  const [recordType, setRecordType] = useState<DnsRecordType>('A');
  const [recordName, setRecordName] = useState('');
  const [recordData, setRecordData] = useState('');
  const [recordPriority, setRecordPriority] = useState('10');
  const [recordWeight, setRecordWeight] = useState('0');
  const [recordPort, setRecordPort] = useState('389');
  const [submitting, setSubmitting] = useState(false);

  // Create Zone Dialog state
  const [zoneDialogOpen, setZoneDialogOpen] = useState(false);
  const [newZoneKind, setNewZoneKind] = useState<DnsZoneKind>('forward');
  const [newZoneName, setNewZoneName] = useState('');

  // Confirm Delete Dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDnsOverview();
      setOverview(data);
    } catch (err) {
      setOverview(null);
      setError(
        err instanceof Error
          ? err.message
          : t(
              'Could not query the Samba Internal DNS service on the backend.',
              'Não foi possível consultar o serviço Samba Internal DNS no backend.'
            )
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  const loadRecordsForZone = useCallback(async (zoneName: string) => {
    setLoading(true);
    setError(null);
    setSelectedRecordId(null);
    try {
      const list = await fetchDnsZoneRecords(zoneName);
      setRecords(list);
    } catch (err) {
      setRecords([]);
      setError(
        err instanceof Error
          ? err.message
          : t(
              `Could not load records for zone ${zoneName}.`,
              `Não foi possível carregar registros da zona ${zoneName}.`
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
    if (selection.kind === 'zone') {
      void loadRecordsForZone(selection.zone.name);
    } else {
      setRecords([]);
      setSelectedRecordId(null);
    }
  }, [selection, loadRecordsForZone]);

  useEffect(() => {
    if (!contextMenu) {
      return;
    }
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContextMenu(null);
      }
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!resizingTree) {
      return;
    }
    const onMove = (event: PointerEvent) => {
      const next = Math.min(
        420,
        Math.max(190, resizingTree.startWidth + (event.clientX - resizingTree.startX))
      );
      setTreeWidth(next);
    };
    const onUp = () => setResizingTree(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizingTree]);

  const activeZone = selection.kind === 'zone' ? selection.zone : null;
  const serverLabel = overview?.server_name || t('Samba AD Server', 'Servidor Samba AD');
  const forwardZones = overview?.forward_zones ?? [];
  const reverseZones = overview?.reverse_zones ?? [];

  const filteredRecords = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return records;
    }
    return records.filter(
      (rec) =>
        rec.name.toLowerCase().includes(query) ||
        rec.type.toLowerCase().includes(query) ||
        rec.data.toLowerCase().includes(query)
    );
  }, [records, search]);

  const selectedRecord = useMemo(
    () => records.find((rec) => rec.id === selectedRecordId) ?? null,
    [records, selectedRecordId]
  );

  const openCreateRecordDialog = (type: DnsRecordType) => {
    setContextMenu(null);
    setActionError(null);
    setRecordType(type);
    setRecordName('');
    setRecordData('');
    setRecordPriority('10');
    setRecordWeight('0');
    setRecordPort('389');
    setRecordDialogOpen(true);
  };

  const openCreateZoneDialog = (kind: DnsZoneKind) => {
    setContextMenu(null);
    setActionError(null);
    setNewZoneKind(kind);
    setNewZoneName('');
    setZoneDialogOpen(true);
  };

  const handleRefresh = () => {
    setContextMenu(null);
    if (activeZone) {
      void loadRecordsForZone(activeZone.name);
    } else {
      void loadOverview();
    }
  };

  const handleSubmitRecord = async () => {
    if (!activeZone) {
      setActionError(
        t(
          'Select a DNS zone in the left tree before adding records.',
          'Selecione uma zona DNS na árvore à esquerda antes de adicionar registros.'
        )
      );
      return;
    }
    if (!recordData.trim()) {
      setActionError(
        t(
          'Enter the DNS record value/target.',
          'Informe o valor/destino do registro DNS.'
        )
      );
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      await createDnsRecord({
        zone: activeZone.name,
        name: recordName.trim() || '@',
        type: recordType,
        data: recordData.trim(),
        ...(recordType === 'MX' || recordType === 'SRV'
          ? { priority: Number(recordPriority) || 10 }
          : {}),
        ...(recordType === 'SRV'
          ? {
              weight: Number(recordWeight) || 0,
              port: Number(recordPort) || 389,
            }
          : {}),
      });
      setRecordDialogOpen(false);
      await loadRecordsForZone(activeZone.name);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t(
              'Failed to create record in Samba Internal DNS.',
              'Falha ao criar registro no Samba Internal DNS.'
            )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitZone = async () => {
    if (!newZoneName.trim()) {
      setActionError(t('Enter the DNS zone name.', 'Informe o nome da zona DNS.'));
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      await createDnsZone({
        name: newZoneName.trim(),
        kind: newZoneKind,
      });
      setZoneDialogOpen(false);
      await loadOverview();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t(
              'Failed to create zone in Samba Internal DNS.',
              'Falha ao criar zona no Samba Internal DNS.'
            )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRecord = async () => {
    if (!activeZone || !selectedRecord) {
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      await deleteDnsRecord(activeZone.name, selectedRecord.id);
      setDeleteDialogOpen(false);
      await loadRecordsForZone(activeZone.name);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t(
              'Failed to delete record in Samba Internal DNS.',
              'Falha ao remover registro no Samba Internal DNS.'
            )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const renderDataPlaceholder = () => {
    const prefix = t('e.g.', 'Ex.:');
    switch (recordType) {
      case 'A':
        return `${prefix} 192.168.1.50`;
      case 'AAAA':
        return `${prefix} fd00::50`;
      case 'CNAME':
        return `${prefix} srv01.company.local`;
      case 'MX':
        return `${prefix} mail.company.local`;
      case 'TXT':
        return `${prefix} v=spf1 mx -all`;
      case 'NS':
        return `${prefix} dc1.company.local`;
      case 'SRV':
        return `${prefix} dc1.company.local`;
      case 'PTR':
        return `${prefix} srv01.company.local`;
      default:
        return '';
    }
  };

  return (
    <div className={styles.root}>
      {/* Barra de Menus MMC clássica */}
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
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('A')}
              >
                {t('New Host (A or AAAA)...', 'Novo Host (A ou AAAA)...')}
              </MenuItem>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('CNAME')}
              >
                {t('New Alias (CNAME)...', 'Novo Alias (CNAME)...')}
              </MenuItem>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('MX')}
              >
                {t('New Mail Exchanger (MX)...', 'Novo Trocador de Correio (MX)...')}
              </MenuItem>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('TXT')}
              >
                {t('New TXT Record...', 'Novo Registro TXT...')}
              </MenuItem>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('NS')}
              >
                {t('New Name Server (NS)...', 'Novo Servidor de Nomes (NS)...')}
              </MenuItem>
              <MenuItem onClick={() => openCreateZoneDialog('forward')}>
                {t('New Forward Lookup Zone...', 'Nova Zona Direta...')}
              </MenuItem>
              <MenuItem onClick={handleRefresh}>{t('Refresh', 'Atualizar')}</MenuItem>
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
          aria-label={t('Back', 'Voltar')}
          onClick={() => setSelection({ kind: 'forward-folder' })}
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
          icon={<ArrowUp20Regular style={{ color: '#CA8A04' }} />}
          aria-label={t('Up', 'Acima')}
          disabled={selection.kind !== 'zone'}
          onClick={() =>
            setSelection({
              kind:
                activeZone?.kind === 'reverse'
                  ? 'reverse-folder'
                  : 'forward-folder',
            })
          }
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
          icon={
            loading ? (
              <Spinner size="tiny" />
            ) : (
              <ArrowClockwise20Regular style={{ color: '#16A34A' }} />
            )
          }
          aria-label={t('Refresh', 'Atualizar')}
          title={t('Refresh', 'Atualizar')}
          onClick={handleRefresh}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<AddCircle20Regular style={{ color: '#0078D4' }} />}
          title={t('New Host (A/AAAA)', 'Novo Host (A/AAAA)')}
          aria-label={t('New Host', 'Novo Host')}
          disabled={!activeZone}
          onClick={() => openCreateRecordDialog('A')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Delete20Regular style={{ color: '#DC2626' }} />}
          aria-label={t('Delete record', 'Excluir registro')}
          title={t('Delete selected record', 'Excluir registro selecionado')}
          disabled={!selectedRecord || selectedRecord.protected}
          onClick={() => setDeleteDialogOpen(true)}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Info20Regular style={{ color: '#2563EB' }} />}
          aria-label={t('Properties', 'Propriedades')}
          title={t('Properties', 'Propriedades')}
          disabled={!activeZone && !selectedRecord}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Filter20Regular style={{ color: '#4B5563' }} />}
          aria-label={t('Filter', 'Filtrar')}
          title={t('Filter records', 'Filtrar registros')}
          onClick={() => setFilterOpen((prev) => !prev)}
        />
      </div>

      {/* Corpo dividido: Árvore DNS à esquerda + Lista de registros à direita */}
      <div className={styles.body}>
        {treeVisible && (
          <>
            <aside className={styles.treePane} style={{ width: `${treeWidth}px` }}>
              {/* Raiz DNS */}
              <button
                type="button"
                className={`${styles.treeRow} ${
                  selection.kind === 'root' ? styles.treeRowActive : ''
                }`}
                onClick={() => {
                  setDnsExpanded((prev) => !prev);
                  setSelection({ kind: 'root' });
                }}
              >
                <span className={styles.treeChevron}>
                  {dnsExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                </span>
                <DnsMmcRootIcon />
                <span>DNS</span>
              </button>

              {dnsExpanded && (
                <>
                  {/* Nó do Servidor */}
                  <button
                    type="button"
                    className={`${styles.treeRow} ${
                      selection.kind === 'server' ? styles.treeRowActive : ''
                    }`}
                    style={{ paddingLeft: '18px' }}
                    onClick={() => {
                      setServerExpanded((prev) => !prev);
                      setSelection({ kind: 'server' });
                    }}
                  >
                    <span className={styles.treeChevron}>
                      {serverExpanded ? (
                        <ChevronDown16Regular />
                      ) : (
                        <ChevronRight16Regular />
                      )}
                    </span>
                    <DnsMmcServerIcon />
                    <span>{serverLabel}</span>
                  </button>

                  {serverExpanded && (
                    <>
                      {/* Zonas de pesquisa direta */}
                      <button
                        type="button"
                        className={`${styles.treeRow} ${
                          selection.kind === 'forward-folder'
                            ? styles.treeRowActive
                            : ''
                        }`}
                        style={{ paddingLeft: '34px' }}
                        onClick={() => {
                          setForwardExpanded((prev) => !prev);
                          setSelection({ kind: 'forward-folder' });
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          setSelection({ kind: 'forward-folder' });
                          setContextMenu({
                            x: event.clientX,
                            y: event.clientY,
                            target: 'folder',
                            folderKind: 'forward',
                          });
                        }}
                      >
                        <span className={styles.treeChevron}>
                          {forwardExpanded ? (
                            <ChevronDown16Regular />
                          ) : (
                            <ChevronRight16Regular />
                          )}
                        </span>
                        <DnsMmcFolderIcon />
                        <span>{t('Forward Lookup Zones', 'Zonas de pesquisa direta')}</span>
                      </button>

                      {forwardExpanded &&
                        forwardZones.map((zone) => (
                          <button
                            key={zone.name}
                            type="button"
                            className={`${styles.treeRow} ${
                              selection.kind === 'zone' &&
                              selection.zone.name === zone.name
                                ? styles.treeRowActive
                                : ''
                            }`}
                            style={{ paddingLeft: '52px' }}
                            onClick={() => setSelection({ kind: 'zone', zone })}
                            onContextMenu={(event) => {
                              event.preventDefault();
                              setSelection({ kind: 'zone', zone });
                              setContextMenu({
                                x: event.clientX,
                                y: event.clientY,
                                target: 'zone-or-list',
                              });
                            }}
                          >
                            <span className={styles.treeChevron} />
                            <DnsMmcZoneIcon />
                            <span>{zone.name}</span>
                          </button>
                        ))}

                      {/* Zonas de Pesquisa Inversa */}
                      <button
                        type="button"
                        className={`${styles.treeRow} ${
                          selection.kind === 'reverse-folder'
                            ? styles.treeRowActive
                            : ''
                        }`}
                        style={{ paddingLeft: '34px' }}
                        onClick={() => {
                          setReverseExpanded((prev) => !prev);
                          setSelection({ kind: 'reverse-folder' });
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          setSelection({ kind: 'reverse-folder' });
                          setContextMenu({
                            x: event.clientX,
                            y: event.clientY,
                            target: 'folder',
                            folderKind: 'reverse',
                          });
                        }}
                      >
                        <span className={styles.treeChevron}>
                          {reverseExpanded ? (
                            <ChevronDown16Regular />
                          ) : (
                            <ChevronRight16Regular />
                          )}
                        </span>
                        <DnsMmcFolderIcon />
                        <span>{t('Reverse Lookup Zones', 'Zonas de Pesquisa Inversa')}</span>
                      </button>

                      {reverseExpanded &&
                        reverseZones.map((zone) => (
                          <button
                            key={zone.name}
                            type="button"
                            className={`${styles.treeRow} ${
                              selection.kind === 'zone' &&
                              selection.zone.name === zone.name
                                ? styles.treeRowActive
                                : ''
                            }`}
                            style={{ paddingLeft: '52px' }}
                            onClick={() => setSelection({ kind: 'zone', zone })}
                            onContextMenu={(event) => {
                              event.preventDefault();
                              setSelection({ kind: 'zone', zone });
                              setContextMenu({
                                x: event.clientX,
                                y: event.clientY,
                                target: 'zone-or-list',
                              });
                            }}
                          >
                            <span className={styles.treeChevron} />
                            <DnsMmcZoneIcon />
                            <span>{zone.name}</span>
                          </button>
                        ))}

                      {/* Pontos de Confiança */}
                      <button
                        type="button"
                        className={`${styles.treeRow} ${
                          selection.kind === 'trust-folder'
                            ? styles.treeRowActive
                            : ''
                        }`}
                        style={{ paddingLeft: '34px' }}
                        onClick={() => setSelection({ kind: 'trust-folder' })}
                      >
                        <span className={styles.treeChevron}>
                          <ChevronRight16Regular />
                        </span>
                        <DnsMmcFolderIcon />
                        <span>{t('Trust Points', 'Pontos de Confiança')}</span>
                      </button>

                      {/* Encaminhadores Condicionais */}
                      <button
                        type="button"
                        className={`${styles.treeRow} ${
                          selection.kind === 'conditional-folder'
                            ? styles.treeRowActive
                            : ''
                        }`}
                        style={{ paddingLeft: '34px' }}
                        onClick={() => setSelection({ kind: 'conditional-folder' })}
                      >
                        <span className={styles.treeChevron}>
                          <ChevronRight16Regular />
                        </span>
                        <DnsMmcFolderIcon />
                        <span>{t('Conditional Forwarders', 'Encaminhadores Condicionais')}</span>
                      </button>
                    </>
                  )}
                </>
              )}
            </aside>

            <div
              className={styles.resizeHandle}
              onPointerDown={(event) =>
                setResizingTree({
                  startX: event.clientX,
                  startWidth: treeWidth,
                })
              }
            />
          </>
        )}

        {/* Painel direito: Lista de Zonas ou Registros DNS */}
        <div
          className={styles.listPane}
          onContextMenu={(event) => {
            if (!activeZone) {
              return;
            }
            event.preventDefault();
            setContextMenu({
              x: event.clientX,
              y: event.clientY,
              target: 'zone-or-list',
            });
          }}
        >
          {filterOpen && (
            <div className={styles.filterBar}>
              <Input
                size="small"
                contentBefore={<Search20Regular />}
                placeholder={t('Filter records...', 'Filtrar registros...')}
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
                <MessageBarBody>
                  {t(
                    `Samba Internal DNS not yet connected on backend (${error}).`,
                    `Samba Internal DNS ainda não conectado no backend (${error}).`
                  )}
                </MessageBarBody>
              </MessageBar>
            </div>
          )}

          <div className={styles.tableWrap}>
            {activeZone ? (
              <table className={styles.mmcTable} aria-label={t('DNS Records', 'Registros DNS')}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: '28%' }}>{t('Name', 'Nome')}</th>
                    <th className={styles.mmcTh} style={{ width: '22%' }}>{t('Type', 'Tipo')}</th>
                    <th className={styles.mmcTh} style={{ width: '28%' }}>{t('Data', 'Dados')}</th>
                    <th className={styles.mmcTh} style={{ width: '22%' }}>{t('Timestamp', 'Carimbo de data/hora')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.map((rec) => (
                    <tr
                      key={rec.id}
                      className={`${styles.mmcTr} ${
                        selectedRecordId === rec.id ? styles.selectedRow : ''
                      }`}
                      onClick={() => setSelectedRecordId(rec.id)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setSelectedRecordId(rec.id);
                        setContextMenu({
                          x: event.clientX,
                          y: event.clientY,
                          target: 'zone-or-list',
                        });
                      }}
                    >
                      <td className={styles.mmcTd}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          {renderRecordIcon(rec.type)}
                          <span>
                            {rec.name === '@'
                              ? t('(same as parent folder)', '(mesmo que pasta pai)')
                              : rec.name}
                          </span>
                        </span>
                      </td>
                      <td className={styles.mmcTd}>{RECORD_TYPE_DISPLAY[rec.type] ?? rec.type}</td>
                      <td className={styles.mmcTd}>{rec.data}</td>
                      <td className={styles.mmcTd}>{rec.timestamp}</td>
                    </tr>
                  ))}
                  {!loading && filteredRecords.length === 0 && (
                    <tr>
                      <td colSpan={4} style={{ padding: '10px 12px', color: '#6B7280', fontSize: '12px' }}>
                        {t(
                          'No records displayed. Right-click this area to add a new record (A, AAAA, CNAME, MX, TXT, NS, SRV, or PTR).',
                          'Nenhum registro exibido. Clique com o botão direito nesta área para adicionar um novo registro (A, AAAA, CNAME, MX, TXT, NS, SRV ou PTR).'
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              <table className={styles.mmcTable} aria-label={t('DNS Zones', 'Zonas DNS')}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: '26%' }}>{t('Name', 'Nome')}</th>
                    <th className={styles.mmcTh} style={{ width: '28%' }}>{t('Type', 'Tipo')}</th>
                    <th className={styles.mmcTh} style={{ width: '16%' }}>Status</th>
                    <th className={styles.mmcTh} style={{ width: '16%' }}>{t('DNSSEC Status', 'Status do DNSSEC')}</th>
                    <th className={styles.mmcTh} style={{ width: '14%' }}>{t('Key Master', 'Mestre de C...')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(selection.kind === 'reverse-folder'
                    ? reverseZones
                    : selection.kind === 'trust-folder' || selection.kind === 'conditional-folder'
                      ? []
                      : forwardZones
                  ).map((zone) => (
                    <tr
                      key={zone.name}
                      className={styles.mmcTr}
                      onDoubleClick={() => setSelection({ kind: 'zone', zone })}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        setSelection({ kind: 'zone', zone });
                        setContextMenu({
                          x: event.clientX,
                          y: event.clientY,
                          target: 'zone-or-list',
                        });
                      }}
                    >
                      <td className={styles.mmcTd}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <DnsMmcZoneIcon />
                          <span>{zone.name}</span>
                        </span>
                      </td>
                      <td className={styles.mmcTd}>
                        {zone.is_ad_integrated
                          ? t('Active Directory-Integrated Primary', 'Primário Integrado ao Active ...')
                          : zone.kind === 'reverse'
                            ? t('Reverse Lookup', 'Pesquisa Reversa')
                            : t('Primary', 'Primário')}
                      </td>
                      <td className={styles.mmcTd}>{t('Running', 'Em execução')}</td>
                      <td className={styles.mmcTd}>{t('Unsigned', 'Não Assinado')}</td>
                      <td className={styles.mmcTd} />
                    </tr>
                  ))}
                  {!loading &&
                    (selection.kind === 'reverse-folder'
                      ? reverseZones
                      : selection.kind === 'trust-folder' || selection.kind === 'conditional-folder'
                        ? []
                        : forwardZones
                    ).length === 0 && (
                      <tr>
                        <td colSpan={5} style={{ padding: '10px 12px', color: '#6B7280', fontSize: '12px' }}>
                          {selection.kind === 'trust-folder' || selection.kind === 'conditional-folder'
                            ? t('No items configured in this folder.', 'Nenhum item configurado nesta pasta.')
                            : t(
                                'No DNS zones loaded. Right-click the folder on the left to create a new zone.',
                                'Nenhuma zona DNS carregada. Clique com o botão direito na pasta à esquerda para criar uma nova zona.'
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
          {activeZone
            ? t(
                `${filteredRecords.length} record(s) in ${activeZone.name}`,
                `${filteredRecords.length} registro(s) em ${activeZone.name}`
              )
            : t(
                `${forwardZones.length} forward zone(s) • ${reverseZones.length} reverse zone(s)`,
                `${forwardZones.length} zona(s) direta(s) • ${reverseZones.length} zona(s) reversa(s)`
              )}
        </Text>
        <Text size={100}>
          Samba Internal DNS • {overview?.service_status ?? t('Waiting for backend', 'Aguardando backend')}
        </Text>
      </div>

      {/* Menu de Contexto (Botão Direito) estilo DNS Manager Windows */}
      {contextMenu && (
        <div
          className={styles.contextMenu}
          style={{
            left: `${Math.min(contextMenu.x, window.innerWidth - 260)}px`,
            top: `${Math.min(contextMenu.y, window.innerHeight - 320)}px`,
          }}
          onClick={(event) => event.stopPropagation()}
        >
          {contextMenu.target === 'zone-or-list' ? (
            <>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('A')}
              >
                <span>{t('New Host (A or AAAA)...', 'Novo Host (A ou AAAA)...')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('CNAME')}
              >
                <span>{t('New Alias (CNAME)...', 'Novo Alias (CNAME)...')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('MX')}
              >
                <span>{t('New Mail Exchanger (MX)...', 'Novo Trocador de Correio (MX)...')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('TXT')}
              >
                <span>{t('New Text Record (TXT)...', 'Novo Registro de Texto (TXT)...')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('NS')}
              >
                <span>{t('New Name Server (NS)...', 'Novo Servidor de Nomes (NS)...')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('SRV')}
              >
                <span>{t('Other New Records (SRV / PTR)...', 'Outros Novos Registros (SRV / PTR)...')}</span>
              </button>
              <div className={styles.contextDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                disabled={!selectedRecord || selectedRecord.protected}
                onClick={() => {
                  setContextMenu(null);
                  setDeleteDialogOpen(true);
                }}
              >
                <span>{t('Delete', 'Excluir')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={handleRefresh}
              >
                <span>{t('Refresh', 'Atualizar')}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() =>
                  openCreateZoneDialog(contextMenu.folderKind ?? 'forward')
                }
              >
                <span>{t('New Zone...', 'Nova Zona...')}</span>
              </button>
              <div className={styles.contextDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={handleRefresh}
              >
                <span>{t('Refresh', 'Atualizar')}</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Diálogo: Novo Registro DNS (Samba Internal DNS) */}
      <Dialog
        open={recordDialogOpen}
        onOpenChange={(_, data) => setRecordDialogOpen(data.open)}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>
              {t('New DNS Record', 'Novo Registro DNS')}{' '}
              {activeZone ? `${t('in', 'em')} ${activeZone.name}` : ''}
            </DialogTitle>
            <DialogContent>
              {actionError && (
                <MessageBar intent="error" style={{ marginBottom: '10px' }}>
                  <MessageBarBody>{actionError}</MessageBarBody>
                </MessageBar>
              )}

              <div className={styles.dialogField}>
                <Label htmlFor="dns-rec-type">
                  {t('Record type (Samba DNS)', 'Tipo de registro (Samba DNS)')}
                </Label>
                <Dropdown
                  id="dns-rec-type"
                  value={
                    SAMBA_RECORD_TYPES.find((item) => item.type === recordType)
                      ?.label ?? recordType
                  }
                  selectedOptions={[recordType]}
                  onOptionSelect={(_, data) => {
                    if (data.optionValue) {
                      setRecordType(data.optionValue as DnsRecordType);
                    }
                  }}
                >
                  {SAMBA_RECORD_TYPES.map((item) => (
                    <Option
                      key={item.type}
                      value={item.type}
                      text={item.label}
                    >
                      {item.label} — {item.description}
                    </Option>
                  ))}
                </Dropdown>
              </div>

              <div className={styles.dialogField}>
                <Label htmlFor="dns-rec-name">
                  {t(
                    'Name (leave blank to use parent domain @)',
                    'Nome (deixe em branco para usar a própria zona @)'
                  )}
                </Label>
                <Input
                  id="dns-rec-name"
                  placeholder={t('e.g. www, mail, srv01 or @', 'Ex.: www, mail, srv01 ou @')}
                  value={recordName}
                  onChange={(_, data) => setRecordName(data.value)}
                />
              </div>

              <div className={styles.dialogField}>
                <Label htmlFor="dns-rec-data">
                  {t('Data / Target', 'Dados / Destino')}
                </Label>
                <Input
                  id="dns-rec-data"
                  placeholder={renderDataPlaceholder()}
                  value={recordData}
                  onChange={(_, data) => setRecordData(data.value)}
                />
              </div>

              {(recordType === 'MX' || recordType === 'SRV') && (
                <div className={styles.dialogField}>
                  <Label htmlFor="dns-rec-prio">{t('Priority', 'Prioridade')}</Label>
                  <Input
                    id="dns-rec-prio"
                    type="number"
                    value={recordPriority}
                    onChange={(_, data) => setRecordPriority(data.value)}
                  />
                </div>
              )}

              {recordType === 'SRV' && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '10px',
                  }}
                >
                  <div className={styles.dialogField}>
                    <Label htmlFor="dns-rec-weight">{t('Weight', 'Peso')}</Label>
                    <Input
                      id="dns-rec-weight"
                      type="number"
                      value={recordWeight}
                      onChange={(_, data) => setRecordWeight(data.value)}
                    />
                  </div>
                  <div className={styles.dialogField}>
                    <Label htmlFor="dns-rec-port">{t('Port', 'Porta')}</Label>
                    <Input
                      id="dns-rec-port"
                      type="number"
                      value={recordPort}
                      onChange={(_, data) => setRecordPort(data.value)}
                    />
                  </div>
                </div>
              )}
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setRecordDialogOpen(false)}
              >
                {t('Cancel', 'Cancelar')}
              </Button>
              <Button
                appearance="primary"
                disabled={submitting}
                onClick={() => void handleSubmitRecord()}
              >
                {submitting
                  ? t('Adding...', 'Adicionando...')
                  : t('Add Record', 'Adicionar Registro')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* Diálogo: Nova Zona DNS */}
      <Dialog
        open={zoneDialogOpen}
        onOpenChange={(_, data) => setZoneDialogOpen(data.open)}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>
              {newZoneKind === 'reverse'
                ? t('New Reverse Lookup Zone', 'Nova Zona de Pesquisa Reversa')
                : t('New Forward Lookup Zone', 'Nova Zona de Pesquisa Direta')}
            </DialogTitle>
            <DialogContent>
              {actionError && (
                <MessageBar intent="error" style={{ marginBottom: '10px' }}>
                  <MessageBarBody>{actionError}</MessageBarBody>
                </MessageBar>
              )}
              <div className={styles.dialogField}>
                <Label htmlFor="dns-zone-name">{t('Zone name', 'Nome da zona')}</Label>
                <Input
                  id="dns-zone-name"
                  placeholder={
                    newZoneKind === 'reverse'
                      ? t('e.g. 1.168.192.in-addr.arpa', 'Ex.: 1.168.192.in-addr.arpa')
                      : t('e.g. company.local', 'Ex.: empresa.local')
                  }
                  value={newZoneName}
                  onChange={(_, data) => setNewZoneName(data.value)}
                />
              </div>
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setZoneDialogOpen(false)}
              >
                {t('Cancel', 'Cancelar')}
              </Button>
              <Button
                appearance="primary"
                disabled={submitting}
                onClick={() => void handleSubmitZone()}
              >
                {submitting
                  ? t('Creating...', 'Criando...')
                  : t('Create Zone', 'Criar Zona')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* Diálogo: Confirmar Remoção */}
      <Dialog
        open={deleteDialogOpen}
        onOpenChange={(_, data) => setDeleteDialogOpen(data.open)}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>{t('Delete DNS record', 'Excluir registro DNS')}</DialogTitle>
            <DialogContent>
              {actionError && (
                <MessageBar intent="error" style={{ marginBottom: '10px' }}>
                  <MessageBarBody>{actionError}</MessageBarBody>
                </MessageBar>
              )}
              <Text>
                {t('Do you want to remove the record', 'Deseja remover o registro')}{' '}
                <strong>
                  {selectedRecord?.name} ({selectedRecord?.type})
                </strong>{' '}
                {t('from zone', 'da zona')} <strong>{activeZone?.name}</strong>?
              </Text>
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setDeleteDialogOpen(false)}
              >
                {t('Cancel', 'Cancelar')}
              </Button>
              <Button
                appearance="primary"
                disabled={submitting}
                onClick={() => void handleDeleteRecord()}
              >
                {submitting
                  ? t('Deleting...', 'Excluindo...')
                  : t('Delete', 'Excluir')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
