import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Link,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  Title3,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  CheckmarkCircle16Filled,
  DesktopPulse20Regular,
  DismissCircle16Filled,
  Flag20Regular,
  Folder20Regular,
  Globe20Regular,
  Info16Filled,
  People20Regular,
  Server20Regular,
  Warning16Filled,
  Wrench20Regular,
} from '@fluentui/react-icons';
import { AddRolesWizardWindow } from '../../components/AddRolesWizardWindow';
import { ServiceStatusBadge } from '../../components/ServiceStatusBadge';
import type { ServiceHealthState } from '../../services/apiClient';
import {
  fetchMonitoringOverview,
  type ServerMonitoringOverview,
} from '../../services/monitoringService';
import type { OpnModuleId } from '../registry';

export type ServerManagerSection =
  | 'dashboard'
  | 'local-server'
  | 'all-services';

interface ServerManagerViewProps {
  initialSection?: ServerManagerSection;
  onOpenModule?: (moduleId: OpnModuleId) => void;
}

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#f3f4f6',
  },
  topBar: {
    height: '44px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 14px',
    backgroundColor: '#414141',
    color: '#ffffff',
    flexShrink: 0,
  },
  topBarLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  topBarRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  topBarBtn: {
    color: '#ffffff',
    minWidth: 'auto',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.12)',
      color: '#ffffff',
    },
  },
  body: {
    flex: 1,
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
  },
  sidebar: {
    width: '215px',
    display: 'flex',
    flexDirection: 'column',
    padding: '10px 0',
    backgroundColor: '#ffffff',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
    overflowY: 'auto',
  },
  navItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '9px 14px',
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: tokens.colorNeutralForeground1,
    ':hover': {
      backgroundColor: '#eef3fb',
    },
  },
  navItemActive: {
    backgroundColor: '#0078d4',
    color: '#ffffff',
    fontWeight: tokens.fontWeightSemibold,
    ':hover': {
      backgroundColor: '#006cbe',
    },
  },
  main: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    padding: '18px 22px',
    gap: '18px',
    overflowY: 'auto',
    minWidth: 0,
  },
  welcomeCard: {
    display: 'flex',
    backgroundColor: '#ffffff',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    minHeight: '175px',
  },
  welcomeTabs: {
    width: '108px',
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
  },
  welcomeTab1: {
    flex: 1,
    backgroundColor: '#f26522',
    color: '#ffffff',
    display: 'flex',
    alignItems: 'flex-end',
    padding: '8px',
    fontFamily: tokens.fontFamilyBase,
    fontSize: '11px',
    fontWeight: 400,
  },
  welcomeTab2: {
    flex: 1,
    backgroundColor: '#f7941d',
    color: '#ffffff',
    display: 'flex',
    alignItems: 'flex-end',
    padding: '8px',
    fontFamily: tokens.fontFamilyBase,
    fontSize: '11px',
    fontWeight: 400,
  },
  welcomeTab3: {
    flex: 1,
    backgroundColor: '#fbb040',
    color: '#ffffff',
    display: 'flex',
    alignItems: 'flex-end',
    padding: '8px',
    fontFamily: tokens.fontFamilyBase,
    fontSize: '11px',
    fontWeight: 400,
  },
  welcomeBody: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    padding: '16px 20px',
  },
  welcomeSteps: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  welcomeStepRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    padding: '2px 0',
    color: tokens.colorNeutralForeground1,
    ':hover': {
      color: '#0078d4',
    },
  },
  stepBadgePrimary: {
    width: '22px',
    height: '22px',
    borderRadius: '50%',
    backgroundColor: '#f26522',
    color: '#ffffff',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '12px',
    fontWeight: 700,
    flexShrink: 0,
  },
  stepBadgeMuted: {
    width: '22px',
    height: '22px',
    borderRadius: '50%',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    color: tokens.colorNeutralForeground3,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '12px',
    flexShrink: 0,
  },
  rolesSection: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  rolesGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: '12px',
  },
  roleTile: {
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#ffffff',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    padding: '10px 12px',
    gap: '8px',
    cursor: 'pointer',
    textAlign: 'left',
    ':hover': {
      borderTopColor: '#0078d4',
      borderRightColor: '#0078d4',
      borderBottomColor: '#0078d4',
      borderLeftColor: '#0078d4',
    },
  },
  roleTileHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: '6px',
  },
  roleMetricRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    fontSize: '12px',
    color: tokens.colorNeutralForeground2,
  },
  roleMetricLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  propsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
    gap: '10px 20px',
    backgroundColor: '#ffffff',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    padding: '16px',
  },
  propItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  servicesCard: {
    backgroundColor: '#ffffff',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    padding: '12px',
  },
});

