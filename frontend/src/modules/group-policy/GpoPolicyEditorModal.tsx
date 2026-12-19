import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, makeStyles } from '@fluentui/react-components';
import {
  ArrowLeft16Regular,
  ArrowRight16Regular,
  ArrowUp16Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  Dismiss16Regular,
  Maximize16Regular,
  PanelLeft16Regular,
  Search16Regular,
  SquareMultiple16Regular,
} from '@fluentui/react-icons';
import { useI18n } from '../../i18n/I18nContext';
import {
  updateDomainPasswordPolicy,
  updateGpoPolicies,
  type DomainPasswordPolicy,
  type DriveMapItem,
  type GpoAppControl,
  type GpoDetailsResponse,
  type GpoManagedPolicies,
  type SrpAllowedPathItem,
} from '../../services/gpoService';

export interface GpoPolicyEditorModalProps {
  open: boolean;
  details: GpoDetailsResponse | null;
  domainName?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}

type TreeNodeId =
  | 'root'
  | 'computer'
  | 'computer-policies'
  | 'computer-win-settings'
  | 'computer-account-policies'
  | 'computer-logon-security'
  | 'computer-admin-templates'
  | 'computer-removable-storage'
  | 'computer-windows-update'
  | 'computer-preferences'
  | 'user'
  | 'user-policies'
  | 'user-policy-win-settings'
  | 'user-srp'
  | 'user-admin-templates'
  | 'user-desktop'
  | 'user-control-panel'
  | 'user-network-proxy'
  | 'user-preferences'
  | 'user-win-settings'
  | 'user-drive-maps';

type PolicyItemId =
  | 'account-password'
  | 'legal-notice'
  | 'cached-logons'
  | 'usb-block'
  | 'wu-no-auto-reboot'
  | 'desktop-wallpaper'
  | 'screen-lock'
  | 'disable-cmd'
  | 'disable-regedit'
  | 'disable-control-panel'
  | 'disable-task-manager'
  | 'restrict-run'
  | 'srp-path-rules'
  | 'corporate-proxy'
  | 'drive-maps';

type PolicyTriState = 'not_configured' | 'enabled' | 'disabled';

type IconKind = 'gpo' | 'computer' | 'user' | 'folder' | 'policy';

interface EditorTreeNode {
  id: TreeNodeId;
  parentId: TreeNodeId | null;
  label: string;
  description: string;
  icon: IconKind;
  isLeaf?: boolean;
  scope?: 'computer' | 'user';
  children?: TreeNodeId[];
  hidden?: boolean;
}

interface PolicyCatalogEntry {
  id: PolicyItemId;
  nodeId: TreeNodeId;
  scope: 'computer' | 'user';
  title: string;
  help: string;
  keywords: string;
}

const DRIVE_LETTERS = 'EFGHIJKLMNOPQRSTUVWXYZ'.split('');

const DEFAULT_APP_CONTROL: GpoAppControl = {
  restrictRunEnabled: false,
  restrictRunAllowedApps: [],
  srpEnabled: false,
  srpAllowWindowsSystemRoot: true,
  srpExcludeLocalAdmins: true,
  srpAllowedPaths: [],
};

function normalizeAppControl(raw?: GpoAppControl): GpoAppControl {
  return {
    restrictRunEnabled: Boolean(raw?.restrictRunEnabled),
    restrictRunAllowedApps: Array.isArray(raw?.restrictRunAllowedApps) ? [...raw.restrictRunAllowedApps] : [],
    srpEnabled: Boolean(raw?.srpEnabled),
    srpAllowWindowsSystemRoot: raw?.srpAllowWindowsSystemRoot ?? true,
    srpExcludeLocalAdmins: raw?.srpExcludeLocalAdmins ?? true,
    srpAllowedPaths: Array.isArray(raw?.srpAllowedPaths)
      ? raw.srpAllowedPaths.map((item) => ({ path: item.path || '', description: item.description || '' }))
      : [],
  };
}

const useEditorStyles = makeStyles({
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
  menuBtn: {
    height: '20px',
    padding: '0 8px',
    fontSize: '12px',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    border: '1px solid transparent',
    borderRadius: '2px',
    backgroundColor: 'transparent',
    color: '#111827',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#e5f3ff',
      border: '1px solid #99d1ff',
    },
  },
  toolBtn: {
    width: '24px',
    height: '22px',
    padding: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: '1px solid transparent',
    borderRadius: '2px',
    backgroundColor: 'transparent',
    color: '#374151',
    cursor: 'pointer',
    ':hover:not(:disabled)': {
      backgroundColor: '#e5f3ff',
      border: '1px solid #99d1ff',
    },
    ':disabled': {
      opacity: 0.4,
      cursor: 'default',
    },
  },
  treeRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    height: '22px',
    padding: '0 6px',
    border: '1px solid transparent',
    borderRadius: '2px',
    backgroundColor: 'transparent',
    color: '#111827',
    fontSize: '12px',
    cursor: 'pointer',
    width: '100%',
    textAlign: 'left',
    whiteSpace: 'nowrap',
    ':hover': {
      backgroundColor: '#e5f3ff',
    },
  },
  treeRowActive: {
    backgroundColor: '#cce8ff',
    border: '1px solid #99d1ff',
    ':hover': {
      backgroundColor: '#cce8ff',
    },
  },
  listRow: {
    display: 'grid',
    alignItems: 'center',
    padding: '3px 10px',
    fontSize: '12px',
    color: '#111827',
    border: '1px solid transparent',
    cursor: 'default',
    userSelect: 'none',
    ':hover': {
      backgroundColor: '#e5f3ff',
    },
  },
  listRowActive: {
    backgroundColor: '#cce8ff',
    border: '1px solid #99d1ff',
    ':hover': {
      backgroundColor: '#cce8ff',
    },
  },
  bottomTab: {
    height: '21px',
    padding: '0 12px',
    fontSize: '11.5px',
    border: '1px solid #b8bcc2',
    borderTop: 'none',
    backgroundColor: '#eceef1',
    color: '#374151',
    cursor: 'pointer',
    borderBottomLeftRadius: '2px',
    borderBottomRightRadius: '2px',
  },
  bottomTabActive: {
    backgroundColor: '#ffffff',
    color: '#111827',
    fontWeight: 600,
    position: 'relative',
    top: '-1px',
    borderTop: '1px solid #ffffff',
  },
  editLink: {
    padding: 0,
    border: 'none',
    backgroundColor: 'transparent',
    color: '#0066cc',
    fontSize: '12px',
    cursor: 'pointer',
    textAlign: 'left',
    textDecoration: 'underline',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    ':hover': {
      color: '#004499',
    },
  },
});

const winInputStyle: React.CSSProperties = {
  width: '100%',
  height: '24px',
  padding: '2px 6px',
  fontSize: '12px',
  border: '1px solid #7a7a7a',
  borderRadius: 0,
  backgroundColor: '#ffffff',
  color: '#111827',
  boxSizing: 'border-box',
  fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
};

/** Ícones minimalistas no padrão OPNServer / Windows Server MMC */
function EditorIcon({ kind, size = 16 }: { kind: IconKind; size?: number }) {
  switch (kind) {
    case 'gpo':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
          <path d="M3 2h7l3 3v9H3z" fill="#FFFFFF" stroke="#4B5563" strokeWidth="1" />
          <line x1="5" y1="6.5" x2="11" y2="6.5" stroke="#2563EB" strokeWidth="1.2" />
          <line x1="5" y1="9" x2="10" y2="9" stroke="#6B7280" strokeWidth="1" />
          <circle cx="11.5" cy="11.5" r="2.6" fill="#FACC15" stroke="#854D0E" strokeWidth="0.9" />
        </svg>
      );
    case 'computer':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
          <rect x="1.5" y="2" width="13" height="9" rx="1" fill="#3B82F6" stroke="#1E3A8A" strokeWidth="1" />
          <rect x="3" y="3.5" width="10" height="6" fill="#93C5FD" />
          <path d="M6 11H10L10.8 13.5H5.2L6 11Z" fill="#94A3B8" stroke="#475569" strokeWidth="0.9" />
          <line x1="4" y1="14" x2="12" y2="14" stroke="#334155" strokeWidth="1.2" />
        </svg>
      );
    case 'user':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
          <circle cx="8" cy="5" r="2.8" fill="#60A5FA" stroke="#1D4ED8" strokeWidth="1" />
          <path d="M3 13.8C3 11.2 5.2 9.5 8 9.5C10.8 9.5 13 11.2 13 13.8V14.5H3V13.8Z" fill="#60A5FA" stroke="#1D4ED8" strokeWidth="1" />
        </svg>
      );
    case 'folder':
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
          <path d="M1.5 3.5h4.8l1.2 1.5H14.5v8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
          <path d="M1.5 5.2h13v7.8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
        </svg>
      );
    case 'policy':
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
          <rect x="2.5" y="1.5" width="11" height="13" rx="0.8" fill="#FFFFFF" stroke="#64748B" strokeWidth="1" />
          <line x1="4.8" y1="5" x2="11.2" y2="5" stroke="#2563EB" strokeWidth="1.1" />
          <line x1="4.8" y1="7.8" x2="11.2" y2="7.8" stroke="#64748B" strokeWidth="1" />
          <line x1="4.8" y1="10.6" x2="9.2" y2="10.6" stroke="#64748B" strokeWidth="1" />
        </svg>
      );
  }
}

