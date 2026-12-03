export type OpnModuleId =
  | 'dashboard'
  | 'active-directory'
  | 'dns'
  | 'dhcp'
  | 'explorer'
  | 'network'
  | 'system'
  | 'services'
  | 'security'
  | 'task-manager'
  | 'terminal'
  | 'notepad';

export interface OpnModuleDefinition {
  id: OpnModuleId;
  title: string;
  description: string;
  iconSrc?: string;
  showOnDesktop?: boolean;
}

export const OPN_MODULES: OpnModuleDefinition[] = [
  {
    id: 'active-directory',
    title: 'Active Directory',
    description: 'Domínio, usuários, grupos, OUs e computadores (Samba 4 AD DC)',
    iconSrc: '/images/icons/icon-ad-opnserver.svg',
    showOnDesktop: true,
  },
  {
    id: 'dns',
    title: 'DNS',
    description: 'Administração de zonas e registros (Samba Internal DNS)',
    iconSrc: '/images/icons/icon-dns-opnserver.svg',
    showOnDesktop: true,
  },
  {
    id: 'dhcp',
    title: 'DHCP Server',
    description: 'Escopos, reservas e concessões (Kea DHCP)',
    iconSrc: '/images/icons/icon-dhcp-opnserver.svg',
    showOnDesktop: true,
  },
  {
    id: 'explorer',
    title: 'Explorer',
    description: 'Navegação e gerenciamento controlado de diretórios autorizados',
    iconSrc: '/images/icons/icon-files-opnserver.svg',
    showOnDesktop: true,
  },
  {
    id: 'services',
    title: 'Services',
    description: 'Monitoramento e controle de serviços systemd autorizados',
    iconSrc: '/images/icons/icon-services-opnserver.svg',
    showOnDesktop: true,
  },
  {
    id: 'terminal',
    title: 'Terminal',
    description: 'Terminal Linux para administração controlada do servidor Ubuntu Server 26.04',
    iconSrc: '/images/icons/icon-terminal-opnserver.svg',
    showOnDesktop: true,
  },
  {
    id: 'notepad',
    title: 'Bloco de Notas',
    description: 'Editor de texto simples estilo Notepad para arquivos de configuração e textos no servidor',
    iconSrc: '/images/icons/icon-notepad-opnserver.svg',
    showOnDesktop: true,
  },
  {
    id: 'network',
    title: 'Rede',
    description: 'Interfaces e configuração IPv4 com rollback automático',
    iconSrc: '/images/icons/icon-rede-opnserver.svg',
  },
  {
    id: 'dashboard',
    title: 'Gerenciador do Servidor',
    description: 'Visão geral do servidor e saúde dos serviços',
    iconSrc: '/images/icons/icon-gerenciamento-opnserver.svg',
  },
  {
    id: 'system',
    title: 'Sistema',
    description: 'Configurações gerais, data/hora, NTP e papel de parede',
  },
  {
    id: 'security',
    title: 'Segurança',
    description: 'Autenticação, RBAC e registros de auditoria',
  },
  {
    id: 'task-manager',
    title: 'Gerenciador de Tarefas',
    description: 'Desempenho real de CPU, memória, armazenamento, rede e serviços',
  },
];
