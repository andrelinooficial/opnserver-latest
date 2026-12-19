import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Divider,
  Input,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  makeStyles,
} from '@fluentui/react-components';
import {
  Add20Regular,
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  Delete20Regular,
  Dismiss16Regular,
  PanelLeft20Regular,
} from '@fluentui/react-icons';
import { useI18n } from '../../i18n/I18nContext';
import { GpoPolicyEditorModal } from './GpoPolicyEditorModal';
import {
  createGpo,
  deleteGpo,
  deleteGpoLink,
  fetchGpoDetails,
  fetchGpoOverview,
  reorderGpoLinks,
  setGpoLink,
  setGpoSecurityFiltering,
  setGpoStatus,
  setOuBlockInheritance,
  type GpoContainer,
  type GpoContainerLink,
  type GpoDetailsResponse,
  type GpoOverviewResponse,
  type GpoStatusValue,
  type GpoSummary,
} from '../../services/gpoService';

type SelectedNode =
  | { kind: 'root' }
  | { kind: 'forest' }
  | { kind: 'domains' }
  | { kind: 'container'; dn: string }
  | { kind: 'gpos-folder' }
  | { kind: 'gpo'; guid: string };

type GpoTab = 'content' | 'linked' | 'inheritance' | 'scope' | 'details' | 'settings';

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
  contentPane: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    backgroundColor: '#F5F6F7',
    padding: '10px 12px 12px',
    overflow: 'hidden',
  },
  contentHeading: {
    fontSize: '15px',
    fontWeight: 700,
    color: '#111827',
    marginBottom: '8px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
  },
  banner: {
    padding: '6px 10px',
    marginBottom: '8px',
    fontSize: '12px',
    borderRadius: '2px',
    border: '1px solid #D1D5DB',
    backgroundColor: '#FFFFFF',
    color: '#1F2937',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
  },
  bannerError: {
    border: '1px solid #FCA5A5',
    backgroundColor: '#FEF2F2',
    color: '#991B1B',
  },
  bannerSuccess: {
    border: '1px solid #86EFAC',
    backgroundColor: '#F0FDF4',
    color: '#166534',
  },
  tabsRow: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '2px',
    paddingLeft: '2px',
  },
  tabBtn: {
    height: '24px',
    padding: '0 10px',
    fontSize: '12px',
    border: '1px solid #D1D5DB',
    borderBottom: 'none',
    backgroundColor: '#EAECEF',
    color: '#374151',
    cursor: 'pointer',
    borderTopLeftRadius: '2px',
    borderTopRightRadius: '2px',
  },
  tabBtnActive: {
    backgroundColor: '#FFFFFF',
    color: '#111827',
    position: 'relative',
    top: '1px',
    paddingBottom: '1px',
    borderBottom: '1px solid #FFFFFF',
  },
  tabSurface: {
    flex: 1,
    minHeight: 0,
    backgroundColor: '#FFFFFF',
    border: '1px solid #D1D5DB',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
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
    height: '24px',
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
  detailsBody: {
    padding: '12px 14px',
    fontSize: '12px',
    color: '#111827',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  propGrid: {
    display: 'grid',
    gridTemplateColumns: '185px 1fr',
    gap: '6px 12px',
    alignItems: 'center',
    maxWidth: '680px',
  },
  propLabel: {
    color: '#4B5563',
    fontWeight: 500,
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
  modalOverlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'transparent',
    pointerEvents: 'none',
    zIndex: 4200,
  },
  modalBox: {
    position: 'fixed',
    pointerEvents: 'auto',
    width: 'min(386px, calc(100vw - 24px))',
    backgroundColor: '#f0f0f0',
    border: '1px solid #8f8f8f',
    borderRadius: 0,
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.25)',
    display: 'flex',
    flexDirection: 'column',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    fontSize: '12px',
    color: '#111827',
  },
  modalTitle: {
    height: '30px',
    padding: '0 4px 0 10px',
    backgroundColor: '#f5f5f5',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    fontSize: '12px',
    fontWeight: 400,
    color: '#374151',
    cursor: 'move',
    userSelect: 'none',
  },
  modalContent: {
    margin: '0 10px',
    padding: '12px',
    backgroundColor: '#ffffff',
    border: '1px solid #d9d9d9',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    fontSize: '12px',
    color: '#111827',
  },
  modalFooter: {
    padding: '10px',
    backgroundColor: '#f0f0f0',
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
  },
  winBtn: {
    minWidth: '74px',
    height: '24px',
    padding: '0 12px',
    fontSize: '12px',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    border: '1px solid #adadad',
    borderRadius: '2px',
    backgroundColor: '#e1e1e1',
    color: '#111827',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    ':hover:not(:disabled)': {
      backgroundColor: '#e5f1fb',
      border: '1px solid #0078d7',
    },
    ':disabled': {
      color: '#6b7280',
      cursor: 'default',
    },
  },
  subInput: {
    width: '100%',
    height: '24px',
    padding: '2px 6px',
    fontSize: '12px',
    border: '1px solid #7a7a7a',
    borderRadius: 0,
    backgroundColor: '#ffffff',
    color: '#111827',
    boxSizing: 'border-box',
    ':disabled': {
      backgroundColor: '#e5e7eb',
      color: '#4b5563',
    },
  },
});

const winBtnStyle: React.CSSProperties = {
  minWidth: '80px',
  height: '24px',
  padding: '0 12px',
  fontSize: '12px',
  border: '1px solid #ADADAD',
  backgroundColor: '#E1E1E1',
  color: '#111827',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const winInputStyle: React.CSSProperties = {
  width: '100%',
  height: '26px',
  padding: '2px 8px',
  fontSize: '12px',
  border: '1px solid #8A8A8A',
  backgroundColor: '#FFFFFF',
  color: '#111827',
  boxSizing: 'border-box',
};

function GpmRootIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M2 2h8l3 3v9H2z" fill="#FFFFFF" stroke="#4B5563" strokeWidth="1" />
      <line x1="4" y1="6" x2="10" y2="6" stroke="#2563EB" strokeWidth="1.2" />
      <line x1="4" y1="8.5" x2="9" y2="8.5" stroke="#6B7280" strokeWidth="1" />
      <circle cx="11.5" cy="11.5" r="3" fill="#F8D787" stroke="#92400E" strokeWidth="0.9" />
    </svg>
  );
}

function GpmForestIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <polygon points="8,2 14,12.5 2,12.5" fill="#DBEAFE" stroke="#1E3A8A" strokeWidth="1" />
      <circle cx="8" cy="2.5" r="1.4" fill="#2563EB" />
      <circle cx="3" cy="12" r="1.4" fill="#16A34A" />
      <circle cx="13" cy="12" r="1.4" fill="#2563EB" />
    </svg>
  );
}

function GpmFolderIcon({ badge }: { badge?: 'ou' | 'blocked' }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h4.8l1.2 1.5H14.5v8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <path d="M1.5 5.2h13v7.8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      {badge === 'ou' && (
        <rect x="8.5" y="7.5" width="5.8" height="5.5" rx="0.5" fill="#FFFFFF" stroke="#1E40AF" strokeWidth="0.9" />
      )}
      {badge === 'blocked' && (
        <circle cx="11.5" cy="10.5" r="3.2" fill="#2563EB" stroke="#FFFFFF" strokeWidth="0.8" />
      )}
    </svg>
  );
}

function GpmPolicyIcon({ disabled }: { disabled?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0, opacity: disabled ? 0.5 : 1 }}>
      <path d="M3 2h7l3 3v9H3z" fill="#FFFFFF" stroke="#4B5563" strokeWidth="1" />
      <line x1="5" y1="6.5" x2="11" y2="6.5" stroke="#2563EB" strokeWidth="1.2" />
      <line x1="5" y1="9" x2="10" y2="9" stroke="#6B7280" strokeWidth="1" />
      <circle cx="11.5" cy="11.5" r="2.6" fill="#FACC15" stroke="#854D0E" strokeWidth="0.9" />
    </svg>
  );
}

function getParentDn(dn: string): string {
  // Divide no primeiro vírgula não-escapada para obter o DN pai no Active Directory
  for (let i = 0; i < dn.length; i += 1) {
    if (dn[i] === '\\') {
      i += 1;
      continue;
    }
    if (dn[i] === ',') {
      return dn.slice(i + 1).trim();
    }
  }
  return '';
}

function formatAdTimestamp(raw: string): string {
  if (!raw || raw.length < 14) return raw || '—';
  // Formato GeneralizedTime LDAP: 20261217150000.0Z
  const y = raw.slice(0, 4);
  const m = raw.slice(4, 6);
  const d = raw.slice(6, 8);
  const hh = raw.slice(8, 10);
  const mm = raw.slice(10, 12);
  return `${d}/${m}/${y} ${hh}:${mm} UTC`;
}

