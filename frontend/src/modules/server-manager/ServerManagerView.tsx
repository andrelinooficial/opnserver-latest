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
import { AdPromotionWizardWindow } from '../../components/AdPromotionWizardWindow';
import { ServiceStatusBadge } from '../../components/ServiceStatusBadge';
import type { ServiceHealthState } from '../../services/apiClient';
import {
  fetchMonitoringOverview,
  type ServerMonitoringOverview,
} from '../../services/monitoringService';
import { fetchRolesStatus } from '../../services/rolesService';
import type { OpnModuleId } from '../registry';
import { useI18n } from '../../i18n/I18nContext';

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
    backgroundColor: '#0086EC',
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
    backgroundColor: '#2CB39B',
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
    backgroundColor: '#62BDFE',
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
    backgroundColor: '#017FE1',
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
  titleEn: string;
  serviceMatch: string;
}[] = [
  { id: 'active-directory', title: 'Active Directory', titleEn: 'AD DS', serviceMatch: 'samba' },
  { id: 'dns', title: 'DNS', titleEn: 'DNS', serviceMatch: 'dns' },
  { id: 'dhcp', title: 'DHCP', titleEn: 'DHCP', serviceMatch: 'kea' },
  {
    id: 'explorer',
    title: 'Serviços de Arquivos e Armazenamento',
    titleEn: 'File and Storage Services',
    serviceMatch: 'smb',
  },
];

