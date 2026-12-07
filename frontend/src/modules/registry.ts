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
  description: string;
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
    description: 'Domínio, usuários, grupos, OUs e computadores (Samba 4 AD DC)',
    category: 'core',
    iconSrc: '/images/icons/icon-ad-opnserver.svg',
  },
  {
    id: 'group-policy',
    title: 'Política de Grupo',
    description: 'Gerenciamento de Política de Grupo (GPOs) do domínio Samba 4 AD DC',
    category: 'core',
    iconSrc: '/images/icons/icon-gpo-opnserver.svg',
  },
  {
    id: 'dns',
    title: 'DNS',
    description: 'Administração de zonas e registros (Samba Internal DNS)',
    category: 'core',
    iconSrc: '/images/icons/icon-dns-opnserver.svg',
  },
  {
    id: 'dhcp',
    title: 'DHCP Server',
    description: 'Escopos, reservas e concessões (Kea DHCP)',
    category: 'core',
    iconSrc: '/images/icons/icon-dhcp-opnserver.svg',
  },
  {
    id: 'fileserver',
    title: 'File Server',
    description: 'Compartilhamentos SMB/CIFS e permissões integradas ao domínio',
    category: 'core',
    iconSrc: '/images/icons/icon-files-opnserver.svg',
  },
  {
    id: 'network',
    title: 'Rede',
    description: 'Interfaces e configuração IPv4 com rollback automático',
    category: 'core',
    iconSrc: '/images/icons/icon-rede-opnserver.svg',
  },

  // Recursos do sistema (Utilitários Desktop)
  {
    id: 'explorer',
    title: 'Explorer',
    description: 'Navegação e gerenciamento controlado de diretórios autorizados',
    category: 'system-program',
    iconSrc: '/images/icons/icon-files-opnserver.svg',
  },
  {
    id: 'trash',
    title: 'Lixeira',
    description: 'Itens excluídos aguardando restauração ou remoção definitiva',
    category: 'system-program',
    showOnDesktop: true,
    nonRemovable: true,
  },
  {
    id: 'notepad',
    title: 'Bloco de Notas',
    description: 'Editor de texto simples estilo Notepad para arquivos de configuração e textos no servidor',
    category: 'system-program',
    iconSrc: '/images/icons/icon-notepad-opnserver.svg',
  },
  {
    id: 'calculator',
    title: 'Calculadora',
    description: 'Utilitário rápido de cálculo para apoio operacional no desktop',
    category: 'system-program',
    iconSrc: '/images/icons/icon-calculator-opnserver.svg',
  },

  // Apoio operacional e administração
  {
    id: 'services',
    title: 'Services',
    description: 'Monitoramento e controle de serviços systemd autorizados',
    category: 'infra-support',
    iconSrc: '/images/icons/icon-services-opnserver.svg',
  },
  {
    id: 'terminal',
    title: 'Terminal',
    description: 'Terminal Linux para administração controlada do servidor Ubuntu Server 26.04',
    category: 'infra-support',
    iconSrc: '/images/icons/icon-terminal-opnserver.svg',
  },
  {
    id: 'dashboard',
    title: 'Gerenciador do Servidor',
    description: 'Visão geral do servidor e saúde dos serviços',
    category: 'infra-support',
    iconSrc: '/images/icons/icon-gerenciamento-opnserver.svg',
  },
  {
    id: 'system',
    title: 'Sistema',
    description: 'Configurações gerais, data/hora, NTP e papel de parede',
    category: 'infra-support',
  },
  {
    id: 'security',
    title: 'Segurança',
    description: 'Autenticação, RBAC e registros de auditoria',
    category: 'infra-support',
  },
  {
    id: 'task-manager',
    title: 'Gerenciador de Tarefas',
    description: 'Desempenho real de CPU, memória, armazenamento, rede e serviços',
    category: 'infra-support',
  },
];

/** Retorna a definição de um módulo pelo identificador. */
export function getModuleDefinition(id: OpnModuleId): OpnModuleDefinition | undefined {
  return OPN_MODULES.find((mod) => mod.id === id);
}

/** Filtra módulos cadastrados por categoria arquitetural. */
export function getModulesByCategory(category: OpnModuleCategory): OpnModuleDefinition[] {
  return OPN_MODULES.filter((mod) => mod.category === category);
}