export function GroupPolicyView() {
  const styles = useStyles();
  const { t } = useI18n();

  const [overview, setOverview] = useState<GpoOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [selectedNode, setSelectedNode] = useState<SelectedNode>({ kind: 'gpos-folder' });
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<GpoTab>('content');
  const [treeVisible, setTreeVisible] = useState(true);
  const [treeWidth, setTreeWidth] = useState(275);
  const [resizing, setResizing] = useState<{ startX: number; startWidth: number } | null>(null);

  const [forestExpanded, setForestExpanded] = useState(true);
  const [domainsExpanded, setDomainsExpanded] = useState(true);
  const [domainExpanded, setDomainExpanded] = useState(true);
  const [gposExpanded, setGposExpanded] = useState(true);
  const [expandedOus, setExpandedOus] = useState<Record<string, boolean>>({});

  const [gpoDetails, setGpoDetails] = useState<GpoDetailsResponse | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  // Modais CRUD (Fase 2) — janelas flutuantes arrastáveis sem escurecimento de fundo
  const [createOpen, setCreateOpen] = useState(false);
  const [createLinkTarget, setCreateLinkTarget] = useState<GpoContainer | null>(null);
  const [newGpoName, setNewGpoName] = useState('');
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [dialogPos, setDialogPos] = useState({ x: 260, y: 180 });
  const [dialogDrag, setDialogDrag] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Menu de contexto estilo Windows Server GPMC
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    target:
    | { type: 'container'; container: GpoContainer }
    | { type: 'gpos-folder' }
    | { type: 'gpo'; guid: string; linkedContainer?: GpoContainer; link?: GpoContainerLink };
  } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<GpoSummary | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState(false);

  // Fase 3: Vínculos, Precedência e Herança
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkSelectedGuid, setLinkSelectedGuid] = useState('');
  const [linkEnforced, setLinkEnforced] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);

  // Fase 4: Editor Simplificado de Políticas PME
  const [editorOpen, setEditorOpen] = useState(false);

  // Fase 5: Filtragem de Segurança
  const [newTrusteeInput, setNewTrusteeInput] = useState('');
  const [filteringBusy, setFilteringBusy] = useState(false);

  const domainName = overview?.domain || '—';

  const statusLabel = useCallback(
    (status: string) => {
      switch (status) {
        case 'enabled':
          return t('Enabled', 'Habilitada');
        case 'user_disabled':
          return t('User configuration settings disabled', 'Configurações de Usuário Desabilitadas');
        case 'computer_disabled':
          return t('Computer configuration settings disabled', 'Configurações de Computador Desabilitadas');
        case 'disabled':
          return t('All settings disabled', 'Desabilitada');
        default:
          return status;
      }
    },
    [t]
  );

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchGpoOverview();
      setOverview(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t('Could not load Group Policy data from Samba AD DC.', 'Não foi possível carregar as GPOs do Samba AD DC.')
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const selectedGpoGuid = selectedNode.kind === 'gpo' ? selectedNode.guid : null;

  const loadSelectedGpoDetails = useCallback(async (guid: string) => {
    setDetailsLoading(true);
    try {
      const res = await fetchGpoDetails(guid);
      setGpoDetails(res);
    } catch (err) {
      setGpoDetails(null);
      setErrorMsg(err instanceof Error ? err.message : t('Failed to load GPO details.', 'Falha ao carregar detalhes da GPO.'));
    } finally {
      setDetailsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!selectedGpoGuid) {
      setGpoDetails(null);
      return;
    }
    void loadSelectedGpoDetails(selectedGpoGuid);
  }, [selectedGpoGuid, loadSelectedGpoDetails]);

  useEffect(() => {
    if (createOpen || linkModalOpen || deleteTarget) {
      setDialogPos({
        x: Math.max(12, Math.round((window.innerWidth - 386) / 2)),
        y: Math.max(36, Math.round((window.innerHeight - 210) / 2)),
      });
    }
  }, [createOpen, linkModalOpen, deleteTarget]);

  useEffect(() => {
    if (!dialogDrag) return;
    const onMove = (e: PointerEvent) => {
      const nx = Math.max(8, Math.min(window.innerWidth - 200, dialogDrag.origX + (e.clientX - dialogDrag.startX)));
      const ny = Math.max(8, Math.min(window.innerHeight - 80, dialogDrag.origY + (e.clientY - dialogDrag.startY)));
      setDialogPos({ x: nx, y: ny });
    };
    const onUp = () => setDialogDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dialogDrag]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      const next = Math.min(440, Math.max(190, resizing.startWidth + (event.clientX - resizing.startX)));
      setTreeWidth(next);
    };
    const onUp = () => setResizing(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizing]);

  const domainContainer = useMemo<GpoContainer | null>(
    () => overview?.containers.find((c) => c.kind === 'domain') ?? null,
    [overview]
  );

  const ouContainers = useMemo<GpoContainer[]>(
    () => (overview?.containers.filter((c) => c.kind === 'ou') ?? []),
    [overview]
  );

  // Mapa de filhos por parentDn (em minúsculo) para renderizar a árvore hierárquica idêntica ao ADUC
  const childOusByParentDn = useMemo(() => {
    const map = new Map<string, GpoContainer[]>();
    const sortOus = (list: GpoContainer[]) =>
      list.sort((a, b) => {
        const aDc = a.name.toLowerCase() === 'domain controllers';
        const bDc = b.name.toLowerCase() === 'domain controllers';
        if (aDc !== bDc) return aDc ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

    for (const ou of ouContainers) {
      const parentKey = getParentDn(ou.dn).toLowerCase();
      const bucket = map.get(parentKey) ?? [];
      bucket.push(ou);
      map.set(parentKey, bucket);
    }
    for (const bucket of map.values()) {
      sortOus(bucket);
    }
    return map;
  }, [ouContainers]);

  const containerByDnLower = useMemo(() => {
    const map = new Map<string, GpoContainer>();
    for (const c of overview?.containers ?? []) {
      map.set(c.dn.toLowerCase(), c);
    }
    return map;
  }, [overview]);

  const selectedContainer = useMemo<GpoContainer | null>(() => {
    if (selectedNode.kind !== 'container' || !overview) return null;
    return overview.containers.find((c) => c.dn.toLowerCase() === selectedNode.dn.toLowerCase()) ?? null;
  }, [selectedNode, overview]);

  const selectedGpo = useMemo<GpoSummary | null>(() => {
    if (!overview) return null;
    if (selectedNode.kind === 'gpo') {
      return overview.gpos.find((g) => g.guid === selectedNode.guid) ?? null;
    }
    if (selectedNode.kind === 'gpos-folder' && selectedRowKey) {
      return overview.gpos.find((g) => g.guid === selectedRowKey) ?? null;
    }
    return null;
  }, [selectedNode, selectedRowKey, overview]);

  const selectNode = (node: SelectedNode) => {
    setSelectedNode(node);
    setSelectedRowKey(null);
    setSuccessMsg(null);
    if (node.kind === 'gpo') {
      setActiveTab('scope');
    } else if (node.kind === 'container') {
      setActiveTab('linked');
    } else {
      setActiveTab('content');
    }
  };

  async function handleCreateGpo() {
    const trimmed = newGpoName.trim();
    if (!trimmed || createSubmitting) return;
    setCreateSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await createGpo(trimmed);
      const createdGuid = res.gpo?.guid;
      const targetCont = createLinkTarget;
      if (createdGuid && targetCont) {
        await setGpoLink({
          guid: createdGuid,
          containerDn: targetCont.dn,
          enabled: true,
          enforced: false,
        });
      }
      setCreateOpen(false);
      setCreateLinkTarget(null);
      setNewGpoName('');
      await loadOverview();
      if (targetCont) {
        if (targetCont.kind === 'ou') {
          setExpandedOus((prev) => ({ ...prev, [targetCont.dn]: true }));
        }
        setSuccessMsg(
          t(
            `GPO "${trimmed}" created and linked to "${targetCont.kind === 'domain' ? domainName : targetCont.name}".`,
            `GPO "${trimmed}" criada e vinculada em "${targetCont.kind === 'domain' ? domainName : targetCont.name}".`
          )
        );
      } else {
        setSuccessMsg(t(`GPO "${trimmed}" created successfully.`, `GPO "${trimmed}" criada com sucesso.`));
      }
      if (createdGuid) {
        selectNode({ kind: 'gpo', guid: createdGuid });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to create GPO.', 'Falha ao criar GPO.'));
    } finally {
      setCreateSubmitting(false);
    }
  }

  async function handleConfirmDeleteGpo() {
    if (!deleteTarget || deleteSubmitting) return;
    setDeleteSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteGpo(deleteTarget.guid);
      const deletedName = deleteTarget.displayName;
      setDeleteTarget(null);
      selectNode({ kind: 'gpos-folder' });
      await loadOverview();
      setSuccessMsg(t(`GPO "${deletedName}" deleted.`, `GPO "${deletedName}" excluída.`));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to delete GPO.', 'Falha ao excluir GPO.'));
    } finally {
      setDeleteSubmitting(false);
    }
  }

  async function handleChangeGpoStatus(guid: string, nextStatus: GpoStatusValue) {
    if (statusUpdating) return;
    setStatusUpdating(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await setGpoStatus(guid, nextStatus);
      await loadOverview();
      await loadSelectedGpoDetails(guid);
      setSuccessMsg(t('GPO status updated.', 'Status da GPO atualizado com sucesso.'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to update GPO status.', 'Falha ao alterar status da GPO.'));
    } finally {
      setStatusUpdating(false);
    }
  }

  // Fase 3: handlers de vínculos, precedência e herança
  const availableGposToLink = useMemo(() => {
    if (!overview || !selectedContainer) return [];
    const alreadyLinked = new Set(selectedContainer.links.map((lk) => lk.guid));
    return overview.gpos.filter((g) => !alreadyLinked.has(g.guid));
  }, [overview, selectedContainer]);

  async function handleLinkGpoToSelectedContainer() {
    if (!selectedContainer || !linkSelectedGuid || linkBusy) return;
    setLinkBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await setGpoLink({
        guid: linkSelectedGuid,
        containerDn: selectedContainer.dn,
        enabled: true,
        enforced: linkEnforced,
      });
      setLinkModalOpen(false);
      setLinkSelectedGuid('');
      setLinkEnforced(false);
      await loadOverview();
      setSuccessMsg(t('GPO linked successfully.', 'GPO vinculada com sucesso.'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to link GPO.', 'Falha ao vincular GPO.'));
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleToggleLinkFlag(
    lk: GpoContainerLink,
    field: 'enabled' | 'enforced',
    overrideContainer?: GpoContainer
  ) {
    const cont = overrideContainer ?? selectedContainer;
    if (!cont || linkBusy) return;
    setLinkBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await setGpoLink({
        guid: lk.guid,
        containerDn: cont.dn,
        enabled: field === 'enabled' ? !lk.enabled : lk.enabled,
        enforced: field === 'enforced' ? !lk.enforced : lk.enforced,
      });
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to update GPO link.', 'Falha ao atualizar vínculo da GPO.'));
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleUnlinkGpo(lk: GpoContainerLink, overrideContainer?: GpoContainer) {
    const cont = overrideContainer ?? selectedContainer;
    if (!cont || linkBusy) return;
    setLinkBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteGpoLink({ guid: lk.guid, containerDn: cont.dn });
      await loadOverview();
      setSuccessMsg(t(`Unlinked "${lk.displayName}".`, `Vínculo de "${lk.displayName}" removido.`));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to unlink GPO.', 'Falha ao desvincular GPO.'));
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleMoveLink(index: number, direction: -1 | 1) {
    if (!selectedContainer || linkBusy) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= selectedContainer.links.length) return;
    const nextOrder = selectedContainer.links.map((lk) => lk.guid);
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIdx, 0, moved);
    setLinkBusy(true);
    setErrorMsg(null);
    try {
      await reorderGpoLinks(selectedContainer.dn, nextOrder);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to reorder GPO links.', 'Falha ao alterar precedência dos vínculos.'));
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleToggleBlockInheritance(overrideContainer?: GpoContainer) {
    const cont = overrideContainer ?? selectedContainer;
    if (!cont || cont.kind !== 'ou' || linkBusy) return;
    setLinkBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const next = !cont.blockInheritance;
      await setOuBlockInheritance(cont.dn, next);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to update Block Inheritance.', 'Falha ao alterar bloqueio de herança.'));
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleAddSecurityTrustee() {
    const val = newTrusteeInput.trim();
    if (!selectedGpo || !val || filteringBusy) return;
    const current = (gpoDetails?.securityFiltering ?? [{ sid: 'AU', name: 'Authenticated Users' }]).map((x) => x.sid);
    setFilteringBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await setGpoSecurityFiltering(selectedGpo.guid, [...current, val]);
      setNewTrusteeInput('');
      await loadSelectedGpoDetails(selectedGpo.guid);
      setSuccessMsg(t(`Added "${val}" to Security Filtering.`, `"${val}" adicionado à Filtragem de Segurança.`));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to update Security Filtering.', 'Falha ao atualizar Filtragem de Segurança.'));
    } finally {
      setFilteringBusy(false);
    }
  }

  async function handleRemoveSecurityTrustee(sidToRemove: string) {
    if (!selectedGpo || filteringBusy) return;
    const current = (gpoDetails?.securityFiltering ?? []).map((x) => x.sid).filter((s) => s !== sidToRemove);
    if (current.length === 0) return;
    setFilteringBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await setGpoSecurityFiltering(selectedGpo.guid, current);
      await loadSelectedGpoDetails(selectedGpo.guid);
      setSuccessMsg(t('Security Filtering updated.', 'Filtragem de Segurança atualizada.'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to update Security Filtering.', 'Falha ao atualizar Filtragem de Segurança.'));
    } finally {
      setFilteringBusy(false);
    }
  }

  const getHeadingTitle = () => {
    switch (selectedNode.kind) {
      case 'root':
        return t('Group Policy Management', 'Gerenciamento de Política de Grupo');
      case 'forest':
        return `${t('Forest', 'Floresta')}: ${domainName}`;
      case 'domains':
        return t('Domains', 'Domínios');
      case 'container':
        return selectedContainer?.kind === 'domain' ? domainName : (selectedContainer?.name ?? selectedNode.dn);
      case 'gpos-folder':
        return t('Group Policy Objects', 'Objetos de Política de Grupo');
      case 'gpo':
        return selectedGpo?.displayName ?? selectedNode.guid;
    }
  };

  // Lista efetiva de herança caminhando toda a cadeia de ancestrais (OU -> OU Pai -> ... -> Domínio)
  const effectiveInheritance = useMemo(() => {
    if (!selectedContainer) return [];
    const list: Array<{ order: number; name: string; location: string; enforced: boolean; enabled: boolean; guid: string }> = [];
    let ord = 1;
    let blockedAbove = false;
    let current: GpoContainer | undefined = selectedContainer;
    const visited = new Set<string>();

    while (current) {
      const key = current.dn.toLowerCase();
      if (visited.has(key)) break;
      visited.add(key);

      const locLabel = current.kind === 'domain' ? domainName : current.name;
      for (const lk of current.links) {
        if (!lk.enabled) continue;
        if (blockedAbove && !lk.enforced) continue;
        list.push({
          order: ord++,
          name: lk.displayName,
          location: locLabel,
          enforced: lk.enforced,
          enabled: lk.enabled,
          guid: lk.guid,
        });
      }

      if (current.blockInheritance) {
        blockedAbove = true;
      }
      if (current.kind === 'domain') break;
      const parentDn = getParentDn(current.dn).toLowerCase();
      current = containerByDnLower.get(parentDn);
    }
    return list;
  }, [selectedContainer, containerByDnLower, domainName]);

  const gpoActiveSummary = useMemo(() => {
    if (!gpoDetails) return [];
    const items: Array<{ category: string; setting: string; value: string }> = [];
    const p = gpoDetails.policies;
    if (p.restrictions.disableCmd) items.push({ category: t('Restrictions', 'Restrições'), setting: 'Prompt de Comando (CMD)', value: t('Blocked', 'Bloqueado') });
    if (p.restrictions.disableRegedit) items.push({ category: t('Restrictions', 'Restrições'), setting: 'Editor de Registro (regedit)', value: t('Blocked', 'Bloqueado') });
    if (p.restrictions.disableControlPanel) items.push({ category: t('Restrictions', 'Restrições'), setting: 'Painel de Controle / Configurações', value: t('Blocked', 'Bloqueado') });
    if (p.restrictions.disableTaskManager) items.push({ category: t('Restrictions', 'Restrições'), setting: 'Gerenciador de Tarefas', value: t('Blocked', 'Bloqueado') });
    if (p.restrictions.blockRemovableStorage) items.push({ category: t('Restrictions', 'Restrições'), setting: 'Armazenamento Removível (USB)', value: t('Blocked', 'Bloqueado') });
    if (p.appControl?.restrictRunEnabled) {
      const apps = p.appControl.restrictRunAllowedApps ?? [];
      items.push({
        category: t('Application Control', 'Controle de Aplicativos'),
        setting: t('Run only specified applications (RestrictRun)', 'Executar apenas aplicativos especificados (RestrictRun)'),
        value: apps.length > 0 ? apps.join(', ') : t('Enabled', 'Habilitado'),
      });
    }
    if (p.appControl?.srpEnabled) {
      const paths = p.appControl.srpAllowedPaths ?? [];
      const flags = [
        p.appControl.srpAllowWindowsSystemRoot ? '%SystemRoot%' : null,
        p.appControl.srpExcludeLocalAdmins ? t('Exclude local admins', 'Exceto admins locais') : null,
      ].filter(Boolean);
      items.push({
        category: t('Application Control', 'Controle de Aplicativos'),
        setting: t('Software Restriction Policies (SRP — Disallowed by default)', 'Políticas de Restrição de Software (SRP — Bloqueio padrão)'),
        value: `${paths.length} ${t('allowed path(s)', 'caminho(s) liberado(s)')}${flags.length ? ` • ${flags.join(', ')}` : ''}`,
      });
    }
    if (p.logonSecurity.legalNoticeCaption || p.logonSecurity.legalNoticeText) {
      items.push({ category: t('Logon Security', 'Segurança de Logon'), setting: 'Aviso legal pré-logon', value: p.logonSecurity.legalNoticeCaption || t('Configured', 'Configurado') });
    }
    if (p.logonSecurity.cachedLogonsCount !== null) {
      items.push({ category: t('Logon Security', 'Segurança de Logon'), setting: 'Logons offline em cache', value: String(p.logonSecurity.cachedLogonsCount) });
    }
    if (p.logonSecurity.screenLockTimeoutSec !== null) {
      items.push({ category: t('Logon Security', 'Segurança de Logon'), setting: 'Bloqueio automático de tela', value: `${p.logonSecurity.screenLockTimeoutSec}s` });
    }
    if (p.logonSecurity.wallpaperPath) {
      items.push({ category: t('Logon Security', 'Segurança de Logon'), setting: 'Papel de parede corporativo', value: p.logonSecurity.wallpaperPath });
    }
    if (p.networkAndUpdates.noAutoRebootWithLoggedOnUsers) {
      items.push({ category: t('Windows Update', 'Windows Update'), setting: 'Sem reinício automático com usuário logado', value: t('Enabled', 'Habilitado') });
    }
    if (p.networkAndUpdates.proxyEnabled && p.networkAndUpdates.proxyServer) {
      items.push({ category: t('Proxy', 'Proxy'), setting: 'Proxy corporativo', value: p.networkAndUpdates.proxyServer });
    }
    for (const dm of p.driveMaps) {
      items.push({ category: t('Drive Maps', 'Unidades de Rede'), setting: `${dm.letter}: (${dm.label || 'SMB'})`, value: dm.path });
    }
    if (gpoDetails.domainPasswordPolicy) {
      const pw = gpoDetails.domainPasswordPolicy;
      items.push({
        category: t('Password Policy', 'Política de Senha'),
        setting: t('Complexity / Min length / History', 'Complexidade / Tamanho mín. / Histórico'),
        value: `${pw.complexity === 'on' ? t('On', 'Ativa') : t('Off', 'Inativa')} • ${pw.minPwdLength} chars • hist ${pw.historyLength}`,
      });
      items.push({
        category: t('Account Lockout', 'Bloqueio de Conta'),
        setting: t('Threshold / Duration / Reset', 'Tentativas / Duração / Reset'),
        value:
          pw.accountLockoutThreshold > 0
            ? `${pw.accountLockoutThreshold}x • ${pw.accountLockoutDuration} min • reset ${pw.resetAccountLockoutAfter} min`
            : t('Disabled (0)', 'Desativado (0)'),
      });
    }
    return items;
  }, [gpoDetails, t]);

  const canDeleteSelectedGpo = Boolean(selectedGpo && !selectedGpo.isProtected);

  return (
    <div className={styles.root}>
      {/* Barra de Menus MMC */}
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
                onClick={() => {
                  setNewGpoName('');
                  setCreateOpen(true);
                }}
              >
                {t('New Group Policy Object...', 'Novo Objeto de Política de Grupo...')}
              </MenuItem>
              <MenuItem
                disabled={!selectedContainer || availableGposToLink.length === 0}
                onClick={() => {
                  if (availableGposToLink.length > 0) {
                    setLinkSelectedGuid(availableGposToLink[0].guid);
                    setLinkEnforced(false);
                    setLinkModalOpen(true);
                  }
                }}
              >
                {t('Link an Existing GPO...', 'Vincular uma GPO Existente...')}
              </MenuItem>
              <MenuItem
                disabled={!selectedGpo || !gpoDetails || selectedNode.kind !== 'gpo'}
                onClick={() => setEditorOpen(true)}
              >
                {t('Edit Policies...', 'Editar Políticas...')}
              </MenuItem>
              <MenuItem
                disabled={!canDeleteSelectedGpo}
                onClick={() => {
                  if (selectedGpo && !selectedGpo.isProtected) {
                    setDeleteTarget(selectedGpo);
                  }
                }}
              >
                {t('Delete GPO...', 'Excluir GPO...')}
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
        <Button
          appearance="subtle"
          className={styles.menuBarBtn}
          onClick={() => setTreeVisible((prev) => !prev)}
        >
          {t('View', 'Exibir')}
        </Button>
      </div>

      {/* Barra de Ferramentas MMC */}
      <div className={styles.toolbar}>
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowLeft20Regular style={{ color: '#2563EB' }} />}
          title={t('Back to GPOs', 'Voltar para Objetos de Política de Grupo')}
          aria-label={t('Back', 'Voltar')}
          onClick={() => selectNode({ kind: 'gpos-folder' })}
        />
        <Divider vertical style={{ flexGrow: 0, height: '18px', margin: '0 3px' }} />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<PanelLeft20Regular style={{ color: '#2563EB' }} />}
          title={t('Show/Hide console tree', 'Mostrar/Ocultar árvore do console')}
          aria-label={t('Show/Hide tree', 'Mostrar/Ocultar árvore')}
          onClick={() => setTreeVisible((prev) => !prev)}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowClockwise20Regular style={{ color: '#16A34A' }} />}
          title={t('Refresh', 'Atualizar')}
          aria-label={t('Refresh', 'Atualizar')}
          onClick={() => {
            void loadOverview();
            if (selectedGpoGuid) void loadSelectedGpoDetails(selectedGpoGuid);
          }}
        />
        <Divider vertical style={{ flexGrow: 0, height: '18px', margin: '0 3px' }} />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Add20Regular style={{ color: '#2563EB' }} />}
          title={t('New Group Policy Object', 'Novo Objeto de Política de Grupo')}
          aria-label={t('New GPO', 'Nova GPO')}
          onClick={() => {
            setNewGpoName('');
            setCreateOpen(true);
          }}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Delete20Regular style={{ color: canDeleteSelectedGpo ? '#DC2626' : '#9CA3AF' }} />}
          title={t('Delete selected GPO', 'Excluir GPO selecionada')}
          aria-label={t('Delete GPO', 'Excluir GPO')}
          disabled={!canDeleteSelectedGpo}
          onClick={() => {
            if (selectedGpo && !selectedGpo.isProtected) {
              setDeleteTarget(selectedGpo);
            }
          }}
        />
      </div>

      {/* Corpo dividido */}
      <div className={styles.body}>
        {treeVisible && (
          <>
            <aside className={styles.treePane} style={{ width: `${treeWidth}px` }}>
              <button
                type="button"
                className={`${styles.treeRow} ${selectedNode.kind === 'root' ? styles.treeRowActive : ''}`}
                onClick={() => selectNode({ kind: 'root' })}
              >
                <GpmRootIcon />
                <span>{t('Group Policy Management', 'Gerenciamento de Política de Grupo')}</span>
              </button>

              {/* Floresta */}
              <button
                type="button"
                className={`${styles.treeRow} ${selectedNode.kind === 'forest' ? styles.treeRowActive : ''}`}
                style={{ paddingLeft: '14px' }}
                onClick={() => {
                  setForestExpanded((prev) => !prev);
                  selectNode({ kind: 'forest' });
                }}
              >
                <span className={styles.treeChevron}>
                  {forestExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                </span>
                <GpmForestIcon />
                <span>{t('Forest', 'Floresta')}: {domainName}</span>
              </button>

              {forestExpanded && (
                <>
                  {/* Domínios */}
                  <button
                    type="button"
                    className={`${styles.treeRow} ${selectedNode.kind === 'domains' ? styles.treeRowActive : ''}`}
                    style={{ paddingLeft: '28px' }}
                    onClick={() => {
                      setDomainsExpanded((prev) => !prev);
                      selectNode({ kind: 'domains' });
                    }}
                  >
                    <span className={styles.treeChevron}>
                      {domainsExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                    </span>
                    <GpmFolderIcon />
                    <span>{t('Domains', 'Domínios')}</span>
                  </button>

                  {domainsExpanded && domainContainer && (
                    <>
                      {/* Domínio Raiz */}
                      <button
                        type="button"
                        className={`${styles.treeRow} ${selectedNode.kind === 'container' && selectedNode.dn === domainContainer.dn
                          ? styles.treeRowActive
                          : ''
                          }`}
                        style={{ paddingLeft: '42px' }}
                        onClick={() => {
                          setDomainExpanded((prev) => !prev);
                          selectNode({ kind: 'container', dn: domainContainer.dn });
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          selectNode({ kind: 'container', dn: domainContainer.dn });
                          setContextMenu({
                            x: Math.min(e.clientX, window.innerWidth - 290),
                            y: Math.min(e.clientY, window.innerHeight - 210),
                            target: { type: 'container', container: domainContainer },
                          });
                        }}
                      >
                        <span className={styles.treeChevron}>
                          {domainExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                        </span>
                        <GpmForestIcon />
                        <span>{domainName}</span>
                      </button>

                      {domainExpanded && (
                        <>
                          {/* GPOs vinculadas diretamente à raiz do domínio */}
                          {domainContainer.links.map((lk) => (
                            <button
                              key={`dom-link-${lk.guid}`}
                              type="button"
                              className={`${styles.treeRow} ${selectedNode.kind === 'gpo' && selectedNode.guid === lk.guid ? styles.treeRowActive : ''
                                }`}
                              style={{ paddingLeft: '62px' }}
                              onClick={() => selectNode({ kind: 'gpo', guid: lk.guid })}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                selectNode({ kind: 'gpo', guid: lk.guid });
                                setContextMenu({
                                  x: Math.min(e.clientX, window.innerWidth - 270),
                                  y: Math.min(e.clientY, window.innerHeight - 220),
                                  target: { type: 'gpo', guid: lk.guid, linkedContainer: domainContainer, link: lk },
                                });
                              }}
                            >
                              <span className={styles.treeChevron} />
                              <GpmPolicyIcon disabled={!lk.enabled || lk.gpoStatus === 'disabled'} />
                              <span>{lk.displayName}</span>
                            </button>
                          ))}

                          {/* OUs reais do Active Directory em hierarquia recursiva (idêntica ao ADUC) */}
                          {(() => {
                            const renderOuBranch = (ou: GpoContainer, depth: number) => {
                              const childOus = childOusByParentDn.get(ou.dn.toLowerCase()) ?? [];
                              const hasChildren = ou.links.length > 0 || childOus.length > 0;
                              const isExp = Boolean(expandedOus[ou.dn]);
                              const padLeft = 58 + depth * 16;
                              return (
                                <div key={ou.dn}>
                                  <button
                                    type="button"
                                    className={`${styles.treeRow} ${selectedNode.kind === 'container' && selectedNode.dn === ou.dn
                                      ? styles.treeRowActive
                                      : ''
                                      }`}
                                    style={{ paddingLeft: `${padLeft}px` }}
                                    onClick={() => {
                                      if (hasChildren) {
                                        setExpandedOus((prev) => ({ ...prev, [ou.dn]: !prev[ou.dn] }));
                                      }
                                      selectNode({ kind: 'container', dn: ou.dn });
                                    }}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      selectNode({ kind: 'container', dn: ou.dn });
                                      setContextMenu({
                                        x: Math.min(e.clientX, window.innerWidth - 290),
                                        y: Math.min(e.clientY, window.innerHeight - 210),
                                        target: { type: 'container', container: ou },
                                      });
                                    }}
                                  >
                                    <span className={styles.treeChevron}>
                                      {hasChildren ? (
                                        isExp ? <ChevronDown16Regular /> : <ChevronRight16Regular />
                                      ) : null}
                                    </span>
                                    <GpmFolderIcon badge={ou.blockInheritance ? 'blocked' : 'ou'} />
                                    <span>{ou.name}</span>
                                  </button>
                                  {isExp && (
                                    <>
                                      {ou.links.map((lk) => (
                                        <button
                                          key={`ou-link-${ou.dn}-${lk.guid}`}
                                          type="button"
                                          className={`${styles.treeRow} ${selectedNode.kind === 'gpo' && selectedNode.guid === lk.guid
                                            ? styles.treeRowActive
                                            : ''
                                            }`}
                                          style={{ paddingLeft: `${padLeft + 20}px` }}
                                          onClick={() => selectNode({ kind: 'gpo', guid: lk.guid })}
                                          onContextMenu={(e) => {
                                            e.preventDefault();
                                            selectNode({ kind: 'gpo', guid: lk.guid });
                                            setContextMenu({
                                              x: Math.min(e.clientX, window.innerWidth - 270),
                                              y: Math.min(e.clientY, window.innerHeight - 220),
                                              target: { type: 'gpo', guid: lk.guid, linkedContainer: ou, link: lk },
                                            });
                                          }}
                                        >
                                          <span className={styles.treeChevron} />
                                          <GpmPolicyIcon disabled={!lk.enabled || lk.gpoStatus === 'disabled'} />
                                          <span>{lk.displayName}</span>
                                        </button>
                                      ))}
                                      {childOus.map((child) => renderOuBranch(child, depth + 1))}
                                    </>
                                  )}
                                </div>
                              );
                            };
                            const topLevelOus = childOusByParentDn.get(domainContainer.dn.toLowerCase()) ?? [];
                            return topLevelOus.map((ou) => renderOuBranch(ou, 0));
                          })()}

                          {/* Pasta Objetos de Política de Grupo */}
                          <button
                            type="button"
                            className={`${styles.treeRow} ${selectedNode.kind === 'gpos-folder' ? styles.treeRowActive : ''
                              }`}
                            style={{ paddingLeft: '58px' }}
                            onClick={() => {
                              setGposExpanded((prev) => !prev);
                              selectNode({ kind: 'gpos-folder' });
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              selectNode({ kind: 'gpos-folder' });
                              setContextMenu({
                                x: Math.min(e.clientX, window.innerWidth - 270),
                                y: Math.min(e.clientY, window.innerHeight - 140),
                                target: { type: 'gpos-folder' },
                              });
                            }}
                          >
                            <span className={styles.treeChevron}>
                              {gposExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                            </span>
                            <GpmFolderIcon />
                            <span>{t('Group Policy Objects', 'Objetos de Política de Grupo')}</span>
                          </button>

                          {gposExpanded &&
                            (overview?.gpos ?? []).map((gpo) => (
                              <button
                                key={`gpo-item-${gpo.guid}`}
                                type="button"
                                className={`${styles.treeRow} ${selectedNode.kind === 'gpo' && selectedNode.guid === gpo.guid
                                  ? styles.treeRowActive
                                  : ''
                                  }`}
                                style={{ paddingLeft: '78px' }}
                                onClick={() => selectNode({ kind: 'gpo', guid: gpo.guid })}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  selectNode({ kind: 'gpo', guid: gpo.guid });
                                  setContextMenu({
                                    x: Math.min(e.clientX, window.innerWidth - 270),
                                    y: Math.min(e.clientY, window.innerHeight - 180),
                                    target: { type: 'gpo', guid: gpo.guid },
                                  });
                                }}
                              >
                                <span className={styles.treeChevron} />
                                <GpmPolicyIcon disabled={gpo.status === 'disabled'} />
                                <span>{gpo.displayName}</span>
                              </button>
                            ))}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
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

        {/* Painel direito estilo Windows Server GPMC */}
        <main className={styles.contentPane}>
          <div className={styles.contentHeading}>
            <span>{getHeadingTitle()}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {selectedNode.kind === 'gpo' && selectedGpo && (
                <button
                  type="button"
                  className={styles.winBtn}
                  disabled={!gpoDetails || detailsLoading}
                  onClick={() => setEditorOpen(true)}
                >
                  {t('Edit Policies...', 'Editar Políticas...')}
                </button>
              )}
              {selectedNode.kind === 'gpos-folder' && (
                <button
                  type="button"
                  className={styles.winBtn}
                  onClick={() => {
                    setCreateLinkTarget(null);
                    setNewGpoName('');
                    setCreateOpen(true);
                  }}
                >
                  {t('New GPO...', 'Nova GPO...')}
                </button>
              )}
            </div>
          </div>

          {errorMsg && (
            <div className={`${styles.banner} ${styles.bannerError}`}>
              <span>{errorMsg}</span>
              <button type="button" style={{ ...winBtnStyle, minWidth: 'auto', height: '20px' }} onClick={() => setErrorMsg(null)}>
                ×
              </button>
            </div>
          )}

          {successMsg && (
            <div className={`${styles.banner} ${styles.bannerSuccess}`}>
              <span>{successMsg}</span>
              <button type="button" style={{ ...winBtnStyle, minWidth: 'auto', height: '20px' }} onClick={() => setSuccessMsg(null)}>
                ×
              </button>
            </div>
          )}

          {/* Abas conforme tipo de nó selecionado */}
          <div className={styles.tabsRow}>
            {selectedNode.kind === 'gpo' ? (
              <>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${activeTab === 'scope' ? styles.tabBtnActive : ''}`}
                  onClick={() => setActiveTab('scope')}
                >
                  {t('Scope', 'Escopo')}
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${activeTab === 'details' ? styles.tabBtnActive : ''}`}
                  onClick={() => setActiveTab('details')}
                >
                  {t('Details', 'Detalhes')}
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${activeTab === 'settings' ? styles.tabBtnActive : ''}`}
                  onClick={() => setActiveTab('settings')}
                >
                  {t('Settings', 'Configurações')}
                </button>
              </>
            ) : selectedNode.kind === 'container' ? (
              <>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${activeTab === 'linked' ? styles.tabBtnActive : ''}`}
                  onClick={() => setActiveTab('linked')}
                >
                  {t('Linked Group Policy Objects', 'Objetos Vinculados')}
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${activeTab === 'inheritance' ? styles.tabBtnActive : ''}`}
                  onClick={() => setActiveTab('inheritance')}
                >
                  {t('Group Policy Inheritance', 'Herança de Política de Grupo')}
                </button>
              </>
            ) : (
              <button type="button" className={`${styles.tabBtn} ${styles.tabBtnActive}`}>
                {t('Contents', 'Conteúdo')}
              </button>
            )}
          </div>

          <div className={styles.tabSurface}>
            {loading && !overview ? (
              <div className={styles.detailsBody}>
                <span>{t('Loading Group Policy Objects from Samba 4 AD DC...', 'Carregando Objetos de Política de Grupo do Samba 4 AD DC...')}</span>
              </div>
            ) : selectedNode.kind === 'gpos-folder' ? (
              <table className={styles.mmcTable}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: '32%' }}>{t('Name', 'Nome')}</th>
                    <th className={styles.mmcTh} style={{ width: '28%' }}>GUID</th>
                    <th className={styles.mmcTh} style={{ width: '20%' }}>{t('Status', 'Status')}</th>
                    <th className={styles.mmcTh} style={{ width: '10%' }}>{t('Version', 'Versão')}</th>
                    <th className={styles.mmcTh} style={{ width: '10%' }}>{t('Modified', 'Alterada')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.gpos ?? []).map((gpo) => (
                    <tr
                      key={gpo.guid}
                      className={`${styles.mmcTr} ${selectedRowKey === gpo.guid ? styles.mmcTrSelected : ''}`}
                      onClick={() => setSelectedRowKey(gpo.guid)}
                      onDoubleClick={() => selectNode({ kind: 'gpo', guid: gpo.guid })}
                    >
                      <td className={styles.mmcTd}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <GpmPolicyIcon disabled={gpo.status === 'disabled'} />
                          <span>{gpo.displayName}</span>
                        </span>
                      </td>
                      <td className={styles.mmcTd} style={{ fontFamily: 'monospace', fontSize: '11px' }}>{gpo.guid}</td>
                      <td className={styles.mmcTd}>{statusLabel(gpo.status)}</td>
                      <td className={styles.mmcTd}>{`U:${gpo.userVersion} / C:${gpo.machineVersion}`}</td>
                      <td className={styles.mmcTd}>{formatAdTimestamp(gpo.whenChanged)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : selectedNode.kind === 'container' && selectedContainer ? (
              activeTab === 'linked' ? (
                <table className={styles.mmcTable}>
                  <thead>
                    <tr>
                      <th className={styles.mmcTh} style={{ width: '7%' }}>{t('Order', 'Ordem')}</th>
                      <th className={styles.mmcTh} style={{ width: '31%' }}>{t('Group Policy Object', 'Objeto de Política de Grupo')}</th>
                      <th className={styles.mmcTh} style={{ width: '10%' }}>{t('Enforced', 'Imposto')}</th>
                      <th className={styles.mmcTh} style={{ width: '12%' }}>{t('Link Enabled', 'Vínculo Ativo')}</th>
                      <th className={styles.mmcTh} style={{ width: '14%' }}>{t('GPO Status', 'Status')}</th>
                      <th className={styles.mmcTh} style={{ width: '26%' }}>{t('Actions', 'Ações')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedContainer.links.map((lk, idx) => (
                      <tr
                        key={lk.guid}
                        className={`${styles.mmcTr} ${selectedRowKey === lk.guid ? styles.mmcTrSelected : ''}`}
                        onClick={() => setSelectedRowKey(lk.guid)}
                        onDoubleClick={() => selectNode({ kind: 'gpo', guid: lk.guid })}
                      >
                        <td className={styles.mmcTd}>{lk.order}</td>
                        <td className={styles.mmcTd}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <GpmPolicyIcon disabled={!lk.enabled || lk.gpoStatus === 'disabled'} />
                            <span>{lk.displayName}</span>
                          </span>
                        </td>
                        <td className={styles.mmcTd}>
                          <input
                            type="checkbox"
                            checked={lk.enforced}
                            disabled={linkBusy}
                            aria-label={t('Enforced', 'Imposto')}
                            onChange={() => void handleToggleLinkFlag(lk, 'enforced')}
                          />
                        </td>
                        <td className={styles.mmcTd}>
                          <input
                            type="checkbox"
                            checked={lk.enabled}
                            disabled={linkBusy}
                            aria-label={t('Link Enabled', 'Vínculo Ativo')}
                            onChange={() => void handleToggleLinkFlag(lk, 'enabled')}
                          />
                        </td>
                        <td className={styles.mmcTd}>{statusLabel(lk.gpoStatus)}</td>
                        <td className={styles.mmcTd}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <button
                              type="button"
                              title={t('Move Up', 'Mover para cima')}
                              disabled={linkBusy || idx === 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleMoveLink(idx, -1);
                              }}
                              style={{ ...winBtnStyle, minWidth: '22px', height: '20px', padding: '0 4px' }}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              title={t('Move Down', 'Mover para baixo')}
                              disabled={linkBusy || idx === selectedContainer.links.length - 1}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleMoveLink(idx, 1);
                              }}
                              style={{ ...winBtnStyle, minWidth: '22px', height: '20px', padding: '0 4px' }}
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              title={t('Unlink GPO', 'Desvincular GPO')}
                              disabled={linkBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleUnlinkGpo(lk);
                              }}
                              style={{ ...winBtnStyle, minWidth: 'auto', height: '20px', padding: '0 6px', fontSize: '11px' }}
                            >
                              {t('Unlink', 'Desvincular')}
                            </button>
                          </span>
                        </td>
                      </tr>
                    ))}
                    {selectedContainer.links.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ padding: '12px', color: '#6B7280' }}>
                          {t('No GPOs linked to this container. Click "Link GPO..." to attach one.', 'Nenhuma GPO vinculada a este contêiner. Clique em "Vincular GPO..." para associar uma.')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              ) : (
                <table className={styles.mmcTable}>
                  <thead>
                    <tr>
                      <th className={styles.mmcTh} style={{ width: '12%' }}>{t('Precedence', 'Precedência')}</th>
                      <th className={styles.mmcTh} style={{ width: '42%' }}>{t('Name', 'Nome')}</th>
                      <th className={styles.mmcTh} style={{ width: '30%' }}>{t('Location', 'Local de Vínculo')}</th>
                      <th className={styles.mmcTh} style={{ width: '16%' }}>{t('Enforced', 'Imposto')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {effectiveInheritance.map((item) => (
                      <tr
                        key={`${item.location}-${item.guid}`}
                        className={styles.mmcTr}
                        onDoubleClick={() => selectNode({ kind: 'gpo', guid: item.guid })}
                      >
                        <td className={styles.mmcTd}>{item.order}</td>
                        <td className={styles.mmcTd}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <GpmPolicyIcon />
                            <span>{item.name}</span>
                          </span>
                        </td>
                        <td className={styles.mmcTd}>{item.location}</td>
                        <td className={styles.mmcTd}>{item.enforced ? t('Yes', 'Sim') : t('No', 'Não')}</td>
                      </tr>
                    ))}
                    {effectiveInheritance.length === 0 && (
                      <tr>
                        <td colSpan={4} style={{ padding: '12px', color: '#6B7280' }}>
                          {t('No inherited GPOs apply to this container.', 'Nenhuma GPO herdada se aplica a este contêiner.')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )
            ) : selectedNode.kind === 'gpo' && selectedGpo ? (
              activeTab === 'scope' ? (
                <div className={styles.detailsBody}>
                  <div style={{ fontWeight: 600 }}>{t('Links — Display all locations where this GPO is linked:', 'Vínculos — Locais onde esta GPO está vinculada:')}</div>
                  <table className={styles.mmcTable} style={{ border: '1px solid #E5E7EB' }}>
                    <thead>
                      <tr>
                        <th className={styles.mmcTh} style={{ width: '45%' }}>{t('Location', 'Local')}</th>
                        <th className={styles.mmcTh} style={{ width: '18%' }}>{t('Enforced', 'Imposto')}</th>
                        <th className={styles.mmcTh} style={{ width: '18%' }}>{t('Link Enabled', 'Vínculo Ativo')}</th>
                        <th className={styles.mmcTh} style={{ width: '19%' }}>{t('Path (DN)', 'Caminho (DN)')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(gpoDetails?.linkedTo ?? []).map((loc) => (
                        <tr key={loc.containerDn} className={styles.mmcTr}>
                          <td className={styles.mmcTd}>{loc.containerKind === 'domain' ? domainName : loc.containerName}</td>
                          <td className={styles.mmcTd}>{loc.enforced ? t('Yes', 'Sim') : t('No', 'Não')}</td>
                          <td className={styles.mmcTd}>{loc.enabled ? t('Yes', 'Sim') : t('No', 'Não')}</td>
                          <td className={styles.mmcTd} style={{ fontFamily: 'monospace', fontSize: '11px' }}>{loc.containerDn}</td>
                        </tr>
                      ))}
                      {!detailsLoading && (gpoDetails?.linkedTo ?? []).length === 0 && (
                        <tr>
                          <td colSpan={4} style={{ padding: '10px', color: '#6B7280' }}>
                            {t('This GPO is not linked to any Domain or OU yet.', 'Esta GPO ainda não está vinculada ao Domínio ou a nenhuma OU.')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>

                  {/* Filtragem de Segurança (Fase 5) */}
                  <div style={{ fontWeight: 600, marginTop: '8px' }}>
                    {t(
                      'Security Filtering — The settings in this GPO can only apply to the following groups, users, and computers:',
                      'Filtragem de Segurança — Esta GPO será aplicada somente aos grupos, usuários ou computadores abaixo:'
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', maxWidth: '540px' }}>
                    <input
                      type="text"
                      placeholder={t('AD group or user (e.g. Authenticated Users, Financeiro)', 'Grupo ou usuário do AD (ex.: Authenticated Users, Financeiro)')}
                      value={newTrusteeInput}
                      disabled={filteringBusy}
                      onChange={(e) => setNewTrusteeInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleAddSecurityTrustee();
                      }}
                      style={winInputStyle}
                    />
                    <button
                      type="button"
                      style={winBtnStyle}
                      disabled={!newTrusteeInput.trim() || filteringBusy}
                      onClick={() => void handleAddSecurityTrustee()}
                    >
                      {t('Add', 'Adicionar')}
                    </button>
                  </div>
                  <table className={styles.mmcTable} style={{ border: '1px solid #E5E7EB', maxWidth: '540px' }}>
                    <thead>
                      <tr>
                        <th className={styles.mmcTh} style={{ width: '55%' }}>{t('Name', 'Nome')}</th>
                        <th className={styles.mmcTh} style={{ width: '28%' }}>SID</th>
                        <th className={styles.mmcTh} style={{ width: '17%' }}>{t('Action', 'Ação')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(gpoDetails?.securityFiltering ?? [{ sid: 'AU', name: 'Authenticated Users' }]).map((tr, _, arr) => (
                        <tr key={tr.sid} className={styles.mmcTr}>
                          <td className={styles.mmcTd}>{tr.name}</td>
                          <td className={styles.mmcTd} style={{ fontFamily: 'monospace', fontSize: '11px' }}>{tr.sid}</td>
                          <td className={styles.mmcTd}>
                            <button
                              type="button"
                              disabled={filteringBusy || arr.length <= 1}
                              onClick={() => void handleRemoveSecurityTrustee(tr.sid)}
                              style={{ ...winBtnStyle, minWidth: 'auto', height: '20px', padding: '0 6px', fontSize: '11px' }}
                            >
                              {t('Remove', 'Remover')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : activeTab === 'details' ? (
                <div className={styles.detailsBody}>
                  <div className={styles.propGrid}>
                    <span className={styles.propLabel}>{t('Domain:', 'Domínio:')}</span>
                    <span>{domainName}</span>

                    <span className={styles.propLabel}>{t('Unique ID (GUID):', 'ID Único (GUID):')}</span>
                    <span style={{ fontFamily: 'monospace' }}>{selectedGpo.guid}</span>

                    <span className={styles.propLabel}>{t('Created:', 'Criada em:')}</span>
                    <span>{formatAdTimestamp(selectedGpo.whenCreated)}</span>

                    <span className={styles.propLabel}>{t('Modified:', 'Modificada em:')}</span>
                    <span>{formatAdTimestamp(selectedGpo.whenChanged)}</span>

                    <span className={styles.propLabel}>{t('User version:', 'Versão de Usuário:')}</span>
                    <span>{selectedGpo.userVersion} (AD / SYSVOL)</span>

                    <span className={styles.propLabel}>{t('Computer version:', 'Versão de Computador:')}</span>
                    <span>{selectedGpo.machineVersion} (AD / SYSVOL)</span>

                    <span className={styles.propLabel}>{t('SYSVOL Path:', 'Caminho SYSVOL:')}</span>
                    <span style={{ fontFamily: 'monospace', fontSize: '11px' }}>{selectedGpo.fileSysPath || '—'}</span>

                    <span className={styles.propLabel}>{t('GPO Status:', 'Status da GPO:')}</span>
                    <select
                      value={selectedGpo.status}
                      disabled={statusUpdating}
                      onChange={(e) => void handleChangeGpoStatus(selectedGpo.guid, e.target.value as GpoStatusValue)}
                      style={{ ...winInputStyle, maxWidth: '300px' }}
                    >
                      <option value="enabled">{statusLabel('enabled')}</option>
                      <option value="user_disabled">{statusLabel('user_disabled')}</option>
                      <option value="computer_disabled">{statusLabel('computer_disabled')}</option>
                      {!selectedGpo.isProtected && <option value="disabled">{statusLabel('disabled')}</option>}
                    </select>
                  </div>

                  {selectedGpo.isProtected && (
                    <div style={{ fontSize: '11.5px', color: '#1E40AF', backgroundColor: '#EFF6FF', border: '1px solid #BFDBFE', padding: '6px 10px', maxWidth: '680px' }}>
                      {t(
                        'Critical Active Directory default GPO: deletion and full disablement are protected.',
                        'GPO padrão crítica do Active Directory: exclusão e desabilitação total estão bloqueadas por segurança.'
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className={styles.detailsBody}>
                  {detailsLoading ? (
                    <span>{t('Reading SYSVOL settings...', 'Lendo diretivas do SYSVOL...')}</span>
                  ) : gpoActiveSummary.length === 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'flex-start' }}>
                      <span style={{ color: '#6B7280' }}>
                        {t(
                          'No managed policies configured in this GPO yet.',
                          'Nenhuma diretiva gerenciada configurada nesta GPO ainda.'
                        )}
                      </span>
                      <button
                        type="button"
                        style={winBtnStyle}
                        disabled={!gpoDetails}
                        onClick={() => setEditorOpen(true)}
                      >
                        {t('Edit Policies...', 'Editar Políticas...')}
                      </button>
                    </div>
                  ) : (
                    <table className={styles.mmcTable} style={{ border: '1px solid #E5E7EB' }}>
                      <thead>
                        <tr>
                          <th className={styles.mmcTh} style={{ width: '26%' }}>{t('Category', 'Categoria')}</th>
                          <th className={styles.mmcTh} style={{ width: '40%' }}>{t('Policy', 'Diretiva')}</th>
                          <th className={styles.mmcTh} style={{ width: '34%' }}>{t('Value', 'Valor')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gpoActiveSummary.map((row, idx) => (
                          <tr key={`${row.category}-${row.setting}-${idx}`} className={styles.mmcTr}>
                            <td className={styles.mmcTd}>{row.category}</td>
                            <td className={styles.mmcTd}>{row.setting}</td>
                            <td className={styles.mmcTd}>{row.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )
            ) : (
              <table className={styles.mmcTable}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: '48%' }}>{t('Name', 'Nome')}</th>
                    <th className={styles.mmcTh} style={{ width: '52%' }}>{t('Description', 'Descrição')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    className={styles.mmcTr}
                    onDoubleClick={() => domainContainer && selectNode({ kind: 'container', dn: domainContainer.dn })}
                  >
                    <td className={styles.mmcTd}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <GpmForestIcon />
                        <span>{domainName}</span>
                      </span>
                    </td>
                    <td className={styles.mmcTd}>
                      {t(
                        `Samba 4 AD DC Domain (${overview?.gpos.length ?? 0} GPOs, ${ouContainers.length} OUs)`,
                        `Domínio Samba 4 AD DC (${overview?.gpos.length ?? 0} GPOs, ${ouContainers.length} OUs)`
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
          </div>
        </main>
      </div>

      <div className={styles.statusBar}>
        <span>
          {overview
            ? `${overview.gpos.length} GPO(s) • ${ouContainers.length} OU(s)`
            : t('Loading...', 'Carregando...')}
        </span>
        <span>
          {t('Group Policy Management', 'Gerenciamento de Política de Grupo')} • {domainName}
        </span>
      </div>

      {/* Janela Criar Nova GPO (padrão oficial OPNServer: arrastável, sem backdrop escuro, tokens #f0f0f0/#f5f5f5/winBtn) */}
      {createOpen && (
        <div className={styles.modalOverlay}>
          <div
            role="dialog"
            aria-label={t('New GPO', 'Novo GPO')}
            className={styles.modalBox}
            style={{ left: `${dialogPos.x}px`, top: `${dialogPos.y}px` }}
          >
            <div
              data-mmc-titlebar="true"
              className={styles.modalTitle}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                e.preventDefault();
                setDialogDrag({ startX: e.clientX, startY: e.clientY, origX: dialogPos.x, origY: dialogPos.y });
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <GpmPolicyIcon />
                <span>{t('New GPO', 'Novo GPO')}</span>
              </span>
              <Button
                appearance="subtle"
                size="small"
                icon={<Dismiss16Regular />}
                aria-label={t('Close', 'Fechar')}
                disabled={createSubmitting}
                onClick={() => {
                  setCreateOpen(false);
                  setCreateLinkTarget(null);
                }}
              />
            </div>
            <div className={styles.modalContent}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label htmlFor="opn-new-gpo-name">{t('Name:', 'Nome:')}</label>
                <Input
                  id="opn-new-gpo-name"
                  size="small"
                  autoFocus
                  spellCheck={false}
                  maxLength={120}
                  value={newGpoName}
                  onChange={(_, data) => setNewGpoName(data.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCreateGpo();
                    if (e.key === 'Escape') {
                      setCreateOpen(false);
                      setCreateLinkTarget(null);
                    }
                  }}
                />
              </div>
              {createLinkTarget && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span>{t('Link location:', 'Vincular em:')}</span>
                  <Input
                    size="small"
                    disabled
                    spellCheck={false}
                    value={createLinkTarget.kind === 'domain' ? domainName : createLinkTarget.name}
                  />
                </div>
              )}
            </div>
            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.winBtn}
                disabled={!newGpoName.trim() || createSubmitting}
                onClick={() => void handleCreateGpo()}
              >
                {createSubmitting ? t('Creating...', 'Criando...') : 'OK'}
              </button>
              <button
                type="button"
                className={styles.winBtn}
                disabled={createSubmitting}
                onClick={() => {
                  setCreateOpen(false);
                  setCreateLinkTarget(null);
                }}
              >
                {t('Cancel', 'Cancelar')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Menu de Contexto estilo Windows Server GPMC */}
      {contextMenu && (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            left: `${contextMenu.x}px`,
            top: `${contextMenu.y}px`,
            minWidth: '250px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #9CA3AF',
            boxShadow: '2px 4px 12px rgba(0, 0, 0, 0.22)',
            padding: '3px 0',
            zIndex: 4500,
            fontSize: '12px',
            color: '#111827',
          }}
        >
          {contextMenu.target.type === 'container' && (() => {
            const cont = contextMenu.target.container;
            const linkedSet = new Set(cont.links.map((l) => l.guid));
            const avail = (overview?.gpos ?? []).filter((g) => !linkedSet.has(g.guid));
            const itemStyle: React.CSSProperties = {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              padding: '5px 14px',
              border: 'none',
              backgroundColor: 'transparent',
              textAlign: 'left',
              cursor: 'pointer',
              fontSize: '12px',
              color: '#111827',
            };
            return (
              <>
                <button
                  type="button"
                  style={itemStyle}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#E5F3FF'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                  onClick={() => {
                    setContextMenu(null);
                    setCreateLinkTarget(cont);
                    setNewGpoName('');
                    setCreateOpen(true);
                  }}
                >
                  <span>{t('Create a GPO in this domain, and Link it here...', 'Criar uma GPO neste domínio e vincular aqui...')}</span>
                </button>
                <button
                  type="button"
                  disabled={avail.length === 0}
                  style={{ ...itemStyle, color: avail.length === 0 ? '#9CA3AF' : '#111827', cursor: avail.length === 0 ? 'default' : 'pointer' }}
                  onMouseEnter={(e) => { if (avail.length > 0) e.currentTarget.style.backgroundColor = '#E5F3FF'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                  onClick={() => {
                    setContextMenu(null);
                    if (avail.length > 0) {
                      setLinkSelectedGuid(avail[0].guid);
                      setLinkEnforced(false);
                      setLinkModalOpen(true);
                    }
                  }}
                >
                  <span>{t('Link an Existing GPO...', 'Vincular com GPO Existente...')}</span>
                </button>
                {cont.kind === 'ou' && (
                  <>
                    <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 6px' }} />
                    <button
                      type="button"
                      style={itemStyle}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#E5F3FF'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                      onClick={() => {
                        setContextMenu(null);
                        void handleToggleBlockInheritance(cont);
                      }}
                    >
                      <span>{t('Block Inheritance', 'Bloquear Herança')}</span>
                      {cont.blockInheritance && <span style={{ fontWeight: 700, color: '#2563EB' }}>✓</span>}
                    </button>
                  </>
                )}
                <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 6px' }} />
                <button
                  type="button"
                  style={itemStyle}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#E5F3FF'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                  onClick={() => {
                    setContextMenu(null);
                    void loadOverview();
                  }}
                >
                  <span>{t('Refresh', 'Atualizar')}</span>
                </button>
              </>
            );
          })()}

          {contextMenu.target.type === 'gpos-folder' && (
            <>
              <button
                type="button"
                style={{
                  display: 'block',
                  width: '100%',
                  padding: '5px 14px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  textAlign: 'left',
                  cursor: 'pointer',
                  fontSize: '12px',
                  color: '#111827',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#E5F3FF'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                onClick={() => {
                  setContextMenu(null);
                  setCreateLinkTarget(null);
                  setNewGpoName('');
                  setCreateOpen(true);
                }}
              >
                {t('New Group Policy Object...', 'Novo Objeto de Política de Grupo...')}
              </button>
              <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 6px' }} />
              <button
                type="button"
                style={{
                  display: 'block',
                  width: '100%',
                  padding: '5px 14px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  textAlign: 'left',
                  cursor: 'pointer',
                  fontSize: '12px',
                  color: '#111827',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#E5F3FF'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                onClick={() => {
                  setContextMenu(null);
                  void loadOverview();
                }}
              >
                {t('Refresh', 'Atualizar')}
              </button>
            </>
          )}

          {contextMenu.target.type === 'gpo' && (() => {
            const { guid, linkedContainer, link } = contextMenu.target;
            const gpoObj = overview?.gpos.find((g) => g.guid === guid) ?? null;
            const canDel = Boolean(gpoObj && !gpoObj.isProtected);
            const itemStyle: React.CSSProperties = {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              padding: '5px 14px',
              border: 'none',
              backgroundColor: 'transparent',
              textAlign: 'left',
              cursor: 'pointer',
              fontSize: '12px',
              color: '#111827',
            };
            return (
              <>
                <button
                  type="button"
                  style={{ ...itemStyle, fontWeight: 600 }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#E5F3FF'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                  onClick={() => {
                    setContextMenu(null);
                    void loadSelectedGpoDetails(guid).then(() => setEditorOpen(true));
                  }}
                >
                  <span>{t('Edit Policies...', 'Editar Políticas...')}</span>
                </button>
                {linkedContainer && link && (
                  <>
                    <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 6px' }} />
                    <button
                      type="button"
                      style={itemStyle}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#E5F3FF'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                      onClick={() => {
                        setContextMenu(null);
                        void handleToggleLinkFlag(link, 'enabled', linkedContainer);
                      }}
                    >
                      <span>{t('Link Enabled', 'Vínculo Ativo')}</span>
                      {link.enabled && <span style={{ fontWeight: 700, color: '#2563EB' }}>✓</span>}
                    </button>
                    <button
                      type="button"
                      style={itemStyle}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#E5F3FF'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                      onClick={() => {
                        setContextMenu(null);
                        void handleToggleLinkFlag(link, 'enforced', linkedContainer);
                      }}
                    >
                      <span>{t('Enforced', 'Imposto')}</span>
                      {link.enforced && <span style={{ fontWeight: 700, color: '#2563EB' }}>✓</span>}
                    </button>
                    <button
                      type="button"
                      style={itemStyle}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#E5F3FF'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                      onClick={() => {
                        setContextMenu(null);
                        void handleUnlinkGpo(link, linkedContainer);
                      }}
                    >
                      <span>{t('Unlink', 'Desvincular')}</span>
                    </button>
                  </>
                )}
                <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 6px' }} />
                <button
                  type="button"
                  disabled={!canDel}
                  style={{ ...itemStyle, color: canDel ? '#B91C1C' : '#9CA3AF', cursor: canDel ? 'pointer' : 'default' }}
                  onMouseEnter={(e) => { if (canDel) e.currentTarget.style.backgroundColor = '#FEF2F2'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                  onClick={() => {
                    setContextMenu(null);
                    if (gpoObj && canDel) setDeleteTarget(gpoObj);
                  }}
                >
                  <span>{t('Delete GPO...', 'Excluir GPO...')}</span>
                </button>
              </>
            );
          })()}
        </div>
      )}

      {/* Modal Vincular GPO Existente (padrão OPNServer: arrastável, sem backdrop escuro) */}
      {linkModalOpen && selectedContainer && (
        <div className={styles.modalOverlay}>
          <div
            className={styles.modalBox}
            role="dialog"
            aria-label={t('Link GPO', 'Vincular GPO')}
            style={{ left: `${dialogPos.x}px`, top: `${dialogPos.y}px` }}
          >
            <div
              data-mmc-titlebar="true"
              className={styles.modalTitle}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                e.preventDefault();
                setDialogDrag({ startX: e.clientX, startY: e.clientY, origX: dialogPos.x, origY: dialogPos.y });
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <GpmPolicyIcon />
                <span>{t('Select GPO', 'Selecionar GPO')} — {selectedContainer.kind === 'domain' ? domainName : selectedContainer.name}</span>
              </span>
              <Button appearance="subtle" size="small" icon={<Dismiss16Regular />} aria-label={t('Close', 'Fechar')} disabled={linkBusy} onClick={() => setLinkModalOpen(false)} />
            </div>
            <div className={styles.modalContent}>
              <label htmlFor="opn-link-gpo-select">{t('Group Policy Object:', 'Objeto de Política de Grupo:')}</label>
              <select
                id="opn-link-gpo-select"
                value={linkSelectedGuid}
                onChange={(e) => setLinkSelectedGuid(e.target.value)}
                className={styles.subInput}
              >
                {availableGposToLink.map((g) => (
                  <option key={g.guid} value={g.guid}>
                    {g.displayName}
                  </option>
                ))}
              </select>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={linkEnforced}
                  onChange={(e) => setLinkEnforced(e.target.checked)}
                />
                <span>{t('Enforced', 'Imposto (Enforced)')}</span>
              </label>
            </div>
            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.winBtn}
                disabled={!linkSelectedGuid || linkBusy}
                onClick={() => void handleLinkGpoToSelectedContainer()}
              >
                {linkBusy ? t('Linking...', 'Vinculando...') : 'OK'}
              </button>
              <button
                type="button"
                className={styles.winBtn}
                disabled={linkBusy}
                onClick={() => setLinkModalOpen(false)}
              >
                {t('Cancel', 'Cancelar')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Editor de Políticas PME (Fase 4) */}
      <GpoPolicyEditorModal
        open={editorOpen}
        details={gpoDetails}
        domainName={overview?.domain}
        onClose={() => setEditorOpen(false)}
        onSaved={(msg) => {
          setSuccessMsg(msg);
          void loadOverview();
          if (selectedGpoGuid) {
            void loadSelectedGpoDetails(selectedGpoGuid);
          }
        }}
      />

      {/* Modal Confirmar Exclusão de GPO (padrão OPNServer: arrastável, sem backdrop escuro) */}
      {deleteTarget && (
        <div className={styles.modalOverlay}>
          <div
            className={styles.modalBox}
            role="dialog"
            aria-label={t('Delete GPO', 'Excluir GPO')}
            style={{ left: `${dialogPos.x}px`, top: `${dialogPos.y}px` }}
          >
            <div
              data-mmc-titlebar="true"
              className={styles.modalTitle}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                e.preventDefault();
                setDialogDrag({ startX: e.clientX, startY: e.clientY, origX: dialogPos.x, origY: dialogPos.y });
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <GpmPolicyIcon />
                <span>{t('Confirm GPO Deletion', 'Confirmar Exclusão de GPO')}</span>
              </span>
              <Button appearance="subtle" size="small" icon={<Dismiss16Regular />} aria-label={t('Close', 'Fechar')} disabled={deleteSubmitting} onClick={() => setDeleteTarget(null)} />
            </div>
            <div className={styles.modalContent}>
              <span>
                {t(
                  `Are you sure you want to permanently delete "${deleteTarget.displayName}" (${deleteTarget.guid})? Any existing links to Domain/OUs will also be removed.`,
                  `Tem certeza que deseja excluir permanentemente a GPO "${deleteTarget.displayName}" (${deleteTarget.guid})? Todos os vínculos existentes em Domínio/OUs também serão removidos.`
                )}
              </span>
            </div>
            <div className={styles.modalFooter}>
              <button
                type="button"
                className={styles.winBtn}
                disabled={deleteSubmitting}
                onClick={() => void handleConfirmDeleteGpo()}
              >
                {deleteSubmitting ? t('Deleting...', 'Excluindo...') : t('Delete', 'Excluir')}
              </button>
              <button
                type="button"
                className={styles.winBtn}
                disabled={deleteSubmitting}
                onClick={() => setDeleteTarget(null)}
              >
                {t('Cancel', 'Cancelar')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