function getStatusAccentColor(status: ServiceHealthState): string {
  if (status === 'Ativo') {
    return '#107c10';
  }
  if (status === 'Falha') {
    return '#d13438';
  }
  if (status === 'Parado' || status === 'Inativo') {
    return '#ca5010';
  }
  return '#8a8886';
}

function renderStatusIcon(status: ServiceHealthState) {
  if (status === 'Ativo') {
    return <CheckmarkCircle16Filled style={{ color: '#107c10' }} />;
  }
  if (status === 'Falha') {
    return <DismissCircle16Filled style={{ color: '#d13438' }} />;
  }
  if (status === 'Parado' || status === 'Inativo') {
    return <Warning16Filled style={{ color: '#ca5010' }} />;
  }
  return <Info16Filled style={{ color: '#8a8886' }} />;
}

const CORE_ROLES: {
  id: OpnModuleId;
  title: string;
  serviceMatch: string;
}[] = [
  { id: 'active-directory', title: 'Active Directory', serviceMatch: 'samba' },
  { id: 'dns', title: 'DNS', serviceMatch: 'dns' },
  { id: 'dhcp', title: 'DHCP', serviceMatch: 'kea' },
  {
    id: 'explorer',
    title: 'Serviços de Arquivos e Armazenamento',
    serviceMatch: 'smb',
  },
];

