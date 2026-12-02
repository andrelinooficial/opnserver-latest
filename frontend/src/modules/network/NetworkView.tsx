import { useCallback, useEffect, useState } from 'react';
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
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  Radio,
  RadioGroup,
  Spinner,
  Tab,
  TabList,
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
import {
  applyNetworkIpv4Config,
  fetchNetworkInterfaces,
  type NetworkInterfaceItem,
} from '../../services/networkService';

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
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
    gap: '12px',
  },
  adapterTile: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '12px',
    padding: '10px 12px',
    borderRadius: tokens.borderRadiusMedium,
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    ':hover': {
      backgroundColor: '#eef4fb',
      borderTopColor: '#cce4f7',
      borderRightColor: '#cce4f7',
      borderBottomColor: '#cce4f7',
      borderLeftColor: '#cce4f7',
    },
  },
  adapterTileSelected: {
    backgroundColor: '#e5f1fb',
    borderTopColor: '#0078d4',
    borderRightColor: '#0078d4',
    borderBottomColor: '#0078d4',
    borderLeftColor: '#0078d4',
  },
  adapterIconWrap: {
    position: 'relative',
    width: '40px',
    height: '40px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  adapterIconImg: {
    width: '36px',
    height: '36px',
    objectFit: 'contain',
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
    gap: '2px',
    minWidth: 0,
  },
  subText: {
    color: tokens.colorNeutralForeground3,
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
  groupBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '10px 12px',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: '#fafafa',
  },
  ipRow: {
    display: 'grid',
    gridTemplateColumns: '170px 1fr',
    alignItems: 'center',
    gap: '10px',
  },
});

function WinNetworkAdapterIcon({ connected }: { connected: boolean }) {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
      {/* Monitor */}
      <rect x="7" y="4" width="26" height="19" rx="2" fill="#2B579A" stroke="#1E3F73" strokeWidth="1.2" />
      <rect x="9.5" y="6.5" width="21" height="14" rx="1" fill={connected ? '#50B0F0' : '#94A3B8'} />
      {/* Suporte */}
      <rect x="17" y="23" width="6" height="4" fill="#6B7280" />
      <rect x="13" y="26.5" width="14" height="2.2" rx="1" fill="#4B5563" />
      {/* Cabo de rede / placa */}
      <path d="M4 33H36" stroke="#64748B" strokeWidth="2.2" strokeLinecap="round" />
      <rect x="14" y="30.5" width="12" height="5" rx="1" fill="#9CA3AF" stroke="#4B5563" strokeWidth="1" />
      <circle cx="17" cy="33" r="1.1" fill={connected ? '#22C55E' : '#94A3B8'} />
    </svg>
  );
}