export function GpoPolicyEditorModal({
  open,
  details,
  domainName,
  onClose,
  onSaved,
}: GpoPolicyEditorModalProps) {
  const styles = useEditorStyles();
  const { t } = useI18n();

  const [selectedNode, setSelectedNode] = useState<TreeNodeId>('root');
  const [navHistory, setNavHistory] = useState<TreeNodeId[]>(['root']);
  const [navIndex, setNavIndex] = useState(0);
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({
    root: true,
    computer: true,
    user: true,
  });
  const [showTreePane, setShowTreePane] = useState(true);
  const [treeWidth, setTreeWidth] = useState(268);
  const [viewTab, setViewTab] = useState<'extended' | 'standard'>('extended');
  const [selectedRightFolder, setSelectedRightFolder] = useState<TreeNodeId | null>(null);
  const [selectedPolicyId, setSelectedPolicyId] = useState<PolicyItemId | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [maximized, setMaximized] = useState(false);

  const [policies, setPolicies] = useState<GpoManagedPolicies | null>(null);
  const [pwPolicy, setPwPolicy] = useState<DomainPasswordPolicy | null>(null);
  const [pwDirty, setPwDirty] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [disabledFlags, setDisabledFlags] = useState<Partial<Record<PolicyItemId, boolean>>>({});
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pos, setPos] = useState({ x: 80, y: 40 });
  const [drag, setDrag] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Estado da subjanela de edição de uma diretiva (Não configurado / Habilitado / Desativado)
  const [editingPolicyId, setEditingPolicyId] = useState<PolicyItemId | null>(null);
  const [draftState, setDraftState] = useState<PolicyTriState>('not_configured');
  const [draftLegalCaption, setDraftLegalCaption] = useState('');
  const [draftLegalText, setDraftLegalText] = useState('');
  const [draftCachedLogons, setDraftCachedLogons] = useState<string>('10');
  const [draftWallpaper, setDraftWallpaper] = useState('');
  const [draftScreenTimeout, setDraftScreenTimeout] = useState<string>('600');
  const [draftProxyServer, setDraftProxyServer] = useState('');
  const [draftProxyOverride, setDraftProxyOverride] = useState('');
  const [draftDrives, setDraftDrives] = useState<DriveMapItem[]>([]);
  const [draftRestrictRunApps, setDraftRestrictRunApps] = useState<string[]>([]);
  const [newRestrictRunApp, setNewRestrictRunApp] = useState('');
  const [draftSrpAllowSysRoot, setDraftSrpAllowSysRoot] = useState(true);
  const [draftSrpExcludeAdmins, setDraftSrpExcludeAdmins] = useState(true);
  const [draftSrpPaths, setDraftSrpPaths] = useState<SrpAllowedPathItem[]>([]);
  const [draftPwPolicy, setDraftPwPolicy] = useState<DomainPasswordPolicy | null>(null);
  const [subPos, setSubPos] = useState({ x: 200, y: 90 });
  const [subDrag, setSubDrag] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const isDefaultDomainPolicy =
    details?.gpo.guid.toUpperCase() === '{31B2F340-016D-11D2-945F-00C04FB984F9}';

  useEffect(() => {
    if (open && details) {
      setSelectedNode('root');
      setNavHistory(['root']);
      setNavIndex(0);
      setExpandedNodes({ root: true, computer: true, user: true });
      setSelectedRightFolder(null);
      setSelectedPolicyId(null);
      setEditingPolicyId(null);
      setSearchQuery('');
      setMaximized(false);
      const clonedPolicies = JSON.parse(JSON.stringify(details.policies)) as GpoManagedPolicies;
      clonedPolicies.appControl = normalizeAppControl(clonedPolicies.appControl);
      setPolicies(clonedPolicies);
      setPwPolicy(details.domainPasswordPolicy ? { ...details.domainPasswordPolicy } : null);
      setPwDirty(false);
      setDirty(false);
      setDisabledFlags({});
      setErrorMsg(null);
      setSaving(false);
      setPos({
        x: Math.max(12, Math.round((window.innerWidth - 920) / 2)),
        y: Math.max(16, Math.round((window.innerHeight - 600) / 2)),
      });
    }
  }, [open, details]);

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      setPos({
        x: Math.max(8, Math.min(window.innerWidth - 260, drag.origX + (e.clientX - drag.startX))),
        y: Math.max(8, Math.min(window.innerHeight - 80, drag.origY + (e.clientY - drag.startY))),
      });
    };
    const onUp = () => setDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [drag]);

  useEffect(() => {
    if (!subDrag) return;
    const onMove = (e: PointerEvent) => {
      setSubPos({
        x: Math.max(8, Math.min(window.innerWidth - 260, subDrag.origX + (e.clientX - subDrag.startX))),
        y: Math.max(8, Math.min(window.innerHeight - 80, subDrag.origY + (e.clientY - subDrag.startY))),
      });
    };
    const onUp = () => setSubDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [subDrag]);

  const navigateTo = useCallback(
    (nodeId: TreeNodeId) => {
      setSelectedNode(nodeId);
      setSelectedRightFolder(null);
      setSelectedPolicyId(null);
      setSearchQuery('');
      setNavHistory((prev) => {
        const sliced = prev.slice(0, navIndex + 1);
        if (sliced[sliced.length - 1] === nodeId) return sliced;
        return [...sliced, nodeId];
      });
      setNavIndex((prev) => prev + 1);
    },
    [navIndex]
  );

  const gpoDisplayTitle = useMemo(() => {
    if (!details) return '';
    const dom = (domainName || '').trim().toUpperCase();
    return dom ? `${details.gpo.displayName} [${dom}]` : details.gpo.displayName;
  }, [details, domainName]);

  const treeNodes = useMemo<Record<TreeNodeId, EditorTreeNode>>(() => {
    const showAccountPolicies = Boolean(isDefaultDomainPolicy && pwPolicy);
    return {
      root: {
        id: 'root',
        parentId: null,
        label: gpoDisplayTitle || t('Group Policy Object', 'Objeto de Política de Grupo'),
        description: t(
          'Select Computer Configuration or User Configuration to manage policies applied to Windows 10/11 workstations in this domain.',
          'Selecione Configuração do Computador ou Configuração do Usuário para gerenciar diretivas aplicadas às estações Windows 10/11 neste domínio.'
        ),
        icon: 'gpo',
        children: ['computer', 'user'],
      },
      computer: {
        id: 'computer',
        parentId: 'root',
        label: t('Computer Configuration', 'Configuração do Computador'),
        description: t(
          'Policies applied when the Windows workstation starts up, regardless of which user logs on.',
          'Diretivas aplicadas na inicialização da estação Windows, independentemente do usuário que fizer logon.'
        ),
        icon: 'computer',
        scope: 'computer',
        children: ['computer-policies', 'computer-preferences'],
      },
      'computer-policies': {
        id: 'computer-policies',
        parentId: 'computer',
        label: t('Policies', 'Políticas'),
        description: t(
          'Enforced computer-level policies stored in Machine/Registry.pol and Active Directory.',
          'Políticas obrigatórias em nível de computador armazenadas em Machine/Registry.pol e no Active Directory.'
        ),
        icon: 'folder',
        scope: 'computer',
        children: ['computer-win-settings', 'computer-admin-templates'],
      },
      'computer-win-settings': {
        id: 'computer-win-settings',
        parentId: 'computer-policies',
        label: t('Windows Settings', 'Configurações do Windows'),
        description: t(
          'Security settings, pre-logon legal notices, cached offline logons and domain account policies.',
          'Configurações de segurança, aviso legal pré-logon, cache de logons offline e políticas de conta do domínio.'
        ),
        icon: 'folder',
        scope: 'computer',
        children: showAccountPolicies
          ? ['computer-account-policies', 'computer-logon-security']
          : ['computer-logon-security'],
      },
      'computer-account-policies': {
        id: 'computer-account-policies',
        parentId: 'computer-win-settings',
        label: t('Account Policies', 'Políticas de Conta'),
        description: t(
          'Domain-wide password complexity, minimum length, history, age and account lockout thresholds.',
          'Complexidade de senha, tamanho mínimo, histórico, idade e bloqueio de conta aplicados a todo o domínio.'
        ),
        icon: 'folder',
        scope: 'computer',
        isLeaf: true,
        hidden: !showAccountPolicies,
      },
      'computer-logon-security': {
        id: 'computer-logon-security',
        parentId: 'computer-win-settings',
        label: t('Security Options & Interactive Logon', 'Opções de Segurança e Logon Interativo'),
        description: t(
          'Configure pre-logon legal notice banner and cached offline domain logons on Windows workstations.',
          'Configure o aviso legal exibido antes do login e o limite de logons em cache offline nas estações Windows.'
        ),
        icon: 'folder',
        scope: 'computer',
        isLeaf: true,
      },
      'computer-admin-templates': {
        id: 'computer-admin-templates',
        parentId: 'computer-policies',
        label: t('Administrative Templates', 'Modelos Administrativos'),
        description: t(
          'Registry-based computer policies for Windows Update and removable USB storage.',
          'Políticas de computador baseadas em registro para Windows Update e armazenamento removível USB.'
        ),
        icon: 'folder',
        scope: 'computer',
        children: ['computer-removable-storage', 'computer-windows-update'],
      },
      'computer-removable-storage': {
        id: 'computer-removable-storage',
        parentId: 'computer-admin-templates',
        label: t('Removable Storage Access (USB)', 'Acesso a Armazenamento Removível (USB)'),
        description: t(
          'Restrict read/write access to USB flash drives and removable storage media on domain workstations.',
          'Restringe o acesso de leitura e gravação a pen drives USB e mídias removíveis nas estações do domínio.'
        ),
        icon: 'folder',
        scope: 'computer',
        isLeaf: true,
      },
      'computer-windows-update': {
        id: 'computer-windows-update',
        parentId: 'computer-admin-templates',
        label: t('Windows Update', 'Windows Update'),
        description: t(
          'Control automatic workstation restart behavior after scheduled Windows Update installations.',
          'Controla o comportamento de reinicialização automática após instalações agendadas do Windows Update.'
        ),
        icon: 'folder',
        scope: 'computer',
        isLeaf: true,
      },
      'computer-preferences': {
        id: 'computer-preferences',
        parentId: 'computer',
        label: t('Preferences', 'Preferências'),
        description: t(
          'Computer-level Group Policy Preferences.',
          'Preferências de Política de Grupo de Computador.'
        ),
        icon: 'folder',
        scope: 'computer',
        isLeaf: true,
      },
      user: {
        id: 'user',
        parentId: 'root',
        label: t('User Configuration', 'Configuração do Usuário'),
        description: t(
          'Policies and Preferences applied when a domain user logs on to a Windows 10/11 workstation.',
          'Políticas e Preferências aplicadas quando um usuário do domínio faz logon em uma estação Windows 10/11.'
        ),
        icon: 'user',
        scope: 'user',
        children: ['user-policies', 'user-preferences'],
      },
      'user-policies': {
        id: 'user-policies',
        parentId: 'user',
        label: t('Policies', 'Políticas'),
        description: t(
          'Enforced user-level policies stored in User/Registry.pol.',
          'Políticas obrigatórias em nível de usuário armazenadas em User/Registry.pol.'
        ),
        icon: 'folder',
        scope: 'user',
        children: ['user-policy-win-settings', 'user-admin-templates'],
      },
      'user-policy-win-settings': {
        id: 'user-policy-win-settings',
        parentId: 'user-policies',
        label: t('Windows Settings', 'Configurações do Windows'),
        description: t(
          'User-level security settings including Software Restriction Policies (SRP).',
          'Configurações de segurança em nível de usuário, incluindo Políticas de Restrição de Software (SRP).'
        ),
        icon: 'folder',
        scope: 'user',
        children: ['user-srp'],
      },
      'user-srp': {
        id: 'user-srp',
        parentId: 'user-policy-win-settings',
        label: t('Software Restriction Policies (SRP)', 'Políticas de Restrição de Software (SRP)'),
        description: t(
          'Block all applications by default (Disallowed) and allow execution only from explicitly approved full paths or folders.',
          'Bloqueia todos os programas por padrão (Não Permitido) e libera execução apenas nos caminhos completos ou pastas autorizados.'
        ),
        icon: 'folder',
        scope: 'user',
        isLeaf: true,
      },
      'user-admin-templates': {
        id: 'user-admin-templates',
        parentId: 'user-policies',
        label: t('Administrative Templates', 'Modelos Administrativos'),
        description: t(
          'Desktop standardization, workstation restrictions and corporate proxy settings.',
          'Padronização da área de trabalho, restrições de estação e proxy corporativo.'
        ),
        icon: 'folder',
        scope: 'user',
        children: ['user-desktop', 'user-control-panel', 'user-network-proxy'],
      },
      'user-desktop': {
        id: 'user-desktop',
        parentId: 'user-admin-templates',
        label: t('Desktop', 'Área de Trabalho'),
        description: t(
          'Standardize the corporate desktop wallpaper and enforce automatic screen lock timeout on inactivity.',
          'Padronize o papel de parede corporativo e imponha o bloqueio automático de tela por inatividade.'
        ),
        icon: 'folder',
        scope: 'user',
        isLeaf: true,
      },
      'user-control-panel': {
        id: 'user-control-panel',
        parentId: 'user-admin-templates',
        label: t('Control Panel & System', 'Painel de Controle e Sistema'),
        description: t(
          'Block Command Prompt (CMD), Registry Editor (regedit), Control Panel and Task Manager for domain users.',
          'Bloqueie Prompt de Comando (CMD), Editor de Registro (regedit), Painel de Controle e Gerenciador de Tarefas.'
        ),
        icon: 'folder',
        scope: 'user',
        isLeaf: true,
      },
      'user-network-proxy': {
        id: 'user-network-proxy',
        parentId: 'user-admin-templates',
        label: t('Network & Proxy', 'Rede e Proxy'),
        description: t(
          'Configure HTTP/HTTPS proxy server and bypass exceptions for user web traffic.',
          'Configure o servidor proxy HTTP/HTTPS e a lista de exceções para o tráfego web dos usuários.'
        ),
        icon: 'folder',
        scope: 'user',
        isLeaf: true,
      },
      'user-preferences': {
        id: 'user-preferences',
        parentId: 'user',
        label: t('Preferences', 'Preferências'),
        description: t(
          'Group Policy Preferences applied to the user session.',
          'Preferências de Política de Grupo aplicadas na sessão do usuário.'
        ),
        icon: 'folder',
        scope: 'user',
        children: ['user-win-settings'],
      },
      'user-win-settings': {
        id: 'user-win-settings',
        parentId: 'user-preferences',
        label: t('Windows Settings', 'Configurações do Windows'),
        description: t(
          'User session environment preferences such as SMB Network Drive Maps.',
          'Preferências de ambiente da sessão do usuário, como Mapeamentos de Unidade de Rede SMB.'
        ),
        icon: 'folder',
        scope: 'user',
        children: ['user-drive-maps'],
      },
      'user-drive-maps': {
        id: 'user-drive-maps',
        parentId: 'user-win-settings',
        label: t('Drive Maps', 'Mapeamentos de Unidade'),
        description: t(
          'Automatically map SMB shared folders to drive letters (E:–Z:) at Windows logon.',
          'Mapeie pastas compartilhadas SMB automaticamente em letras de unidade (E:–Z:) no logon do Windows.'
        ),
        icon: 'folder',
        scope: 'user',
        isLeaf: true,
      },
    };
  }, [gpoDisplayTitle, isDefaultDomainPolicy, pwPolicy, t]);

  // Catálogo unificado de todas as diretivas suportadas na V1
  const policyCatalog = useMemo<PolicyCatalogEntry[]>(() => {
    const list: PolicyCatalogEntry[] = [];
    if (isDefaultDomainPolicy && pwPolicy) {
      list.push({
        id: 'account-password',
        nodeId: 'computer-account-policies',
        scope: 'computer',
        title: t('Password Policy & Account Lockout Policy', 'Política de Senha e Bloqueio de Conta'),
        help: t(
          'Configures domain-wide password complexity, minimum length, password history, age limits and account lockout thresholds in Active Directory (Default Domain Policy).',
          'Configura complexidade de senha, tamanho mínimo, histórico, validade e limites de bloqueio de conta em todo o domínio Active Directory (Default Domain Policy).'
        ),
        keywords: 'senha password lockout complexidade bloqueio conta',
      });
    }
    list.push(
      {
        id: 'legal-notice',
        nodeId: 'computer-logon-security',
        scope: 'computer',
        title: t(
          'Interactive logon: Message title and text for users attempting to log on',
          'Logon interativo: Título e mensagem de aviso legal pré-logon'
        ),
        help: t(
          'Displays a custom legal notice dialog box with title and message before users sign in to Windows 10/11 workstations.',
          'Exibe uma janela de aviso legal personalizada com título e mensagem antes que os usuários façam login nas estações Windows 10/11.'
        ),
        keywords: 'aviso legal pre logon banner legalnoticecaption legalnoticetext',
      },
      {
        id: 'cached-logons',
        nodeId: 'computer-logon-security',
        scope: 'computer',
        title: t(
          'Interactive logon: Number of previous logons to cache',
          'Logon interativo: Número de logons anteriores em cache offline'
        ),
        help: t(
          'Controls how many domain user credentials Windows caches locally to allow sign-in when the domain controller is unavailable (0 to 50).',
          'Define quantas credenciais de domínio o Windows armazena em cache local para permitir logon caso o controlador de domínio esteja indisponível (0 a 50).'
        ),
        keywords: 'cache logon offline cachedlogonscount',
      },
      {
        id: 'usb-block',
        nodeId: 'computer-removable-storage',
        scope: 'computer',
        title: t(
          'All Removable Storage classes: Deny all access (USB Drives)',
          'Todas as classes de Armazenamento Removível: Negar todo o acesso (Pen Drives USB)'
        ),
        help: t(
          'Denies read and write access to removable storage devices such as USB flash drives on domain workstations (applied to Machine and User Registry.pol).',
          'Bloqueia leitura e gravação em dispositivos de armazenamento removível como pen drives USB nas estações do domínio (aplicado em Machine e User Registry.pol).'
        ),
        keywords: 'usb pendrive pen drive removivel storage deny_all',
      },
      {
        id: 'wu-no-auto-reboot',
        nodeId: 'computer-windows-update',
        scope: 'computer',
        title: t(
          'No auto-restart with logged on users for scheduled automatic updates',
          'Não reiniciar automaticamente com usuários conectados para atualizações agendadas'
        ),
        help: t(
          'Prevents Windows Update from automatically restarting the workstation while a user is signed in.',
          'Impede que o Windows Update reinicie automaticamente a estação enquanto houver um usuário conectado.'
        ),
        keywords: 'windows update restart reiniciar noautoreboot',
      },
      {
        id: 'desktop-wallpaper',
        nodeId: 'user-desktop',
        scope: 'user',
        title: t('Desktop Wallpaper', 'Papel de Parede da Área de Trabalho'),
        help: t(
          'Specifies a corporate desktop wallpaper image from a network UNC path (such as NETLOGON) and prevents users from changing it.',
          'Define uma imagem corporativa de papel de parede a partir de um caminho de rede UNC (como o compartilhamento NETLOGON) e impede alterações pelo usuário.'
        ),
        keywords: 'wallpaper papel de parede fundo desktop area de trabalho',
      },
      {
        id: 'screen-lock',
        nodeId: 'user-desktop',
        scope: 'user',
        title: t(
          'Screen saver timeout and password protect on resume',
          'Bloqueio automático de tela por inatividade (exigir senha)'
        ),
        help: t(
          'Automatically locks the user desktop after the specified inactivity period (60 to 86400 seconds) and requires the user password on resume.',
          'Bloqueia automaticamente a tela do usuário após o tempo de inatividade informado (60 a 86400 segundos) e exige senha ao retornar.'
        ),
        keywords: 'tela screen lock saver bloqueio inatividade timeout',
      },
      {
        id: 'disable-cmd',
        nodeId: 'user-control-panel',
        scope: 'user',
        title: t('Prevent access to the command prompt (CMD)', 'Impedir acesso ao Prompt de Comando (CMD)'),
        help: t(
          'Prevents domain users from running the interactive command prompt (cmd.exe) and batch scripts.',
          'Impede que usuários do domínio executem o Prompt de Comando (cmd.exe) e scripts em lote.'
        ),
        keywords: 'cmd prompt comando terminal disablecmd',
      },
      {
        id: 'disable-regedit',
        nodeId: 'user-control-panel',
        scope: 'user',
        title: t(
          'Prevent access to registry editing tools (regedit)',
          'Impedir acesso às ferramentas de edição do Registro (regedit)'
        ),
        help: t(
          'Disables Windows Registry Editor (regedit.exe) for domain users.',
          'Desabilita o Editor de Registro do Windows (regedit.exe) para os usuários do domínio.'
        ),
        keywords: 'regedit registro registry disableregistrytools',
      },
      {
        id: 'disable-control-panel',
        nodeId: 'user-control-panel',
        scope: 'user',
        title: t(
          'Prohibit access to Control Panel and PC settings',
          'Proibir acesso ao Painel de Controle e Configurações do PC'
        ),
        help: t(
          'Hides and blocks access to the Windows Control Panel and modern Settings application.',
          'Oculta e bloqueia o acesso ao Painel de Controle e ao aplicativo Configurações do Windows.'
        ),
        keywords: 'painel controle control panel settings nocontrolpanel',
      },
      {
        id: 'disable-task-manager',
        nodeId: 'user-control-panel',
        scope: 'user',
        title: t('Remove Task Manager', 'Remover Gerenciador de Tarefas'),
        help: t(
          'Prevents users from starting Windows Task Manager (Ctrl+Shift+Esc or Ctrl+Alt+Del).',
          'Impede que os usuários abram o Gerenciador de Tarefas do Windows (Ctrl+Shift+Esc ou Ctrl+Alt+Del).'
        ),
        keywords: 'task manager gerenciador tarefas taskmgr disabletaskmgr',
      },
      {
        id: 'restrict-run',
        nodeId: 'user-control-panel',
        scope: 'user',
        title: t(
          'Run only specified Windows applications (RestrictRun)',
          'Executar apenas aplicativos especificados do Windows (RestrictRun)'
        ),
        help: t(
          'Blocks all programs launched through Windows Explorer and allows only the executable file names listed here (e.g. chrome.exe, WINWORD.EXE, notepad.exe). Works across all Windows 10/11 editions via User/Registry.pol.',
          'Bloqueia todos os programas abertos pelo Windows Explorer e libera apenas os nomes de executáveis informados (ex.: chrome.exe, WINWORD.EXE, notepad.exe). Funciona em todas as edições do Windows 10/11 via User/Registry.pol.'
        ),
        keywords: 'restrictrun aplicativos programas liberar bloquear executaveis whitelist allowlist',
      },
      {
        id: 'srp-path-rules',
        nodeId: 'user-srp',
        scope: 'user',
        title: t(
          'Software Restriction Policies: Disallow all and allow only specified paths (SRP)',
          'Políticas de Restrição de Software (SRP): Bloquear tudo e liberar apenas caminhos especificados'
        ),
        help: t(
          'Sets Software Restriction Policies DefaultLevel to Disallowed (0) and creates Unrestricted Path Rules only for the approved executable paths or folders (e.g. C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe or C:\\Sistema\\*). Keep %SystemRoot% and Exclude Local Administrators enabled to avoid locking out Windows shell or admin accounts.',
          'Define o nível padrão do SRP como Não Permitido (0) e cria Regras de Caminho Irrestrito apenas para os caminhos ou pastas autorizados (ex.: C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe ou C:\\Sistema\\*). Mantenha %SystemRoot% e a exceção de Administradores Locais marcados para não travar o Explorer ou contas administrativas.'
        ),
        keywords: 'srp software restriction policies caminho path safer codeidentifiers bloquear programas whitelist allowlist',
      },
      {
        id: 'corporate-proxy',
        nodeId: 'user-network-proxy',
        scope: 'user',
        title: t('Corporate HTTP/HTTPS Proxy', 'Proxy Corporativo HTTP/HTTPS'),
        help: t(
          'Configures a corporate proxy server (host:port) and bypass exception list for user web traffic.',
          'Configura um servidor proxy corporativo (host:porta) e lista de exceções para o tráfego web dos usuários.'
        ),
        keywords: 'proxy http https internet rede network',
      },
      {
        id: 'drive-maps',
        nodeId: 'user-drive-maps',
        scope: 'user',
        title: t('Network Drive Maps (SMB Shares)', 'Mapeamento de Unidades de Rede (SMB)'),
        help: t(
          'Maps SMB shared folders automatically to drive letters (E:–Z:) at Windows logon via User/Preferences/Drives/Drives.xml.',
          'Mapeia pastas compartilhadas SMB automaticamente para letras de unidade (E:–Z:) no logon do Windows via User/Preferences/Drives/Drives.xml.'
        ),
        keywords: 'drive map unidade rede mapeamento smb pasta compartilhada drives.xml',
      }
    );
    return list;
  }, [isDefaultDomainPolicy, pwPolicy, t]);

  const getPolicyState = useCallback(
    (id: PolicyItemId): PolicyTriState => {
      if (!policies) return 'not_configured';
      let isEnabled = false;
      switch (id) {
        case 'account-password':
          isEnabled = Boolean(isDefaultDomainPolicy && pwPolicy);
          break;
        case 'legal-notice':
          isEnabled = Boolean(
            policies.logonSecurity.legalNoticeCaption.trim() || policies.logonSecurity.legalNoticeText.trim()
          );
          break;
        case 'cached-logons':
          isEnabled = policies.logonSecurity.cachedLogonsCount !== null;
          break;
        case 'usb-block':
          isEnabled = policies.restrictions.blockRemovableStorage;
          break;
        case 'wu-no-auto-reboot':
          isEnabled = policies.networkAndUpdates.noAutoRebootWithLoggedOnUsers;
          break;
        case 'desktop-wallpaper':
          isEnabled = Boolean(policies.logonSecurity.wallpaperPath.trim());
          break;
        case 'screen-lock':
          isEnabled = policies.logonSecurity.screenLockTimeoutSec !== null;
          break;
        case 'disable-cmd':
          isEnabled = policies.restrictions.disableCmd;
          break;
        case 'disable-regedit':
          isEnabled = policies.restrictions.disableRegedit;
          break;
        case 'disable-control-panel':
          isEnabled = policies.restrictions.disableControlPanel;
          break;
        case 'disable-task-manager':
          isEnabled = policies.restrictions.disableTaskManager;
          break;
        case 'restrict-run':
          isEnabled = Boolean(policies.appControl?.restrictRunEnabled);
          break;
        case 'srp-path-rules':
          isEnabled = Boolean(policies.appControl?.srpEnabled);
          break;
        case 'corporate-proxy':
          isEnabled = policies.networkAndUpdates.proxyEnabled;
          break;
        case 'drive-maps':
          isEnabled = policies.driveMaps.length > 0;
          break;
      }
      if (isEnabled) return 'enabled';
      return disabledFlags[id] ? 'disabled' : 'not_configured';
    },
    [policies, isDefaultDomainPolicy, pwPolicy, disabledFlags]
  );

  const getPolicyComment = useCallback(
    (id: PolicyItemId): string => {
      if (!policies) return t('No', 'Não');
      switch (id) {
        case 'account-password':
          return pwPolicy ? `${t('Min', 'Mín')}: ${pwPolicy.minPwdLength} | ${t('Lockout', 'Bloqueio')}: ${pwPolicy.accountLockoutThreshold}` : t('No', 'Não');
        case 'legal-notice':
          return policies.logonSecurity.legalNoticeCaption.trim() || t('No', 'Não');
        case 'cached-logons':
          return policies.logonSecurity.cachedLogonsCount !== null ? `${policies.logonSecurity.cachedLogonsCount}` : t('No', 'Não');
        case 'desktop-wallpaper':
          return policies.logonSecurity.wallpaperPath.trim() || t('No', 'Não');
        case 'screen-lock':
          return policies.logonSecurity.screenLockTimeoutSec !== null ? `${policies.logonSecurity.screenLockTimeoutSec}s` : t('No', 'Não');
        case 'corporate-proxy':
          return policies.networkAndUpdates.proxyEnabled && policies.networkAndUpdates.proxyServer.trim()
            ? policies.networkAndUpdates.proxyServer.trim()
            : t('No', 'Não');
        case 'restrict-run': {
          const apps = policies.appControl?.restrictRunAllowedApps ?? [];
          return policies.appControl?.restrictRunEnabled && apps.length > 0
            ? `${apps.length} ${t('app(s)', 'app(s)')}: ${apps.slice(0, 3).join(', ')}${apps.length > 3 ? '...' : ''}`
            : t('No', 'Não');
        }
        case 'srp-path-rules': {
          const paths = policies.appControl?.srpAllowedPaths ?? [];
          return policies.appControl?.srpEnabled
            ? `${paths.length} ${t('path rule(s)', 'regra(s) de caminho')}`
            : t('No', 'Não');
        }
        case 'drive-maps':
          return policies.driveMaps.length > 0
            ? policies.driveMaps.map((d) => `${d.letter}:`).join(', ')
            : t('No', 'Não');
        default:
          return t('No', 'Não');
      }
    },
    [policies, pwPolicy, t]
  );

  const openPolicyDialog = useCallback(
    (id: PolicyItemId) => {
      if (!policies) return;
      setEditingPolicyId(id);
      setDraftState(getPolicyState(id));
      setDraftLegalCaption(policies.logonSecurity.legalNoticeCaption);
      setDraftLegalText(policies.logonSecurity.legalNoticeText);
      setDraftCachedLogons(
        policies.logonSecurity.cachedLogonsCount !== null ? String(policies.logonSecurity.cachedLogonsCount) : '10'
      );
      setDraftWallpaper(policies.logonSecurity.wallpaperPath);
      setDraftScreenTimeout(
        policies.logonSecurity.screenLockTimeoutSec !== null ? String(policies.logonSecurity.screenLockTimeoutSec) : '600'
      );
      setDraftProxyServer(policies.networkAndUpdates.proxyServer);
      setDraftProxyOverride(policies.networkAndUpdates.proxyOverride);
      setDraftDrives(policies.driveMaps.map((d) => ({ ...d })));
      const ac = normalizeAppControl(policies.appControl);
      setDraftRestrictRunApps([...ac.restrictRunAllowedApps]);
      setNewRestrictRunApp('');
      setDraftSrpAllowSysRoot(ac.srpAllowWindowsSystemRoot);
      setDraftSrpExcludeAdmins(ac.srpExcludeLocalAdmins);
      setDraftSrpPaths(ac.srpAllowedPaths.map((item) => ({ ...item })));
      setDraftPwPolicy(pwPolicy ? { ...pwPolicy } : null);
      setSubPos({
        x: Math.max(24, Math.round((window.innerWidth - 540) / 2)),
        y: Math.max(32, Math.round((window.innerHeight - 420) / 2)),
      });
    },
    [policies, pwPolicy, getPolicyState]
  );

  const applyPolicyDialogDraft = useCallback(
    (closeDialog: boolean) => {
      if (!editingPolicyId || !policies) return;
      const enabled = draftState === 'enabled';
      setDisabledFlags((prev) => ({
        ...prev,
        [editingPolicyId]: draftState === 'disabled',
      }));

      if (editingPolicyId === 'account-password') {
        if (enabled && draftPwPolicy) {
          setPwPolicy({ ...draftPwPolicy });
          setPwDirty(true);
          setDirty(true);
        }
      } else {
        setPolicies((prev) => {
          if (!prev) return prev;
          const next: GpoManagedPolicies = {
            ...prev,
            restrictions: { ...prev.restrictions },
            appControl: normalizeAppControl(prev.appControl),
            logonSecurity: { ...prev.logonSecurity },
            networkAndUpdates: { ...prev.networkAndUpdates },
            driveMaps: prev.driveMaps.map((d) => ({ ...d })),
          };
          switch (editingPolicyId) {
            case 'legal-notice':
              next.logonSecurity.legalNoticeCaption = enabled ? draftLegalCaption.trim() : '';
              next.logonSecurity.legalNoticeText = enabled ? draftLegalText.trim() : '';
              break;
            case 'cached-logons': {
              const num = Number(draftCachedLogons);
              next.logonSecurity.cachedLogonsCount =
                enabled && !Number.isNaN(num) ? Math.max(0, Math.min(50, num)) : null;
              break;
            }
            case 'usb-block':
              next.restrictions.blockRemovableStorage = enabled;
              break;
            case 'wu-no-auto-reboot':
              next.networkAndUpdates.noAutoRebootWithLoggedOnUsers = enabled;
              break;
            case 'desktop-wallpaper':
              next.logonSecurity.wallpaperPath = enabled ? draftWallpaper.trim() : '';
              break;
            case 'screen-lock': {
              const sec = Number(draftScreenTimeout);
              next.logonSecurity.screenLockTimeoutSec =
                enabled && !Number.isNaN(sec) ? Math.max(60, Math.min(86400, sec)) : null;
              break;
            }
            case 'disable-cmd':
              next.restrictions.disableCmd = enabled;
              break;
            case 'disable-regedit':
              next.restrictions.disableRegedit = enabled;
              break;
            case 'disable-control-panel':
              next.restrictions.disableControlPanel = enabled;
              break;
            case 'disable-task-manager':
              next.restrictions.disableTaskManager = enabled;
              break;
            case 'restrict-run': {
              const cleanedApps = draftRestrictRunApps.map((a) => a.trim()).filter(Boolean);
              next.appControl = {
                ...(next.appControl ?? DEFAULT_APP_CONTROL),
                restrictRunEnabled: enabled,
                restrictRunAllowedApps: enabled ? cleanedApps : [],
              };
              break;
            }
            case 'srp-path-rules': {
              const cleanedPaths = draftSrpPaths
                .map((item) => ({ path: item.path.trim(), description: item.description.trim() }))
                .filter((item) => item.path.length > 0);
              next.appControl = {
                ...(next.appControl ?? DEFAULT_APP_CONTROL),
                srpEnabled: enabled,
                srpAllowWindowsSystemRoot: enabled ? draftSrpAllowSysRoot : true,
                srpExcludeLocalAdmins: enabled ? draftSrpExcludeAdmins : true,
                srpAllowedPaths: enabled ? cleanedPaths : [],
              };
              break;
            }
            case 'corporate-proxy':
              next.networkAndUpdates.proxyEnabled = enabled;
              next.networkAndUpdates.proxyServer = enabled ? draftProxyServer.trim() : '';
              next.networkAndUpdates.proxyOverride = enabled ? draftProxyOverride.trim() : '';
              break;
            case 'drive-maps':
              next.driveMaps = enabled ? draftDrives.map((d) => ({ ...d })) : [];
              break;
          }
          return next;
        });
        setDirty(true);
      }

      if (closeDialog) {
        setEditingPolicyId(null);
      }
    },
    [
      editingPolicyId,
      policies,
      draftState,
      draftPwPolicy,
      draftLegalCaption,
      draftLegalText,
      draftCachedLogons,
      draftWallpaper,
      draftScreenTimeout,
      draftProxyServer,
      draftProxyOverride,
      draftDrives,
      draftRestrictRunApps,
      draftSrpAllowSysRoot,
      draftSrpExcludeAdmins,
      draftSrpPaths,
    ]
  );

  const activeCountByNode = useMemo<Record<TreeNodeId, number>>(() => {
    const counts: Record<TreeNodeId, number> = {
      root: 0,
      computer: 0,
      'computer-policies': 0,
      'computer-win-settings': 0,
      'computer-account-policies': 0,
      'computer-logon-security': 0,
      'computer-admin-templates': 0,
      'computer-removable-storage': 0,
      'computer-windows-update': 0,
      'computer-preferences': 0,
      user: 0,
      'user-policies': 0,
      'user-policy-win-settings': 0,
      'user-srp': 0,
      'user-admin-templates': 0,
      'user-desktop': 0,
      'user-control-panel': 0,
      'user-network-proxy': 0,
      'user-preferences': 0,
      'user-win-settings': 0,
      'user-drive-maps': 0,
    };
    policyCatalog.forEach((entry) => {
      if (getPolicyState(entry.id) === 'enabled') {
        let cur: TreeNodeId | null = entry.nodeId;
        while (cur) {
          counts[cur] = (counts[cur] ?? 0) + 1;
          cur = treeNodes[cur]?.parentId ?? null;
        }
      }
    });
    return counts;
  }, [policyCatalog, getPolicyState, treeNodes]);

  const filteredSearch = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return policyCatalog.filter(
      (item) => item.title.toLowerCase().includes(q) || item.keywords.toLowerCase().includes(q)
    );
  }, [searchQuery, policyCatalog]);

  const leafPolicies = useMemo(
    () => (searchQuery.trim() ? filteredSearch : policyCatalog.filter((p) => p.nodeId === selectedNode)),
    [searchQuery, filteredSearch, policyCatalog, selectedNode]
  );

  if (!open || !details || !policies) {
    return null;
  }

  const currentNode = treeNodes[selectedNode] ?? treeNodes.root;
  const canGoBack = navIndex > 0;
  const canGoForward = navIndex < navHistory.length - 1;
  const canGoUp = currentNode.parentId !== null;

  const handleGoBack = () => {
    if (!canGoBack) return;
    const nextIdx = navIndex - 1;
    setNavIndex(nextIdx);
    setSelectedNode(navHistory[nextIdx]);
    setSelectedRightFolder(null);
    setSelectedPolicyId(null);
  };

  const handleGoForward = () => {
    if (!canGoForward) return;
    const nextIdx = navIndex + 1;
    setNavIndex(nextIdx);
    setSelectedNode(navHistory[nextIdx]);
    setSelectedRightFolder(null);
    setSelectedPolicyId(null);
  };

  const handleGoUp = () => {
    if (currentNode.parentId) {
      navigateTo(currentNode.parentId);
    }
  };

  const toggleExpand = (nodeId: TreeNodeId) => {
    setExpandedNodes((prev) => ({ ...prev, [nodeId]: !prev[nodeId] }));
  };

  const expandAll = () => {
    const next: Record<string, boolean> = {};
    (Object.keys(treeNodes) as TreeNodeId[]).forEach((k) => {
      next[k] = true;
    });
    setExpandedNodes(next);
  };

  const collapseAll = () => {
    setExpandedNodes({ root: true, computer: true, user: true });
  };

  async function handleSave(closeAfter: boolean) {
    if (!details || !policies || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await updateGpoPolicies(details.gpo.guid, policies);
      if (isDefaultDomainPolicy && pwPolicy && pwDirty) {
        await updateDomainPasswordPolicy(pwPolicy);
        setPwDirty(false);
      }
      setDirty(false);
      onSaved(
        t(
          `Policies saved to SYSVOL (v${res.userVersion}/${res.machineVersion}). Run "gpupdate /force" on Windows workstations.`,
          `Diretivas salvas no SYSVOL (v${res.userVersion}/${res.machineVersion}). Execute "gpupdate /force" nas estações Windows.`
        )
      );
      if (closeAfter) {
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to save GPO policies.', 'Falha ao salvar diretivas da GPO.'));
    } finally {
      setSaving(false);
    }
  }

  const formatStateLabel = (state: PolicyTriState) => {
    if (state === 'enabled') return t('Enabled', 'Habilitado');
    if (state === 'disabled') return t('Disabled', 'Desativado');
    return t('Not configured', 'Não configurado');
  };

  const renderTree = (nodeId: TreeNodeId, depth: number): React.ReactNode => {
    const node = treeNodes[nodeId];
    if (!node || node.hidden) return null;
    const visibleChildren = (node.children ?? []).filter((cid) => !treeNodes[cid]?.hidden);
    const hasChildren = visibleChildren.length > 0;
    const isExpanded = Boolean(expandedNodes[nodeId]);
    const isActive = selectedNode === nodeId && !searchQuery.trim();

    return (
      <div key={nodeId}>
        <button
          type="button"
          className={`${styles.treeRow} ${isActive ? styles.treeRowActive : ''}`}
          style={{ paddingLeft: `${depth * 14 + 4}px` }}
          onClick={() => navigateTo(nodeId)}
          onDoubleClick={() => {
            if (hasChildren) toggleExpand(nodeId);
          }}
        >
          <span
            onClick={(e) => {
              if (!hasChildren) return;
              e.stopPropagation();
              toggleExpand(nodeId);
            }}
            style={{
              width: '14px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#6b7280',
              flexShrink: 0,
            }}
          >
            {hasChildren ? (isExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />) : null}
          </span>
          <EditorIcon kind={node.icon} size={15} />
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              fontWeight: depth === 0 || isActive ? 600 : 400,
              flex: 1,
            }}
          >
            {node.label}
          </span>
        </button>
        {hasChildren && isExpanded && visibleChildren.map((cid) => renderTree(cid, depth + 1))}
      </div>
    );
  };

  const visibleChildNodes = (currentNode.children ?? [])
    .map((cid) => treeNodes[cid])
    .filter((n): n is EditorTreeNode => Boolean(n && !n.hidden));

  const inspectedChildNode = selectedRightFolder ? treeNodes[selectedRightFolder] : null;
  const inspectedPolicy = selectedPolicyId ? policyCatalog.find((p) => p.id === selectedPolicyId) ?? null : null;
  const editingPolicy = editingPolicyId ? policyCatalog.find((p) => p.id === editingPolicyId) ?? null : null;

  const isPolicyListMode = Boolean(searchQuery.trim() || currentNode.isLeaf);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'transparent',
        pointerEvents: 'none',
        zIndex: 4200,
      }}
    >
      {/* Janela Principal: Group Policy Management Editor */}
      <div
        role="dialog"
        aria-label={t('Group Policy Management Editor', 'Editor de Gerenciamento de Política de Grupo')}
        style={{
          position: 'fixed',
          left: maximized ? '12px' : `${pos.x}px`,
          top: maximized ? '12px' : `${pos.y}px`,
          pointerEvents: 'auto',
          width: maximized ? 'calc(100vw - 24px)' : 'min(920px, calc(100vw - 24px))',
          height: maximized ? 'calc(100vh - 56px)' : 'min(600px, calc(100vh - 48px))',
          backgroundColor: '#f0f0f0',
          border: '1px solid #8f8f8f',
          borderRadius: 0,
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
          fontSize: '12px',
          color: '#111827',
        }}
      >
        {/* Barra de Título */}
        <div
          data-mmc-titlebar="true"
          onPointerDown={(e) => {
            if (maximized || (e.target as HTMLElement).closest('button')) return;
            e.preventDefault();
            setDrag({ startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y });
          }}
          onDoubleClick={() => setMaximized((prev) => !prev)}
          style={{
            height: '30px',
            padding: '0 4px 0 8px',
            backgroundColor: '#f5f5f5',
            borderBottom: '1px solid #e5e7eb',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '12px',
            fontWeight: 400,
            color: '#111827',
            cursor: maximized ? 'default' : 'move',
            userSelect: 'none',
            flexShrink: 0,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <EditorIcon kind="gpo" size={16} />
            <span>
              {t('Group Policy Management Editor', 'Editor de Gerenciamento de Política de Grupo')} — {details.gpo.displayName}
            </span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
            <Button
              appearance="subtle"
              size="small"
              icon={maximized ? <SquareMultiple16Regular /> : <Maximize16Regular />}
              aria-label={maximized ? t('Restore', 'Restaurar') : t('Maximize', 'Maximizar')}
              onClick={() => setMaximized((prev) => !prev)}
            />
            <Button
              appearance="subtle"
              size="small"
              icon={<Dismiss16Regular />}
              aria-label={t('Close', 'Fechar')}
              disabled={saving}
              onClick={onClose}
            />
          </span>
        </div>

        {/* Barra de Menu MMC */}
        <div
          style={{
            height: '24px',
            padding: '0 6px',
            backgroundColor: '#ffffff',
            borderBottom: '1px solid #e5e7eb',
            display: 'flex',
            alignItems: 'center',
            gap: '2px',
            flexShrink: 0,
          }}
        >
          <button type="button" className={styles.menuBtn} onClick={() => void handleSave(false)} disabled={saving}>
            {t('File', 'Arquivo')}
          </button>
          <button type="button" className={styles.menuBtn} onClick={expandAll}>
            {t('Expand All', 'Expandir Tudo')}
          </button>
          <button type="button" className={styles.menuBtn} onClick={collapseAll}>
            {t('Collapse All', 'Recolher Tudo')}
          </button>
          <button type="button" className={styles.menuBtn} onClick={() => setShowTreePane((prev) => !prev)}>
            {t('View', 'Exibir')}
          </button>
        </div>

        {/* Barra de Ferramentas MMC + Pesquisa */}
        <div
          style={{
            height: '30px',
            padding: '0 8px',
            backgroundColor: '#f5f6f7',
            borderBottom: '1px solid #d1d5db',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
            <button type="button" className={styles.toolBtn} disabled={!canGoBack} title={t('Back', 'Voltar')} onClick={handleGoBack}>
              <ArrowLeft16Regular />
            </button>
            <button type="button" className={styles.toolBtn} disabled={!canGoForward} title={t('Forward', 'Avançar')} onClick={handleGoForward}>
              <ArrowRight16Regular />
            </button>
            <button type="button" className={styles.toolBtn} disabled={!canGoUp} title={t('Up One Level', 'Um Nível Acima')} onClick={handleGoUp}>
              <ArrowUp16Regular />
            </button>
            <div style={{ width: '1px', height: '16px', backgroundColor: '#d1d5db', margin: '0 4px' }} />
            <button
              type="button"
              className={styles.toolBtn}
              title={t('Show/Hide Console Tree', 'Mostrar/Ocultar Árvore do Console')}
              onClick={() => setShowTreePane((prev) => !prev)}
              style={showTreePane ? { backgroundColor: '#e5f3ff', border: '1px solid #99d1ff' } : undefined}
            >
              <PanelLeft16Regular />
            </button>
          </div>

          <div style={{ position: 'relative', width: '240px', maxWidth: '45%' }}>
            <Search16Regular
              style={{
                position: 'absolute',
                left: '6px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: '#6b7280',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('Find policy (e.g. wallpaper, USB, proxy)...', 'Buscar diretiva (ex.: papel, USB, proxy)...')}
              style={{
                ...winInputStyle,
                height: '22px',
                paddingLeft: '24px',
                fontSize: '11.5px',
              }}
            />
          </div>
        </div>

        {/* Corpo Principal MMC */}
        <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden', backgroundColor: '#ffffff' }}>
          {showTreePane && (
            <>
              <aside
                style={{
                  width: `${treeWidth}px`,
                  minWidth: '180px',
                  maxWidth: '420px',
                  backgroundColor: '#ffffff',
                  borderRight: '1px solid #d1d5db',
                  padding: '4px 2px',
                  overflowY: 'auto',
                  overflowX: 'auto',
                  flexShrink: 0,
                }}
              >
                {renderTree('root', 0)}
              </aside>
              <div
                title={t('Drag to resize', 'Arraste para redimensionar')}
                onPointerDown={(e) => {
                  e.preventDefault();
                  const startX = e.clientX;
                  const origW = treeWidth;
                  const onMove = (ev: PointerEvent) => {
                    setTreeWidth(Math.max(180, Math.min(420, origW + (ev.clientX - startX))));
                  };
                  const onUp = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                  };
                  window.addEventListener('pointermove', onMove);
                  window.addEventListener('pointerup', onUp);
                }}
                style={{
                  width: '4px',
                  cursor: 'col-resize',
                  backgroundColor: '#f3f4f6',
                  borderRight: '1px solid #d1d5db',
                  flexShrink: 0,
                }}
              />
            </>
          )}

          {/* Painel Direito MMC */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', backgroundColor: '#ffffff' }}>
            {/* Cabeçalho MMC */}
            <div
              style={{
                height: '26px',
                padding: '0 10px',
                background: 'linear-gradient(180deg, #e8f0fa 0%, #d4e2f4 100%)',
                borderBottom: '1px solid #b5c8e0',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                flexShrink: 0,
              }}
            >
              <EditorIcon kind={searchQuery.trim() ? 'policy' : currentNode.icon} size={15} />
              <span style={{ fontWeight: 600, color: '#1e3a5f', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {searchQuery.trim()
                  ? t(`Search Results for "${searchQuery.trim()}"`, `Resultados da busca por "${searchQuery.trim()}"`)
                  : selectedNode === 'root'
                    ? `${gpoDisplayTitle} ${t('Policy', 'Política')}`
                    : currentNode.label}
              </span>
            </div>

            {errorMsg && (
              <div
                style={{
                  margin: '8px 10px 0',
                  border: '1px solid #fca5a5',
                  backgroundColor: '#fef2f2',
                  color: '#991b1b',
                  padding: '6px 10px',
                  fontSize: '12px',
                }}
              >
                {errorMsg}
              </div>
            )}

            {/* Conteúdo do Painel Direito (Extended + Tabela estilo Windows Server) */}
            <div style={{ flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' }}>
              {viewTab === 'extended' && (
                <div
                  style={{
                    width: '215px',
                    padding: '10px 12px',
                    borderRight: '1px solid #e5e7eb',
                    backgroundColor: '#fafbfc',
                    color: '#374151',
                    fontSize: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    flexShrink: 0,
                    overflowY: 'auto',
                  }}
                >
                  {isPolicyListMode ? (
                    inspectedPolicy ? (
                      <>
                        <div style={{ fontWeight: 600, color: '#111827', lineHeight: 1.35 }}>
                          {inspectedPolicy.title}
                        </div>
                        <button
                          type="button"
                          className={styles.editLink}
                          onClick={() => openPolicyDialog(inspectedPolicy.id)}
                        >
                          {t('Edit policy setting', 'Editar configuração de política')}
                        </button>
                        <div style={{ fontSize: '11.5px', color: '#4b5563', lineHeight: 1.45 }}>
                          {inspectedPolicy.help}
                        </div>
                      </>
                    ) : (
                      <div style={{ color: '#4b5563', lineHeight: 1.45 }}>
                        {t('Select an item to view its description.', 'Selecione um item para ver sua descrição.')}
                      </div>
                    )
                  ) : inspectedChildNode ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, color: '#111827' }}>
                        <EditorIcon kind={inspectedChildNode.icon} size={15} />
                        <span>{inspectedChildNode.label}</span>
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#4b5563', lineHeight: 1.45 }}>
                        {inspectedChildNode.description}
                      </div>
                    </>
                  ) : (
                    <div style={{ color: '#4b5563', lineHeight: 1.45 }}>
                      {t('Select an item to view its description.', 'Selecione um item para ver sua descrição.')}
                    </div>
                  )}
                </div>
              )}

              {/* Tabela Limpa estilo Windows Server */}
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', backgroundColor: '#ffffff' }}>
                {isPolicyListMode ? (
                  <>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 125px 120px',
                        padding: '4px 10px',
                        borderBottom: '1px solid #e5e7eb',
                        backgroundColor: '#ffffff',
                        fontSize: '11.5px',
                        color: '#4b5563',
                        userSelect: 'none',
                        position: 'sticky',
                        top: 0,
                      }}
                    >
                      <span>{t('Setting', 'Configuração')}</span>
                      <span>{t('State', 'Estado')}</span>
                      <span>{t('Comment', 'Comentário')}</span>
                    </div>
                    {leafPolicies.length === 0 ? (
                      <div style={{ padding: '14px 12px', color: '#6b7280', fontSize: '12px' }}>
                        {searchQuery.trim()
                          ? t('No policy settings matched your search.', 'Nenhuma diretiva encontrada para a busca.')
                          : t('There are no items to show in this view.', 'Não há itens para exibir neste modo de exibição.')}
                      </div>
                    ) : (
                      <div style={{ padding: '2px 0' }}>
                        {leafPolicies.map((item) => {
                          const isSel = selectedPolicyId === item.id;
                          const st = getPolicyState(item.id);
                          return (
                            <div
                              key={item.id}
                              className={`${styles.listRow} ${isSel ? styles.listRowActive : ''}`}
                              style={{ gridTemplateColumns: '1fr 125px 120px' }}
                              onClick={() => setSelectedPolicyId(item.id)}
                              onDoubleClick={() => openPolicyDialog(item.id)}
                            >
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', paddingRight: '8px' }}>
                                <EditorIcon kind="policy" size={15} />
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.title}</span>
                              </span>
                              <span style={{ color: st === 'enabled' ? '#1d4ed8' : '#111827', fontWeight: st === 'enabled' ? 600 : 400 }}>
                                {formatStateLabel(st)}
                              </span>
                              <span style={{ color: '#4b5563', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {getPolicyComment(item.id)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 120px',
                        padding: '4px 10px',
                        borderBottom: '1px solid #e5e7eb',
                        backgroundColor: '#ffffff',
                        fontSize: '11.5px',
                        color: '#4b5563',
                        userSelect: 'none',
                      }}
                    >
                      <span>{t('Name', 'Nome')}</span>
                      <span>{t('Configured', 'Configuradas')}</span>
                    </div>
                    <div style={{ padding: '2px 0' }}>
                      {visibleChildNodes.map((child) => {
                        const isSel = selectedRightFolder === child.id;
                        const cnt = activeCountByNode[child.id] ?? 0;
                        return (
                          <div
                            key={child.id}
                            className={`${styles.listRow} ${isSel ? styles.listRowActive : ''}`}
                            style={{ gridTemplateColumns: '1fr 120px' }}
                            onClick={() => setSelectedRightFolder(child.id)}
                            onDoubleClick={() => {
                              setExpandedNodes((prev) => ({ ...prev, [currentNode.id]: true, [child.id]: true }));
                              navigateTo(child.id);
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              <EditorIcon kind={child.icon} size={15} />
                              <span>{child.label}</span>
                            </span>
                            <span style={{ color: cnt > 0 ? '#1d4ed8' : '#6b7280', fontWeight: cnt > 0 ? 600 : 400 }}>
                              {cnt > 0 ? t(`${cnt} active`, `${cnt} ativa(s)`) : '—'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Abas inferiores Extended / Standard */}
            <div
              style={{
                height: '24px',
                padding: '0 8px',
                backgroundColor: '#f0f0f0',
                borderTop: '1px solid #d1d5db',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '2px',
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                className={`${styles.bottomTab} ${viewTab === 'extended' ? styles.bottomTabActive : ''}`}
                onClick={() => setViewTab('extended')}
              >
                {t('Extended', 'Estendido')}
              </button>
              <button
                type="button"
                className={`${styles.bottomTab} ${viewTab === 'standard' ? styles.bottomTabActive : ''}`}
                onClick={() => setViewTab('standard')}
              >
                {t('Standard', 'Padrão')}
              </button>
            </div>
          </div>
        </div>

        {/* Rodapé da Janela Principal */}
        <div
          style={{
            padding: '8px 10px',
            borderTop: '1px solid #d1d5db',
            backgroundColor: '#f0f0f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexShrink: 0,
          }}
        >
          <span style={{ fontSize: '11px', color: dirty ? '#1d4ed8' : '#4b5563', fontWeight: dirty ? 600 : 400 }}>
            {dirty
              ? t(
                  'Pending changes — click OK or Apply to save to SYSVOL.',
                  'Alterações pendentes — clique em OK ou Aplicar para salvar no SYSVOL.'
                )
              : t(
                  `Double-click any setting to configure (${activeCountByNode.root} active).`,
                  `Clique duas vezes em uma diretiva para configurar (${activeCountByNode.root} ativa(s)).`
                )}
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className={styles.winBtn} disabled={saving} onClick={() => void handleSave(true)}>
              {saving ? t('Saving...', 'Salvando...') : 'OK'}
            </button>
            <button type="button" className={styles.winBtn} disabled={saving} onClick={onClose}>
              {t('Cancel', 'Cancelar')}
            </button>
            <button type="button" className={styles.winBtn} disabled={saving} onClick={() => void handleSave(false)}>
              {t('Apply', 'Aplicar')}
            </button>
          </div>
        </div>
      </div>

      {/* Subjanela de Configuração de Diretiva (Não configurado / Habilitado / Desativado) */}
      {editingPolicy && (
        <div
          role="dialog"
          aria-label={editingPolicy.title}
          style={{
            position: 'fixed',
            left: `${subPos.x}px`,
            top: `${subPos.y}px`,
            pointerEvents: 'auto',
            width: editingPolicy.id === 'drive-maps' || editingPolicy.id === 'account-password'
              ? 'min(620px, calc(100vw - 24px))'
              : 'min(520px, calc(100vw - 24px))',
            maxHeight: '86vh',
            backgroundColor: '#f0f0f0',
            border: '1px solid #8f8f8f',
            borderRadius: 0,
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.3)',
            display: 'flex',
            flexDirection: 'column',
            fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
            fontSize: '12px',
            color: '#111827',
            zIndex: 4300,
          }}
        >
          {/* Barra de título arrastável */}
          <div
            data-mmc-titlebar="true"
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button')) return;
              e.preventDefault();
              setSubDrag({ startX: e.clientX, startY: e.clientY, origX: subPos.x, origY: subPos.y });
            }}
            style={{
              height: '30px',
              padding: '0 4px 0 10px',
              backgroundColor: '#f5f5f5',
              borderBottom: '1px solid #e5e7eb',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              cursor: 'move',
              userSelect: 'none',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <EditorIcon kind="policy" size={15} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{editingPolicy.title}</span>
            </span>
            <Button
              appearance="subtle"
              size="small"
              icon={<Dismiss16Regular />}
              aria-label={t('Close', 'Fechar')}
              onClick={() => setEditingPolicyId(null)}
            />
          </div>

          {/* Corpo da subjanela */}
          <div
            style={{
              margin: '10px 10px 0',
              padding: '12px',
              backgroundColor: '#ffffff',
              border: '1px solid #d9d9d9',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              overflowY: 'auto',
            }}
          >
            {/* Radio Buttons padrão Windows Server */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {(
                [
                  { value: 'not_configured', label: t('Not Configured', 'Não configurado') },
                  { value: 'enabled', label: t('Enabled', 'Habilitado') },
                  { value: 'disabled', label: t('Disabled', 'Desativado') },
                ] as Array<{ value: PolicyTriState; label: string }>
              ).map((opt) => (
                <label
                  key={opt.value}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer', width: 'fit-content' }}
                >
                  <input
                    type="radio"
                    name="gpo-policy-state"
                    checked={draftState === opt.value}
                    onChange={() => setDraftState(opt.value)}
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>

            {/* Caixa de Opções (habilitada apenas quando 'Habilitado') */}
            <fieldset
              disabled={draftState !== 'enabled'}
              style={{
                border: '1px solid #d0d0d0',
                padding: '10px 12px',
                margin: 0,
                opacity: draftState === 'enabled' ? 1 : 0.6,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <legend style={{ padding: '0 6px', fontSize: '11.5px', color: '#374151' }}>
                {t('Options:', 'Opções:')}
              </legend>

              {editingPolicy.id === 'legal-notice' && (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Legal notice title:', 'Título do aviso legal:')}</label>
                    <input
                      type="text"
                      maxLength={128}
                      placeholder={t('e.g. Authorized Access Only', 'Ex.: Acesso Restrito — Empresa')}
                      value={draftLegalCaption}
                      onChange={(e) => setDraftLegalCaption(e.target.value)}
                      style={winInputStyle}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Legal notice message:', 'Mensagem do aviso legal:')}</label>
                    <textarea
                      rows={3}
                      maxLength={1024}
                      placeholder={t('Message displayed before Windows sign-in...', 'Mensagem exibida antes do login no Windows...')}
                      value={draftLegalText}
                      onChange={(e) => setDraftLegalText(e.target.value)}
                      style={{ ...winInputStyle, height: 'auto', padding: '6px 8px', resize: 'vertical' }}
                    />
                  </div>
                </>
              )}

              {editingPolicy.id === 'cached-logons' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label>{t('Number of cached logons (0–50):', 'Número de logons em cache (0–50):')}</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={draftCachedLogons}
                    onChange={(e) => setDraftCachedLogons(e.target.value)}
                    style={{ ...winInputStyle, maxWidth: '140px' }}
                  />
                </div>
              )}

              {editingPolicy.id === 'desktop-wallpaper' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label>{t('Wallpaper Name (UNC path):', 'Nome do Papel de Parede (caminho UNC):')}</label>
                  <input
                    type="text"
                    maxLength={260}
                    spellCheck={false}
                    placeholder="\\dc.empresa.com.br\netlogon\wallpaper.jpg"
                    value={draftWallpaper}
                    onChange={(e) => setDraftWallpaper(e.target.value)}
                    style={winInputStyle}
                  />
                </div>
              )}

              {editingPolicy.id === 'screen-lock' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label>{t('Inactivity timeout in seconds (60–86400):', 'Tempo de inatividade em segundos (60–86400):')}</label>
                  <input
                    type="number"
                    min={60}
                    max={86400}
                    value={draftScreenTimeout}
                    onChange={(e) => setDraftScreenTimeout(e.target.value)}
                    style={{ ...winInputStyle, maxWidth: '160px' }}
                  />
                </div>
              )}

              {editingPolicy.id === 'corporate-proxy' && (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Proxy server (host:port):', 'Servidor proxy (host:porta):')}</label>
                    <input
                      type="text"
                      spellCheck={false}
                      placeholder="192.168.2.1:3128"
                      value={draftProxyServer}
                      onChange={(e) => setDraftProxyServer(e.target.value)}
                      style={winInputStyle}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Bypass proxy for addresses:', 'Exceções de proxy:')}</label>
                    <input
                      type="text"
                      spellCheck={false}
                      placeholder="*.opnserver.com.br;192.168.2.*;<local>"
                      value={draftProxyOverride}
                      onChange={(e) => setDraftProxyOverride(e.target.value)}
                      style={winInputStyle}
                    />
                  </div>
                </>
              )}

              {editingPolicy.id === 'restrict-run' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <input
                      type="text"
                      maxLength={128}
                      spellCheck={false}
                      placeholder={t('Executable name (e.g. chrome.exe, WINWORD.EXE)', 'Nome do executável (ex.: chrome.exe, WINWORD.EXE)')}
                      value={newRestrictRunApp}
                      onChange={(e) => setNewRestrictRunApp(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const val = newRestrictRunApp.trim();
                          if (val && !draftRestrictRunApps.some((a) => a.toLowerCase() === val.toLowerCase())) {
                            setDraftRestrictRunApps((prev) => [...prev, val]);
                            setNewRestrictRunApp('');
                          }
                        }
                      }}
                      style={winInputStyle}
                    />
                    <button
                      type="button"
                      className={styles.winBtn}
                      onClick={() => {
                        const val = newRestrictRunApp.trim();
                        if (!val) return;
                        if (!draftRestrictRunApps.some((a) => a.toLowerCase() === val.toLowerCase())) {
                          setDraftRestrictRunApps((prev) => [...prev, val]);
                        }
                        setNewRestrictRunApp('');
                      }}
                    >
                      + {t('Add', 'Adicionar')}
                    </button>
                  </div>
                  <span style={{ color: '#4b5563', fontSize: '11px' }}>
                    {t(
                      'Inform only the executable file name (without full path), e.g. chrome.exe, notepad.exe, EXCEL.EXE.',
                      'Informe apenas o nome do arquivo executável (sem o caminho completo), ex.: chrome.exe, notepad.exe, EXCEL.EXE.'
                    )}
                  </span>
                  {draftRestrictRunApps.length === 0 ? (
                    <span style={{ color: '#6b7280', fontSize: '11.5px' }}>
                      {t(
                        'No allowed applications yet. Add at least one executable.',
                        'Nenhum aplicativo liberado ainda. Adicione ao menos um executável.'
                      )}
                    </span>
                  ) : (
                    <div
                      style={{
                        maxHeight: '140px',
                        overflowY: 'auto',
                        border: '1px solid #d0d0d0',
                        backgroundColor: '#ffffff',
                        padding: '4px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      }}
                    >
                      {draftRestrictRunApps.map((appName, idx) => (
                        <div
                          key={`rr-${idx}-${appName}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            padding: '2px 4px',
                            backgroundColor: idx % 2 === 0 ? '#ffffff' : '#f9fafb',
                          }}
                        >
                          <span style={{ fontFamily: 'Consolas, monospace', fontSize: '12px' }}>{appName}</span>
                          <button
                            type="button"
                            className={styles.winBtn}
                            onClick={() => setDraftRestrictRunApps((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            {t('Remove', 'Remover')}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {editingPolicy.id === 'srp-path-rules' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={draftSrpAllowSysRoot}
                      onChange={(e) => setDraftSrpAllowSysRoot(e.target.checked)}
                    />
                    <span>
                      {t(
                        'Allow Windows system folder (%SystemRoot%) — recommended so Explorer and logon keep working',
                        'Permitir pasta do sistema Windows (%SystemRoot%) — recomendado para não travar o Explorer/logon'
                      )}
                    </span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={draftSrpExcludeAdmins}
                      onChange={(e) => setDraftSrpExcludeAdmins(e.target.checked)}
                    />
                    <span>
                      {t(
                        'Do not apply to local administrators (PolicyScope = 1)',
                        'Não aplicar a administradores locais (PolicyScope = 1)'
                      )}
                    </span>
                  </label>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span style={{ color: '#4b5563', fontSize: '11px' }}>
                      {t(
                        'Unrestricted Path Rules (e.g. C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe or C:\\Sistema\\*):',
                        'Regras de Caminho Irrestrito (ex.: C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe ou C:\\Sistema\\*):'
                      )}
                    </span>
                    <button
                      type="button"
                      className={styles.winBtn}
                      onClick={() =>
                        setDraftSrpPaths((prev) => [
                          ...prev,
                          { path: 'C:\\Program Files\\', description: '' },
                        ])
                      }
                    >
                      + {t('Add path', 'Adicionar caminho')}
                    </button>
                  </div>
                  {draftSrpPaths.length === 0 ? (
                    <span style={{ color: '#6b7280', fontSize: '11.5px' }}>
                      {t(
                        'No custom allowed paths yet. Click "+ Add path" to allow specific programs or folders.',
                        'Nenhum caminho personalizado liberado. Clique em "+ Adicionar caminho" para liberar programas ou pastas específicas.'
                      )}
                    </span>
                  ) : (
                    <div style={{ maxHeight: '160px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {draftSrpPaths.map((item, idx) => (
                        <div
                          key={`srp-${idx}`}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '1fr 130px auto',
                            gap: '6px',
                            alignItems: 'center',
                          }}
                        >
                          <input
                            type="text"
                            maxLength={260}
                            spellCheck={false}
                            placeholder="C:\Sistema\app.exe"
                            value={item.path}
                            onChange={(e) =>
                              setDraftSrpPaths((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, path: e.target.value } : x))
                              )
                            }
                            style={winInputStyle}
                          />
                          <input
                            type="text"
                            maxLength={120}
                            placeholder={t('Description', 'Descrição')}
                            value={item.description}
                            onChange={(e) =>
                              setDraftSrpPaths((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                              )
                            }
                            style={winInputStyle}
                          />
                          <button
                            type="button"
                            className={styles.winBtn}
                            onClick={() => setDraftSrpPaths((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            {t('Remove', 'Remover')}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {editingPolicy.id === 'drive-maps' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className={styles.winBtn}
                      onClick={() => {
                        const used = new Set(draftDrives.map((d) => d.letter.toUpperCase()));
                        const nextLetter = DRIVE_LETTERS.find((l) => !used.has(l)) ?? 'Z';
                        setDraftDrives((prev) => [
                          ...prev,
                          { letter: nextLetter, path: '\\\\servidor\\compartilhamento', label: '', reconnect: true, action: 'U' },
                        ]);
                      }}
                    >
                      + {t('Add drive', 'Adicionar unidade')}
                    </button>
                  </div>
                  {draftDrives.length === 0 ? (
                    <span style={{ color: '#6b7280', fontSize: '11.5px' }}>
                      {t('No mapped drives yet. Click "+ Add drive".', 'Nenhuma unidade mapeada. Clique em "+ Adicionar unidade".')}
                    </span>
                  ) : (
                    draftDrives.map((dm, idx) => (
                      <div
                        key={`dm-${idx}`}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '60px 1fr 120px auto',
                          gap: '6px',
                          alignItems: 'center',
                        }}
                      >
                        <select
                          value={dm.letter}
                          onChange={(e) =>
                            setDraftDrives((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, letter: e.target.value } : x))
                            )
                          }
                          style={winInputStyle}
                        >
                          {DRIVE_LETTERS.map((l) => (
                            <option key={l} value={l}>{`${l}:`}</option>
                          ))}
                        </select>
                        <input
                          type="text"
                          spellCheck={false}
                          placeholder="\\servidor\pasta"
                          value={dm.path}
                          onChange={(e) =>
                            setDraftDrives((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, path: e.target.value } : x))
                            )
                          }
                          style={winInputStyle}
                        />
                        <input
                          type="text"
                          placeholder={t('Label', 'Rótulo')}
                          value={dm.label}
                          onChange={(e) =>
                            setDraftDrives((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                            )
                          }
                          style={winInputStyle}
                        />
                        <button
                          type="button"
                          className={styles.winBtn}
                          onClick={() => setDraftDrives((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          {t('Remove', 'Remover')}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {editingPolicy.id === 'account-password' && draftPwPolicy && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 12px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <label>{t('Password complexity:', 'Complexidade:')}</label>
                    <select
                      value={draftPwPolicy.complexity}
                      onChange={(e) => setDraftPwPolicy({ ...draftPwPolicy, complexity: e.target.value as 'on' | 'off' })}
                      style={winInputStyle}
                    >
                      <option value="on">{t('Enabled', 'Habilitada')}</option>
                      <option value="off">{t('Disabled', 'Desabilitada')}</option>
                    </select>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <label>{t('Minimum length:', 'Tamanho mínimo:')}</label>
                    <input
                      type="number"
                      min={0}
                      max={128}
                      value={draftPwPolicy.minPwdLength}
                      onChange={(e) => setDraftPwPolicy({ ...draftPwPolicy, minPwdLength: Number(e.target.value) })}
                      style={winInputStyle}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <label>{t('Password history (0–24):', 'Histórico (0–24):')}</label>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      value={draftPwPolicy.historyLength}
                      onChange={(e) => setDraftPwPolicy({ ...draftPwPolicy, historyLength: Number(e.target.value) })}
                      style={winInputStyle}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <label>{t('Max password age (days):', 'Idade máxima (dias):')}</label>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={draftPwPolicy.maxPwdAge}
                      onChange={(e) => setDraftPwPolicy({ ...draftPwPolicy, maxPwdAge: Number(e.target.value) })}
                      style={winInputStyle}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <label>{t('Lockout threshold:', 'Tentativas bloqueio:')}</label>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={draftPwPolicy.accountLockoutThreshold}
                      onChange={(e) =>
                        setDraftPwPolicy({ ...draftPwPolicy, accountLockoutThreshold: Number(e.target.value) })
                      }
                      style={winInputStyle}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                    <label>{t('Lockout duration (min):', 'Duração bloqueio (min):')}</label>
                    <input
                      type="number"
                      min={0}
                      max={99999}
                      value={draftPwPolicy.accountLockoutDuration}
                      onChange={(e) =>
                        setDraftPwPolicy({ ...draftPwPolicy, accountLockoutDuration: Number(e.target.value) })
                      }
                      style={winInputStyle}
                    />
                  </div>
                </div>
              )}

              {(editingPolicy.id === 'usb-block' ||
                editingPolicy.id === 'wu-no-auto-reboot' ||
                editingPolicy.id === 'disable-cmd' ||
                editingPolicy.id === 'disable-regedit' ||
                editingPolicy.id === 'disable-control-panel' ||
                editingPolicy.id === 'disable-task-manager') && (
                <span style={{ color: '#6b7280', fontSize: '11.5px' }}>
                  {t('No additional parameters required for this policy.', 'Nenhum parâmetro adicional necessário para esta diretiva.')}
                </span>
              )}
            </fieldset>

            {/* Caixa de Ajuda */}
            <div
              style={{
                border: '1px solid #d0d0d0',
                backgroundColor: '#f8fafc',
                padding: '8px 10px',
                fontSize: '11.5px',
                color: '#374151',
                lineHeight: 1.45,
              }}
            >
              <strong style={{ display: 'block', marginBottom: '3px', color: '#111827' }}>
                {t('Help:', 'Ajuda:')}
              </strong>
              {editingPolicy.help}
            </div>
          </div>

          {/* Rodapé padrão OPNServer (OK, Cancelar, Aplicar) */}
          <div
            style={{
              padding: '10px',
              backgroundColor: '#f0f0f0',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '8px',
            }}
          >
            <button type="button" className={styles.winBtn} onClick={() => applyPolicyDialogDraft(true)}>
              OK
            </button>
            <button type="button" className={styles.winBtn} onClick={() => setEditingPolicyId(null)}>
              {t('Cancel', 'Cancelar')}
            </button>
            <button type="button" className={styles.winBtn} onClick={() => applyPolicyDialogDraft(false)}>
              {t('Apply', 'Aplicar')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