export function ServerManagerView({
  initialSection = 'dashboard',
  onOpenModule,
}: ServerManagerViewProps) {
  const styles = useStyles();
  const { language, t } = useI18n();
  const [section, setSection] = useState<ServerManagerSection>(initialSection);
  const [addRolesOpen, setAddRolesOpen] = useState(false);
  const [adPromoteOpen, setAdPromoteOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [adRoleInstalled, setAdRoleInstalled] = useState(false);
  const [adPromoted, setAdPromoted] = useState(false);
  const [adRequiresPromotion, setAdRequiresPromotion] = useState(false);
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

  const loadRolesState = useCallback(async () => {
    try {
      const roles = await fetchRolesStatus();
      const installed = roles.installedRoles.includes('ad-ds') || roles.requiresPromotion;
      setAdRoleInstalled(installed);
      setAdPromoted(roles.adPromoted);
      setAdRequiresPromotion(roles.requiresPromotion || (installed && !roles.adPromoted));
    } catch {
      // Mantém estado atual se backend ainda não responder
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    void loadRolesState();
  }, [loadOverview, loadRolesState]);

  useEffect(() => {
    if (addRolesOpen || adPromoteOpen) {
      void loadOverview();
    }
  }, [addRolesOpen, adPromoteOpen, loadOverview]);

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
  const adPendingPromotion = adRequiresPromotion || (adRoleInstalled && !adPromoted);
  const primaryIp =
    data?.interfaces?.find(
      (iface) => iface.ipAddress && !iface.ipAddress.startsWith('127.') && iface.ipAddress !== '—'
    )?.ipAddress ?? 'Local';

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
            aria-label={t('Back to Dashboard', 'Voltar ao Painel')}
            onClick={() => setSection('dashboard')}
          />
          <Text weight="semibold" style={{ color: '#ffffff' }}>
            {t('Server Manager', 'Gerenciador do Servidor')} •{' '}
            {section === 'dashboard'
              ? t('Dashboard', 'Painel')
              : section === 'local-server'
                ? t('Local Server', 'Servidor Local')
                : t('All Servers / Services', 'Todos os Serviços')}
          </Text>
        </div>

        <div className={styles.topBarRight}>
          <Button
            size="small"
            appearance="subtle"
            className={styles.topBarBtn}
            icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
            aria-label={t('Refresh', 'Atualizar')}
            onClick={() => {
              void loadOverview();
              void loadRolesState();
            }}
          />

          <Popover
            open={notificationsOpen}
            onOpenChange={(_e, d) => setNotificationsOpen(d.open)}
            positioning="below-end"
          >
            <PopoverTrigger disableButtonEnhancement>
              <Button
                size="small"
                appearance="subtle"
                className={styles.topBarBtn}
                icon={
                  <span
                    style={{
                      position: 'relative',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '26px',
                      height: '24px',
                    }}
                  >
                    <Flag20Regular style={{ color: '#F3F4F6' }} />
                    {adPendingPromotion && (
                      <svg
                        width="17"
                        height="16"
                        viewBox="0 0 16 15"
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          right: '-4px',
                          bottom: '-3px',
                          filter: 'drop-shadow(0 1px 1.5px rgba(0,0,0,0.7))',
                        }}
                      >
                        <path
                          d="M8 0.8L15.1 14.1H0.9L8 0.8Z"
                          fill="#FACC15"
                          stroke="#78350F"
                          strokeWidth="1"
                          strokeLinejoin="round"
                        />
                        <rect x="7.2" y="4.6" width="1.6" height="5.1" rx="0.5" fill="#111827" />
                        <rect x="7.2" y="10.8" width="1.6" height="1.6" rx="0.5" fill="#111827" />
                      </svg>
                    )}
                  </span>
                }
                aria-label={t('Notifications', 'Notificações')}
                title={
                  adPendingPromotion
                    ? t(
                        'Post-deployment Configuration required',
                        'Configuração pós-implantação necessária'
                      )
                    : t('Notifications', 'Notificações')
                }
              />
            </PopoverTrigger>
            <PopoverSurface style={{ padding: '12px', borderRadius: '0px', border: '1px solid #BDBDBD' }}>
              <div style={{ width: '310px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {adPendingPromotion && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      paddingBottom: '4px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <svg width="16" height="15" viewBox="0 0 12 11" aria-hidden="true">
                        <path
                          d="M6 0.6L11.4 10.4H0.6L6 0.6Z"
                          fill="#FACC15"
                          stroke="#B45309"
                          strokeWidth="0.6"
                        />
                        <rect x="5.45" y="3.8" width="1.1" height="3.4" fill="#111827" />
                        <rect x="5.45" y="8.1" width="1.1" height="1.1" fill="#111827" />
                      </svg>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: '#1E293B' }}>
                        {t('Post-deployment Configuration', 'Configuração Pós-implantação')}
                      </span>
                    </div>

                    <div
                      style={{
                        width: '100%',
                        height: '6px',
                        border: '1px solid #D1D5DB',
                        backgroundColor: '#FFFFFF',
                      }}
                    />

                    <div style={{ fontSize: '12px', color: '#334155', lineHeight: 1.4 }}>
                      {t(
                        `Configuration required for Active Directory Domain Services at ${data?.hostname ?? 'SRV-OPNSERVER'}`,
                        `Configuração necessária para Active Directory Domain Services em ${data?.hostname ?? 'SRV-OPNSERVER'}`
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setNotificationsOpen(false);
                        setAdPromoteOpen(true);
                      }}
                      style={{
                        border: 'none',
                        backgroundColor: 'transparent',
                        color: '#0067B8',
                        cursor: 'pointer',
                        fontSize: '12px',
                        fontWeight: 500,
                        textAlign: 'left',
                        padding: 0,
                      }}
                    >
                      {t(
                        'Promote this server to a domain controller',
                        'Promover este servidor a um controlador de domínio'
                      )}
                    </button>
                  </div>
                )}

                {adRoleInstalled && (
                  <div
                    style={{
                      border: '1px solid #94A3B8',
                      padding: '10px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      backgroundColor: '#FFFFFF',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: '16px',
                          height: '16px',
                          borderRadius: '50%',
                          backgroundColor: '#0078D4',
                          color: '#FFFFFF',
                          fontSize: '10px',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontFamily: 'Georgia, serif',
                        }}
                      >
                        i
                      </span>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: '#1E293B' }}>
                        {t('Feature installation', 'Instalação de recurso')}
                      </span>
                    </div>

                    <div
                      style={{
                        width: '100%',
                        height: '6px',
                        backgroundColor: '#E5E7EB',
                      }}
                    >
                      <div style={{ width: '100%', height: '100%', backgroundColor: '#00729B' }} />
                    </div>

                    <div style={{ fontSize: '12px', color: '#334155', lineHeight: 1.4 }}>
                      {!adPromoted
                        ? t(
                            `Configuration required. Installation succeeded on ${data?.hostname ?? 'SRV-OPNSERVER'}.`,
                            `Configuração necessária. Instalação bem-sucedida em ${data?.hostname ?? 'SRV-OPNSERVER'}.`
                          )
                        : t(
                            `Installation succeeded on ${data?.hostname ?? 'SRV-OPNSERVER'}.`,
                            `Instalação bem-sucedida em ${data?.hostname ?? 'SRV-OPNSERVER'}.`
                          )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setNotificationsOpen(false);
                        setAddRolesOpen(true);
                      }}
                      style={{
                        border: 'none',
                        backgroundColor: 'transparent',
                        color: '#0067B8',
                        cursor: 'pointer',
                        fontSize: '12px',
                        fontWeight: 500,
                        textAlign: 'left',
                        padding: 0,
                      }}
                    >
                      {t('Add Roles and Features', 'Adicionar Funções e Recursos')}
                    </button>
                  </div>
                )}

                {!adRoleInstalled && (
                  <Text weight="semibold" size={200}>
                    {t('Server Notifications', 'Notificações do Servidor')}
                  </Text>
                )}

                <div
                  style={{
                    borderTop: '1px solid #E5E7EB',
                    paddingTop: '8px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <Text size={200} style={{ color: '#475569' }}>
                    {t(
                      'Kea DHCP remains disabled by default until a scope is created and validated.',
                      'Kea DHCP permanece desabilitado por padrão até a criação e validação de um escopo.'
                    )}
                  </Text>
                  <Button
                    size="small"
                    appearance="secondary"
                    onClick={() => {
                      setNotificationsOpen(false);
                      onOpenModule?.('dhcp');
                    }}
                  >
                    {t('Configure DHCP', 'Configurar DHCP')}
                  </Button>
                </div>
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
                {t('Manage', 'Gerenciar')}
              </Button>
            </MenuTrigger>
            <MenuPopover className="opn-mmc-menu-popover">
              <MenuList>
                <MenuItem
                  onClick={() => {
                    setAddRolesOpen(true);
                  }}
                >
                  {t('Add Roles and Features', 'Adicionar Funções e Recursos')}
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('active-directory')}>
                  {t('Active Directory Users and Computers', 'Usuários e Computadores do Active Directory')}
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('dns')}>
                  {t('DNS Manager', 'Gerenciador DNS')}
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('group-policy')}>
                  {t('Group Policy Management', 'Política de Grupo')}
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('dhcp')}>
                  {t('DHCP Server', 'Servidor DHCP')}
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('explorer')}>
                  {t('File Server & Explorer', 'File Server e Explorer')}
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('network')}>
                  {t('Network Connections', 'Conexões de Rede')}
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('services')}>
                  {t('Services', 'Serviços')}
                </MenuItem>
                <MenuItem onClick={() => onOpenModule?.('system')}>
                  {t('System Properties', 'Propriedades do Sistema')}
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
                {t('Tools', 'Ferramentas')}
              </Button>
            </MenuTrigger>
            <MenuPopover className="opn-mmc-menu-popover">
              <MenuList>
                <MenuItem
                  icon={<People20Regular />}
                  onClick={() => onOpenModule?.('active-directory')}
                >
                  {t('Active Directory Users and Computers', 'Usuários e Computadores do AD')}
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
                  {t('File Explorer & File Server (SMB)', 'Explorer e File Server (SMB)')}
                </MenuItem>
                <MenuItem
                  icon={<DesktopPulse20Regular />}
                  onClick={() => onOpenModule?.('task-manager')}
                >
                  {t('Task Manager', 'Gerenciador de Tarefas')}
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
              {t('Dashboard', 'Painel')}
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
              {t('Local Server', 'Servidor Local')}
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
              {t('All Services', 'Todos os Serviços')}
            </Text>
          </button>

          <button
            type="button"
            className={styles.navItem}
            onClick={() => onOpenModule?.('active-directory')}
          >
            <People20Regular />
            <Text size={200}>AD DS</Text>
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
            <Text size={200}>
              {t('File and Storage Services', 'Serviços de Arquivos')}
            </Text>
          </button>
        </aside>

        {/* Área principal */}
        <main className={styles.main}>
          {error && (
            <MessageBar intent="warning">
              <MessageBarBody>
                {t(
                  'Waiting for FastAPI backend data (/api/monitoring/overview):',
                  'Aguardando dados reais do backend FastAPI (`/api/monitoring/overview`):'
                )}{' '}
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
                    {t('WELCOME TO SERVER MANAGER', 'BEM-VINDO AO GERENCIADOR DO SERVIDOR')}
                  </Text>

                  <div className={styles.welcomeCard}>
                    <div className={styles.welcomeTabs}>
                      <div className={styles.welcomeTab1}>{t('QUICK START', 'INÍCIO RÁPIDO')}</div>
                      <div className={styles.welcomeTab2}>{t('INFRASTRUCTURE', 'INFRAESTRUTURA')}</div>
                      <div className={styles.welcomeTab3}>{t('SECURITY', 'SEGURANÇA')}</div>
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
                            {t('Configure this local server', 'Configurar este servidor local')}
                          </Title3>
                        </button>

                        <button
                          type="button"
                          className={styles.welcomeStepRow}
                          onClick={() => onOpenModule?.('active-directory')}
                        >
                          <span className={styles.stepBadgeMuted}>2</span>
                          <Text>
                            {t(
                              'Manage Active Directory domain and DNS',
                              'Administrar domínio Active Directory e DNS'
                            )}
                          </Text>
                        </button>

                        <button
                          type="button"
                          className={styles.welcomeStepRow}
                          onClick={() => onOpenModule?.('dhcp')}
                        >
                          <span className={styles.stepBadgeMuted}>3</span>
                          <Text>
                            {t(
                              'Configure scopes and enable Kea DHCP',
                              'Configurar escopos e ativar Kea DHCP'
                            )}
                          </Text>
                        </button>

                        <button
                          type="button"
                          className={styles.welcomeStepRow}
                          onClick={() => onOpenModule?.('explorer')}
                        >
                          <span className={styles.stepBadgeMuted}>4</span>
                          <Text>
                            {t(
                              'Create SMB/CIFS File Server shares in Explorer',
                              'Criar compartilhamentos File Server SMB/CIFS no Explorer'
                            )}
                          </Text>
                        </button>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <Link onClick={() => setHideWelcome(true)}>
                          {t('Hide', 'Ocultar')}
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className={styles.rolesSection}>
                <div>
                  <Text weight="semibold" size={300}>
                    {t('Roles and Server Groups', 'Funções e grupos de servidores')}
                  </Text>
                  <Text
                    size={100}
                    style={{
                      display: 'block',
                      color: tokens.colorNeutralForeground3,
                    }}
                  >
                    {t('Monitored active services:', 'Serviços ativos monitorados:')}{' '}
                    {activeServicesCount} {t('of', 'de')} {servicesList.length}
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
                            {language === 'pt-BR' ? role.title : role.titleEn}
                          </Text>
                          <Text weight="semibold" size={300}>
                            1
                          </Text>
                        </div>

                        <div className={styles.roleMetricRow}>
                          <span className={styles.roleMetricLeft}>
                            {renderStatusIcon(status)}
                            <span>{t('Status', 'Estado')}</span>
                          </span>
                          <ServiceStatusBadge status={status} />
                        </div>

                        <div className={styles.roleMetricRow}>
                          <span className={styles.roleMetricLeft}>
                            {renderStatusIcon(status)}
                            <span>{t('Manageability', 'Gerenciamento')}</span>
                          </span>
                          <span>{t('Online (REST API)', 'Via API REST')}</span>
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
                        {t('Local Server', 'Servidor Local')}
                      </Text>
                      <Text weight="semibold" size={300}>
                        1
                      </Text>
                    </div>
                    <div className={styles.roleMetricRow}>
                      <span>{t('Computer name', 'Hostname')}</span>
                      <span>{data?.hostname ?? '—'}</span>
                    </div>
                    <div className={styles.roleMetricRow}>
                      <span>{t('OS', 'Sistema')}</span>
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
                        {t('All Services', 'Todos os Serviços')}
                      </Text>
                      <Text weight="semibold" size={300}>
                        {servicesList.length}
                      </Text>
                    </div>
                    <div className={styles.roleMetricRow}>
                      <span>{t('Running', 'Ativos')}</span>
                      <span>{activeServicesCount}</span>
                    </div>
                    <div className={styles.roleMetricRow}>
                      <span>{t('Monitoring', 'Monitoramento')}</span>
                      <span>systemd</span>
                    </div>
                  </button>
                </div>
              </div>
            </>
          )}

          {section === 'local-server' && (
            <>
              <Title3>{t('Properties — Local Server', 'Propriedades — Servidor Local')}</Title3>
              <div className={styles.propsGrid}>
                <div className={styles.propItem}>
                  <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
                    {t('Computer name', 'Nome do servidor')}
                  </Text>
                  <Text weight="semibold">{data?.hostname ?? '—'}</Text>
                </div>
                <div className={styles.propItem}>
                  <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
                    {t('Operating system', 'Sistema operacional')}
                  </Text>
                  <Text weight="semibold">{data?.osVersion ?? 'Ubuntu Server 26.04'}</Text>
                </div>
                <div className={styles.propItem}>
                  <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
                    {t('CPU / Memory', 'CPU / Memória')}
                  </Text>
                  <Text weight="semibold">
                    {data
                      ? `CPU ${data.cpu.usagePercent}% • RAM ${data.memory.usedGb.toFixed(1)}/${data.memory.totalGb.toFixed(1)} GB`
                      : '—'}
                  </Text>
                </div>
                <div className={styles.propItem}>
                  <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
                    {t('Time zone', 'Fuso horário padrão')}
                  </Text>
                  <Text weight="semibold">America/Sao_Paulo</Text>
                </div>
              </div>
            </>
          )}

          {section === 'all-services' && (
            <>
              <Title3>{t('Server Services (systemd)', 'Serviços do Servidor (systemd)')}</Title3>
              <div className={styles.servicesCard}>
                <Table size="small">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>{t('Service', 'Serviço')}</TableHeaderCell>
                      <TableHeaderCell>{t('Unit', 'Unidade')}</TableHeaderCell>
                      <TableHeaderCell>PID</TableHeaderCell>
                      <TableHeaderCell>{t('Status', 'Estado')}</TableHeaderCell>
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
                          {t(
                            'No authorized services loaded. Connect to the FastAPI backend.',
                            'Nenhum serviço autorizado carregado. Conecte ao backend FastAPI.'
                          )}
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
        ipAddress={primaryIp}
        canPromoteAd={adPendingPromotion}
        onRolesUpdated={() => {
          void loadRolesState();
          void loadOverview();
        }}
        onOpenAdPromotion={() => {
          setAddRolesOpen(false);
          setAdPromoteOpen(true);
        }}
        onClose={() => {
          setAddRolesOpen(false);
          void loadRolesState();
        }}
      />

      <AdPromotionWizardWindow
        open={adPromoteOpen}
        canPromote={adPendingPromotion}
        hostname={data?.hostname ?? 'SRV-OPNSERVER'}
        onPromoted={() => {
          void loadRolesState();
          void loadOverview();
        }}
        onClose={() => {
          setAdPromoteOpen(false);
          void loadRolesState();
        }}
      />
    </div>
  );
}