export function NetworkView() {
  const styles = useStyles();
  const [interfaces, setInterfaces] = useState<NetworkInterfaceItem[]>([]);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [editingInterface, setEditingInterface] =
    useState<NetworkInterfaceItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Estado do formulário IPv4 estilo Windows
  const [ipMode, setIpMode] = useState<'dhcp' | 'static'>('dhcp');
  const [ipAddress, setIpAddress] = useState('');
  const [subnetMask, setSubnetMask] = useState('');
  const [gateway, setGateway] = useState('');
  const [dnsAuto, setDnsAuto] = useState(true);
  const [dnsPrimary, setDnsPrimary] = useState('');
  const [dnsSecondary, setDnsSecondary] = useState('');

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
          : 'Aguardando dados reais das interfaces Linux via FastAPI (/api/network/interfaces).'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInterfaces();
  }, [loadInterfaces]);

  function openConfigureDialog(iface: NetworkInterfaceItem) {
    setEditingInterface(iface);
    setIpMode(iface.mode);
    setIpAddress(iface.ipAddress);
    setSubnetMask(iface.subnetMask);
    setGateway(iface.gateway);
    setDnsAuto(iface.mode === 'dhcp' && !iface.dnsPrimary);
    setDnsPrimary(iface.dnsPrimary);
    setDnsSecondary(iface.dnsSecondary);
    setStatusMessage(null);
  }

  async function handleSaveIpv4() {
    if (!editingInterface) {
      return;
    }
    setSaving(true);
    try {
      const res = await applyNetworkIpv4Config(editingInterface.name, {
        mode: ipMode,
        ipAddress,
        subnetMask,
        gateway,
        dnsAuto,
        dnsPrimary,
        dnsSecondary,
      });
      setStatusMessage(
        `${res.detail} (Rollback automático em ${res.rollbackTimeoutSeconds}s se não houver confirmação).`
      );
      setEditingInterface(null);
      void loadInterfaces();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Falha ao enviar configuração IPv4 para o backend.'
      );
    } finally {
      setSaving(false);
    }
  }

  const selectedInterface =
    interfaces.find((item) => item.name === selectedName) ?? null;

  return (
    <div className={styles.root}>
      {/* Barra de endereço estilo Conexões de Rede do Windows */}
      <div className={styles.addressRow}>
        <div className={styles.navButtons}>
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowLeft20Regular />}
            disabled
          />
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowRight20Regular />}
            disabled
          />
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowUp20Regular />}
            disabled
          />
          <Button
            size="small"
            appearance="subtle"
            icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
            aria-label="Atualizar interfaces"
            onClick={() => void loadInterfaces()}
          />
        </div>

        <div className={styles.addressBar}>
          <img
            src="/images/icons/icon-rede-opnserver.png"
            alt="Rede"
            style={{ width: '16px', height: '16px' }}
          />
          <Text size={200}>
            Painel de Controle &gt; Rede e Internet &gt; Conexões de Rede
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
              openConfigureDialog(selectedInterface);
            }
          }}
        >
          Configurar interface
        </Button>

        <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
          Clique com o botão direito em uma interface para configurar IPv4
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
                    onDoubleClick={() => openConfigureDialog(iface)}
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
                      <Text weight="semibold" size={200}>
                        {iface.name}
                      </Text>
                      <Text size={100} className={styles.subText}>
                        {iface.connected
                          ? iface.ipAddress || 'Conectado'
                          : 'Não conectado'}
                      </Text>
                      <Text size={100} className={styles.subText}>
                        {iface.driver || iface.macAddress}
                      </Text>
                    </div>
                  </button>
                </MenuTrigger>
                <MenuPopover>
                  <MenuList>
                    <MenuItem
                      icon={<Settings20Regular />}
                      onClick={() => openConfigureDialog(iface)}
                    >
                      Configurar IP, Máscara, Gateway e DNS
                    </MenuItem>
                    <MenuItem
                      icon={<ArrowClockwise20Regular />}
                      onClick={() => void loadInterfaces()}
                    >
                      Atualizar
                    </MenuItem>
                  </MenuList>
                </MenuPopover>
              </Menu>
            ))}
          </div>
        ) : (
          <div className={styles.emptyState}>
            <Text weight="semibold" size={200}>
              Nenhuma interface de rede Linux carregada
            </Text>
            <Text size={200}>
              As interfaces reais do Ubuntu Server 26.04 (ex.: eth0, ens33) serão listadas aqui via `/api/network/interfaces` com menu de contexto para configuração IPv4 e rollback automático.
            </Text>
          </div>
        )}
      </main>

      {/* Janela de Propriedades de Protocolo IP Versão 4 (TCP/IPv4) estilo Windows */}
      <Dialog
        open={editingInterface !== null}
        onOpenChange={(_, data) => {
          if (!data.open) {
            setEditingInterface(null);
          }
        }}
      >
        <DialogSurface onClick={(event) => event.stopPropagation()}>
          <DialogBody>
            <DialogTitle>
              Propriedades de Protocolo IP Versão 4 (TCP/IPv4) —{' '}
              {editingInterface?.name}
            </DialogTitle>
            <DialogContent>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <TabList selectedValue="general">
                  <Tab value="general">Geral</Tab>
                </TabList>

                <Text size={200}>
                  As configurações IP podem ser atribuídas automaticamente (DHCP) ou definidas manualmente para o servidor OPNServer.
                </Text>

                <div className={styles.groupBox}>
                  <RadioGroup
                    value={ipMode}
                    onChange={(_, data) => {
                      const nextMode = data.value as 'dhcp' | 'static';
                      setIpMode(nextMode);
                      if (nextMode === 'static') {
                        setDnsAuto(false);
                      }
                    }}
                  >
                    <Radio
                      value="dhcp"
                      label="Obter um endereço IP automaticamente"
                    />
                    <Radio
                      value="static"
                      label="Usar o seguinte endereço IP:"
                    />
                  </RadioGroup>

                  <div className={styles.ipRow}>
                    <Text size={200}>Endereço IP:</Text>
                    <Input
                      size="small"
                      disabled={ipMode !== 'static'}
                      value={ipAddress}
                      onChange={(_, d) => setIpAddress(d.value)}
                      placeholder="192.168.1.10"
                    />
                  </div>
                  <div className={styles.ipRow}>
                    <Text size={200}>Máscara de sub-rede:</Text>
                    <Input
                      size="small"
                      disabled={ipMode !== 'static'}
                      value={subnetMask}
                      onChange={(_, d) => setSubnetMask(d.value)}
                      placeholder="255.255.255.0"
                    />
                  </div>
                  <div className={styles.ipRow}>
                    <Text size={200}>Gateway padrão:</Text>
                    <Input
                      size="small"
                      disabled={ipMode !== 'static'}
                      value={gateway}
                      onChange={(_, d) => setGateway(d.value)}
                      placeholder="192.168.1.1"
                    />
                  </div>
                </div>

                <div className={styles.groupBox}>
                  <RadioGroup
                    value={dnsAuto ? 'auto' : 'manual'}
                    onChange={(_, data) => setDnsAuto(data.value === 'auto')}
                  >
                    <Radio
                      value="auto"
                      disabled={ipMode === 'static'}
                      label="Obter o endereço dos servidores DNS automaticamente"
                    />
                    <Radio
                      value="manual"
                      label="Usar os seguintes endereços de servidor DNS:"
                    />
                  </RadioGroup>

                  <div className={styles.ipRow}>
                    <Text size={200}>Servidor DNS preferencial:</Text>
                    <Input
                      size="small"
                      disabled={dnsAuto}
                      value={dnsPrimary}
                      onChange={(_, d) => setDnsPrimary(d.value)}
                      placeholder="127.0.0.1"
                    />
                  </div>
                  <div className={styles.ipRow}>
                    <Text size={200}>Servidor DNS alternativo:</Text>
                    <Input
                      size="small"
                      disabled={dnsAuto}
                      value={dnsSecondary}
                      onChange={(_, d) => setDnsSecondary(d.value)}
                      placeholder="Opcional"
                    />
                  </div>
                </div>

                <MessageBar intent="info">
                  <MessageBarBody>
                    Proteção contra perda de conectividade: se a conexão não for confirmada após aplicar, o backend executará rollback automático.
                  </MessageBarBody>
                </MessageBar>
              </div>
            </DialogContent>
            <DialogActions>
              <Button
                appearance="primary"
                disabled={saving}
                onClick={() => void handleSaveIpv4()}
              >
                {saving ? 'Aplicando...' : 'OK'}
              </Button>
              <Button
                appearance="secondary"
                onClick={() => setEditingInterface(null)}
              >
                Cancelar
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
