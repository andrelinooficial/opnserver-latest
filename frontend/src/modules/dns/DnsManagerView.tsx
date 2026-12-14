import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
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
  Textarea,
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
  LockClosed16Regular,
  Mail16Regular,
  PanelLeft20Regular,
  Search20Regular,
  Server16Filled,
} from '@fluentui/react-icons';
import {
  createDnsRecord,
  createDnsZone,
  deleteDnsRecord,
  deleteDnsZone,
  fetchDnsForwarders,
  fetchDnsOverview,
  fetchDnsZoneRecords,
  testDnsLookup,
  updateDnsForwarders,
  updateDnsRecord,
  type DnsMutableRecordType,
  type DnsOverviewResponse,
  type DnsRecord,
  type DnsRecordType,
  type DnsZone,
  type DnsZoneKind,
} from '../../services/dnsService';
import { fetchSystemInfo } from '../../services/systemService';
import { useI18n } from '../../i18n/I18nContext';

type TreeSelection =
  | { kind: 'root' }
  | { kind: 'server' }
  | { kind: 'forward-folder' }
  | { kind: 'reverse-folder' }
  | { kind: 'zone'; zone: DnsZone };

interface ContextMenuState {
  x: number;
  y: number;
  target: 'zone-or-list' | 'folder' | 'server';
  folderKind?: DnsZoneKind;
}

const MUTABLE_RECORD_TYPES = new Set<string>(['A', 'CNAME', 'PTR', 'MX', 'TXT']);

function parseMxValue(rawData: string): { priority: number; host: string } {
  const match = rawData.trim().match(/^(\d+)\s+(.+)$/);
  if (match) {
    return {
      priority: Number.parseInt(match[1], 10) || 10,
      host: match[2].trim(),
    };
  }
  return { priority: 10, host: rawData.trim() };
}

function isProtectedZoneName(zoneName: string, domainName: string): boolean {
  const z = zoneName.trim().toLowerCase();
  const d = domainName.trim().toLowerCase();
  if (!z) return true;
  if (d && (z === d || z === `_msdcs.${d}`)) return true;
  return z.startsWith('_msdcs.') || z === 'rootdnsservers';
}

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
  mmcWinReadonlyInput: {
    width: '100%',
    height: '24px',
    padding: '2px 6px',
    borderRadius: 0,
    border: '1px solid #B5B5B5',
    backgroundColor: '#F0F0F0',
    color: '#111827',
    fontSize: '12px',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    boxSizing: 'border-box',
    outline: 'none',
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
});