export function ServerManagerView({
  initialSection = 'dashboard',
  onOpenModule,
}: ServerManagerViewProps) {
  const styles = useStyles();
  const [section, setSection] = useState<ServerManagerSection>(initialSection);
  const [addRolesOpen, setAddRolesOpen] = useState(false);
  const [hideWelcome, setHideWelcome] = useState(false);
  const [data, setData] = useState<ServerMonitoringOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const overview = await fetchMonitoringOverview();
      setData(overview);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar o estado real dos serviços.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  function findServiceStatus(keyword: string): ServiceHealthState {
    const found = (data?.services ?? []).find(
      (svc) =>
        svc.name.toLowerCase().includes(keyword) ||
        svc.displayName.toLowerCase().includes(keyword)
    );
    return found?.status ?? 'Não configurado';
  }

  const servicesList = data?.services ?? [];
  const activeServicesCount = servicesList.filter(
    (s) => s.status === 'Ativo'
  ).length;

  return (
    <div className={styles.root}>
      {/* Barra superior escura estilo Windows Server Manager */}
      <header className={styles.topBar}>
        <div className={styles.topBarLeft}>
          <Button
            size="small"
            appearance="subtle"
            className={styles.topBarBtn}
            icon={<ArrowLeft20Regular />}
            aria-label="Voltar ao Painel"
            onClick={() => setSection('dashboard')}
          />
          <Text weight="semibold" style={{ color: '#ffffff' }}>
            Gerenciador do Servidor •{' '}
            {section === 'dashboard'
              ? 'Painel'
              : section === 'local-server'
                ? 'Servidor Local'
                : 'Todos os Serviços'}
          </Text>
        </div>

        <div className={styles.topBarRight}>
          <Button
            size="small"
            appearance="subtle"
            className={styles.topBarBtn}
            icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
            aria-label="Atualizar"
            onClick={() => void loadOverview()}
          />

          <Popover>
            <PopoverTrigger disableButtonEnhancement>
              <Button
                size="small"
                appearance="subtle"
                className={styles.topBarBtn}
                icon={<Flag20Regular />}
                aria-label="Notificações"
              />
            </PopoverTrigger>
            <PopoverSurface>
              <div style={{ maxWidth: '280px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <Text weight="semibold" size={200}>
                  Notificações do Servidor
                </Text>
                <Text size={200}>
                  Kea DHCP permanece desabilitado por padrão até a criação e validação de um escopo.
                </Text>
                <Button
                  size="small"
                  appearance="primary"
                  onClick={() => onOpenModule?.('dhcp')}
                >
                  Configurar DHCP
                </Button>
              </div>
            </PopoverSurface>
          </Popover>

          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <Button
                size="small"
                appearance="subtle"
                className={styles.topBarBtn}
              >
                Gerenciar
              </Button>
            </MenuTrigger>
            <MenuPopover className="opn-mmc-menu-popover">
              <MenuList>
                <MenuItem
                  onClick={() => {
                    setAddRolesOpen(true);
                  }}
                >
                  Adicionar Funções e Recursos
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('active-directory')}>
                  Usuários e Computadores do Active Directory
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('dns')}>
                  Gerenciador DNS
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('group-policy')}>
                  Política de Grupo
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('dhcp')}>
                  Servidor DHCP
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('explorer')}>
                  File Server e Explorer
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('network')}>
                  Conexões de Rede
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('services')}>
                  Serviços
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('system')}>
                  Propriedades do Sistema
                </MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>

          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <Button
                size="small"
                appearance="subtle"
                className={styles.topBarBtn}
              >
                Ferramentas
              </Button>
            </MenuTrigger>
            <MenuPopover className="opn-mmc-menu-popover">
              <MenuList>
                <MenuItem
                  icon={<People20Regular />}
                  onClick={() => onOpenModule?.('active-directory')}
                >
                  Usuários e Computadores do AD
                </MenuItem>
                <MenuItem
                  icon={<Globe20Regular />}
                  onClick={() => onOpenModule?.('dns')}
                >
                  DNS
                </MenuItem>
                <MenuItem
                  icon={<Server20Regular />}
                  onClick={() => onOpenModule?.('dhcp')}
                >
                  DHCP
                </MenuItem>
                <MenuItem
                  icon={<Folder20Regular />}
                  onClick={() => onOpenModule?.('explorer')}
                >
                  Explorer e File Server (SMB)
                </MenuItem>
                <MenuItem
                  icon={<DesktopPulse20Regular />}
                  onClick={() => onOpenModule?.('task-manager')}
                >
                  Gerenciador de Tarefas
                </MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>
        </div>
      </header>

      <div className={styles.body}>
        {/* Menu lateral esquerdo */}
        <aside className={styles.sidebar}>
          <button
            type="button"
            className={`${styles.navItem} ${
              section === 'dashboard' ? styles.navItemActive : ''
            }`}
            onClick={() => setSection('dashboard')}
          >
            <DesktopPulse20Regular />
            <Text size={200} style={{ color: 'inherit' }}>
              Painel
            </Text>
          </button>

          <button
            type="button"
            className={`${styles.navItem} ${
              section === 'local-server' ? styles.navItemActive : ''
            }`}
            onClick={() => setSection('local-server')}
          >
            <Server20Regular />
            <Text size={200} style={{ color: 'inherit' }}>
              Servidor Local
            </Text>
          </button>

          <button
            type="button"
            className={`${styles.navItem} ${
              section === 'all-services' ? styles.navItemActive : ''
            }`}
            onClick={() => setSection('all-services')}
          >
            <Wrench20Regular />
            <Text size={200} style={{ color: 'inherit' }}>
              Todos os Serviços
            </Text>
          </button>

          <button
            type="button"
            className={styles.navItem}
            onClick={() => onOpenModule?.('active-directory')}
          >
            <People20Regular />
            <Text size={200}>Active Directory</Text>
          </button>

          <button
            type="button"
            className={styles.navItem}
            onClick={() => onOpenModule?.('dns')}
          >
            <Globe20Regular />
            <Text size={200}>DNS</Text>
          </button>

          <button
            type="button"
            className={styles.navItem}
            onClick={() => onOpenModule?.('dhcp')}
          >
            <Server20Regular />
            <Text size={200}>DHCP</Text>
          </button>

          <button
            type="button"
            className={styles.navItem}
            onClick={() => onOpenModule?.('explorer')}
          >
            <Folder20Regular />
            <Text size={200}>Serviços de Arquivos</Text>
          </button>
        </aside>

        {/* Área principal */}
        <main className={styles.main}>
          {error && (
            <MessageBar intent="warning">
              <MessageBarBody>
                Aguardando dados reais do backend FastAPI (`/api/monitoring/overview`):{' '}
                {error}
              </MessageBarBody>
            </MessageBar>
          )}

          {section === 'dashboard' && (
            <>
              {!hideWelcome && (
                <div>
                  <Text
                    size={100}
                    weight="semibold"
                    style={{
                      color: tokens.colorNeutralForeground3,
                      marginBottom: '6px',
                      display: 'block',
                    }}
                  >
                    BEM-VINDO AO GERENCIADOR DO SERVIDOR
                  </Text>

                  <div className={styles.welcomeCard}>
                    <div className={styles.welcomeTabs}>
                      <div className={styles.welcomeTab1}>INÍCIO RÁPIDO</div>
                      <div className={styles.welcomeTab2}>INFRAESTRUTURA</div>
                      <div className={styles.welcomeTab3}>SEGURANÇA</div>
                    </div>

                    <div className={styles.welcomeBody}>
                      <div className={styles.welcomeSteps}>
                        <button
                          type="button"
                          className={styles.welcomeStepRow}
                          onClick={() => setSection('local-server')}
                        >
                          <span className={styles.stepBadgePrimary}>1</span>
                          <Title3 style={{ fontWeight: 400 }}>
                            Configurar este servidor local
                          </Title3>
                        </button>

                        <button
                          type="button"
                          className={styles.welcomeStepRow}
                          onClick={() => onOpenModule?.('active-directory')}
                        >
                          <span className={styles.stepBadgeMuted}>2</span>
                          <Text>Administrar domínio Active Directory e DNS</Text>
                        </button>

                        <button
                          type="button"
                          className={styles.welcomeStepRow}
                          onClick={() => onOpenModule?.('dhcp')}
                        >
                          <span className={styles.stepBadgeMuted}>3</span>
                          <Text>Configurar escopos e ativar Kea DHCP</Text>
                        </button>

                        <button
                          type="button"
                          className={styles.welcomeStepRow}
                          onClick={() => onOpenModule?.('explorer')}
                        >
                          <span className={styles.stepBadgeMuted}>4</span>
                          <Text>Criar compartilhamentos File Server SMB/CIFS no Explorer</Text>
                        </button>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <Link onClick={() => setHideWelcome(true)}>Ocultar</Link>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className={styles.rolesSection}>
                <div>
                  <Text weight="semibold" size={300}>
                    Funções e grupos de servidores
                  </Text>
                  <Text
                    size={100}
                    style={{
                      display: 'block',
                      color: tokens.colorNeutralForeground3,
                    }}
                  >
                    Serviços ativos monitorados: {activeServicesCount} de{' '}
                    {servicesList.length}
                  </Text>
                </div>

                <div className={styles.rolesGrid}>
                  {CORE_ROLES.map((role) => {
                    const status = findServiceStatus(role.serviceMatch);
                    const accent = getStatusAccentColor(status);

                    return (
                      <button
                        key={role.id}
                        type="button"
                        className={styles.roleTile}
                        onClick={() => onOpenModule?.(role.id)}
                      >
                        <div
                          className={styles.roleTileHeader}
                          style={{ borderBottom: `3px solid ${accent}` }}
                        >
                          <Text weight="semibold" size={200}>
                            {role.title}
                          </Text>
                          <Text weight="semibold" size={300}>
                            1
                          </Text>
                        </div>

                        <div className={styles.roleMetricRow}>
                          <span className={styles.roleMetricLeft}>
                            {renderStatusIcon(status)}
                            <span>Estado</span>
                          </span>
                          <ServiceStatusBadge status={status} />
                        </div>

                        <div className={styles.roleMetricRow}>
                          <span className={styles.roleMetricLeft}>
                            {renderStatusIcon(status)}
                            <span>Gerenciamento</span>
                          </span>
                          <span>Via API REST</span>
                        </div>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    className={styles.roleTile}
                    onClick={() => setSection('local-server')}
                  >
                    <div
                      className={styles.roleTileHeader}
                      style={{
                        borderBottom: `3px solid ${
                          data ? '#107c10' : '#8a8886'
                        }`,
                      }}
                    >
                      <Text weight="semibold" size={200}>
                        Servidor Local
                      </Text>
                      <Text weight="semibold" size={300}>
                        1
                      </Text>
                    </div>
                    <div className={styles.roleMetricRow}>
                      <span>Hostname</span>
                      <span>{data?.hostname ?? '—'}</span>
                    </div>
                    <div className={styles.roleMetricRow}>
                      <span>Sistema</span>
                      <span>{data?.osVersion ?? 'Ubuntu Server 26.04'}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    className={styles.roleTile}
                    onClick={() => setSection('all-services')}
                  >
                    <div
                      className={styles.roleTileHeader}
                      style={{
                        borderBottom: `3px solid ${
                          activeServicesCount > 0 ? '#107c10' : '#8a8886'
                        }`,
                      }}
                    >
                      <Text weight="semibold" size={200}>
                        Todos os Serviços
                      </Text>
                      <Text weight="semibold" size={300}>
                        {servicesList.length}
                      </Text>
                    </div>
                    <div className={styles.roleMetricRow}>
                      <span>Ativos</span>
                      <span>{activeServicesCount}</span>
                    </div>
                    <div className={styles.roleMetricRow}>
                      <span>Monitoramento</span>
                      <span>systemd</span>
                    </div>
                  </button>
                </div>
              </div>
            </>
          )}

          {section === 'local-server' && (
            <>
              <Title3>Propriedades — Servidor Local</Title3>
              <div className={styles.propsGrid}>
                <div className={styles.propItem}>
                  <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
                    Nome do servidor
                  </Text>
                  <Text weight="semibold">{data?.hostname ?? '—'}</Text>
                </div>
                <div className={styles.propItem}>
                  <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
                    Sistema operacional
                  </Text>
                  <Text weight="semibold">{data?.osVersion ?? 'Ubuntu Server 26.04'}</Text>
                </div>
                <div className={styles.propItem}>
                  <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
                    CPU / Memória
                  </Text>
                  <Text weight="semibold">
                    {data
                      ? `CPU ${data.cpu.usagePercent}% • RAM ${data.memory.usedGb.toFixed(1)}/${data.memory.totalGb.toFixed(1)} GB`
                      : '—'}
                  </Text>
                </div>
                <div className={styles.propItem}>
                  <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
                    Fuso horário padrão
                  </Text>
                  <Text weight="semibold">America/Sao_Paulo</Text>
                </div>
              </div>
            </>
          )}

          {section === 'all-services' && (
            <>
              <Title3>Serviços do Servidor (systemd)</Title3>
              <div className={styles.servicesCard}>
                <Table size="small">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>Serviço</TableHeaderCell>
                      <TableHeaderCell>Unidade</TableHeaderCell>
                      <TableHeaderCell>PID</TableHeaderCell>
                      <TableHeaderCell>Estado</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {servicesList.map((svc) => (
                      <TableRow key={svc.name}>
                        <TableCell>{svc.displayName}</TableCell>
                        <TableCell>{svc.name}</TableCell>
                        <TableCell>{svc.pid ?? '—'}</TableCell>
                        <TableCell>
                          <ServiceStatusBadge status={svc.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                    {servicesList.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4}>
                          Nenhum serviço autorizado carregado. Conecte ao backend FastAPI.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </main>
      </div>

      <AddRolesWizardWindow
        open={addRolesOpen}
        hostname={data?.hostname ?? 'SRV-OPNSERVER'}
        onClose={() => setAddRolesOpen(false)}
      />
    </div>
  );
}
