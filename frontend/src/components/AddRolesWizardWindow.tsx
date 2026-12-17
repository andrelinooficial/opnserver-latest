import { useEffect, useRef, useState } from 'react';
import {
  Dismiss20Regular,
  Flag16Regular,
  Square20Regular,
  Subtract20Regular,
} from '@fluentui/react-icons';
import { useI18n } from '../i18n/I18nContext';
import {
  fetchRolesInstallPreview,
  fetchRolesInstallStatus,
  fetchRolesStatus,
  startRolesInstallation,
  type RoleInstallJobStatus,
  type RolesStage1Preflight,
  type ServerRoleId,
} from '../services/rolesService';

export type WizardStepId =
  | 'before'
  | 'type'
  | 'server'
  | 'roles'
  | 'features'
  | 'confirm'
  | 'results';

export interface AddRolesWizardWindowProps {
  open: boolean;
  hostname?: string;
  ipAddress?: string;
  canPromoteAd?: boolean;
  onOpenAdPromotion?: () => void;
  onRolesUpdated?: () => void;
  onClose: () => void;
}

const WIZARD_STEPS: Array<{
  id: WizardStepId;
  label: string;
  labelEn: string;
  heading: string;
  headingEn: string;
}> = [
  { id: 'before', label: 'Antes de Começar', labelEn: 'Before You Begin', heading: 'Antes de começar', headingEn: 'Before you begin' },
  { id: 'type', label: 'Tipo de Instalação', labelEn: 'Installation Type', heading: 'Selecionar tipo de instalação', headingEn: 'Select installation type' },
  { id: 'server', label: 'Seleção de Servidor', labelEn: 'Server Selection', heading: 'Selecionar servidor de destino', headingEn: 'Select destination server' },
  { id: 'roles', label: 'Funções do Servidor', labelEn: 'Server Roles', heading: 'Selecionar funções do servidor', headingEn: 'Select server roles' },
  { id: 'features', label: 'Recursos', labelEn: 'Features', heading: 'Selecionar recursos', headingEn: 'Select features' },
  { id: 'confirm', label: 'Confirmação', labelEn: 'Confirmation', heading: 'Confirmar seleções de instalação', headingEn: 'Confirm installation selections' },
  { id: 'results', label: 'Resultados', labelEn: 'Results', heading: 'Resultados da instalação', headingEn: 'Installation results' },
];

const SERVER_ROLES = [
  {
    id: 'ad-ds',
    label: 'Serviços de Domínio Active Directory (Samba 4 AD DC)',
    labelEn: 'Active Directory Domain Services (Samba 4 AD DC)',
    description:
      'Provisiona e gerencia o Controlador de Domínio Samba 4 AD DC, permitindo autenticação centralizada, usuários, grupos, computadores e Políticas de Grupo (GPOs).',
    descriptionEn:
      'Provisions and manages the Samba 4 AD DC Domain Controller for centralized authentication, users, groups, computers, and Group Policy (GPOs).',
  },
  {
    id: 'dns',
    label: 'Servidor DNS (Samba Internal DNS)',
    labelEn: 'DNS Server (Samba Internal DNS)',
    description:
      'Fornece resolução de nomes interna integrada ao domínio Active Directory para estações Windows e Linux na rede.',
    descriptionEn:
      'Provides internal name resolution integrated with Active Directory for Windows and Linux workstations on the network.',
  },
  {
    id: 'dhcp',
    label: 'Servidor DHCP (Kea DHCP)',
    labelEn: 'DHCP Server (Kea DHCP)',
    description:
      'Atribui automaticamente endereços IPv4, máscara de sub-rede, gateway e servidores DNS aos dispositivos da rede local.',
    descriptionEn:
      'Automatically assigns IPv4 addresses, subnet masks, gateways, and DNS servers to devices on the local network.',
  },
  {
    id: 'fileserver',
    label: 'Serviços de Arquivo e Armazenamento (SMB/CIFS)',
    labelEn: 'File and Storage Services (SMB/CIFS)',
    description:
      'Gerencia pastas compartilhadas em rede com permissões integradas ao domínio e controle de acesso.',
    descriptionEn:
      'Manages network shared folders with domain-integrated permissions and access control.',
  },
];

const ROLE_PACKAGES_MAP: Record<string, string[]> = {
  'ad-ds': [
    'samba',
    'samba-ad-dc',
    'samba-ad-provision',
    'samba-dsdb-modules',
    'samba-vfs-modules',
    'winbind',
    'libpam-winbind',
    'libnss-winbind',
    'krb5-user',
    'krb5-config',
    'ldb-tools',
    'acl',
    'attr',
    'bind9-dnsutils',
  ],
  dns: ['bind9-dnsutils', 'samba-ad-dc'],
  fileserver: ['samba', 'samba-vfs-modules', 'acl', 'attr'],
  dhcp: ['kea-dhcp4-server'],
};