function DraggableMmcWindow({
  open,
  width,
  onClose,
  children,
}: {
  open: boolean;
  width: string;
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
      if (windowRef.current && windowRef.current.contains(target)) {
        return;
      }
      if (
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
        zIndex: 3000,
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
  const [systemHostname, setSystemHostname] = useState<string>('');
  const [systemDomain, setSystemDomain] = useState<string>('');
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
  const [reverseExpanded, setReverseExpanded] = useState(false);
  const [treeVisible, setTreeVisible] = useState(true);
  const [filterOpen, setFilterOpen] = useState(false);

  const [treeWidth, setTreeWidth] = useState(255);
  const [resizingTree, setResizingTree] = useState<{
    startX: number;
    startWidth: number;
  } | null>(null);

  const [recordColWidths, setRecordColWidths] = useState<[number, number, number, number, number]>([
    240, 145, 250, 80, 140,
  ]);
  const [zoneColWidths, setZoneColWidths] = useState<[number, number, number]>([260, 290, 140]);
  const [rootColWidths, setRootColWidths] = useState<[number, number, number]>([200, 240, 280]);
  const [serverColWidths, setServerColWidths] = useState<[number, number]>([260, 260]);
  const [resizingCol, setResizingCol] = useState<{
    table: 'records' | 'zones' | 'root' | 'server';
    index: number;
    startX: number;
    startWidth: number;
  } | null>(null);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);

  // Create / Edit Record Dialog state
  const [recordDialogOpen, setRecordDialogOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<DnsRecord | null>(null);
  const [recordType, setRecordType] = useState<DnsMutableRecordType>('A');
  const [recordName, setRecordName] = useState('');
  const [recordData, setRecordData] = useState('');
  const [recordPriority, setRecordPriority] = useState('10');
  const [createPtr, setCreatePtr] = useState(false);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create / Delete Zone Dialog state
  const [zoneDialogOpen, setZoneDialogOpen] = useState(false);
  const [newZoneKind, setNewZoneKind] = useState<DnsZoneKind>('forward');
  const [newZoneName, setNewZoneName] = useState('');
  const [deleteZoneTarget, setDeleteZoneTarget] = useState<DnsZone | null>(null);

  // Confirm Delete Record Dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  // Forwarders Dialog state
  const [forwardersDialogOpen, setForwardersDialogOpen] = useState(false);
  const [forwardersText, setForwardersText] = useState('');

  // DNS Lookup Diagnostic Dialog state
  const [lookupDialogOpen, setLookupDialogOpen] = useState(false);
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupType, setLookupType] = useState<'A' | 'CNAME' | 'PTR' | 'MX' | 'TXT' | 'NS' | 'SRV'>('A');
  const [lookupAnswers, setLookupAnswers] = useState<string[] | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [dnsResult, sysResult] = await Promise.allSettled([
      fetchDnsOverview(),
      fetchSystemInfo(),
    ]);

    if (sysResult.status === 'fulfilled') {
      const host = (sysResult.value.hostname || '').trim();
      const dom = (sysResult.value.domainName || '').trim();
      if (host) {
        setSystemHostname(host.toUpperCase());
      }
      if (dom) {
        setSystemDomain(dom);
      }
    }

    if (dnsResult.status === 'fulfilled') {
      setOverview(dnsResult.value);
    } else {
      const err = dnsResult.reason;
      setOverview(null);
      setError(
        err instanceof Error
          ? err.message
          : t(
              'Could not query the Samba Internal DNS service on the backend.',
              'Não foi possível consultar o serviço Samba Internal DNS no backend.'
            )
      );
    }
    setLoading(false);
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
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (contextMenuRef.current && target && contextMenuRef.current.contains(target)) {
        return;
      }
      setContextMenu(null);
    };
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContextMenu(null);
      }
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

  useEffect(() => {
    if (!resizingCol) {
      return;
    }
    const onMove = (event: PointerEvent) => {
      const nextWidth = Math.min(
        900,
        Math.max(80, resizingCol.startWidth + (event.clientX - resizingCol.startX))
      );
      if (resizingCol.table === 'records') {
        setRecordColWidths((prev) => {
          const updated: [number, number, number, number, number] = [...prev];
          updated[resizingCol.index] = nextWidth;
          return updated;
        });
      } else if (resizingCol.table === 'zones') {
        setZoneColWidths((prev) => {
          const updated: [number, number, number] = [...prev];
          updated[resizingCol.index] = nextWidth;
          return updated;
        });
      } else if (resizingCol.table === 'root') {
        setRootColWidths((prev) => {
          const updated: [number, number, number] = [...prev];
          updated[resizingCol.index] = nextWidth;
          return updated;
        });
      } else {
        setServerColWidths((prev) => {
          const updated: [number, number] = [...prev];
          updated[resizingCol.index] = nextWidth;
          return updated;
        });
      }
    };
    const onUp = () => setResizingCol(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizingCol]);

  const startColResize = (
    table: 'records' | 'zones' | 'root' | 'server',
    index: number,
    startWidth: number,
    event: React.PointerEvent<HTMLSpanElement>
  ) => {
    event.preventDefault();
    event.stopPropagation();
    setResizingCol({
      table,
      index,
      startX: event.clientX,
      startWidth,
    });
  };

  const activeZone = selection.kind === 'zone' ? selection.zone : null;
  const serverLabel =
    (overview?.server_name || '').trim().toUpperCase() ||
    systemHostname ||
    t('Loading...', 'Carregando...');
  const domainLabel = overview?.domain || systemDomain || '—';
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

  const openCreateRecordDialog = (type: DnsMutableRecordType) => {
    setContextMenu(null);
    setActionError(null);
    setEditingRecord(null);
    setRecordType(type);
    setRecordName('');
    setRecordData('');
    setRecordPriority('10');
    setCreatePtr(false);
    setRecordDialogOpen(true);
  };

  const openEditRecordDialog = (rec: DnsRecord) => {
    setContextMenu(null);
    setActionError(null);
    if (rec.protected || !MUTABLE_RECORD_TYPES.has(rec.type)) {
      setInfoNotice(
        t(
          `Record ${rec.name} (${rec.type}) is protected or read-only in OPNServer V1.`,
          `O registro ${rec.name} (${rec.type}) é protegido ou somente leitura no OPNServer V1.`
        )
      );
      return;
    }
    setEditingRecord(rec);
    setRecordType(rec.type as DnsMutableRecordType);
    setRecordName(rec.name);
    if (rec.type === 'MX') {
      const parsed = parseMxValue(rec.data);
      setRecordData(parsed.host);
      setRecordPriority(String(parsed.priority));
    } else {
      setRecordData(rec.data);
      setRecordPriority('10');
    }
    setCreatePtr(false);
    setRecordDialogOpen(true);
  };

  const openForwardersDialog = async () => {
    setContextMenu(null);
    setActionError(null);
    setForwardersDialogOpen(true);
    try {
      const res = await fetchDnsForwarders();
      setForwardersText(res.forwarders.join('\n'));
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t('Could not load DNS forwarders.', 'Não foi possível carregar os encaminhadores DNS.')
      );
    }
  };

  const openLookupDialog = () => {
    setContextMenu(null);
    setActionError(null);
    setLookupAnswers(null);
    setLookupQuery('');
    setLookupType('A');
    setLookupDialogOpen(true);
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
    setInfoNotice(null);
    try {
      if (editingRecord) {
        const oldMx = editingRecord.type === 'MX' ? parseMxValue(editingRecord.data) : null;
        await updateDnsRecord({
          zone: activeZone.name,
          name: editingRecord.name,
          type: recordType,
          oldData: oldMx ? oldMx.host : editingRecord.data,
          newData: recordData.trim(),
          ...(recordType === 'MX'
            ? {
                oldPriority: oldMx?.priority ?? 10,
                newPriority: Number(recordPriority) || 10,
              }
            : {}),
        });
      } else {
        const res = await createDnsRecord({
          zone: activeZone.name,
          name: recordName.trim() || '@',
          type: recordType,
          data: recordData.trim(),
          ...(recordType === 'MX' ? { priority: Number(recordPriority) || 10 } : {}),
          ...(recordType === 'A' ? { createPtr } : {}),
        });
        if (res.ptrMessage) {
          setInfoNotice(res.ptrMessage);
        }
      }
      setRecordDialogOpen(false);
      await loadRecordsForZone(activeZone.name);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t(
              'Failed to save record in Samba Internal DNS.',
              'Falha ao salvar registro no Samba Internal DNS.'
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
    if (!activeZone || !selectedRecord || !MUTABLE_RECORD_TYPES.has(selectedRecord.type)) {
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      const mxParsed = selectedRecord.type === 'MX' ? parseMxValue(selectedRecord.data) : null;
      await deleteDnsRecord({
        zone: activeZone.name,
        name: selectedRecord.name,
        type: selectedRecord.type as DnsMutableRecordType,
        data: mxParsed ? mxParsed.host : selectedRecord.data,
        ...(mxParsed ? { priority: mxParsed.priority } : {}),
      });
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

  const handleDeleteZone = async () => {
    if (!deleteZoneTarget) {
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      await deleteDnsZone(deleteZoneTarget.name);
      if (activeZone?.name === deleteZoneTarget.name) {
        setSelection({
          kind: deleteZoneTarget.kind === 'reverse' ? 'reverse-folder' : 'forward-folder',
        });
      }
      setDeleteZoneTarget(null);
      await loadOverview();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t('Failed to delete DNS zone.', 'Falha ao excluir zona DNS.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveForwarders = async () => {
    const list = forwardersText
      .split(/[\s,;]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    setSubmitting(true);
    setActionError(null);
    try {
      const res = await updateDnsForwarders(list);
      setForwardersText(res.forwarders.join('\n'));
      setForwardersDialogOpen(false);
      setInfoNotice(
        t('DNS forwarders updated and validated.', 'Encaminhadores DNS atualizados e validados.')
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t('Failed to update DNS forwarders.', 'Falha ao atualizar encaminhadores DNS.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunLookup = async () => {
    if (!lookupQuery.trim()) {
      setActionError(t('Enter a hostname or IPv4 to query.', 'Informe um hostname ou IPv4 para consultar.'));
      return;
    }
    setSubmitting(true);
    setActionError(null);
    setLookupAnswers(null);
    try {
      const res = await testDnsLookup(lookupQuery.trim(), lookupType);
      setLookupAnswers(res.answers);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : t('DNS lookup failed.', 'Falha ao executar consulta DNS.')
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
      case 'CNAME':
        return `${prefix} srv01.empresa.local`;
      case 'PTR':
        return `${prefix} srv01.empresa.local`;
      case 'MX':
        return `${prefix} mail.empresa.local`;
      case 'TXT':
        return `${prefix} v=spf1 mx ~all`;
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
                {t('New Host (A)...', 'Novo Host (A)...')}
              </MenuItem>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('CNAME')}
              >
                {t('New Alias (CNAME)...', 'Novo Alias (CNAME)...')}
              </MenuItem>
              <MenuItem
                disabled={!activeZone}
                onClick={() => openCreateRecordDialog('PTR')}
              >
                {t('New Pointer (PTR)...', 'Novo Ponteiro (PTR)...')}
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
              <MenuItem onClick={() => openCreateZoneDialog('forward')}>
                {t('New Forward Lookup Zone...', 'Nova Zona de Pesquisa Direta...')}
              </MenuItem>
              <MenuItem onClick={() => openCreateZoneDialog('reverse')}>
                {t('New Reverse Lookup Zone...', 'Nova Zona de Pesquisa Inversa...')}
              </MenuItem>
              <MenuItem
                disabled={!activeZone || isProtectedZoneName(activeZone.name, domainLabel)}
                onClick={() => {
                  if (activeZone) {
                    setActionError(null);
                    setDeleteZoneTarget(activeZone);
                  }
                }}
              >
                {t('Delete Selected Zone...', 'Excluir Zona Selecionada...')}
              </MenuItem>
              <MenuItem onClick={() => void openForwardersDialog()}>
                {t('DNS Forwarders...', 'Encaminhadores DNS...')}
              </MenuItem>
              <MenuItem onClick={openLookupDialog}>
                {t('Test Name Resolution...', 'Testar Resolução DNS...')}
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
          title={t('New Host (A)', 'Novo Host (A)')}
          aria-label={t('New Host', 'Novo Host')}
          disabled={!activeZone}
          onClick={() =>
            openCreateRecordDialog(activeZone?.kind === 'reverse' ? 'PTR' : 'A')
          }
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
          disabled={!selectedRecord && selection.kind !== 'server'}
          onClick={() => {
            if (selectedRecord) {
              openEditRecordDialog(selectedRecord);
            } else if (selection.kind === 'server') {
              void openForwardersDialog();
            }
          }}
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
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setSelection({ kind: 'server' });
                      setContextMenu({
                        x: event.clientX,
                        y: event.clientY,
                        target: 'server',
                      });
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
                      {/* Zonas de Pesquisa Direta */}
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
                        <span>{t('Forward Lookup Zones', 'Zonas de Pesquisa Direta')}</span>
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

          {infoNotice && (
            <div className={styles.bannerWrap}>
              <MessageBar intent="info">
                <MessageBarBody>{infoNotice}</MessageBarBody>
              </MessageBar>
            </div>
          )}

          <div className={styles.tableWrap}>
            {activeZone ? (
              <table className={styles.mmcTable} aria-label={t('DNS Records', 'Registros DNS')}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: `${recordColWidths[0]}px` }}>
                      {t('Name', 'Nome')}
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('records', 0, recordColWidths[0], e)}
                      />
                    </th>
                    <th className={styles.mmcTh} style={{ width: `${recordColWidths[1]}px` }}>
                      {t('Type', 'Tipo')}
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('records', 1, recordColWidths[1], e)}
                      />
                    </th>
                    <th className={styles.mmcTh} style={{ width: `${recordColWidths[2]}px` }}>
                      {t('Data', 'Dados')}
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('records', 2, recordColWidths[2], e)}
                      />
                    </th>
                    <th className={styles.mmcTh} style={{ width: `${recordColWidths[3]}px` }}>
                      TTL
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('records', 3, recordColWidths[3], e)}
                      />
                    </th>
                    <th className={styles.mmcTh} style={{ width: `${recordColWidths[4]}px` }}>
                      {t('Timestamp', 'Carimbo de data/hora')}
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('records', 4, recordColWidths[4], e)}
                      />
                    </th>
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
                      onDoubleClick={() => openEditRecordDialog(rec)}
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
                          {rec.protected && (
                            <LockClosed16Regular
                              style={{ color: '#6B7280', flexShrink: 0 }}
                              title={t('Protected AD record', 'Registro protegido do AD')}
                            />
                          )}
                        </span>
                      </td>
                      <td className={styles.mmcTd}>{RECORD_TYPE_DISPLAY[rec.type] ?? rec.type}</td>
                      <td className={styles.mmcTd}>{rec.data}</td>
                      <td className={styles.mmcTd}>{rec.ttl != null ? `${rec.ttl}s` : '—'}</td>
                      <td className={styles.mmcTd}>{rec.timestamp}</td>
                    </tr>
                  ))}
                  {!loading && filteredRecords.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ padding: '10px 12px', color: '#6B7280', fontSize: '12px' }}>
                        {t(
                          'No records displayed. Right-click this area to add a new record (A, CNAME, PTR, MX, or TXT).',
                          'Nenhum registro exibido. Clique com o botão direito nesta área para adicionar um novo registro (A, CNAME, PTR, MX ou TXT).'
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : selection.kind === 'root' ? (
              <table className={styles.mmcTable} aria-label={t('DNS Servers', 'Servidores DNS')}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: `${rootColWidths[0]}px` }}>
                      {t('Name', 'Nome')}
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('root', 0, rootColWidths[0], e)}
                      />
                    </th>
                    <th className={styles.mmcTh} style={{ width: `${rootColWidths[1]}px` }}>
                      {t('Domain', 'Domínio')}
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('root', 1, rootColWidths[1], e)}
                      />
                    </th>
                    <th className={styles.mmcTh} style={{ width: `${rootColWidths[2]}px` }}>
                      Status
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('root', 2, rootColWidths[2], e)}
                      />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    className={styles.mmcTr}
                    onDoubleClick={() => {
                      setServerExpanded(true);
                      setSelection({ kind: 'server' });
                    }}
                  >
                    <td className={styles.mmcTd}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <DnsMmcServerIcon />
                        <span>{serverLabel}</span>
                      </span>
                    </td>
                    <td className={styles.mmcTd}>{domainLabel}</td>
                    <td className={styles.mmcTd}>
                      {overview?.service_status ?? t('Waiting for backend', 'Aguardando backend')}
                      {overview?.resolution_detail ? ` (${overview.resolution_detail})` : ''}
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : selection.kind === 'server' ? (
              <table className={styles.mmcTable} aria-label={t('DNS Categories', 'Categorias DNS')}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: `${serverColWidths[0]}px` }}>
                      {t('Name', 'Nome')}
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('server', 0, serverColWidths[0], e)}
                      />
                    </th>
                    <th className={styles.mmcTh} style={{ width: `${serverColWidths[1]}px` }}>
                      {t('Summary', 'Resumo')}
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('server', 1, serverColWidths[1], e)}
                      />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    className={styles.mmcTr}
                    onDoubleClick={() => {
                      setForwardExpanded(true);
                      setSelection({ kind: 'forward-folder' });
                    }}
                  >
                    <td className={styles.mmcTd}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <DnsMmcFolderIcon />
                        <span>{t('Forward Lookup Zones', 'Zonas de Pesquisa Direta')}</span>
                      </span>
                    </td>
                    <td className={styles.mmcTd}>
                      {t(`${forwardZones.length} zone(s)`, `${forwardZones.length} zona(s)`)}
                    </td>
                  </tr>
                  <tr
                    className={styles.mmcTr}
                    onDoubleClick={() => {
                      setReverseExpanded(true);
                      setSelection({ kind: 'reverse-folder' });
                    }}
                  >
                    <td className={styles.mmcTd}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <DnsMmcFolderIcon />
                        <span>{t('Reverse Lookup Zones', 'Zonas de Pesquisa Inversa')}</span>
                      </span>
                    </td>
                    <td className={styles.mmcTd}>
                      {t(`${reverseZones.length} zone(s)`, `${reverseZones.length} zona(s)`)}
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <table className={styles.mmcTable} aria-label={t('DNS Zones', 'Zonas DNS')}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: `${zoneColWidths[0]}px` }}>
                      {t('Name', 'Nome')}
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('zones', 0, zoneColWidths[0], e)}
                      />
                    </th>
                    <th className={styles.mmcTh} style={{ width: `${zoneColWidths[1]}px` }}>
                      {t('Type', 'Tipo')}
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('zones', 1, zoneColWidths[1], e)}
                      />
                    </th>
                    <th className={styles.mmcTh} style={{ width: `${zoneColWidths[2]}px` }}>
                      Status
                      <span
                        className={styles.colResizer}
                        onPointerDown={(e) => startColResize('zones', 2, zoneColWidths[2], e)}
                      />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(selection.kind === 'reverse-folder'
                    ? reverseZones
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
                          ? t('Active Directory-Integrated Primary', 'Primário Integrado ao Active Directory')
                          : zone.kind === 'reverse'
                            ? t('Reverse Lookup', 'Pesquisa Reversa')
                            : t('Primary', 'Primário')}
                      </td>
                      <td className={styles.mmcTd}>{t('Running', 'Em execução')}</td>
                    </tr>
                  ))}
                  {!loading &&
                    (selection.kind === 'reverse-folder'
                      ? reverseZones
                      : forwardZones
                    ).length === 0 && (
                      <tr>
                        <td colSpan={3} style={{ padding: '10px 12px', color: '#6B7280', fontSize: '12px' }}>
                          {t(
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
        <Text size={100} title={overview?.resolution_detail ?? ''}>
          Samba Internal DNS {overview?.server_ip ? `(${overview.server_ip})` : ''} •{' '}
          {overview?.service_status ?? t('Waiting for backend', 'Aguardando backend')}
          {overview?.resolution_ok !== undefined
            ? overview.resolution_ok
              ? ` • ${t('Domain resolution OK', 'Resolução do domínio OK')}`
              : ` • ${t('Domain resolution failed', 'Falha na resolução')}`
            : ''}
        </Text>
      </div>

      {/* Menu de Contexto (Botão Direito) estilo DNS Manager Windows */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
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
                <span>{t('New Host (A)...', 'Novo Host (A)...')}</span>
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
                onClick={() => openCreateRecordDialog('PTR')}
              >
                <span>{t('New Pointer (PTR)...', 'Novo Ponteiro (PTR)...')}</span>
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
              <div className={styles.contextDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                disabled={!selectedRecord || selectedRecord.protected}
                onClick={() => {
                  if (selectedRecord) {
                    openEditRecordDialog(selectedRecord);
                  }
                }}
              >
                <span>{t('Properties / Edit...', 'Propriedades / Editar...')}</span>
              </button>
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
                disabled={!activeZone || isProtectedZoneName(activeZone.name, domainLabel)}
                onClick={() => {
                  setContextMenu(null);
                  if (activeZone) {
                    setActionError(null);
                    setDeleteZoneTarget(activeZone);
                  }
                }}
              >
                <span>{t('Delete Zone...', 'Excluir Zona...')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={handleRefresh}
              >
                <span>{t('Refresh', 'Atualizar')}</span>
              </button>
            </>
          ) : contextMenu.target === 'server' ? (
            <>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateZoneDialog('forward')}
              >
                <span>{t('New Forward Lookup Zone...', 'Nova Zona de Pesquisa Direta...')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateZoneDialog('reverse')}
              >
                <span>{t('New Reverse Lookup Zone...', 'Nova Zona de Pesquisa Inversa...')}</span>
              </button>
              <div className={styles.contextDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => void openForwardersDialog()}
              >
                <span>{t('DNS Forwarders...', 'Encaminhadores DNS...')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={openLookupDialog}
              >
                <span>{t('Test Name Resolution...', 'Testar Resolução DNS...')}</span>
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

      {/* Janela MMC: Novo / Editar Registro DNS (estilo Windows Server sem escurecer o fundo) */}
      <DraggableMmcWindow
        open={recordDialogOpen}
        width="390px"
        onClose={() => setRecordDialogOpen(false)}
      >
        <div className={styles.mmcWinTitleBar} data-mmc-titlebar="true">
          <span className={styles.mmcWinTitleText}>
            {editingRecord
              ? t(`Properties: ${editingRecord.name}`, `Propriedades: ${editingRecord.name}`)
              : recordType === 'A'
                ? t('New Host', 'Novo host')
                : recordType === 'CNAME'
                  ? t('New Alias (CNAME)', 'Novo alias (CNAME)')
                  : recordType === 'PTR'
                    ? t('New Pointer (PTR)', 'Novo ponteiro (PTR)')
                    : recordType === 'MX'
                      ? t('New Mail Exchanger (MX)', 'Novo trocador de correio (MX)')
                      : t('New Text Record (TXT)', 'Novo registro de texto (TXT)')}
          </span>
          <button
            type="button"
            className={styles.mmcWinCloseBtn}
            aria-label={t('Close', 'Fechar')}
            onClick={() => setRecordDialogOpen(false)}
          >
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
            <label className={styles.mmcWinLabel} htmlFor="dns-rec-name">
              {recordType === 'PTR'
                ? t('Host IP octet (e.g. 50):', 'Octeto IP do host (ex.: 50):')
                : t(
                    'Name (uses parent domain name if blank):',
                    'Nome (usa domínio pai se deixado em branco):'
                  )}
            </label>
            <input
              id="dns-rec-name"
              type="text"
              className={styles.mmcWinInput}
              disabled={Boolean(editingRecord)}
              value={recordName}
              onChange={(e) => setRecordName(e.target.value)}
            />
          </div>

          <div className={styles.dialogField}>
            <label className={styles.mmcWinLabel} htmlFor="dns-rec-fqdn">
              {t(
                'Fully qualified domain name (FQDN):',
                'Nome de domínio totalmente qualificado (FQDN):'
              )}
            </label>
            <input
              id="dns-rec-fqdn"
              type="text"
              readOnly
              className={styles.mmcWinReadonlyInput}
              value={
                activeZone
                  ? recordName.trim() && recordName.trim() !== '@'
                    ? `${recordName.trim()}.${activeZone.name}.`
                    : `${activeZone.name}.`
                  : ''
              }
            />
          </div>

          <div className={styles.dialogField}>
            <label className={styles.mmcWinLabel} htmlFor="dns-rec-data">
              {recordType === 'A'
                ? t('IP address:', 'Endereço IP:')
                : recordType === 'CNAME'
                  ? t(
                      'Fully qualified domain name (FQDN) for target host:',
                      'Nome FQDN do host de destino:'
                    )
                  : recordType === 'PTR'
                    ? t('Host name:', 'Nome do host:')
                    : recordType === 'MX'
                      ? t('Mail server (FQDN):', 'Servidor de correio (FQDN):')
                      : t('Text:', 'Texto:')}
            </label>
            <input
              id="dns-rec-data"
              type="text"
              className={styles.mmcWinInput}
              placeholder={renderDataPlaceholder()}
              value={recordData}
              onChange={(e) => setRecordData(e.target.value)}
            />
          </div>

          {recordType === 'MX' && (
            <div className={styles.dialogField}>
              <label className={styles.mmcWinLabel} htmlFor="dns-rec-prio">
                {t('Mail server priority:', 'Prioridade do servidor de correio:')}
              </label>
              <input
                id="dns-rec-prio"
                type="number"
                className={styles.mmcWinInput}
                style={{ width: '110px' }}
                value={recordPriority}
                onChange={(e) => setRecordPriority(e.target.value)}
              />
            </div>
          )}

          {!editingRecord && recordType === 'A' && (
            <div style={{ marginTop: '8px' }}>
              <Checkbox
                checked={createPtr}
                onChange={(_, data) => setCreatePtr(Boolean(data.checked))}
                label={t(
                  'Create associated pointer (PTR) record',
                  'Criar registro de ponteiro associado (PTR)'
                )}
              />
            </div>
          )}

          <div className={styles.mmcWinFooter}>
            <button
              type="button"
              className={styles.mmcWinBtn}
              disabled={submitting || !recordData.trim()}
              onClick={() => void handleSubmitRecord()}
            >
              {submitting
                ? t('Saving...', 'Salvando...')
                : editingRecord
                  ? t('OK', 'OK')
                  : recordType === 'A'
                    ? t('Add Host', 'Adicionar host')
                    : t('OK', 'OK')}
            </button>
            <button
              type="button"
              className={styles.mmcWinBtn}
              onClick={() => setRecordDialogOpen(false)}
            >
              {t('Cancel', 'Cancelar')}
            </button>
          </div>
        </div>
      </DraggableMmcWindow>

      {/* Janela MMC: Nova Zona DNS */}
      <DraggableMmcWindow
        open={zoneDialogOpen}
        width="380px"
        onClose={() => setZoneDialogOpen(false)}
      >
        <div className={styles.mmcWinTitleBar} data-mmc-titlebar="true">
          <span className={styles.mmcWinTitleText}>
            {newZoneKind === 'reverse'
              ? t('New Reverse Lookup Zone', 'Nova Zona de Pesquisa Reversa')
              : t('New Forward Lookup Zone', 'Nova Zona de Pesquisa Direta')}
          </span>
          <button
            type="button"
            className={styles.mmcWinCloseBtn}
            aria-label={t('Close', 'Fechar')}
            onClick={() => setZoneDialogOpen(false)}
          >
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
            <label className={styles.mmcWinLabel} htmlFor="dns-zone-name">
              {t('Zone name:', 'Nome da zona:')}
            </label>
            <input
              id="dns-zone-name"
              type="text"
              className={styles.mmcWinInput}
              placeholder={
                newZoneKind === 'reverse'
                  ? t('e.g. 1.168.192.in-addr.arpa', 'Ex.: 1.168.192.in-addr.arpa')
                  : t('e.g. company.local', 'Ex.: empresa.local')
              }
              value={newZoneName}
              onChange={(e) => setNewZoneName(e.target.value)}
            />
          </div>
          <div className={styles.mmcWinFooter}>
            <button
              type="button"
              className={styles.mmcWinBtn}
              disabled={submitting || !newZoneName.trim()}
              onClick={() => void handleSubmitZone()}
            >
              {submitting ? t('Creating...', 'Criando...') : t('Create Zone', 'Criar Zona')}
            </button>
            <button
              type="button"
              className={styles.mmcWinBtn}
              onClick={() => setZoneDialogOpen(false)}
            >
              {t('Cancel', 'Cancelar')}
            </button>
          </div>
        </div>
      </DraggableMmcWindow>

      {/* Janela MMC: Confirmar Remoção de Registro */}
      <DraggableMmcWindow
        open={deleteDialogOpen}
        width="380px"
        onClose={() => setDeleteDialogOpen(false)}
      >
        <div className={styles.mmcWinTitleBar} data-mmc-titlebar="true">
          <span className={styles.mmcWinTitleText}>{t('DNS', 'DNS')}</span>
          <button
            type="button"
            className={styles.mmcWinCloseBtn}
            aria-label={t('Close', 'Fechar')}
            onClick={() => setDeleteDialogOpen(false)}
          >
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
            {t('Do you want to remove the record', 'Deseja remover o registro')}{' '}
            <strong>
              {selectedRecord?.name} ({selectedRecord?.type})
            </strong>{' '}
            {t('from zone', 'da zona')} <strong>{activeZone?.name}</strong>?
          </Text>
          <div className={styles.mmcWinFooter}>
            <button
              type="button"
              className={styles.mmcWinBtn}
              disabled={submitting}
              onClick={() => void handleDeleteRecord()}
            >
              {submitting ? t('Deleting...', 'Excluindo...') : t('Yes', 'Sim')}
            </button>
            <button
              type="button"
              className={styles.mmcWinBtn}
              onClick={() => setDeleteDialogOpen(false)}
            >
              {t('No', 'Não')}
            </button>
          </div>
        </div>
      </DraggableMmcWindow>

      {/* Janela MMC: Confirmar Remoção de Zona */}
      <DraggableMmcWindow
        open={Boolean(deleteZoneTarget)}
        width="380px"
        onClose={() => setDeleteZoneTarget(null)}
      >
        <div className={styles.mmcWinTitleBar} data-mmc-titlebar="true">
          <span className={styles.mmcWinTitleText}>{t('Delete DNS zone', 'Excluir zona DNS')}</span>
          <button
            type="button"
            className={styles.mmcWinCloseBtn}
            aria-label={t('Close', 'Fechar')}
            onClick={() => setDeleteZoneTarget(null)}
          >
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
            {t('Do you want to permanently remove the zone', 'Deseja remover permanentemente a zona')}{' '}
            <strong>{deleteZoneTarget?.name}</strong>?
          </Text>
          <div className={styles.mmcWinFooter}>
            <button
              type="button"
              className={styles.mmcWinBtn}
              disabled={submitting}
              onClick={() => void handleDeleteZone()}
            >
              {submitting ? t('Deleting...', 'Excluindo...') : t('Yes', 'Sim')}
            </button>
            <button
              type="button"
              className={styles.mmcWinBtn}
              onClick={() => setDeleteZoneTarget(null)}
            >
              {t('No', 'Não')}
            </button>
          </div>
        </div>
      </DraggableMmcWindow>

      {/* Janela MMC: Encaminhadores DNS (Forwarders) */}
      <DraggableMmcWindow
        open={forwardersDialogOpen}
        width="400px"
        onClose={() => setForwardersDialogOpen(false)}
      >
        <div className={styles.mmcWinTitleBar} data-mmc-titlebar="true">
          <span className={styles.mmcWinTitleText}>
            {t('DNS Forwarders (smb.conf)', 'Encaminhadores DNS (smb.conf)')}
          </span>
          <button
            type="button"
            className={styles.mmcWinCloseBtn}
            aria-label={t('Close', 'Fechar')}
            onClick={() => setForwardersDialogOpen(false)}
          >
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
            <Label htmlFor="dns-forwarders-input">
              {t(
                'External DNS servers (one IP per line or separated by space):',
                'Servidores DNS externos (um IP por linha ou separados por espaço):'
              )}
            </Label>
            <Textarea
              id="dns-forwarders-input"
              rows={4}
              placeholder={'1.1.1.1\n8.8.8.8'}
              value={forwardersText}
              onChange={(_, data) => setForwardersText(data.value)}
            />
          </div>
          <div className={styles.mmcWinFooter}>
            <button
              type="button"
              className={styles.mmcWinBtn}
              disabled={submitting}
              onClick={() => void handleSaveForwarders()}
            >
              {submitting ? t('Validating...', 'Validando...') : t('OK', 'OK')}
            </button>
            <button
              type="button"
              className={styles.mmcWinBtn}
              onClick={() => setForwardersDialogOpen(false)}
            >
              {t('Cancel', 'Cancelar')}
            </button>
          </div>
        </div>
      </DraggableMmcWindow>

      {/* Janela MMC: Teste de Resolução DNS */}
      <DraggableMmcWindow
        open={lookupDialogOpen}
        width="400px"
        onClose={() => setLookupDialogOpen(false)}
      >
        <div className={styles.mmcWinTitleBar} data-mmc-titlebar="true">
          <span className={styles.mmcWinTitleText}>
            {t('Test Name Resolution', 'Testar Resolução de Nomes')}
          </span>
          <button
            type="button"
            className={styles.mmcWinCloseBtn}
            aria-label={t('Close', 'Fechar')}
            onClick={() => setLookupDialogOpen(false)}
          >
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
            <label className={styles.mmcWinLabel} htmlFor="dns-lookup-query">
              {t('Hostname, FQDN or IPv4:', 'Hostname, FQDN ou IPv4:')}
            </label>
            <input
              id="dns-lookup-query"
              type="text"
              className={styles.mmcWinInput}
              placeholder="Ex.: dc01.empresa.local ou 192.168.1.10"
              value={lookupQuery}
              onChange={(e) => setLookupQuery(e.target.value)}
            />
          </div>
          <div className={styles.dialogField}>
            <Label htmlFor="dns-lookup-type">{t('Query type', 'Tipo de consulta')}</Label>
            <Dropdown
              id="dns-lookup-type"
              value={lookupType}
              selectedOptions={[lookupType]}
              onOptionSelect={(_, data) => {
                if (data.optionValue) {
                  setLookupType(data.optionValue as typeof lookupType);
                }
              }}
            >
              {(['A', 'CNAME', 'PTR', 'MX', 'TXT', 'NS', 'SRV'] as const).map((qt) => (
                <Option key={qt} value={qt}>
                  {qt}
                </Option>
              ))}
            </Dropdown>
          </div>
          {lookupAnswers !== null && (
            <MessageBar intent={lookupAnswers.length > 0 ? 'success' : 'warning'}>
              <MessageBarBody>
                {lookupAnswers.length > 0
                  ? lookupAnswers.join(' | ')
                  : t('No records returned.', 'Nenhum registro retornado.')}
              </MessageBarBody>
            </MessageBar>
          )}
          <div className={styles.mmcWinFooter}>
            <button
              type="button"
              className={styles.mmcWinBtn}
              disabled={submitting}
              onClick={() => void handleRunLookup()}
            >
              {submitting ? t('Querying...', 'Consultando...') : t('Run Test', 'Executar Teste')}
            </button>
            <button
              type="button"
              className={styles.mmcWinBtn}
              onClick={() => setLookupDialogOpen(false)}
            >
              {t('Close', 'Fechar')}
            </button>
          </div>
        </div>
      </DraggableMmcWindow>
    </div>
  );
}
