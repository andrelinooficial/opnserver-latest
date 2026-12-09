/**
 * Registro central de módulos e recursos do sistema do OPNServer.
 *
 * A separação por categoria permite evoluir um módulo por vez (V1 Core,
 * Recursos do Sistema e Apoio Operacional) sem acoplar o shell desktop.
 */

export type OpnModuleId =
  | 'dashboard'
  | 'active-directory'
  | 'group-policy'
  | 'dns'
  | 'dhcp'
  | 'fileserver'
  | 'explorer'
  | 'network'
  | 'system'
  | 'services'
  | 'security'
  | 'task-manager'
  | 'terminal'
  | 'notepad'
  | 'calculator'
  | 'trash';

/**
 * Categorias oficiais da arquitetura V1:
 * - `core`: Módulos principais de infraestrutura (AD, DNS, DHCP, Fileserver, Rede).
 * - `system-program`: Utilitários/programas do ambiente desktop (Explorer, Notepad, Calculadora).
 * - `infra-support`: Ferramentas operacionais e de monitoramento do servidor.
 */
export type OpnModuleCategory = 'core' | 'system-program' | 'infra-support';

export interface OpnModuleDefinition {
  id: OpnModuleId;
  title: string;
  titleEn: string;
  description: string;
  descriptionEn: string;
  category: OpnModuleCategory;
  iconSrc?: string;
  showOnDesktop?: boolean;
  nonRemovable?: boolean;
}