export function AddRolesWizardWindow({
  open,
  hostname = 'SRV-OPNSERVER',
  ipAddress = 'Local',
  canPromoteAd = false,
  onOpenAdPromotion,
  onRolesUpdated,
  onClose,
}: AddRolesWizardWindowProps) {
  const { language, t } = useI18n();
  const [step, setStep] = useState<WizardStepId>('before');
  const [installType, setInstallType] = useState<'role-based' | 'remote'>('role-based');
  const [selectedRoles, setSelectedRoles] = useState<string[]>([
    'ad-ds',
    'dns',
    'fileserver',
  ]);
  const [installedRoles, setInstalledRoles] = useState<string[]>([]);
  const [rolePackagesMap, setRolePackagesMap] = useState<Record<string, string[]>>(ROLE_PACKAGES_MAP);
  const [smbdActiveWarning, setSmbdActiveWarning] = useState(false);
  const [stage1Preflight, setStage1Preflight] = useState<RolesStage1Preflight | null>(null);
  const [installJob, setInstallJob] = useState<RoleInstallJobStatus | null>(null);
  const [installStarting, setInstallStarting] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);
  const [focusedRoleId, setFocusedRoleId] = useState<string>('ad-ds');
  const [skipDefault, setSkipDefault] = useState(false);
  const [showScript, setShowScript] = useState(false);
  const [backendScriptPreview, setBackendScriptPreview] = useState<string | null>(null);
  const [scriptCopied, setScriptCopied] = useState(false);
  const [position, setPosition] = useState({ x: 110, y: 42 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  function attachToInstallJob(jobId: string) {
    setInstallStarting(true);
    setInstallError(null);
    setStep('results');
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
    const pollOnce = () =>
      fetchRolesInstallStatus(jobId)
        .then((statusRes) => {
          setInstallJob(statusRes);
          if (statusRes.status === 'completed' || statusRes.status === 'error') {
            if (pollRef.current !== null) {
              window.clearInterval(pollRef.current);
              pollRef.current = null;
            }
            setInstallStarting(false);
            if (statusRes.status === 'completed') {
              setInstalledRoles(statusRes.installedRoles);
              onRolesUpdated?.();
            } else if (statusRes.error) {
              setInstallError(statusRes.error);
            }
          }
        })
        .catch((err) => {
          if (pollRef.current !== null) {
            window.clearInterval(pollRef.current);
            pollRef.current = null;
          }
          setInstallStarting(false);
          setInstallError(
            err instanceof Error
              ? err.message
              : t('Failed to track installation.', 'Falha ao acompanhar a instalação.')
          );
        });

    void pollOnce().then(() => {
      pollRef.current = window.setInterval(() => {
        void pollOnce();
      }, 900);
    });
  }

  useEffect(() => {
    if (open) {
      setStep('before');
      setInstallJob(null);
      setInstallError(null);
      setInstallStarting(false);
      setShowScript(false);
      setBackendScriptPreview(null);
      setScriptCopied(false);
      setPosition({
        x: Math.max(24, Math.round((window.innerWidth - 780) / 2)),
        y: Math.max(24, Math.round((window.innerHeight - 540) / 2)),
      });
      void fetchRolesStatus()
        .then((res) => {
          setInstalledRoles(res.installedRoles);
          setSmbdActiveWarning(Boolean(res.smbdActiveWarning));
          setStage1Preflight(res.preflight ?? null);
          if (res.rolePackages && Object.keys(res.rolePackages).length > 0) {
            setRolePackagesMap(res.rolePackages);
          }
          // Desmarca por padrão funções já instaladas para evitar reinstalação redundante (SMB-007)
          setSelectedRoles((prev) => {
            const pending = prev.filter((id) => !res.installedRoles.includes(id));
            return pending;
          });
          // Retoma automaticamente o acompanhamento se houver job em andamento (SMB-006)
          if (res.activeInstallJobId) {
            attachToInstallJob(res.activeInstallJobId);
          }
        })
        .catch(() => {
          setInstalledRoles([]);
          setSmbdActiveWarning(false);
        });
    } else if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (!open || step !== 'confirm' || selectedRoles.length === 0) {
      return;
    }
    let cancelled = false;
    void fetchRolesInstallPreview(selectedRoles as ServerRoleId[])
      .then((res) => {
        if (!cancelled) {
          setBackendScriptPreview(res.script);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBackendScriptPreview(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, step, selectedRoles]);

  useEffect(() => {
    return () => {
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
      }
    };
  }, []);

  async function handleStartInstall() {
    if (selectedRoles.length === 0 || installStarting) return;
    setInstallStarting(true);
    setInstallError(null);
    setStep('results');
    try {
      const started = await startRolesInstallation(
        selectedRoles as ServerRoleId[]
      );
      const firstStatus = await fetchRolesInstallStatus(started.jobId);
      setInstallJob(firstStatus);

      if (firstStatus.status === 'completed' || firstStatus.status === 'error') {
        setInstallStarting(false);
        if (firstStatus.status === 'completed') {
          setInstalledRoles(firstStatus.installedRoles);
          onRolesUpdated?.();
        }
        return;
      }

      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
      }
      pollRef.current = window.setInterval(() => {
        void fetchRolesInstallStatus(started.jobId)
          .then((statusRes) => {
            setInstallJob(statusRes);
            if (statusRes.status === 'completed' || statusRes.status === 'error') {
              if (pollRef.current !== null) {
                window.clearInterval(pollRef.current);
                pollRef.current = null;
              }
              setInstallStarting(false);
              if (statusRes.status === 'completed') {
                setInstalledRoles(statusRes.installedRoles);
                onRolesUpdated?.();
              } else if (statusRes.error) {
                setInstallError(statusRes.error);
              }
            }
          })
          .catch((err) => {
            if (pollRef.current !== null) {
              window.clearInterval(pollRef.current);
              pollRef.current = null;
            }
            setInstallStarting(false);
            setInstallError(
              err instanceof Error ? err.message : t('Failed to track installation.', 'Falha ao acompanhar a instalação.')
            );
          });
      }, 900);
    } catch (err) {
      setInstallStarting(false);
      setInstallError(
        err instanceof Error
          ? err.message
          : t('Could not start role installation on the server.', 'Não foi possível iniciar a instalação das funções no servidor.')
      );
    }
  }

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current) return;
      const nextX = Math.max(
        0,
        Math.min(window.innerWidth - 260, dragRef.current.originX + (e.clientX - dragRef.current.startX))
      );
      const nextY = Math.max(
        0,
        Math.min(window.innerHeight - 80, dragRef.current.originY + (e.clientY - dragRef.current.startY))
      );
      setPosition({ x: nextX, y: nextY });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);

  if (!open) {
    return null;
  }

  const currentIdx = WIZARD_STEPS.findIndex((s) => s.id === step);
  const currentStepMeta = WIZARD_STEPS[currentIdx] ?? WIZARD_STEPS[0];
  const focusedRole =
    SERVER_ROLES.find((r) => r.id === focusedRoleId) ?? SERVER_ROLES[0];

  const handleNext = () => {
    if (currentIdx < WIZARD_STEPS.length - 1) {
      setStep(WIZARD_STEPS[currentIdx + 1].id);
    }
  };

  const handlePrev = () => {
    if (currentIdx > 0) {
      setStep(WIZARD_STEPS[currentIdx - 1].id);
    }
  };

  const winBtnBase: React.CSSProperties = {
    minWidth: '84px',
    height: '24px',
    padding: '0 12px',
    fontSize: '12px',
    fontFamily: "'Segoe UI', system-ui, sans-serif",
    border: '1px solid #ADADAD',
    backgroundColor: '#E1E1E1',
    color: '#111827',
    cursor: 'pointer',
  };

  return (
    <div
      role="dialog"
      aria-label="Assistente de Adição de Funções e Recursos"
      style={{
        position: 'fixed',
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: '780px',
        maxWidth: '95vw',
        height: '540px',
        maxHeight: '90vh',
        backgroundColor: '#FFFFFF',
        border: '1px solid #8A8A8A',
        boxShadow: '0 10px 32px rgba(0, 0, 0, 0.25)',
        display: 'flex',
        flexDirection: 'column',
        zIndex: 1400,
        fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
        userSelect: 'none',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Barra de título arrastável */}
      <div
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            originX: position.x,
            originY: position.y,
          };
        }}
        style={{
          height: '30px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingLeft: '8px',
          backgroundColor: '#FFFFFF',
          borderBottom: '1px solid #F0F0F0',
          cursor: 'default',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <img
            src="/icons/System/server-rack.svg"
            alt=""
            style={{ width: '16px', height: '16px' }}
            draggable={false}
          />
          <span style={{ fontSize: '12px', color: '#111827' }}>
            {t('Add Roles and Features Wizard', 'Assistente de Adição de Funções e Recursos')}
          </span>
        </div>
        <div style={{ display: 'flex', height: '100%' }}>
          <button
            type="button"
            disabled
            aria-label="Minimizar"
            style={{
              width: '40px',
              height: '100%',
              border: 'none',
              backgroundColor: 'transparent',
              color: '#9CA3AF',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Subtract20Regular />
          </button>
          <button
            type="button"
            disabled
            aria-label="Maximizar"
            style={{
              width: '40px',
              height: '100%',
              border: 'none',
              backgroundColor: 'transparent',
              color: '#9CA3AF',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Square20Regular />
          </button>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            style={{
              width: '40px',
              height: '100%',
              border: 'none',
              backgroundColor: 'transparent',
              color: '#111827',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Dismiss20Regular />
          </button>
        </div>
      </div>

      {/* Cabeçalho da etapa + Servidor de Destino */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          padding: '10px 20px 8px',
          flexShrink: 0,
        }}
      >
        <span
          style={{
            fontSize: '22px',
            fontWeight: 300,
            color: '#1F2937',
            lineHeight: '28px',
          }}
        >
          {language === 'pt-BR' ? currentStepMeta.heading : currentStepMeta.headingEn}
        </span>
        <div style={{ textAlign: 'right', lineHeight: '14px' }}>
          <div style={{ fontSize: '10px', color: '#6B7280', letterSpacing: '0.3px' }}>
            {t('DESTINATION SERVER', 'SERVIDOR DE DESTINO')}
          </div>
          <div style={{ fontSize: '11px', color: '#111827', fontWeight: 500 }}>
            {hostname.toUpperCase()}
          </div>
        </div>
      </div>

      {/* Corpo: etapas à esquerda + conteúdo à direita */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          padding: '6px 20px 14px',
          gap: '22px',
          overflow: 'hidden',
        }}
      >
        <aside
          style={{
            width: '170px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            flexShrink: 0,
          }}
        >
          {WIZARD_STEPS.map((item, idx) => {
            const isActive = item.id === step;
            const isFuture = idx > currentIdx && item.id !== 'results';
            const isLockedResult = item.id === 'results' && step !== 'results';
            return (
              <button
                key={item.id}
                type="button"
                disabled={isLockedResult}
                onClick={() => {
                  if (!isLockedResult) setStep(item.id);
                }}
                style={{
                  border: 'none',
                  textAlign: 'left',
                  padding: '5px 8px',
                  fontSize: '12px',
                  cursor: isLockedResult ? 'default' : 'pointer',
                  backgroundColor: isActive ? '#0078D7' : 'transparent',
                  color: isActive
                    ? '#FFFFFF'
                    : isFuture || isLockedResult
                      ? '#9CA3AF'
                      : '#111827',
                }}
              >
                {language === 'pt-BR' ? item.label : item.labelEn}
              </button>
            );
          })}
        </aside>

        <div
          style={{
            flex: 1,
            minWidth: 0,
            overflowY: 'auto',
            fontSize: '12.5px',
            lineHeight: '18px',
            color: '#111827',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          {step === 'before' && (
            <>
              <p style={{ margin: 0 }}>
                {t(
                  'This wizard helps you install roles, role services, or features on OPNServer. You determine which services to enable based on your organization needs, such as Domain Controller (Samba 4 AD DC), DNS, DHCP, or network file sharing.',
                  'Este assistente ajuda a instalar funções, serviços de função ou recursos no servidor OPNServer. Você determina quais serviços serão habilitados com base nas necessidades da sua organização, como Controlador de Domínio (Samba 4 AD DC), DNS, DHCP ou compartilhamento de arquivos em rede.'
                )}
              </p>

              <div>
                <div style={{ marginBottom: '4px' }}>
                  {t(
                    'Before you continue, verify that the following tasks are complete:',
                    'Antes de continuar, verifique se estas tarefas foram concluídas:'
                  )}
                </div>
                <ul style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <li>{t('The opnserver account has a strong password configured', 'A conta opnserver possui uma senha forte configurada')}</li>
                  <li>{t('Network settings, such as static IPv4 address and DNS, are configured', 'Configurações de rede, como endereço IPv4 estático e DNS, estão definidas')}</li>
                  <li>{t('The most current security updates from Ubuntu Server 26.04 are installed', 'As atualizações de segurança do Ubuntu Server 26.04 estão instaladas')}</li>
                </ul>
              </div>

              {stage1Preflight && (
                <div
                  style={{
                    border: '1px solid #D1D5DB',
                    backgroundColor: '#F8FAFC',
                    padding: '8px 10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    fontSize: '12px',
                  }}
                >
                  <strong>{t('Server readiness check:', 'Verificação rápida do servidor:')}</strong>
                  <span style={{ color: stage1Preflight.staticIpOk ? '#15803D' : '#B45309' }}>
                    {stage1Preflight.staticIpOk ? '✓' : '!'}{' '}
                    {stage1Preflight.staticIpOk
                      ? t('Static IPv4 address detected', 'Endereço IPv4 estático detectado')
                      : t('No static IPv4 detected (server appears to be on DHCP — configure a static IP before AD DC)', 'Nenhum IPv4 estático detectado (servidor aparentemente em DHCP — configure IP fixo antes do AD DC)')}
                  </span>
                  <span style={{ color: stage1Preflight.hostnameOk ? '#15803D' : '#B45309' }}>
                    {stage1Preflight.hostnameOk ? '✓' : '!'}{' '}
                    {t('Hostname:', 'Hostname:')} {stage1Preflight.hostname || hostname}
                  </span>
                  <span style={{ color: stage1Preflight.diskOk ? '#15803D' : '#B91C1C' }}>
                    {stage1Preflight.diskOk ? '✓' : '✕'}{' '}
                    {t('Available disk space:', 'Espaço livre em disco:')}{' '}
                    {stage1Preflight.diskFreeMb ?? 0} MB ({t('min. 1024 MB', 'mín. 1024 MB')})
                  </span>
                  <span style={{ color: stage1Preflight.dpkgOk ? '#15803D' : '#B45309' }}>
                    {stage1Preflight.dpkgOk ? '✓' : '!'}{' '}
                    {stage1Preflight.dpkgOk
                      ? t('Package manager (dpkg) is clean', 'Gerenciador de pacotes (dpkg) íntegro')
                      : t('Pending dpkg state detected (auto-recovery will run during install)', 'Estado pendente do dpkg detectado (recuperação automática será executada)')}
                  </span>
                </div>
              )}

              <p style={{ margin: 0 }}>
                {t(
                  'If you must verify that any of the preceding prerequisites are complete, close the wizard, complete the steps, and then run the wizard again.',
                  'Se for necessário confirmar que qualquer um dos pré-requisitos anteriores foi concluído, feche o assistente, conclua as etapas e depois execute o assistente de novo.'
                )}
              </p>

              <p style={{ margin: 0 }}>{t('To continue, click Next.', 'Para continuar, clique em Próximo.')}</p>
            </>
          )}

          {step === 'type' && (
            <>
              <p style={{ margin: 0 }}>{t('Select installation type:', 'Selecione o tipo de instalação:')}</p>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="installType"
                  checked={installType === 'role-based'}
                  onChange={() => setInstallType('role-based')}
                />
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {t('Role-based or feature-based installation', 'Instalação baseada em função ou recurso')}
                  </div>
                  <div style={{ color: '#4B5563', fontSize: '12px' }}>
                    {t(
                      'Configure roles, role services, or features on this Ubuntu OPNServer (such as Samba 4 AD DC, DNS, Kea DHCP, and File Server).',
                      'Configure funções, serviços de função ou recursos neste servidor Ubuntu do OPNServer (como Samba 4 AD DC, DNS, Kea DHCP e File Server).'
                    )}
                  </div>
                </div>
              </label>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', opacity: 0.55 }}>
                <input type="radio" name="installType" disabled />
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {t('Remote Desktop / Multi-server deployment (unavailable)', 'Instalação de serviços em lote remoto (indisponível)')}
                  </div>
                  <div style={{ color: '#4B5563', fontSize: '12px' }}>
                    {t('Reserved for distributed provisioning across multiple servers.', 'Reservado para provisionamento distribuído em múltiplos servidores.')}
                  </div>
                </div>
              </label>
            </>
          )}

          {step === 'server' && (
            <>
              <p style={{ margin: 0 }}>
                Selecione um servidor no pool de servidores para instalar as funções selecionadas:
              </p>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  border: '1px solid #D1D5DB',
                  fontSize: '12px',
                }}
              >
                <thead>
                  <tr style={{ backgroundColor: '#F3F4F6', borderBottom: '1px solid #D1D5DB' }}>
                    <th style={{ textAlign: 'left', padding: '6px 8px', fontWeight: 600 }}>Nome</th>
                    <th style={{ textAlign: 'left', padding: '6px 8px', fontWeight: 600 }}>Endereço IP</th>
                    <th style={{ textAlign: 'left', padding: '6px 8px', fontWeight: 600 }}>Sistema Operacional</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ backgroundColor: '#CCE8FF' }}>
                    <td style={{ padding: '6px 8px' }}>{hostname}</td>
                    <td style={{ padding: '6px 8px' }}>{ipAddress}</td>
                    <td style={{ padding: '6px 8px' }}>Ubuntu Server 26.04 LTS</td>
                  </tr>
                </tbody>
              </table>
            </>
          )}

          {step === 'roles' && (
            <>
              <p style={{ margin: 0 }}>
                Selecione uma ou mais funções para instalar no servidor selecionado:
              </p>
              <div style={{ display: 'flex', gap: '12px', flex: 1, minHeight: 0 }}>
                <div
                  style={{
                    flex: 1,
                    border: '1px solid #D1D5DB',
                    padding: '6px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    overflowY: 'auto',
                  }}
                >
                  {SERVER_ROLES.map((role) => {
                    const isAlreadyInstalled = installedRoles.includes(role.id);
                    return (
                      <label
                        key={role.id}
                        onMouseEnter={() => setFocusedRoleId(role.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '4px 6px',
                          cursor: isAlreadyInstalled ? 'default' : 'pointer',
                          opacity: isAlreadyInstalled ? 0.7 : 1,
                          backgroundColor:
                            focusedRoleId === role.id ? '#E5F3FF' : 'transparent',
                        }}
                      >
                        <input
                          type="checkbox"
                          disabled={isAlreadyInstalled}
                          checked={isAlreadyInstalled || selectedRoles.includes(role.id)}
                          onChange={(e) => {
                            setFocusedRoleId(role.id);
                            setSelectedRoles((prev) => {
                              if (e.target.checked) {
                                const next = new Set(prev);
                                next.add(role.id);
                                // Dependência lógica: DNS (Samba Internal DNS) requer AD DS (SMB-007)
                                if (role.id === 'dns' && !installedRoles.includes('ad-ds')) {
                                  next.add('ad-ds');
                                }
                                return Array.from(next);
                              }
                              const next = prev.filter((id) => id !== role.id);
                              if (role.id === 'ad-ds') {
                                return next.filter((id) => id !== 'dns');
                              }
                              return next;
                            });
                          }}
                        />
                        <span>
                          {language === 'pt-BR' ? role.label : role.labelEn}
                          {isAlreadyInstalled ? (
                            <span
                              style={{
                                marginLeft: '6px',
                                fontSize: '11px',
                                color: '#15803D',
                                fontWeight: 600,
                              }}
                            >
                              ({t('Already installed', 'Já instalado')})
                            </span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
                <div
                  style={{
                    width: '205px',
                    border: '1px solid #D1D5DB',
                    backgroundColor: '#FAFAFA',
                    padding: '8px 10px',
                    fontSize: '12px',
                    color: '#374151',
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: '4px' }}>
                    {t('Description', 'Descrição')}
                  </div>
                  <div>{language === 'pt-BR' ? focusedRole.description : focusedRole.descriptionEn}</div>
                </div>
              </div>
            </>
          )}

          {step === 'features' && (
            <>
              <p style={{ margin: 0 }}>
                {t(
                  'Administrative features automatically enabled for the selected roles:',
                  'Recursos administrativos habilitados automaticamente para gerenciar as funções escolhidas:'
                )}
              </p>
              <div style={{ border: '1px solid #D1D5DB', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input type="checkbox" checked disabled />
                  <span>{t('Group Policy Management (GPMC)', 'Gerenciamento de Política de Grupo (GPMC)')}</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input type="checkbox" checked disabled />
                  <span>{t('Samba AD Administrative Tools (samba-tool / ldb)', 'Ferramentas Administrativas do Samba AD (samba-tool / ldb)')}</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input type="checkbox" checked disabled />
                  <span>{t('Persistent Network Management (Netplan)', 'Gerenciamento de Rede Persistente (Netplan)')}</span>
                </label>
              </div>
            </>
          )}

          {step === 'confirm' && (() => {
            const uniquePackages: string[] = [];
            for (const roleId of selectedRoles) {
              for (const pkg of rolePackagesMap[roleId] ?? []) {
                if (!uniquePackages.includes(pkg)) {
                  uniquePackages.push(pkg);
                }
              }
            }
            const fallbackScriptPreview = [
              '# Executado via opnserver-authd (root) no servidor Ubuntu 26.04:',
              'export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l NEEDRESTART_SUSPEND=1 APT_LISTCHANGES_FRONTEND=none',
              'dpkg --audit || dpkg --configure -a',
              'apt-get -o DPkg::Lock::Timeout=300 -o Acquire::Retries=3 update -qq',
              ...(selectedRoles.includes('ad-ds')
                ? [
                    'debconf-set-selections <<< "krb5-config krb5-config/default_realm string OPNSERVER.LOCAL"',
                  ]
                : []),
              `apt-get -o DPkg::Lock::Timeout=300 -o Acquire::Retries=3 install -y --no-install-recommends \\`,
              `  -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold \\`,
              `  ${uniquePackages.join(' ')}`,
              ...(selectedRoles.includes('ad-ds')
                ? [
                    'systemctl stop smbd nmbd winbind samba-ad-dc',
                    'systemctl disable smbd nmbd winbind samba-ad-dc',
                    'systemctl mask smbd nmbd winbind',
                    'samba-tool --version',
                  ]
                : []),
            ].join('\n');
            const installScriptPreview = backendScriptPreview ?? fallbackScriptPreview;

            return (
              <>
                <p style={{ margin: 0 }}>
                  {t('To install the following roles, role services, or features, click', 'Para instalar as funções, serviços de função ou recursos a seguir, clique em')}{' '}
                  <strong>{t('Install', 'Instalar')}</strong>.
                </p>
                {smbdActiveWarning && selectedRoles.includes('ad-ds') && (
                  <div
                    style={{
                      border: '1px solid #F59E0B',
                      backgroundColor: '#FFFBEB',
                      color: '#92400E',
                      padding: '8px 10px',
                      fontSize: '12px',
                    }}
                  >
                    <strong>{t('Attention:', 'Atenção:')}</strong>{' '}
                    {t(
                      'The standalone File Server service (smbd) is currently active. Installing AD DS will stop and mask smbd until Stage 2 (Domain Controller Promotion) is completed.',
                      'O serviço File Server standalone (smbd) está ativo neste servidor. Ao instalar o AD DS, o smbd será parado e mascarado até a conclusão da Etapa 2 (Promoção a Controlador de Domínio).'
                    )}
                  </div>
                )}
                <div
                  style={{
                    border: '1px solid #D1D5DB',
                    backgroundColor: '#FAFAFA',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <strong>
                    {t(`Selected roles summary (${selectedRoles.length}):`, `Resumo das funções selecionadas (${selectedRoles.length}):`)}
                  </strong>
                  {SERVER_ROLES.filter((r) => selectedRoles.includes(r.id)).map((r) => (
                    <span key={r.id}>• {language === 'pt-BR' ? r.label : r.labelEn}</span>
                  ))}
                  {selectedRoles.length === 0 && (
                    <span style={{ color: '#6B7280' }}>{t('No role selected.', 'Nenhuma função selecionada.')}</span>
                  )}
                </div>

                {selectedRoles.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setShowScript((prev) => !prev)}
                      style={{
                        minWidth: '92px',
                        height: '24px',
                        padding: '0 12px',
                        fontSize: '12px',
                        backgroundColor: '#E1E1E1',
                        border: '1px solid #ADADAD',
                        color: '#111827',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {showScript
                        ? t('Hide script', 'Ocultar script')
                        : t('View script', 'Exibir script')}
                    </button>
                    {showScript && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(installScriptPreview).then(() => {
                            setScriptCopied(true);
                            window.setTimeout(() => setScriptCopied(false), 2500);
                          });
                        }}
                        style={{
                          minWidth: '92px',
                          height: '24px',
                          padding: '0 12px',
                          fontSize: '12px',
                          backgroundColor: '#E1E1E1',
                          border: '1px solid #ADADAD',
                          color: '#111827',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {scriptCopied
                          ? t('Copied!', 'Copiado!')
                          : t('Copy script', 'Copiar script')}
                      </button>
                    )}
                  </div>
                )}

                {showScript && selectedRoles.length > 0 && (
                  <pre
                    style={{
                      margin: 0,
                      padding: '8px 10px',
                      backgroundColor: '#F8FAFC',
                      border: '1px solid #CBD5E1',
                      color: '#1E293B',
                      fontSize: '11.5px',
                      lineHeight: '1.45',
                      overflowX: 'auto',
                      maxHeight: '150px',
                      overflowY: 'auto',
                      userSelect: 'text',
                    }}
                  >
                    {installScriptPreview}
                  </pre>
                )}
              </>
            );
          })()}

          {step === 'results' && (() => {
            const pct = installJob?.percent ?? (installStarting ? 5 : 0);
            const hasError = installJob?.status === 'error' || Boolean(installError);
            const isCompleted = installJob?.status === 'completed';
            const showPromoteAction =
              Boolean(onOpenAdPromotion) &&
              (installJob?.requiresPromotion || (isCompleted && selectedRoles.includes('ad-ds') && canPromoteAd));

            return (
              <>
                <div style={{ fontSize: '13px', color: '#1E293B', marginBottom: '2px' }}>
                  {t('View installation progress', 'Exibir progresso da instalação')}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: '18px',
                          height: '18px',
                          borderRadius: '50%',
                          backgroundColor: hasError ? '#DC2626' : '#0078D4',
                          color: '#FFFFFF',
                          fontSize: '11px',
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          fontFamily: 'Georgia, serif',
                        }}
                      >
                        {hasError ? '!' : 'i'}
                      </span>
                      <span style={{ fontSize: '12px', fontWeight: 500, color: '#1E293B' }}>
                        {t('Feature installation', 'Instalação de recurso')}
                      </span>
                    </div>
                    <span style={{ fontSize: '11px', color: '#475569', fontVariantNumeric: 'tabular-nums' }}>
                      {pct}%
                    </span>
                  </div>

                  {/* Barra de progresso fina estilo Windows Server */}
                  <div
                    style={{
                      width: '100%',
                      height: '7px',
                      backgroundColor: '#E5E7EB',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${pct}%`,
                        height: '100%',
                        backgroundColor: hasError ? '#DC2626' : '#00729B',
                        transition: 'width 250ms ease',
                      }}
                    />
                  </div>

                  <div style={{ fontSize: '12px', color: hasError ? '#991B1B' : '#334155' }}>
                    {isCompleted
                      ? showPromoteAction
                        ? t(
                            `Configuration required. Installation succeeded on ${hostname}.`,
                            `Configuração necessária. Instalação bem-sucedida em ${hostname}.`
                          )
                        : t(
                            `Installation succeeded on ${hostname}.`,
                            `Instalação bem-sucedida em ${hostname}.`
                          )
                      : hasError
                        ? t(`Installation failed on ${hostname}.`, `Falha na instalação em ${hostname}.`)
                        : t(
                            `Installation started on ${hostname}...`,
                            `Instalação iniciada em ${hostname}...`
                          )}
                  </div>
                </div>

                {installError && (
                  <div
                    style={{
                      border: '1px solid #FCA5A5',
                      backgroundColor: '#FEF2F2',
                      padding: '8px 10px',
                      color: '#991B1B',
                      fontSize: '12px',
                    }}
                  >
                    {installError}
                  </div>
                )}

                {/* Área clara estilo Windows Server com resumo + log de execução */}
                <div
                  style={{
                    border: '1px solid #BDBDBD',
                    backgroundColor: '#FFFFFF',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  {selectedRoles.includes('ad-ds') && (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '3px',
                        paddingBottom: installJob && installJob.logs.length > 0 ? '8px' : 0,
                        borderBottom:
                          installJob && installJob.logs.length > 0 ? '1px solid #E5E7EB' : 'none',
                      }}
                    >
                      <div style={{ fontSize: '12px', fontWeight: 700, color: '#111827' }}>
                        Active Directory Domain Services
                      </div>
                      <div style={{ fontSize: '12px', color: '#334155', paddingLeft: '12px' }}>
                        {t(
                          'Additional steps are required to make this computer a domain controller.',
                          'São necessárias etapas adicionais para tornar este computador um controlador de domínio.'
                        )}
                      </div>
                      {showPromoteAction && (
                        <div style={{ paddingLeft: '12px', paddingTop: '2px' }}>
                          <button
                            type="button"
                            onClick={onOpenAdPromotion}
                            style={{
                              border: 'none',
                              backgroundColor: 'transparent',
                              color: '#0067B8',
                              cursor: 'pointer',
                              fontSize: '12px',
                              fontWeight: 500,
                              padding: 0,
                              textAlign: 'left',
                            }}
                          >
                            {t(
                              'Promote this server to a domain controller',
                              'Promover este servidor a um controlador de domínio'
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {installJob && installJob.logs.length > 0 && (
                    <pre
                      style={{
                        margin: 0,
                        padding: '8px 10px',
                        maxHeight: '148px',
                        overflowY: 'auto',
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        color: '#1E293B',
                        fontSize: '11px',
                        lineHeight: '1.45',
                        userSelect: 'text',
                      }}
                    >
                      {installJob.logs.join('\n')}
                    </pre>
                  )}
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px',
                    fontSize: '11px',
                    color: '#475569',
                    paddingTop: '2px',
                  }}
                >
                  <Flag16Regular style={{ flexShrink: 0, marginTop: '1px', color: '#94A3B8' }} />
                  <span>
                    {t(
                      'You can close this wizard without interrupting running tasks. View task progress or open this page again by clicking Notifications in the command bar.',
                      'Você pode fechar esse assistente sem interromper as tarefas em execução. Visualize o andamento de tarefas ou abra essa página novamente clicando em Notificações na barra de comando.'
                    )}
                  </span>
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {/* Rodapé estilo Windows Server */}
      <div
        style={{
          height: '46px',
          backgroundColor: '#F0F0F0',
          borderTop: '1px solid #D1D5DB',
          padding: '0 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <div>
          {step === 'before' && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '12px',
                color: '#111827',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={skipDefault}
                onChange={(e) => setSkipDefault(e.target.checked)}
              />
              <span>{t('Skip this page by default', 'Ignorar esta página, por padrão')}</span>
            </label>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            disabled={currentIdx === 0 || step === 'results'}
            onClick={handlePrev}
            style={{
              ...winBtnBase,
              opacity: currentIdx === 0 || step === 'results' ? 0.55 : 1,
              cursor: currentIdx === 0 || step === 'results' ? 'default' : 'pointer',
            }}
          >
            &lt; {t('Previous', 'Anterior')}
          </button>
          <button
            type="button"
            disabled={step === 'confirm' || step === 'results'}
            onClick={handleNext}
            style={{
              ...winBtnBase,
              borderColor: step !== 'confirm' && step !== 'results' ? '#0078D7' : '#ADADAD',
              opacity: step === 'confirm' || step === 'results' ? 0.55 : 1,
              cursor: step === 'confirm' || step === 'results' ? 'default' : 'pointer',
            }}
          >
            {t('Next', 'Próximo')} &gt;
          </button>
          <button
            type="button"
            disabled={step !== 'confirm' || selectedRoles.length === 0 || installStarting}
            onClick={() => void handleStartInstall()}
            style={{
              ...winBtnBase,
              borderColor: step === 'confirm' && selectedRoles.length > 0 ? '#0078D7' : '#ADADAD',
              opacity: step !== 'confirm' || selectedRoles.length === 0 || installStarting ? 0.55 : 1,
              cursor: step !== 'confirm' || selectedRoles.length === 0 || installStarting ? 'default' : 'pointer',
            }}
          >
            {t('Install', 'Instalar')}
          </button>
          <button type="button" onClick={onClose} style={winBtnBase}>
            {step === 'results' ? t('Close', 'Fechar') : t('Cancel', 'Cancelar')}
          </button>
        </div>
      </div>
    </div>
  );
}
