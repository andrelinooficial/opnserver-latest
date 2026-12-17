import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Button,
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
  tokens,
} from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  ArrowRight20Regular,
  ArrowUp20Regular,
  DismissCircle16Filled,
  Settings20Regular,
} from '@fluentui/react-icons';
import { ApiError } from '../../services/apiClient';
import { NETWORK_ROLLBACK_EVENT } from '../../components/NetworkRollbackBanner';
import {
  applyPreparedNetworkIpv4,
  cancelPreparedNetworkIpv4,
  confirmNetworkIpv4,
  fetchNetworkInterfaces,
  fetchPendingIpv4Rollback,
  prepareNetworkIpv4Config,
  rollbackNetworkIpv4,
  type NetworkInterfaceItem,
  type PreparedIpv4Summary,
} from '../../services/networkService';
import { useI18n } from '../../i18n/I18nContext';

interface ProtocolItem {
  id: string;
  label: string;
  labelEn: string;
  checked: boolean;
  description: string;
  descriptionEn: string;
  configurable?: boolean;
  disabled?: boolean;
}

const DEFAULT_PROTOCOLS: ProtocolItem[] = [
  {
    id: 'nested-virt',
    label: 'Virtualização de Rede Aninhada',
    labelEn: 'Nested Network Virtualization',
    checked: false,
    disabled: true,
    description:
      'Permite encaminhamento de pacotes de rede virtualizados entre interfaces virtuais e adaptadores físicos.',
    descriptionEn:
      'Enables virtualized network packet forwarding between virtual interfaces and physical adapters.',
  },
  {
    id: 'ipv4',
    label: 'Protocolo IP Versão 4 (TCP/IPv4)',
    labelEn: 'Internet Protocol Version 4 (TCP/IPv4)',
    checked: true,
    configurable: true,
    description:
      'Protocolo de Controle de Transmissão/IP. Protocolo padrão de rede de longa distância que possibilita a comunicação entre diversas redes interconectadas.',
    descriptionEn:
      'Transmission Control Protocol/Internet Protocol. The default wide area network protocol that provides communication across diverse interconnected networks.',
  },
  {
    id: 'ipv6',
    label: 'Protocolo IP Versão 6 (TCP/IPv6)',
    labelEn: 'Internet Protocol Version 6 (TCP/IPv6)',
    checked: false,
    disabled: true,
    description:
      'Protocolo de Internet versão 6 que fornece endereçamento estendido e roteamento moderno na rede.',
    descriptionEn:
      'Internet Protocol version 6 providing extended addressing and modern network routing.',
  },
  {
    id: 'lldp',
    label: 'Driver de Protocolo LLDP',
    labelEn: 'Microsoft LLDP Protocol Driver',
    checked: false,
    disabled: true,
    description:
      'Link Layer Discovery Protocol para descoberta de dispositivos e switches conectados na rede local.',
    descriptionEn:
      'Link Layer Discovery Protocol for discovering devices and switches connected to the local network.',
  },
];

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#ffffff',
  },
  addressRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    backgroundColor: tokens.colorNeutralBackground2,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  navButtons: {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
  },
  addressBar: {
    flex: 1,
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '0 10px',
    backgroundColor: '#ffffff',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  commandBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '6px 12px',
    backgroundColor: '#fafafa',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  content: {
    flex: 1,
    padding: '16px 20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
    overflowY: 'auto',
  },
  adaptersGrid: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '14px 28px',
    alignItems: 'flex-start',
  },
  adapterTile: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px',
    width: '268px',
    padding: '6px 8px',
    borderRadius: '2px',
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    fontFamily: 'Segoe UI, Tahoma, sans-serif',
    ':hover': {
      backgroundColor: '#E5F3FF',
      borderTopColor: '#CCE8FF',
      borderRightColor: '#CCE8FF',
      borderBottomColor: '#CCE8FF',
      borderLeftColor: '#CCE8FF',
    },
  },
  adapterTileSelected: {
    backgroundColor: '#CCE8FF',
    borderTopColor: '#99D1FF',
    borderRightColor: '#99D1FF',
    borderBottomColor: '#99D1FF',
    borderLeftColor: '#99D1FF',
    ':hover': {
      backgroundColor: '#CCE8FF',
    },
  },
  adapterIconWrap: {
    position: 'relative',
    width: '44px',
    height: '44px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  disconnectedBadge: {
    position: 'absolute',
    bottom: '0px',
    left: '0px',
    color: '#d13438',
    backgroundColor: '#ffffff',
    borderRadius: '50%',
  },
  adapterMeta: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1px',
    minWidth: 0,
    paddingTop: '1px',
  },
  adapterTitle: {
    fontSize: '13px',
    lineHeight: '16px',
    fontWeight: 400,
    color: '#111827',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  subText: {
    fontSize: '12px',
    lineHeight: '16px',
    color: '#6B7280',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  emptyState: {
    padding: '28px 16px',
    border: `1px dashed ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    textAlign: 'center',
    color: tokens.colorNeutralForeground3,
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  winDialogSurface: {
    position: 'fixed',
    padding: '0',
    borderRadius: '0',
    overflow: 'hidden',
    border: '1px solid #8f8f8f',
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.25)',
    backgroundColor: '#f0f0f0',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    fontSize: '12px',
    color: '#111827',
    maxWidth: 'calc(100vw - 24px)',
    width: 'min(386px, calc(100vw - 24px))',
  },
  winTitleBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: '30px',
    padding: '0 4px 0 10px',
    backgroundColor: '#f5f5f5',
    fontSize: '12px',
    fontWeight: 400,
    color: '#374151',
    cursor: 'grab',
    userSelect: 'none',
    touchAction: 'none',
  },
  winTitleLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    minWidth: 0,
  },
  winCloseBtn: {
    width: '28px',
    height: '24px',
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    fontSize: '13px',
    color: '#374151',
    borderRadius: '0',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    ':hover': {
      backgroundColor: '#e5e7eb',
      color: '#111827',
    },
  },
  winBody: {
    padding: '0',
    backgroundColor: '#f0f0f0',
    display: 'flex',
    flexDirection: 'column',
  },
  winTabsRow: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '2px',
    padding: '6px 10px 0',
    backgroundColor: '#f0f0f0',
    position: 'relative',
    zIndex: 2,
  },
  winTab: {
    height: '22px',
    padding: '0 10px',
    fontSize: '12px',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    border: '1px solid #d9d9d9',
    borderBottom: 'none',
    borderTopLeftRadius: '2px',
    borderTopRightRadius: '2px',
    backgroundColor: '#f5f5f5',
    color: '#374151',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    ':hover': {
      backgroundColor: '#ffffff',
    },
  },
  winTabActive: {
    height: '24px',
    backgroundColor: '#ffffff',
    color: '#111827',
    position: 'relative',
    top: '1px',
    borderBottom: '1px solid #ffffff',
  },
  winTabPanel: {
    margin: '0 10px',
    backgroundColor: '#ffffff',
    border: '1px solid #d9d9d9',
    padding: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  winLabel: {
    fontSize: '12px',
    color: '#111827',
    lineHeight: '16px',
  },
  winNicBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 8px',
    backgroundColor: '#f9f9f9',
    border: '1px solid #d9d9d9',
    borderRadius: '0',
    fontSize: '12px',
    color: '#111827',
  },
  winBtn: {
    minWidth: '74px',
    height: '24px',
    padding: '0 12px',
    fontSize: '12px',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    backgroundColor: '#e1e1e1',
    border: '1px solid #adadad',
    borderRadius: '2px',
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
      backgroundColor: '#e1e1e1',
      borderTopColor: '#cccccc',
      borderRightColor: '#cccccc',
      borderBottomColor: '#cccccc',
      borderLeftColor: '#cccccc',
      color: '#6b7280',
      cursor: 'default',
    },
  },
  winBtnPrimary: {
    boxShadow: 'none',
  },
  winProtocolList: {
    border: '1px solid #828790',
    borderRadius: '0',
    backgroundColor: '#ffffff',
    height: '130px',
    overflowY: 'auto',
    padding: '2px 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '1px',
  },
  winProtocolRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '3px 8px',
    fontSize: '12px',
    color: '#111827',
    cursor: 'pointer',
    userSelect: 'none',
    ':hover': {
      backgroundColor: '#e5f3ff',
    },
  },
  winProtocolRowSelected: {
    backgroundColor: '#cce8ff',
    ':hover': {
      backgroundColor: '#cce8ff',
    },
  },
  winProtocolRowDisabled: {
    opacity: 0.45,
    color: '#6b7280',
    cursor: 'not-allowed',
  },
  winFieldset: {
    border: '1px solid #d9d9d9',
    borderRadius: '0',
    padding: '10px',
    margin: '4px 0 0',
    position: 'relative',
  },
  winLegend: {
    fontSize: '12px',
    color: '#111827',
    padding: '0 4px',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
  },
  winIpRow: {
    display: 'grid',
    gridTemplateColumns: '1fr 142px',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '6px',
  },
  winOctetBox: {
    display: 'flex',
    alignItems: 'center',
    height: '22px',
    border: '1px solid #828790',
    borderRadius: '0',
    backgroundColor: '#ffffff',
    padding: '0 4px',
  },
  winOctetBoxDisabled: {
    borderTopColor: '#cccccc',
    borderRightColor: '#cccccc',
    borderBottomColor: '#cccccc',
    borderLeftColor: '#cccccc',
    backgroundColor: '#f0f0f0',
  },
  winOctetInput: {
    width: '28px',
    border: 'none',
    outline: 'none',
    textAlign: 'center',
    fontSize: '12px',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    backgroundColor: 'transparent',
    color: '#111827',
  },
  winFooter: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
    padding: '10px',
    backgroundColor: '#f0f0f0',
  },
});

function WinNetworkAdapterIcon({ connected }: { connected: boolean }) {
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
      {/* Monitor traseiro */}
      <path d="M13 6H31V20H13V6Z" fill="#DCE6F2" stroke="#5A6B82" strokeWidth="1.2" />
      <rect x="15" y="8" width="14" height="9.5" fill={connected ? '#3B82F6' : '#94A3B8'} />
      <rect x="20" y="20" width="4" height="2.5" fill="#78879A" />
      {/* Monitor frontal */}
      <path d="M5 10H24V24.5H5V10Z" fill="#EDF2F7" stroke="#475569" strokeWidth="1.2" />
      <rect x="7" y="12" width="15" height="10" fill={connected ? '#0078D4' : '#94A3B8'} />
      <rect x="12.5" y="24.5" width="4" height="2.5" fill="#64748B" />
      <rect x="9.5" y="27" width="10" height="1.8" rx="0.8" fill="#475569" />
      {/* Conector RJ45 + Cabo azul */}
      <path d="M30 33L39 27.5" stroke="#2B88D8" strokeWidth="3.2" strokeLinecap="round" />
      <rect
        x="17"
        y="29"
        width="13"
        height="8"
        rx="1.2"
        transform="rotate(-22 17 29)"
        fill="#E2E8F0"
        stroke="#475569"
        strokeWidth="1.1"
      />
      <rect
        x="19.5"
        y="30.5"
        width="5"
        height="4"
        transform="rotate(-22 19.5 30.5)"
        fill="#FBBF24"
      />
    </svg>
  );
}

function WinProtocolIcon({ active }: { active: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
      <rect x="2" y="11" width="12" height="2" fill={active ? '#16A34A' : '#9CA3AF'} />
      <rect x="7" y="4" width="2" height="7" fill={active ? '#16A34A' : '#9CA3AF'} />
      <rect x="5" y="2.5" width="6" height="3" rx="0.6" fill="#0078D4" />
    </svg>
  );
}

function WinIpv4OctetInput({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (next: string) => void;
}) {
  const styles = useStyles();
  const rawParts = value ? value.split('.') : ['', '', '', ''];
  const octets = [
    rawParts[0] ?? '',
    rawParts[1] ?? '',
    rawParts[2] ?? '',
    rawParts[3] ?? '',
  ];

  function updateOctet(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, '').slice(0, 3);
    const num = cleaned === '' ? '' : String(Math.min(255, Number(cleaned)));
    const next = [...octets];
    next[index] = num;
    const joined = next.every((o) => o === '') ? '' : next.join('.');
    onChange(joined);
  }

  return (
    <div
      className={`${styles.winOctetBox} ${
        disabled ? styles.winOctetBoxDisabled : ''
      }`}
    >
      {octets.map((octet, idx) => (
        <span key={idx} style={{ display: 'inline-flex', alignItems: 'center' }}>
          <input
            type="text"
            inputMode="numeric"
            disabled={disabled}
            value={octet}
            aria-label={`Octeto ${idx + 1}`}
            className={styles.winOctetInput}
            style={{ color: disabled ? '#9CA3AF' : '#111827' }}
            onChange={(e) => updateOctet(idx, e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text').trim();
              if (/^\d{1,3}(\.\d{1,3}){3}$/.test(pasted)) {
                e.preventDefault();
                onChange(pasted);
              }
            }}
          />
          {idx < 3 && (
            <span style={{ color: disabled ? '#9CA3AF' : '#4B5563', fontSize: '12px' }}>
              .
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

function DraggableWinWindow({
  open,
  title,
  icon,
  zIndex,
  initialOffset = 0,
  onFocus,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  icon?: ReactNode;
  zIndex: number;
  initialOffset?: number;
  onFocus: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      const width = 386;
      const x = Math.max(16, Math.round((window.innerWidth - width) / 2) + initialOffset);
      const y = Math.max(24, Math.round((window.innerHeight - 440) / 2) + initialOffset);
      setPos({ x, y });
    } else {
      setPos(null);
      setDragging(null);
    }
  }, [open, initialOffset]);

  useEffect(() => {
    if (!dragging) {
      return;
    }
    function handleMove(event: PointerEvent) {
      setDragging((prev) => {
        if (!prev) {
          return null;
        }
        const nextX = Math.max(
          8,
          Math.min(window.innerWidth - 394, prev.originX + (event.clientX - prev.startX))
        );
        const nextY = Math.max(
          8,
          Math.min(window.innerHeight - 80, prev.originY + (event.clientY - prev.startY))
        );
        setPos({ x: nextX, y: nextY });
        return prev;
      });
    }
    function handleUp() {
      setDragging(null);
    }
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [dragging !== null]);

  if (!open || !pos) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-label={title}
      className={styles.winDialogSurface}
      style={{ left: `${pos.x}px`, top: `${pos.y}px`, zIndex }}
      onPointerDown={onFocus}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        className={styles.winTitleBar}
        style={{ cursor: dragging ? 'grabbing' : 'grab' }}
        onPointerDown={(event) => {
          if (event.button !== 0 || (event.target as HTMLElement).closest('button')) {
            return;
          }
          event.preventDefault();
          onFocus();
          setDragging({
            startX: event.clientX,
            startY: event.clientY,
            originX: pos.x,
            originY: pos.y,
          });
        }}
      >
        <div className={styles.winTitleLeft}>
          {icon}
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {title}
          </span>
        </div>
        <button
          type="button"
          className={styles.winCloseBtn}
          aria-label="Fechar"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {children}
    </div>
  );
}

export function NetworkView() {
  const styles = useStyles();
  const [interfaces, setInterfaces] = useState<NetworkInterfaceItem[]>([]);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [adapterPropsTarget, setAdapterPropsTarget] =
    useState<NetworkInterfaceItem | null>(null);
  const [selectedProtocolId, setSelectedProtocolId] = useState<string>('ipv4');
  const [protocols, setProtocols] = useState<ProtocolItem[]>(DEFAULT_PROTOCOLS);
  const [adapterTab, setAdapterTab] = useState<'network' | 'sharing'>('network');

  const [ipv4DialogOpen, setIpv4DialogOpen] = useState(false);
  const [ipv4Tab, setIpv4Tab] = useState<'general' | 'alternate'>('general');
  const [topDialog, setTopDialog] = useState<'adapter' | 'ipv4' | 'confirm' | 'prepare'>('ipv4');
  const { language, t } = useI18n();
  const [preparedPlan, setPreparedPlan] = useState<{
    prepareToken: string;
    remainingSeconds: number;
    summary: PreparedIpv4Summary;
    applying?: boolean;
    redirectingTo?: string;
  } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    interfaceName: string;
    confirmToken: string;
    targetIp?: string;
    remainingSeconds: number;
    connectionLost?: boolean;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [ipMode, setIpMode] = useState<'dhcp' | 'static'>('dhcp');
  const [ipAddress, setIpAddress] = useState('');
  const [subnetMask, setSubnetMask] = useState('');
  const [gateway, setGateway] = useState('');
  const [dnsAuto, setDnsAuto] = useState(true);
  const [dnsPrimary, setDnsPrimary] = useState('');
  const [dnsSecondary, setDnsSecondary] = useState('');

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ipv4Error, setIpv4Error] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadInterfaces = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchNetworkInterfaces();
      setInterfaces(list);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Aguardando leitura das interfaces Linux via FastAPI (/api/network/interfaces).'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInterfaces();
    void fetchPendingIpv4Rollback()
      .then((res) => {
        if (res.pending && res.confirmToken && (res.remainingSeconds ?? 0) > 0) {
          setPendingConfirm({
            interfaceName: res.interface || 'rede',
            confirmToken: res.confirmToken,
            targetIp: res.targetIp || undefined,
            remainingSeconds: res.remainingSeconds ?? 120,
          });
          setTopDialog('confirm');
        }
      })
      .catch(() => {
        /* silencioso */
      });
  }, [loadInterfaces]);

  useEffect(() => {
    if (!pendingConfirm) {
      return;
    }
    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks += 1;
      if (ticks % 3 === 0) {
        void fetchPendingIpv4Rollback()
          .then((res) => {
            if (!res.pending) {
              setPendingConfirm(null);
              setStatusMessage(
                `A interface '${pendingConfirm.interfaceName}' retornou à configuração anterior.`
              );
              void loadInterfaces();
              return;
            }
            setPendingConfirm((prev) =>
              prev
                ? {
                    ...prev,
                    confirmToken: res.confirmToken || prev.confirmToken,
                    targetIp: res.targetIp || prev.targetIp,
                    remainingSeconds: res.remainingSeconds ?? prev.remainingSeconds,
                    connectionLost: false,
                  }
                : null
            );
          })
          .catch(() => {
            /* servidor temporariamente inacessível no IP antigo */
          });
      }

      setPendingConfirm((prev) => {
        if (!prev) return null;
        if (prev.remainingSeconds <= 1) {
          window.clearInterval(timer);
          setStatusMessage(
            `Tempo de confirmação esgotado. A interface '${prev.interfaceName}' foi revertida para a configuração anterior.`
          );
          void loadInterfaces();
          return null;
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pendingConfirm, loadInterfaces]);

  useEffect(() => {
    if (!preparedPlan || preparedPlan.applying || preparedPlan.redirectingTo) {
      return;
    }
    const timer = window.setInterval(() => {
      setPreparedPlan((prev) => {
        if (!prev || prev.applying || prev.redirectingTo) return prev;
        if (prev.remainingSeconds <= 1) {
          window.clearInterval(timer);
          setStatusMessage(
            'Tempo de confirmação (60s) esgotado. Nenhuma alteração de rede foi aplicada.'
          );
          return null;
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [preparedPlan]);

  const selectedInterface =
    interfaces.find((iface) => iface.name === selectedName) ?? null;

  const selectedProtocol =
    protocols.find((p) => p.id === selectedProtocolId) ?? protocols[1];

  function openAdapterProperties(iface: NetworkInterfaceItem) {
    setAdapterPropsTarget(iface);
    setTopDialog('adapter');
    setAdapterTab('network');
    setSelectedProtocolId('ipv4');
    setIpMode(iface.mode);
    setIpAddress(iface.ipAddress);
    setSubnetMask(iface.subnetMask || '255.255.255.0');
    setGateway(iface.gateway);
    setDnsAuto(iface.mode === 'dhcp');
    setDnsPrimary(iface.dnsPrimary);
    setDnsSecondary(iface.dnsSecondary);
    setIpv4Error(null);
    setStatusMessage(null);
  }

  function openIpv4Properties() {
    if (!adapterPropsTarget) {
      return;
    }
    setIpv4Error(null);
    setIpv4Tab('general');
    setIpv4DialogOpen(true);
    setTopDialog('ipv4');
  }

  function isValidIpv4(value: string): boolean {
    const parts = value.trim().split('.');
    if (parts.length !== 4) return false;
    return parts.every((p) => {
      if (!/^\d{1,3}$/.test(p)) return false;
      const num = Number(p);
      return num >= 0 && num <= 255;
    });
  }

  function isValidContiguousSubnetMask(value: string): boolean {
    if (!isValidIpv4(value)) return false;
    const parts = value.trim().split('.').map(Number);
    const mask =
      (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
    if (mask === 0 || mask > 0xfffffffc) return false;
    const inv = (~mask) >>> 0;
    return ((inv + 1) & inv) === 0;
  }

  async function handleSaveIpv4() {
    if (!adapterPropsTarget) {
      return;
    }
    setIpv4Error(null);

    if (ipMode === 'static') {
      if (!isValidIpv4(ipAddress)) {
        setIpv4Error('Informe um Endereço IPv4 válido (ex.: 192.168.1.10).');
        return;
      }
      if (!isValidContiguousSubnetMask(subnetMask)) {
        setIpv4Error(
          'Informe uma Máscara de sub-rede contígua válida entre /1 e /30 (ex.: 255.255.255.0).'
        );
        return;
      }
      if (gateway.trim() && !isValidIpv4(gateway)) {
        setIpv4Error('Informe um Gateway padrão IPv4 válido ou deixe em branco.');
        return;
      }
      if (gateway.trim() && !dnsPrimary.trim() && !dnsSecondary.trim()) {
        setIpv4Error(
          'Informe ao menos um Servidor DNS preferencial ao configurar IP estático com gateway (ex.: 1.1.1.1 ou o DNS da rede).'
        );
        return;
      }
    }

    if (!dnsAuto) {
      if (dnsPrimary.trim() && !isValidIpv4(dnsPrimary)) {
        setIpv4Error('Servidor DNS preferencial inválido.');
        return;
      }
      if (dnsSecondary.trim() && !isValidIpv4(dnsSecondary)) {
        setIpv4Error('Servidor DNS alternativo inválido.');
        return;
      }
    }

    const targetIfaceName = adapterPropsTarget.name;
    setSaving(true);
    try {
      const res = await prepareNetworkIpv4Config(targetIfaceName, {
        mode: ipMode,
        ipAddress: ipAddress.trim(),
        subnetMask: subnetMask.trim(),
        gateway: gateway.trim(),
        dnsAuto,
        dnsPrimary: dnsPrimary.trim(),
        dnsSecondary: dnsSecondary.trim(),
      });
      setIpv4DialogOpen(false);
      setAdapterPropsTarget(null);
      setPreparedPlan({
        prepareToken: res.prepareToken,
        remainingSeconds: res.timeoutSeconds || 60,
        summary: res.summary,
      });
      setTopDialog('prepare');
    } catch (err) {
      setIpv4Error(
        err instanceof Error
          ? err.message
          : 'Não foi possível validar as configurações de rede. Revise os parâmetros.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmPreparedApply() {
    if (!preparedPlan) return;
    const { prepareToken, summary } = preparedPlan;
    const newIp = summary.mode === 'static' ? summary.ipAddress : '';
    const shouldRedirect = Boolean(newIp && newIp !== window.location.hostname);
    const port = window.location.port ? `:${window.location.port}` : '';
    const targetUrl = shouldRedirect
      ? `${window.location.protocol}//${newIp}${port}/`
      : '';

    setPreparedPlan((prev) => (prev ? { ...prev, applying: true } : null));
    try {
      const res = await applyPreparedNetworkIpv4(prepareToken);
      if (shouldRedirect && targetUrl) {
        setPreparedPlan((prev) =>
          prev ? { ...prev, applying: false, redirectingTo: targetUrl } : null
        );
        window.setTimeout(() => {
          window.location.assign(targetUrl);
        }, 1200);
        return;
      }

      setPreparedPlan(null);
      if (res.rollbackTimeoutSeconds > 0 && res.confirmToken) {
        setPendingConfirm({
          interfaceName: summary.interface,
          confirmToken: res.confirmToken,
          targetIp: res.targetIp || undefined,
          remainingSeconds: res.rollbackTimeoutSeconds,
        });
        setTopDialog('confirm');
        window.dispatchEvent(new Event(NETWORK_ROLLBACK_EVENT));
      } else {
        setStatusMessage(res.detail);
      }
      await loadInterfaces();
    } catch (err) {
      // Qualquer resposta HTTP de erro (4xx ou 5xx) significa que o backend respondeu
      // e não deve haver redirecionamento cego para o novo IP.
      if (err instanceof ApiError) {
        setStatusMessage(err.message);
        setPreparedPlan(null);
        await loadInterfaces();
        return;
      }

      // Somente em falha de transporte (socket derrubado pela troca de IP em andamento)
      // redireciona o navegador para o novo endereço, onde o banner global pedirá confirmação.
      if (shouldRedirect && targetUrl) {
        setPreparedPlan((prev) =>
          prev ? { ...prev, applying: false, redirectingTo: targetUrl } : null
        );
        window.setTimeout(() => {
          window.location.assign(targetUrl);
        }, 1800);
      } else {
        setPreparedPlan(null);
        setStatusMessage(
          `Conexão interrompida durante a alteração em '${summary.interface}'. Verifique o status atual da interface.`
        );
        await loadInterfaces();
      }
    }
  }

  async function handleCancelPreparedApply() {
    if (!preparedPlan) return;
    const token = preparedPlan.prepareToken;
    setPreparedPlan(null);
    setStatusMessage('Alteração cancelada. Nenhuma configuração de rede foi modificada.');
    try {
      await cancelPreparedNetworkIpv4(token);
    } catch {
      /* silencioso */
    }
  }

  async function handleConfirmChanges() {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    try {
      const res = await confirmNetworkIpv4(pendingConfirm.confirmToken);
      setStatusMessage(res.detail);
      setPendingConfirm(null);
      await loadInterfaces();
    } catch (err) {
      setStatusMessage(
        err instanceof Error
          ? err.message
          : 'O tempo de confirmação expirou e a rede foi revertida.'
      );
      setPendingConfirm(null);
      await loadInterfaces();
    } finally {
      setConfirmBusy(false);
    }
  }

  async function handleRevertNow() {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    try {
      const res = await rollbackNetworkIpv4(pendingConfirm.confirmToken);
      setStatusMessage(res.detail);
      setPendingConfirm(null);
      await loadInterfaces();
    } catch (err) {
      setStatusMessage(
        err instanceof Error
          ? err.message
          : 'Não foi possível reverter manualmente; aguarde o rollback automático.'
      );
      setPendingConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  return (
    <div className={styles.root}>
      {/* Barra superior estilo Windows Conexões de Rede */}
      <div className={styles.addressRow}>
        <div className={styles.navButtons}>
          <Button size="small" appearance="subtle" icon={<ArrowLeft20Regular />} disabled />
          <Button size="small" appearance="subtle" icon={<ArrowRight20Regular />} disabled />
          <Button size="small" appearance="subtle" icon={<ArrowUp20Regular />} disabled />
          <Button
            size="small"
            appearance="subtle"
            icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
            aria-label={t('Refresh adapters', 'Atualizar interfaces')}
            onClick={() => void loadInterfaces()}
          />
        </div>

        <div className={styles.addressBar}>
          <img
            src="/icons/Network/network-switch.svg"
            alt={t('Network', 'Rede')}
            style={{ width: '16px', height: '16px' }}
          />
          <Text size={200}>
            {t(
              'Control Panel > Network and Internet > Network Connections',
              'Painel de Controle > Rede e Internet > Conexões de Rede'
            )}
          </Text>
        </div>
      </div>

      {/* Barra de ações */}
      <div className={styles.commandBar}>
        <Button
          size="small"
          appearance="subtle"
          icon={<Settings20Regular />}
          disabled={!selectedInterface}
          onClick={() => {
            if (selectedInterface) {
              openAdapterProperties(selectedInterface);
            }
          }}
        >
          {t('Properties', 'Propriedades')}
        </Button>

        <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
          {t(
            'Right-click a network adapter and select Properties',
            'Clique com o botão direito em uma interface e selecione Propriedades'
          )}
        </Text>
      </div>

      <main className={styles.content}>
        {error && (
          <MessageBar intent="warning">
            <MessageBarBody>{error}</MessageBarBody>
          </MessageBar>
        )}

        {statusMessage && (
          <MessageBar intent="info">
            <MessageBarBody>{statusMessage}</MessageBarBody>
          </MessageBar>
        )}

        {interfaces.length > 0 ? (
          <div className={styles.adaptersGrid}>
            {interfaces.map((iface) => (
              <Menu key={iface.name} openOnContext>
                <MenuTrigger disableButtonEnhancement>
                  <button
                    type="button"
                    className={`${styles.adapterTile} ${
                      selectedName === iface.name
                        ? styles.adapterTileSelected
                        : ''
                    }`}
                    onClick={() => setSelectedName(iface.name)}
                    onDoubleClick={() => openAdapterProperties(iface)}
                  >
                    <div className={styles.adapterIconWrap}>
                      <WinNetworkAdapterIcon connected={iface.connected} />
                      {!iface.connected && (
                        <DismissCircle16Filled
                          className={styles.disconnectedBadge}
                        />
                      )}
                    </div>
                    <div className={styles.adapterMeta}>
                      <span className={styles.adapterTitle}>{iface.name}</span>
                      <span className={styles.subText}>
                        {iface.connected
                          ? iface.ipAddress || t('Connected', 'Conectado')
                          : t('Not connected', 'Não conectado')}
                      </span>
                      <span className={styles.subText}>
                        {iface.driver || iface.macAddress}
                      </span>
                    </div>
                  </button>
                </MenuTrigger>
                <MenuPopover className="opn-mmc-menu-popover">
                  <MenuList>
                    <MenuItem
                      icon={<Settings20Regular />}
                      onClick={() => openAdapterProperties(iface)}
                    >
                      {t('Properties', 'Propriedades')}
                    </MenuItem>
                    <MenuItem
                      icon={<ArrowClockwise20Regular />}
                      onClick={() => void loadInterfaces()}
                    >
                      {t('Refresh', 'Atualizar')}
                    </MenuItem>
                  </MenuList>
                </MenuPopover>
              </Menu>
            ))}
          </div>
        ) : (
          <div className={styles.emptyState}>
            <Text weight="semibold" size={200}>
              {t('No Linux network interfaces loaded', 'Nenhuma interface de rede Linux carregada')}
            </Text>
            <Text size={200}>
              {t(
                'Ubuntu Server 26.04 interfaces (e.g. eth0, ens33) will be listed here via /api/network/interfaces.',
                'As interfaces reais do Ubuntu Server 26.04 (ex.: eth0, ens33) serão listadas aqui via /api/network/interfaces.'
              )}
            </Text>
          </div>
        )}
      </main>

      {/* JANELA 1: Propriedades de <interface> (arrastável, sem escurecer o fundo) */}
      <DraggableWinWindow
        open={adapterPropsTarget !== null}
        title={`${adapterPropsTarget?.name ?? ''} ${t('Properties', 'Propriedades')}`}
        icon={<WinProtocolIcon active />}
        zIndex={topDialog === 'adapter' ? 1260 : 1240}
        initialOffset={-18}
        onFocus={() => setTopDialog('adapter')}
        onClose={() => {
          setIpv4DialogOpen(false);
          setAdapterPropsTarget(null);
        }}
      >
        <div className={styles.winBody}>
            <div className={styles.winTabsRow}>
              <button
                type="button"
                className={`${styles.winTab} ${
                  adapterTab === 'network' ? styles.winTabActive : ''
                }`}
                onClick={() => setAdapterTab('network')}
              >
                {t('Networking', 'Rede')}
              </button>
              <button
                type="button"
                className={`${styles.winTab} ${
                  adapterTab === 'sharing' ? styles.winTabActive : ''
                }`}
                onClick={() => setAdapterTab('sharing')}
              >
                {t('Sharing', 'Compartilhamento')}
              </button>
            </div>

            {adapterTab === 'network' ? (
              <div className={styles.winTabPanel}>
                <span className={styles.winLabel}>
                  {t('Connect using:', 'Conectar-se usando:')}
                </span>

                <div className={styles.winNicBox}>
                  <WinProtocolIcon active />
                  <span>
                    {adapterPropsTarget?.driver || 'Linux Network Adapter'}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className={styles.winBtn}
                    onClick={() => openIpv4Properties()}
                  >
                    {t('Configure...', 'Configurar...')}
                  </button>
                </div>

                <span className={styles.winLabel}>
                  {t('This connection uses the following items:', 'Esta conexão utiliza os seguintes itens:')}
                </span>

                <div className={styles.winProtocolList}>
                  {protocols.map((proto) => {
                    const isSelected = proto.id === selectedProtocolId;
                    const isDisabled = Boolean(proto.disabled);
                    return (
                      <div
                        key={proto.id}
                        aria-disabled={isDisabled}
                        className={`${styles.winProtocolRow} ${
                          isSelected ? styles.winProtocolRowSelected : ''
                        } ${isDisabled ? styles.winProtocolRowDisabled : ''}`}
                        onClick={() => {
                          if (!isDisabled) {
                            setSelectedProtocolId(proto.id);
                          }
                        }}
                        onDoubleClick={() => {
                          if (!isDisabled && proto.configurable) {
                            openIpv4Properties();
                          }
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={proto.checked}
                          disabled={isDisabled}
                          onChange={(e) => {
                            e.stopPropagation();
                            if (isDisabled) return;
                            setProtocols((prev) =>
                              prev.map((item) =>
                                item.id === proto.id
                                  ? { ...item, checked: !item.checked }
                                  : item
                              )
                            );
                          }}
                        />
                        <WinProtocolIcon active={proto.checked && !isDisabled} />
                        <span>{language === 'pt-BR' ? proto.label : proto.labelEn}</span>
                      </div>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <button type="button" className={styles.winBtn} disabled>
                    {t('Install...', 'Instalar...')}
                  </button>
                  <button type="button" className={styles.winBtn} disabled>
                    {t('Uninstall', 'Desinstalar')}
                  </button>
                  <button
                    type="button"
                    className={styles.winBtn}
                    disabled={!selectedProtocol.configurable}
                    onClick={() => openIpv4Properties()}
                  >
                    {t('Properties', 'Propriedades')}
                  </button>
                </div>

                <fieldset className={styles.winFieldset}>
                  <legend className={styles.winLegend}>{t('Description', 'Descrição')}</legend>
                  <span className={styles.winLabel}>
                    {language === 'pt-BR'
                      ? selectedProtocol.description
                      : selectedProtocol.descriptionEn}
                  </span>
                </fieldset>
              </div>
            ) : (
              <div className={styles.winTabPanel}>
                <span className={styles.winLabel}>
                  Interface Linux: <strong>{adapterPropsTarget?.name}</strong>
                </span>
                <span className={styles.winLabel}>
                  MAC: {adapterPropsTarget?.macAddress || '—'}
                </span>
                <span className={styles.winLabel}>
                  IPv4 atual: {adapterPropsTarget?.ipAddress || 'Não atribuído'}
                </span>
                <span className={styles.winLabel}>
                  Gateway: {adapterPropsTarget?.gateway || '—'}
                </span>
              </div>
            )}

            {ipv4Error && (
              <div style={{ display: 'none' }} />
            )}

            <div className={styles.winFooter}>
              <button
                type="button"
                className={`${styles.winBtn} ${styles.winBtnPrimary}`}
                onClick={() => setAdapterPropsTarget(null)}
              >
                OK
              </button>
              <button
                type="button"
                className={styles.winBtn}
                onClick={() => setAdapterPropsTarget(null)}
              >
                {t('Cancel', 'Cancelar')}
              </button>
            </div>
          </div>
      </DraggableWinWindow>

      {/* JANELA 2: Propriedades de Protocolo IP Versão 4 (TCP/IPv4) (arrastável, sem escurecer o fundo) */}
      <DraggableWinWindow
        open={ipv4DialogOpen}
        title={t(
          'Internet Protocol Version 4 (TCP/IPv4) Properties',
          'Propriedades de Protocolo IP Versão 4 (TCP/IPv4)'
        )}
        zIndex={topDialog === 'ipv4' ? 1260 : 1240}
        initialOffset={18}
        onFocus={() => setTopDialog('ipv4')}
        onClose={() => setIpv4DialogOpen(false)}
      >
        <div className={styles.winBody}>
            <div className={styles.winTabsRow}>
              <button
                type="button"
                className={`${styles.winTab} ${
                  ipv4Tab === 'general' ? styles.winTabActive : ''
                }`}
                onClick={() => setIpv4Tab('general')}
              >
                {t('General', 'Geral')}
              </button>
              <button
                type="button"
                className={`${styles.winTab} ${
                  ipv4Tab === 'alternate' ? styles.winTabActive : ''
                }`}
                onClick={() => setIpv4Tab('alternate')}
              >
                {t('Alternate Configuration', 'Configuração alternativa')}
              </button>
            </div>

            {ipv4Tab === 'general' ? (
              <div className={styles.winTabPanel}>
                <span className={styles.winLabel}>
                  {t(
                    'You can get IP settings assigned automatically if your network supports this capability. Otherwise, you need to ask your network administrator for the appropriate IP settings.',
                    'As configurações IP podem ser atribuídas automaticamente se a rede oferecer suporte a esse recurso. Caso contrário, você precisa solicitar ao administrador de rede as configurações IP adequadas.'
                  )}
                </span>

                <label
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}
                >
                  <input
                    type="radio"
                    name="ipMode"
                    checked={ipMode === 'dhcp'}
                    onChange={() => setIpMode('dhcp')}
                  />
                  <span className={styles.winLabel}>
                    {t('Obtain an IP address automatically', 'Obter um endereço IP automaticamente')}
                  </span>
                </label>

                <fieldset className={styles.winFieldset}>
                  <legend className={styles.winLegend}>
                    <input
                      type="radio"
                      name="ipMode"
                      checked={ipMode === 'static'}
                      onChange={() => {
                        setIpMode('static');
                        setDnsAuto(false);
                        if (!dnsPrimary && adapterPropsTarget?.dnsPrimary) {
                          setDnsPrimary(adapterPropsTarget.dnsPrimary);
                        }
                        if (!dnsSecondary && adapterPropsTarget?.dnsSecondary) {
                          setDnsSecondary(adapterPropsTarget.dnsSecondary);
                        }
                      }}
                    />
                    <span>{t('Use the following IP address:', 'Usar o seguinte endereço IP:')}</span>
                  </legend>

                  <div className={styles.winIpRow}>
                    <span
                      className={styles.winLabel}
                      style={{ color: ipMode !== 'static' ? '#6B7280' : '#111827' }}
                    >
                      {t('IP address:', 'Endereço IP:')}
                    </span>
                    <WinIpv4OctetInput
                      value={ipAddress}
                      disabled={ipMode !== 'static'}
                      onChange={setIpAddress}
                    />
                  </div>
                  <div className={styles.winIpRow}>
                    <span
                      className={styles.winLabel}
                      style={{ color: ipMode !== 'static' ? '#6B7280' : '#111827' }}
                    >
                      {t('Subnet mask:', 'Máscara de sub-rede:')}
                    </span>
                    <WinIpv4OctetInput
                      value={subnetMask}
                      disabled={ipMode !== 'static'}
                      onChange={setSubnetMask}
                    />
                  </div>
                  <div className={styles.winIpRow} style={{ marginBottom: 0 }}>
                    <span
                      className={styles.winLabel}
                      style={{ color: ipMode !== 'static' ? '#6B7280' : '#111827' }}
                    >
                      {t('Default gateway:', 'Gateway padrão:')}
                    </span>
                    <WinIpv4OctetInput
                      value={gateway}
                      disabled={ipMode !== 'static'}
                      onChange={setGateway}
                    />
                  </div>
                </fieldset>

                <label
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', marginTop: '4px' }}
                >
                  <input
                    type="radio"
                    name="dnsMode"
                    disabled={ipMode === 'static'}
                    checked={dnsAuto}
                    onChange={() => setDnsAuto(true)}
                  />
                  <span
                    className={styles.winLabel}
                    style={{ color: ipMode === 'static' ? '#6B7280' : '#111827' }}
                  >
                    {t(
                      'Obtain DNS server address automatically',
                      'Obter o endereço dos servidores DNS automaticamente'
                    )}
                  </span>
                </label>

                <fieldset className={styles.winFieldset}>
                  <legend className={styles.winLegend}>
                    <input
                      type="radio"
                      name="dnsMode"
                      checked={!dnsAuto}
                      onChange={() => setDnsAuto(false)}
                    />
                    <span>
                      {t(
                        'Use the following DNS server addresses:',
                        'Usar os seguintes endereços de servidor DNS:'
                      )}
                    </span>
                  </legend>

                  <div className={styles.winIpRow}>
                    <span
                      className={styles.winLabel}
                      style={{ color: dnsAuto ? '#6B7280' : '#111827' }}
                    >
                      {t('Preferred DNS server:', 'Servidor DNS preferencial:')}
                    </span>
                    <WinIpv4OctetInput
                      value={dnsPrimary}
                      disabled={dnsAuto}
                      onChange={setDnsPrimary}
                    />
                  </div>
                  <div className={styles.winIpRow} style={{ marginBottom: 0 }}>
                    <span
                      className={styles.winLabel}
                      style={{ color: dnsAuto ? '#6B7280' : '#111827' }}
                    >
                      {t('Alternate DNS server:', 'Servidor DNS alternativo:')}
                    </span>
                    <WinIpv4OctetInput
                      value={dnsSecondary}
                      disabled={dnsAuto}
                      onChange={setDnsSecondary}
                    />
                  </div>
                </fieldset>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginTop: '4px',
                  }}
                >
                  <label
                    aria-disabled="true"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      cursor: 'not-allowed',
                      opacity: 0.45,
                      color: '#6B7280',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={false}
                      disabled
                    />
                    <span className={styles.winLabel}>
                      {t('Validate settings upon exit', 'Validar configurações na saída')}
                    </span>
                  </label>
                  <button type="button" className={styles.winBtn} disabled>
                    {t('Advanced...', 'Avançado...')}
                  </button>
                </div>
              </div>
            ) : (
              <div className={styles.winTabPanel}>
                <span className={styles.winLabel}>
                  {t(
                    'If this server cannot obtain an IP address via DHCP, OPNServer validates connectivity before applying changes to',
                    'Caso o servidor não consiga obter endereço via DHCP, o OPNServer valida a conectividade antes de aplicar alterações em'
                  )}{' '}
                  <strong>{adapterPropsTarget?.name}</strong>.
                </span>
              </div>
            )}

            {ipv4Error && (
              <div style={{ display: 'none' }} />
            )}

            <div className={styles.winFooter}>
              <button
                type="button"
                className={`${styles.winBtn} ${styles.winBtnPrimary}`}
                disabled={saving}
                onClick={() => void handleSaveIpv4()}
              >
                {saving ? t('Validating...', 'Validando...') : 'OK'}
              </button>
              <button
                type="button"
                className={styles.winBtn}
                onClick={() => setIpv4DialogOpen(false)}
              >
                {t('Cancel', 'Cancelar')}
              </button>
            </div>
          </div>
      </DraggableWinWindow>

      {/* JANELA DE ERRO (estilo caixa de diálogo clássica do Windows) */}
      <DraggableWinWindow
        open={Boolean(ipv4Error)}
        title={t('Internet Protocol Version 4 (TCP/IPv4) — Error', 'Propriedades de TCP/IPv4 — Erro')}
        zIndex={1320}
        initialOffset={36}
        onFocus={() => undefined}
        onClose={() => setIpv4Error(null)}
      >
        <div className={styles.winBody}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '12px 12px 2px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                backgroundColor: '#DC2626',
                border: '1px solid #991B1B',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '16px',
                lineHeight: 1,
                flexShrink: 0,
              }}
            >
              ✕
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                {t('Invalid network configuration', 'Configuração de rede inválida')}
              </span>
              <span className={styles.winLabel} style={{ lineHeight: 1.45 }}>
                {ipv4Error}
              </span>
            </div>
          </div>

          <div className={styles.winFooter}>
            <button
              type="button"
              className={`${styles.winBtn} ${styles.winBtnPrimary}`}
              onClick={() => setIpv4Error(null)}
            >
              OK
            </button>
          </div>
        </div>
      </DraggableWinWindow>

      {/* JANELA 3A: Validação concluída — Confirmação prévia de 60s antes de aplicar */}
      <DraggableWinWindow
        open={Boolean(preparedPlan)}
        title={t('Validate and Apply Network Settings', 'Validar e aplicar configuração de rede')}
        zIndex={topDialog === 'prepare' ? 1290 : 1235}
        initialOffset={20}
        onFocus={() => setTopDialog('prepare')}
        onClose={() => {
          if (!preparedPlan?.applying && !preparedPlan?.redirectingTo) {
            void handleCancelPreparedApply();
          }
        }}
      >
        <div className={styles.winBody}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '12px 12px 2px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                backgroundColor: '#DCFCE7',
                border: '1px solid #16A34A',
                color: '#15803D',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '15px',
                flexShrink: 0,
              }}
            >
              ✓
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '300px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                {preparedPlan?.redirectingTo
                  ? t('Settings applied! Redirecting...', 'Configuração aplicada! Redirecionando...')
                  : t(
                      'Network validation passed! Do you want to apply these settings?',
                      'Teste de rede aprovado! Deseja aplicar esta configuração?'
                    )}
              </span>
              <div
                style={{
                  backgroundColor: '#F9FAFB',
                  border: '1px solid #E5E7EB',
                  padding: '8px 10px',
                  fontSize: '12px',
                  lineHeight: 1.5,
                  color: '#1F2937',
                }}
              >
                <div>
                  <strong>{t('Adapter:', 'Interface:')}</strong> {preparedPlan?.summary.interface}
                </div>
                <div>
                  <strong>{t('Mode:', 'Modo:')}</strong>{' '}
                  {preparedPlan?.summary.mode === 'static'
                    ? t('Static IP (Manual)', 'IP Fixo (Estático)')
                    : t('Obtain IP automatically (DHCP)', 'DHCP Automático')}
                </div>
                {preparedPlan?.summary.mode === 'static' && (
                  <>
                    <div>
                      <strong>{t('IPv4 Address:', 'IPv4:')}</strong>{' '}
                      {preparedPlan.summary.ipAddress} / {preparedPlan.summary.subnetMask}
                    </div>
                    <div>
                      <strong>{t('Default gateway:', 'Gateway:')}</strong>{' '}
                      {preparedPlan.summary.gateway || t('Not set', 'Não definido')}
                    </div>
                  </>
                )}
                <div>
                  <strong>DNS:</strong>{' '}
                  {preparedPlan?.summary.dnsAuto
                    ? t('Automatic (DHCP)', 'Automático (DHCP)')
                    : preparedPlan?.summary.dnsServers.join(', ') || t('Not set', 'Não definido')}
                </div>
              </div>
              {preparedPlan?.redirectingTo ? (
                <span className={styles.winLabel} style={{ color: '#0369A1' }}>
                  {t('Redirecting automatically to', 'Redirecionando automaticamente para')}{' '}
                  <strong>{preparedPlan.redirectingTo}</strong>...
                </span>
              ) : (
                <span className={styles.winLabel}>
                  {t('Confirm within', 'Confirme em até')}{' '}
                  <strong>
                    {preparedPlan?.remainingSeconds ?? 60} {t('seconds', 'segundos')}
                  </strong>
                  .{' '}
                  {t(
                    'If you cancel or time expires, current network settings remain unchanged.',
                    'Se cancelar ou o tempo esgotar, a rede atual permanecerá inalterada.'
                  )}
                </span>
              )}
            </div>
          </div>

          <div className={styles.winFooter}>
            <button
              type="button"
              className={`${styles.winBtn} ${styles.winBtnPrimary}`}
              disabled={Boolean(preparedPlan?.applying || preparedPlan?.redirectingTo)}
              onClick={() => void handleConfirmPreparedApply()}
            >
              {preparedPlan?.applying
                ? t('Applying...', 'Aplicando...')
                : preparedPlan?.redirectingTo
                ? t('Redirecting...', 'Redirecionando...')
                : preparedPlan?.summary.mode === 'static' &&
                  preparedPlan.summary.ipAddress !== window.location.hostname
                ? t('Apply and Redirect', 'Aplicar e Redirecionar')
                : t('Apply Changes', 'Aplicar alterações')}
            </button>
            <button
              type="button"
              className={styles.winBtn}
              disabled={Boolean(preparedPlan?.applying || preparedPlan?.redirectingTo)}
              onClick={() => void handleCancelPreparedApply()}
            >
              {t('Cancel', 'Cancelar')}
            </button>
          </div>
        </div>
      </DraggableWinWindow>

      {/* JANELA 3: Confirmar alterações de rede (estilo Windows "Manter alterações") */}
      <DraggableWinWindow
        open={Boolean(pendingConfirm)}
        title="Confirmar alterações de rede"
        zIndex={topDialog === 'confirm' ? 1280 : 1230}
        initialOffset={28}
        onFocus={() => setTopDialog('confirm')}
        onClose={() => void handleRevertNow()}
      >
        <div className={styles.winBody}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', padding: '12px 12px 2px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                backgroundColor: '#FFF4CE',
                border: '1px solid #F59E0B',
                color: '#B45309',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '16px',
                flexShrink: 0,
              }}
            >
              !
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#111827' }}>
                Deseja manter estas configurações de rede?
              </span>
              <span className={styles.winLabel}>
                As alterações foram aplicadas na interface{' '}
                <strong>{pendingConfirm?.interfaceName}</strong>.
              </span>
              {pendingConfirm?.connectionLost && (
                <span className={styles.winLabel} style={{ color: '#92400E' }}>
                  A conexão com o endereço anterior ({window.location.hostname}) foi interrompida após
                  a troca de IP.{' '}
                  {pendingConfirm.targetIp &&
                  pendingConfirm.targetIp !== window.location.hostname
                    ? `Acesse o novo endereço (${pendingConfirm.targetIp}) para confirmar as alterações; se não houver acesso, aguarde o retorno automático.`
                    : 'Se o novo IP estiver acessível, confirme pelo novo endereço; caso contrário, aguarde o retorno automático.'}
                </span>
              )}
              <span className={styles.winLabel}>
                Se você perdeu acesso ao servidor ou não confirmar, as configurações
                anteriores serão restauradas automaticamente em{' '}
                <strong>{pendingConfirm?.remainingSeconds ?? 0} segundos</strong>.
              </span>
            </div>
          </div>

          <div className={styles.winFooter}>
            {pendingConfirm?.targetIp &&
              pendingConfirm.targetIp !== window.location.hostname && (
                <button
                  type="button"
                  className={`${styles.winBtn} ${pendingConfirm.connectionLost ? styles.winBtnPrimary : ''}`}
                  disabled={confirmBusy}
                  onClick={() => {
                    const port = window.location.port ? `:${window.location.port}` : '';
                    window.location.assign(
                      `${window.location.protocol}//${pendingConfirm.targetIp}${port}/`
                    );
                  }}
                >
                  Acessar novo IP ({pendingConfirm.targetIp})
                </button>
              )}
            {!pendingConfirm?.connectionLost && (
              <button
                type="button"
                className={`${styles.winBtn} ${styles.winBtnPrimary}`}
                disabled={confirmBusy}
                onClick={() => void handleConfirmChanges()}
              >
                {confirmBusy ? 'Confirmando...' : 'Manter alterações'}
              </button>
            )}
            <button
              type="button"
              className={styles.winBtn}
              disabled={confirmBusy}
              onClick={() => void handleRevertNow()}
            >
              Reverter agora
            </button>
          </div>
        </div>
      </DraggableWinWindow>
    </div>
  );
}
