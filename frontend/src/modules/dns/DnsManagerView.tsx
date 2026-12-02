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
  ArrowUp20Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  Delete20Regular,
  Desktop16Filled,
  Document16Regular,
  Folder16Filled,
  Globe16Filled,
  Info20Regular,
  Mail16Regular,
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

type TreeSelection =
  | { kind: 'root' }
  | { kind: 'server' }
  | { kind: 'forward-folder' }
  | { kind: 'reverse-folder' }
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
  },
  menuBar: {
    height: '28px',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    padding: '0 8px',
    backgroundColor: '#F6F6F6',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
  },
  menuBarBtn: {
    minWidth: 'auto',
    height: '24px',
    padding: '0 8px',
    fontSize: '12px',
  },
  toolbar: {
    height: '36px',
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '0 8px',
    backgroundColor: '#FAFAFA',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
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
    padding: '6px 4px',
    backgroundColor: '#FFFFFF',
    overflowY: 'auto',
    flexShrink: 0,
  },
  resizeHandle: {
    width: '4px',
    cursor: 'col-resize',
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: 'transparent',
    flexShrink: 0,
    touchAction: 'none',
    ':hover': {
      backgroundColor: tokens.colorBrandStroke2,
    },
  },
  treeRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
    padding: '3px 6px',
    borderRadius: '3px',
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: tokens.colorNeutralForeground1,
    width: '100%',
    ':hover': {
      backgroundColor: '#EEF4FA',
    },
  },
  treeRowActive: {
    backgroundColor: '#CCE4F7',
    fontWeight: tokens.fontWeightSemibold,
  },
  treeChevron: {
    width: '14px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: tokens.colorNeutralForeground3,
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
  listHeaderBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '10px',
    padding: '6px 12px',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: '#FCFCFC',
  },
  bannerWrap: {
    padding: '8px 12px 0',
  },
  tableWrap: {
    flex: 1,
    overflowY: 'auto',
  },
  selectedRow: {
    backgroundColor: '#E5F1FB',
  },
  statusBar: {
    height: '24px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 10px',
    backgroundColor: '#F3F3F3',
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    color: tokens.colorNeutralForeground3,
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
    fontFamily: tokens.fontFamilyBase,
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
  const [forwardExpanded, setForwardExpanded] = useState(true);
  const [reverseExpanded, setReverseExpanded] = useState(true);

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
          : 'Não foi possível consultar o serviço Samba Internal DNS no backend.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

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
          : `Não foi possível carregar registros da zona ${zoneName}.`
      );
    } finally {
      setLoading(false);
    }
  }, []);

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
  const serverLabel = overview?.server_name || 'Servidor Samba AD';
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
      setActionError('Selecione uma zona DNS na árvore à esquerda antes de adicionar registros.');
      return;
    }
    if (!recordData.trim()) {
      setActionError('Informe o valor/destino do registro DNS.');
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
          : 'Falha ao criar registro no Samba Internal DNS.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitZone = async () => {
    if (!newZoneName.trim()) {
      setActionError('Informe o nome da zona DNS.');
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
          : 'Falha ao criar zona no Samba Internal DNS.'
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
          : 'Falha ao remover registro no Samba Internal DNS.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const renderDataPlaceholder = () => {
    switch (recordType) {
      case 'A':
        return 'Ex.: 192.168.1.50';
      case 'AAAA':
        return 'Ex.: fd00::50';
      case 'CNAME':
        return 'Ex.: srv01.empresa.local';
      case 'MX':
        return 'Ex.: mail.empresa.local';
      case 'TXT':
        return 'Ex.: v=spf1 mx -all';
      case 'NS':
        return 'Ex.: dc1.empresa.local';
      case 'SRV':
        return 'Ex.: dc1.empresa.local';
      case 'PTR':
        return 'Ex.: srv01.empresa.local';
      default:
        return '';
    }
  };

  return (
    <div className={styles.root}>
      {/* Barra de Menus MMC clássica */}
      <div className={styles.menuBar}>
        <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
          Arquivo
        </Button>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
              Ação
            </Button>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('A')}
              >
                Novo Host (A ou AAAA)...
              </MenuItem>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('CNAME')}
              >
                Novo Alias (CNAME)...
              </MenuItem>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('MX')}
              >
                Novo Trocador de Correio (MX)...
              </MenuItem>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('TXT')}
              >
                Novo Registro TXT...
              </MenuItem>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('NS')}
              >
                Novo Servidor de Nomes (NS)...
              </MenuItem>
              <MenuItem onClick={() => openCreateZoneDialog('forward')}>
                Nova Zona Direta...
              </MenuItem>
              <MenuItem onClick={handleRefresh}>Atualizar</MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
        <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
          Exibir
        </Button>
        <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
          Ajuda
        </Button>
      </div>

      {/* Barra de Ferramentas MMC */}
      <div className={styles.toolbar}>
        <Button
          size="small"
          appearance="subtle"
          icon={<ArrowLeft20Regular />}
          aria-label="Voltar"
          onClick={() => setSelection({ kind: 'forward-folder' })}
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
        <Divider vertical style={{ height: '20px', margin: '0 2px' }} />
        <Button
          size="small"
          appearance="subtle"
          icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
          aria-label="Atualizar"
          title="Atualizar"
          onClick={handleRefresh}
        />
        <Divider vertical style={{ height: '20px', margin: '0 2px' }} />
        <Button
          size="small"
          appearance="subtle"
          icon={<AddCircle20Regular style={{ color: '#0078D4' }} />}
          disabled={!activeZone}
          onClick={() => openCreateRecordDialog('A')}
        >
          Novo Host (A/AAAA)
        </Button>
        <Button
          size="small"
          appearance="subtle"
          disabled={!activeZone}
          onClick={() => openCreateRecordDialog('CNAME')}
        >
          CNAME
        </Button>
        <Button
          size="small"
          appearance="subtle"
          disabled={!activeZone}
          onClick={() => openCreateRecordDialog('MX')}
        >
          MX
        </Button>
        <Button
          size="small"
          appearance="subtle"
          disabled={!activeZone}
          onClick={() => openCreateRecordDialog('TXT')}
        >
          Outros Registros
        </Button>
        <Divider vertical style={{ height: '20px', margin: '0 2px' }} />
        <Button
          size="small"
          appearance="subtle"
          icon={<Delete20Regular />}
          aria-label="Excluir registro"
          title="Excluir registro selecionado"
          disabled={!selectedRecord || selectedRecord.protected}
          onClick={() => setDeleteDialogOpen(true)}
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<Info20Regular />}
          aria-label="Propriedades"
          title="Propriedades"
          disabled={!activeZone && !selectedRecord}
        />
      </div>

      {/* Corpo dividido: Árvore DNS à esquerda + Lista de registros à direita */}
      <div className={styles.body}>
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
            <Globe16Filled style={{ color: '#0078D4', flexShrink: 0 }} />
            <Text size={200}>DNS</Text>
          </button>

          {dnsExpanded && (
            <>
              {/* Nó do Servidor */}
              <button
                type="button"
                className={`${styles.treeRow} ${
                  selection.kind === 'server' ? styles.treeRowActive : ''
                }`}
                style={{ paddingLeft: '20px' }}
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
                <Server16Filled style={{ color: '#475569', flexShrink: 0 }} />
                <Text size={200}>{serverLabel}</Text>
              </button>

              {serverExpanded && (
                <>
                  {/* Zonas de Pesquisa Direta */}
                  <button
                    type="button"
                    className={`${styles.treeRow} ${
                      selection.kind === 'forward-folder'
                        ? styles.treeRowActive
                        : ''
                    }`}
                    style={{ paddingLeft: '36px' }}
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
                    <Folder16Filled style={{ color: '#EAB308', flexShrink: 0 }} />
                    <Text size={200}>Zonas de Pesquisa Direta</Text>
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
                        style={{ paddingLeft: '54px' }}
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
                        <Globe16Filled
                          style={{ color: '#0078D4', flexShrink: 0 }}
                        />
                        <Text size={200}>{zone.name}</Text>
                      </button>
                    ))}

                  {/* Zonas de Pesquisa Reversa */}
                  <button
                    type="button"
                    className={`${styles.treeRow} ${
                      selection.kind === 'reverse-folder'
                        ? styles.treeRowActive
                        : ''
                    }`}
                    style={{ paddingLeft: '36px' }}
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
                    <Folder16Filled style={{ color: '#EAB308', flexShrink: 0 }} />
                    <Text size={200}>Zonas de Pesquisa Reversa</Text>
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
                        style={{ paddingLeft: '54px' }}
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
                        <Globe16Filled
                          style={{ color: '#0284C7', flexShrink: 0 }}
                        />
                        <Text size={200}>{zone.name}</Text>
                      </button>
                    ))}

                  {/* Encaminhadores Condicionais */}
                  <button
                    type="button"
                    className={`${styles.treeRow} ${
                      selection.kind === 'conditional-folder'
                        ? styles.treeRowActive
                        : ''
                    }`}
                    style={{ paddingLeft: '36px' }}
                    onClick={() => setSelection({ kind: 'conditional-folder' })}
                  >
                    <span className={styles.treeChevron} />
                    <Folder16Filled style={{ color: '#EAB308', flexShrink: 0 }} />
                    <Text size={200}>Encaminhadores Condicionais</Text>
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
          <div className={styles.listHeaderBar}>
            <Text size={200} weight="semibold">
              {activeZone
                ? `Zona: ${activeZone.name} (Samba Internal DNS)`
                : selection.kind === 'reverse-folder'
                  ? 'Zonas de Pesquisa Reversa'
                  : selection.kind === 'conditional-folder'
                    ? 'Encaminhadores Condicionais'
                    : 'Zonas de Pesquisa Direta'}
            </Text>
            <Input
              size="small"
              contentBefore={<Search20Regular />}
              placeholder="Filtrar registros..."
              value={search}
              onChange={(_, data) => setSearch(data.value)}
              style={{ width: '220px' }}
            />
          </div>

          {error && (
            <div className={styles.bannerWrap}>
              <MessageBar intent="warning">
                <MessageBarBody>
                  Samba Internal DNS ainda não conectado no backend ({error}).
                  Assim que a API <code>/api/dns/*</code> estiver ativa no Ubuntu Server 26.04,
                  as zonas e registros reais do domínio serão listados aqui.
                </MessageBarBody>
              </MessageBar>
            </div>
          )}

          <div className={styles.tableWrap}>
            {activeZone ? (
              <Table size="small" aria-label="Registros DNS">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Nome</TableHeaderCell>
                    <TableHeaderCell>Tipo</TableHeaderCell>
                    <TableHeaderCell>Dados</TableHeaderCell>
                    <TableHeaderCell>Carimbo de data/hora</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRecords.map((rec) => (
                    <TableRow
                      key={rec.id}
                      className={
                        selectedRecordId === rec.id ? styles.selectedRow : undefined
                      }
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
                      <TableCell>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          {renderRecordIcon(rec.type)}
                          <span>
                            {rec.name === '@' ? '(mesmo que pasta pai)' : rec.name}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>{RECORD_TYPE_DISPLAY[rec.type] ?? rec.type}</TableCell>
                      <TableCell>{rec.data}</TableCell>
                      <TableCell>{rec.timestamp}</TableCell>
                    </TableRow>
                  ))}
                  {!loading && filteredRecords.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4}>
                        <Text
                          size={200}
                          style={{ color: tokens.colorNeutralForeground3 }}
                        >
                          Nenhum registro exibido. Clique com o botão direito nesta área
                          para adicionar um novo registro (A, AAAA, CNAME, MX, TXT, NS, SRV ou PTR).
                        </Text>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            ) : (
              <Table size="small" aria-label="Zonas DNS">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>Nome da Zona</TableHeaderCell>
                    <TableHeaderCell>Tipo</TableHeaderCell>
                    <TableHeaderCell>Integração</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(selection.kind === 'reverse-folder'
                    ? reverseZones
                    : forwardZones
                  ).map((zone) => (
                    <TableRow
                      key={zone.name}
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
                      <TableCell>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <Globe16Filled style={{ color: '#0078D4' }} />
                          <span>{zone.name}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {zone.kind === 'reverse'
                          ? 'Pesquisa Reversa'
                          : 'Pesquisa Direta'}
                      </TableCell>
                      <TableCell>
                        {zone.is_ad_integrated
                          ? 'Integrada ao Samba AD'
                          : zone.backend || 'Samba Internal DNS'}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!loading &&
                    (selection.kind === 'reverse-folder'
                      ? reverseZones
                      : forwardZones
                    ).length === 0 && (
                      <TableRow>
                        <TableCell colSpan={3}>
                          <Text
                            size={200}
                            style={{ color: tokens.colorNeutralForeground3 }}
                          >
                            Nenhuma zona DNS carregada. Clique com o botão direito na
                            pasta à esquerda para criar uma nova zona ou conecte o
                            backend Samba Internal DNS.
                          </Text>
                        </TableCell>
                      </TableRow>
                    )}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      </div>

      {/* Barra de status inferior */}
      <div className={styles.statusBar}>
        <Text size={100}>
          {activeZone
            ? `${filteredRecords.length} registro(s) em ${activeZone.name}`
            : `${forwardZones.length} zona(s) direta(s) • ${reverseZones.length} zona(s) reversa(s)`}
        </Text>
        <Text size={100}>
          Samba Internal DNS • {overview?.service_status ?? 'Aguardando backend'}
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
                <span>Novo Host (A ou AAAA)...</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('CNAME')}
              >
                <span>Novo Alias (CNAME)...</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('MX')}
              >
                <span>Novo Trocador de Correio (MX)...</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('TXT')}
              >
                <span>Novo Registro de Texto (TXT)...</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('NS')}
              >
                <span>Novo Servidor de Nomes (NS)...</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateRecordDialog('SRV')}
              >
                <span>Outros Novos Registros (SRV / PTR)...</span>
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
                <span>Excluir</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={handleRefresh}
              >
                <span>Atualizar</span>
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
                <span>Nova Zona...</span>
              </button>
              <div className={styles.contextDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={handleRefresh}
              >
                <span>Atualizar</span>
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
              Novo Registro DNS {activeZone ? `em ${activeZone.name}` : ''}
            </DialogTitle>
            <DialogContent>
              {actionError && (
                <MessageBar intent="error" style={{ marginBottom: '10px' }}>
                  <MessageBarBody>{actionError}</MessageBarBody>
                </MessageBar>
              )}

              <div className={styles.dialogField}>
                <Label htmlFor="dns-rec-type">Tipo de registro (Samba DNS)</Label>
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
                  Nome (deixe em branco para usar a própria zona @)
                </Label>
                <Input
                  id="dns-rec-name"
                  placeholder="Ex.: www, mail, srv01 ou @"
                  value={recordName}
                  onChange={(_, data) => setRecordName(data.value)}
                />
              </div>

              <div className={styles.dialogField}>
                <Label htmlFor="dns-rec-data">Dados / Destino</Label>
                <Input
                  id="dns-rec-data"
                  placeholder={renderDataPlaceholder()}
                  value={recordData}
                  onChange={(_, data) => setRecordData(data.value)}
                />
              </div>

              {(recordType === 'MX' || recordType === 'SRV') && (
                <div className={styles.dialogField}>
                  <Label htmlFor="dns-rec-prio">Prioridade</Label>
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
                    <Label htmlFor="dns-rec-weight">Peso</Label>
                    <Input
                      id="dns-rec-weight"
                      type="number"
                      value={recordWeight}
                      onChange={(_, data) => setRecordWeight(data.value)}
                    />
                  </div>
                  <div className={styles.dialogField}>
                    <Label htmlFor="dns-rec-port">Porta</Label>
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
                Cancelar
              </Button>
              <Button
                appearance="primary"
                disabled={submitting}
                onClick={() => void handleSubmitRecord()}
              >
                {submitting ? 'Adicionando...' : 'Adicionar Registro'}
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
              Nova Zona de Pesquisa{' '}
              {newZoneKind === 'reverse' ? 'Reversa' : 'Direta'}
            </DialogTitle>
            <DialogContent>
              {actionError && (
                <MessageBar intent="error" style={{ marginBottom: '10px' }}>
                  <MessageBarBody>{actionError}</MessageBarBody>
                </MessageBar>
              )}
              <div className={styles.dialogField}>
                <Label htmlFor="dns-zone-name">Nome da zona</Label>
                <Input
                  id="dns-zone-name"
                  placeholder={
                    newZoneKind === 'reverse'
                      ? 'Ex.: 1.168.192.in-addr.arpa'
                      : 'Ex.: empresa.local'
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
                Cancelar
              </Button>
              <Button
                appearance="primary"
                disabled={submitting}
                onClick={() => void handleSubmitZone()}
              >
                {submitting ? 'Criando...' : 'Criar Zona'}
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
            <DialogTitle>Excluir registro DNS</DialogTitle>
            <DialogContent>
              {actionError && (
                <MessageBar intent="error" style={{ marginBottom: '10px' }}>
                  <MessageBarBody>{actionError}</MessageBarBody>
                </MessageBar>
              )}
              <Text>
                Deseja remover o registro{' '}
                <strong>
                  {selectedRecord?.name} ({selectedRecord?.type})
                </strong>{' '}
                da zona <strong>{activeZone?.name}</strong>?
              </Text>
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setDeleteDialogOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                appearance="primary"
                disabled={submitting}
                onClick={() => void handleDeleteRecord()}
              >
                {submitting ? 'Excluindo...' : 'Excluir'}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
