import type { ReactNode } from 'react';
import { ActiveDirectoryView } from './active-directory/ActiveDirectoryView';
import { CalculatorView } from './calculator/CalculatorView';
import { DnsManagerView } from './dns/DnsManagerView';
import { ExplorerView, type ExplorerSection } from './explorer/ExplorerView';
import { FileServerView } from './file-server/FileServerView';
import { GroupPolicyView } from './group-policy/GroupPolicyView';
import { TaskManagerView } from './monitoring/TaskManagerView';
import { NetworkView } from './network/NetworkView';
import { NotepadView } from './notepad/NotepadView';
import { ServerManagerView } from './server-manager/ServerManagerView';
import { ServicesView } from './services/ServicesView';
import { SystemView } from './system/SystemView';
import { TerminalView } from './terminal/TerminalView';
import type { OpnModuleDefinition, OpnModuleId } from './registry';

export interface ModuleRenderContext {
  module: OpnModuleDefinition;
  onOpenModule?: (
    moduleId: OpnModuleId,
    launchParams?: { filePath?: string }
  ) => void;
  notepadLaunchFile?: { path: string; nonce: number } | null;
  explorerLaunchSection?: {
    section: ExplorerSection;
    path?: string;
    nonce: number;
  } | null;
  onExplorerLocationChange?: (label: string) => void;
}

/**
 * Despachante central de conteúdo para janelas do OPNServer.
 *
 * Retorna `null` quando o módulo ainda não possui View dedicada (ex.: DHCP,
 * File Server, Calculadora ou Segurança), permitindo que `ModuleWindow` exiba
 * o placeholder padrão até sua implementação.
 */
export function renderModuleContent({
  module,
  onOpenModule,
  notepadLaunchFile,
  explorerLaunchSection,
  onExplorerLocationChange,
}: ModuleRenderContext): ReactNode | null {
  switch (module.id) {
    // Módulos principais V1
    case 'active-directory':
      return <ActiveDirectoryView />;
    case 'group-policy':
      return <GroupPolicyView />;
    case 'dns':
      return <DnsManagerView />;
    case 'network':
      return <NetworkView />;
    case 'fileserver':
      return <FileServerView />;

    // Recursos do sistema
    case 'explorer':
      return (
        <ExplorerView
          initialSection="this-pc"
          launchSection={explorerLaunchSection}
          onOpenModule={onOpenModule}
          onLocationChange={onExplorerLocationChange}
        />
      );
    case 'notepad':
      return <NotepadView initialFile={notepadLaunchFile} />;
    case 'calculator':
      return <CalculatorView />;

    // Apoio operacional
    case 'dashboard':
      return (
        <ServerManagerView
          initialSection="dashboard"
          onOpenModule={onOpenModule}
        />
      );
    case 'services':
      return <ServicesView />;
    case 'system':
      return <SystemView />;
    case 'task-manager':
      return <TaskManagerView />;
    case 'terminal':
      return <TerminalView />;

    // Módulos em roadmap (exibem fallback em ModuleWindow até implementação)
    case 'dhcp':
    case 'security':
    default:
      return null;
  }
}