export const OPN_MODULES: OpnModuleDefinition[] = [
  // Módulos principais (V1)
  {
    id: 'active-directory',
    title: 'Active Directory',
    titleEn: 'Active Directory Users and Computers',
    description: 'Domínio, usuários, grupos, OUs e computadores (Samba 4 AD DC)',
    descriptionEn: 'Domain, users, groups, OUs, and computers (Samba 4 AD DC)',
    category: 'core',
    iconSrc: '/icons/Identity/domain-controller.svg',
  },
  {
    id: 'group-policy',
    title: 'Política de Grupo',
    titleEn: 'Group Policy Management',
    description: 'Gerenciamento de Política de Grupo (GPOs) do domínio Samba 4 AD DC',
    descriptionEn: 'Manage Group Policy Objects (GPOs) in Samba 4 AD DC domain',
    category: 'core',
    iconSrc: '/icons/Identity/hierarchy.svg',
  },
  {
    id: 'dns',
    title: 'DNS',
    titleEn: 'DNS Manager',
    description: 'Administração de zonas e registros (Samba Internal DNS)',
    descriptionEn: 'Manage DNS zones and resource records (Samba Internal DNS)',
    category: 'core',
    iconSrc: '/icons/Network/dns-server.svg',
  },
  {
    id: 'dhcp',
    title: 'DHCP Server',
    titleEn: 'DHCP',
    description: 'Escopos, reservas e concessões (Kea DHCP)',
    descriptionEn: 'Scopes, reservations, and leases (Kea DHCP)',
    category: 'core',
    iconSrc: '/icons/Network/dhcp-server.svg',
  },
  {
    id: 'fileserver',
    title: 'File Server',
    titleEn: 'File and Storage Services',
    description: 'Compartilhamentos SMB/CIFS e permissões integradas ao domínio',
    descriptionEn: 'SMB/CIFS shares and domain-integrated permissions',
    category: 'core',
    iconSrc: '/icons/Files/shared-folder.svg',
  },
  {
    id: 'network',
    title: 'Rede',
    titleEn: 'Network Connections',
    description: 'Interfaces e configuração IPv4 com rollback automático',
    descriptionEn: 'Network adapters and persistent IPv4 configuration',
    category: 'core',
    iconSrc: '/icons/Network/network-switch.svg',
  },

  // Recursos do sistema (Utilitários Desktop)
  {
    id: 'explorer',
    title: 'Explorer',
    titleEn: 'File Explorer',
    description: 'Navegação e gerenciamento controlado de diretórios autorizados',
    descriptionEn: 'Browse and manage authorized server directories',
    category: 'system-program',
    iconSrc: '/icons/Files/folder.svg',
  },
  {
    id: 'trash',
    title: 'Lixeira',
    titleEn: 'Recycle Bin',
    description: 'Itens excluídos aguardando restauração ou remoção definitiva',
    descriptionEn: 'Deleted items awaiting restore or permanent deletion',
    category: 'system-program',
    showOnDesktop: true,
    nonRemovable: true,
  },
  {
    id: 'notepad',
    title: 'Bloco de Notas',
    titleEn: 'Notepad',
    description: 'Editor de texto simples estilo Notepad para arquivos de configuração e textos no servidor',
    descriptionEn: 'Lightweight text editor for server configuration and text files',
    category: 'system-program',
    iconSrc: '/icons/Tools/notepad.svg',
  },
  {
    id: 'calculator',
    title: 'Calculadora',
    titleEn: 'Calculator',
    description: 'Utilitário rápido de cálculo para apoio operacional no desktop',
    descriptionEn: 'Quick operational calculator utility',
    category: 'system-program',
    iconSrc: '/icons/Tools/calculator.svg',
  },

  // Apoio operacional e administração
  {
    id: 'services',
    title: 'Services',
    titleEn: 'Services',
    description: 'Monitoramento e controle de serviços systemd autorizados',
    descriptionEn: 'Monitor and control authorized systemd services',
    category: 'infra-support',
    iconSrc: '/icons/System/settings-gear.svg',
  },
  {
    id: 'terminal',
    title: 'Terminal',
    titleEn: 'Command Prompt / Terminal',
    description: 'Terminal Linux para administração controlada do servidor Ubuntu Server 26.04',
    descriptionEn: 'Controlled Linux shell for Ubuntu Server 26.04 administration',
    category: 'infra-support',
    iconSrc: '/icons/System/terminal.svg',
  },
  {
    id: 'dashboard',
    title: 'Gerenciador do Servidor',
    titleEn: 'Server Manager',
    description: 'Visão geral do servidor e saúde dos serviços',
    descriptionEn: 'Server overview, roles, and service health',
    category: 'infra-support',
    iconSrc: '/icons/System/server-rack.svg',
  },
  {
    id: 'system',
    title: 'Sistema',
    titleEn: 'System',
    description: 'Configurações gerais, data/hora, NTP e papel de parede',
    descriptionEn: 'System settings, time, NTP, and personalization',
    category: 'infra-support',
    iconSrc: '/icons/System/window-settings.svg',
  },
  {
    id: 'security',
    title: 'Segurança',
    titleEn: 'Security',
    description: 'Autenticação, RBAC e registros de auditoria',
    descriptionEn: 'Authentication, RBAC, and audit logs',
    category: 'infra-support',
    iconSrc: '/icons/Security/shield-check-blue.svg',
  },
  {
    id: 'task-manager',
    title: 'Gerenciador de Tarefas',
    titleEn: 'Task Manager',
    description: 'Desempenho real de CPU, memória, armazenamento, rede e serviços',
    descriptionEn: 'Real-time CPU, memory, storage, network, and service performance',
    category: 'infra-support',
    iconSrc: '/icons/System/performance-chart.svg',
  },
];

export function getModuleTitle(mod: OpnModuleDefinition, language: 'en-US' | 'pt-BR'): string {
  return language === 'pt-BR' ? mod.title : mod.titleEn;
}

export function getModuleDescription(mod: OpnModuleDefinition, language: 'en-US' | 'pt-BR'): string {
  return language === 'pt-BR' ? mod.description : mod.descriptionEn;
}

/** Retorna a definição de um módulo pelo identificador. */
export function getModuleDefinition(id: OpnModuleId): OpnModuleDefinition | undefined {
  return OPN_MODULES.find((mod) => mod.id === id);
}

/** Filtra módulos cadastrados por categoria arquitetural. */
export function getModulesByCategory(category: OpnModuleCategory): OpnModuleDefinition[] {
  return OPN_MODULES.filter((mod) => mod.category === category);
}
