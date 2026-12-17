import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckmarkCircle16Filled,
  Dismiss20Regular,
  ErrorCircle16Filled,
  Info16Filled,
  Square20Regular,
  Subtract20Regular,
} from '@fluentui/react-icons';
import { useI18n } from '../i18n/I18nContext';
import {
  fetchAdPrereqs,
  fetchAdPromotePreview,
  fetchAdPromoteStatus,
  fetchRolesStatus,
  startAdPromotion,
  type AdPrereqsResponse,
  type AdPromoteJobStatus,
} from '../services/rolesService';

export type AdPromoteStepId =
  | 'deployment'
  | 'options'
  | 'dns'
  | 'additional'
  | 'paths'
  | 'review'
  | 'prereq'
  | 'install';

export interface AdPromotionWizardWindowProps {
  open: boolean;
  /** Somente true após a Etapa 1 (instalação dos pacotes Samba AD DC) estar concluída e antes da promoção. */
  canPromote: boolean;
  hostname?: string;
  onPromoted?: () => void;
  onClose: () => void;
}

const PROMOTE_STEPS: Array<{
  id: AdPromoteStepId;
  labelEn: string;
  labelPt: string;
  headingEn: string;
  headingPt: string;
}> = [
  {
    id: 'deployment',
    labelEn: 'Deployment Configuration',
    labelPt: 'Configuração de Implantação',
    headingEn: 'Deployment Configuration',
    headingPt: 'Configuração de Implantação',
  },
  {
    id: 'options',
    labelEn: 'Domain Controller Options',
    labelPt: 'Opções do Controlador de Domínio',
    headingEn: 'Domain Controller Options',
    headingPt: 'Opções do Controlador de Domínio',
  },
  {
    id: 'dns',
    labelEn: 'DNS Options',
    labelPt: 'Opções de DNS',
    headingEn: 'Specify DNS delegation options',
    headingPt: 'Especificar opções de delegação de DNS',
  },
  {
    id: 'additional',
    labelEn: 'Additional Options',
    labelPt: 'Opções Adicionais',
    headingEn: 'Additional Options',
    headingPt: 'Opções Adicionais',
  },
  {
    id: 'paths',
    labelEn: 'Paths',
    labelPt: 'Caminhos',
    headingEn: 'Paths',
    headingPt: 'Caminhos',
  },
  {
    id: 'review',
    labelEn: 'Review Options',
    labelPt: 'Examinar Opções',
    headingEn: 'Review your selections',
    headingPt: 'Examinar suas seleções',
  },
  {
    id: 'prereq',
    labelEn: 'Prerequisites Check',
    labelPt: 'Verificação de Pré-requisitos',
    headingEn: 'Prerequisites Check',
    headingPt: 'Verificação de Pré-requisitos',
  },
  {
    id: 'install',
    labelEn: 'Installation',
    labelPt: 'Instalação',
    headingEn: 'Installation',
    headingPt: 'Instalação',
  },
];

function deriveNetbios(domain: string): string {
  const first = domain.trim().split('.')[0] ?? 'OPNSERVER';
  return first.replace(/[^a-zA-Z0-9-]/g, '').toUpperCase().slice(0, 15) || 'OPNSERVER';
}

export function AdPromotionWizardWindow({
  open,
  canPromote,
  hostname = 'SRV-OPNSERVER',
  onPromoted,
  onClose,
}: AdPromotionWizardWindowProps) {
  const { language, t } = useI18n();
  const [step, setStep] = useState<AdPromoteStepId>('deployment');
  const [deploymentMode, setDeploymentMode] = useState<'new-forest'>('new-forest');
  const [rootDomain, setRootDomain] = useState('ad.opnserver.lan');
  const [netbiosName, setNetbiosName] = useState('AD');
  const [netbiosEdited, setNetbiosEdited] = useState(false);
  const [forestLevel, setForestLevel] = useState<'2008_R2' | '2012_R2' | '2016'>('2016');
  const [domainLevel, setDomainLevel] = useState<'2008_R2' | '2012_R2' | '2016'>('2016');
  const [installDns, setInstallDns] = useState(true);
  const [dnsForwarder, setDnsForwarder] = useState('1.1.1.1');
  const [dnsForwarderSecondary, setDnsForwarderSecondary] = useState('');
  const [dsrmPassword, setDsrmPassword] = useState('');
  const [dsrmConfirm, setDsrmConfirm] = useState('');
  const [showScript, setShowScript] = useState(false);
  const [scriptPreview, setScriptPreview] = useState<string>('');
  const [scriptLoading, setScriptLoading] = useState(false);
  const [scriptCopied, setScriptCopied] = useState(false);
  const [prereqs, setPrereqs] = useState<AdPrereqsResponse | null>(null);
  const [prereqsLoading, setPrereqsLoading] = useState(false);
  const [prereqsError, setPrereqsError] = useState<string | null>(null);
  const [promoteJob, setPromoteJob] = useState<AdPromoteJobStatus | null>(null);
  const [promoteStarting, setPromoteStarting] = useState(false);
  const [promoteError, setPromoteError] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);
  const onPromotedRef = useRef(onPromoted);
  onPromotedRef.current = onPromoted;
  const tRef = useRef(t);
  tRef.current = t;

  const [position, setPosition] = useState({ x: 110, y: 42 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const attachToPromoteJob = useCallback(async (jobId: string) => {
    setPromoteStarting(true);
    setPromoteError(null);
    setStep('install');
    try {
      const firstStatus = await fetchAdPromoteStatus(jobId);
      setPromoteJob(firstStatus);

      if (firstStatus.status === 'completed' || firstStatus.status === 'error') {
        setPromoteStarting(false);
        if (firstStatus.status === 'completed') {
          onPromotedRef.current?.();
        } else if (firstStatus.error) {
          setPromoteError(firstStatus.error);
        }
        return;
      }

      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
      }
      pollRef.current = window.setInterval(() => {
        void fetchAdPromoteStatus(jobId)
          .then((statusRes) => {
            setPromoteJob(statusRes);
            if (statusRes.status === 'completed' || statusRes.status === 'error') {
              if (pollRef.current !== null) {
                window.clearInterval(pollRef.current);
                pollRef.current = null;
              }
              setPromoteStarting(false);
              if (statusRes.status === 'completed') {
                onPromotedRef.current?.();
              } else if (statusRes.error) {
                setPromoteError(statusRes.error);
              }
            }
          })
          .catch((err) => {
            if (pollRef.current !== null) {
              window.clearInterval(pollRef.current);
              pollRef.current = null;
            }
            setPromoteStarting(false);
            setPromoteError(
              err instanceof Error
                ? err.message
                : tRef.current('Failed to track AD promotion.', 'Falha ao acompanhar a promoção do AD.')
            );
          });
      }, 900);
    } catch (err) {
      setPromoteStarting(false);
      setPromoteError(
        err instanceof Error
          ? err.message
          : tRef.current('Failed to track AD promotion.', 'Falha ao acompanhar a promoção do AD.')
      );
    }
  }, []);

  useEffect(() => {
    if (open && canPromote) {
      let cancelled = false;
      setStep('deployment');
      setDeploymentMode('new-forest');
      setNetbiosEdited(false);
      setInstallDns(true);
      setShowScript(false);
      setScriptPreview('');
      setScriptCopied(false);
      setPrereqs(null);
      setPrereqsError(null);
      setPromoteJob(null);
      setPromoteError(null);
      setPromoteStarting(false);
      setPosition({
        x: Math.max(24, Math.round((window.innerWidth - 780) / 2)),
        y: Math.max(24, Math.round((window.innerHeight - 540) / 2)),
      });

      // AD-010: retomar automaticamente job de promoção em andamento ao reabrir o assistente
      void fetchRolesStatus()
        .then((statusRes) => {
          if (!cancelled && statusRes.activePromoteJobId) {
            void attachToPromoteJob(statusRes.activePromoteJobId);
          }
        })
        .catch(() => {
          // Mantém fluxo normal do assistente caso o status não possa ser consultado
        });

      return () => {
        cancelled = true;
      };
    } else if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, [open, canPromote, attachToPromoteJob]);

  useEffect(() => {
    return () => {
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open || !canPromote || step !== 'prereq') return;
    let cancelled = false;
    setPrereqsLoading(true);
    setPrereqsError(null);
    void fetchAdPrereqs()
      .then((res) => {
        if (!cancelled) setPrereqs(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setPrereqsError(
            err instanceof Error
              ? err.message
              : t('Could not verify prerequisites.', 'Não foi possível verificar os pré-requisitos.')
          );
        }
      })
      .finally(() => {
        if (!cancelled) setPrereqsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, canPromote, step, t]);

  useEffect(() => {
    if (!netbiosEdited) {
      setNetbiosName(deriveNetbios(rootDomain));
    }
  }, [rootDomain, netbiosEdited]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragRef.current) return;
      const nextX = Math.max(
        0,
        Math.min(
          window.innerWidth - 260,
          dragRef.current.originX + (e.clientX - dragRef.current.startX)
        )
      );
      const nextY = Math.max(
        0,
        Math.min(
          window.innerHeight - 80,
          dragRef.current.originY + (e.clientY - dragRef.current.startY)
        )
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

  const normalizedDomain = rootDomain.trim().toLowerCase();
  const domainValid = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(normalizedDomain);
  const netbiosClean = netbiosName.trim().toUpperCase();
  const passwordComplexityOk = useMemo(() => {
    if (dsrmPassword.length < 8) return false;
    const classes =
      Number(/[A-Z]/.test(dsrmPassword)) +
      Number(/[a-z]/.test(dsrmPassword)) +
      Number(/[0-9]/.test(dsrmPassword)) +
      Number(/[^A-Za-z0-9]/.test(dsrmPassword));
    if (classes < 3) return false;
    const low = dsrmPassword.toLowerCase();
    if (low.includes('administrator')) return false;
    if (netbiosClean.length >= 3 && low.includes(netbiosClean.toLowerCase())) return false;
    return true;
  }, [dsrmPassword, netbiosClean]);
  const passwordValid = passwordComplexityOk && dsrmPassword === dsrmConfirm;
  const netbiosValid = /^[A-Z0-9-]{1,15}$/.test(netbiosClean);
  const ipv4Re = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  const primaryFwdTrimmed = dnsForwarder.trim();
  const secondaryFwdTrimmed = dnsForwarderSecondary.trim();
  const forwardersValid =
    (!primaryFwdTrimmed || ipv4Re.test(primaryFwdTrimmed)) &&
    (!secondaryFwdTrimmed || ipv4Re.test(secondaryFwdTrimmed));
  const combinedForwarders = [
    primaryFwdTrimmed || '1.1.1.1',
    secondaryFwdTrimmed,
  ]
    .filter(Boolean)
    .join(' ');

  // AD-010: busca preview fiel do script no backend ao exibir o script na etapa de revisão
  useEffect(() => {
    if (!open || !canPromote || step !== 'review' || !showScript) return;
    let cancelled = false;
    setScriptLoading(true);
    void fetchAdPromotePreview({
      realm: normalizedDomain,
      netbios: netbiosClean,
      dnsBackend: installDns ? 'SAMBA_INTERNAL' : 'NONE',
      dnsForwarder: combinedForwarders,
      functionLevel: domainLevel,
    })
      .then((res) => {
        if (!cancelled) {
          setScriptPreview(res.script);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setScriptPreview('');
        }
      })
      .finally(() => {
        if (!cancelled) setScriptLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, canPromote, step, showScript, normalizedDomain, netbiosClean, installDns, combinedForwarders, domainLevel]);

  const canAdvanceCurrent = useMemo(() => {
    if (step === 'deployment') return domainValid;
    if (step === 'options') return passwordValid;
    if (step === 'dns') return forwardersValid;
    if (step === 'additional') return netbiosValid;
    return true;
  }, [step, domainValid, passwordValid, forwardersValid, netbiosValid]);

  // Nunca exibe fora do fluxo pós-Etapa 1
  if (!open || !canPromote) {
    return null;
  }

  const currentIdx = PROMOTE_STEPS.findIndex((s) => s.id === step);
  const currentMeta = PROMOTE_STEPS[currentIdx] ?? PROMOTE_STEPS[0];

  async function handleStartPromotion() {
    if (promoteStarting) return;
    setPromoteStarting(true);
    setPromoteError(null);
    setStep('install');
    try {
      const started = await startAdPromotion({
        realm: normalizedDomain,
        netbios: netbiosClean,
        adminPassword: dsrmPassword,
        dnsBackend: installDns ? 'SAMBA_INTERNAL' : 'NONE',
        dnsForwarder: combinedForwarders,
        functionLevel: domainLevel,
      });
      await attachToPromoteJob(started.jobId);
    } catch (err) {
      setPromoteStarting(false);
      setPromoteError(
        err instanceof Error
          ? err.message
          : t('Could not start domain controller promotion.', 'Não foi possível iniciar a promoção para controlador de domínio.')
      );
    }
  }

  const handleNext = () => {
    if (canAdvanceCurrent && currentIdx < PROMOTE_STEPS.length - 1) {
      setStep(PROMOTE_STEPS[currentIdx + 1].id);
    }
  };

  const handlePrev = () => {
    if (currentIdx > 0) {
      setStep(PROMOTE_STEPS[currentIdx - 1].id);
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

  const fieldInputStyle: React.CSSProperties = {
    width: '100%',
    maxWidth: '340px',
    height: '26px',
    padding: '2px 8px',
    fontSize: '12px',
    border: '1px solid #8A8A8A',
    backgroundColor: '#FFFFFF',
    color: '#111827',
    boxSizing: 'border-box',
  };

  const provisionScriptPreview = [
    'samba-tool domain provision \\',
    '  --use-rfc2307 \\',
    `  --realm=${normalizedDomain.toUpperCase()} \\`,
    `  --domain=${netbiosName.trim().toUpperCase()} \\`,
    '  --server-role=dc \\',
    `  --function-level=${forestLevel} \\`,
    ...(forestLevel !== '2008_R2' ? [`  --option="ad dc functional level = ${forestLevel}" \\`] : []),
    `  --dns-backend=${installDns ? 'SAMBA_INTERNAL' : 'NONE'} \\`,
    ...(installDns ? [`  --option="dns forwarder = ${combinedForwarders}" \\`] : []),
    '  --adminpass=********',
  ].join('\n');

  return (
    <div
      role="dialog"
      aria-label={t(
        'Active Directory Domain Services Configuration Wizard',
        'Assistente de Configuração dos Serviços de Domínio Active Directory'
      )}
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
        zIndex: 1410,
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
            src="/icons/Identity/domain-controller.svg"
            alt=""
            style={{ width: '16px', height: '16px' }}
            draggable={false}
          />
          <span style={{ fontSize: '12px', color: '#111827' }}>
            {t(
              'Active Directory Domain Services Configuration Wizard',
              'Assistente de Configuração dos Serviços de Domínio Active Directory'
            )}
          </span>
        </div>
        <div style={{ display: 'flex', height: '100%' }}>
          <button
            type="button"
            disabled
            aria-label={t('Minimize', 'Minimizar')}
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
            aria-label={t('Maximize', 'Maximizar')}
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
            aria-label={t('Close', 'Fechar')}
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
          {language === 'pt-BR' ? currentMeta.headingPt : currentMeta.headingEn}
        </span>
        <div style={{ textAlign: 'right', lineHeight: '14px' }}>
          <div style={{ fontSize: '10px', color: '#6B7280', letterSpacing: '0.3px' }}>
            {t('TARGET SERVER', 'SERVIDOR DE DESTINO')}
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
            width: '185px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            flexShrink: 0,
          }}
        >
          {PROMOTE_STEPS.map((item, idx) => {
            const isActive = item.id === step;
            const isFuture = idx > currentIdx && item.id !== 'install';
            const isLockedInstall = item.id === 'install' && step !== 'install';
            const canClick = !isFuture && !isLockedInstall && step !== 'install';
            return (
              <button
                key={item.id}
                type="button"
                disabled={!canClick}
                onClick={() => {
                  if (canClick) setStep(item.id);
                }}
                style={{
                  border: 'none',
                  textAlign: 'left',
                  padding: '5px 8px',
                  fontSize: '12px',
                  cursor: canClick ? 'pointer' : 'default',
                  backgroundColor: isActive ? '#0078D7' : 'transparent',
                  color: isActive
                    ? '#FFFFFF'
                    : isFuture || isLockedInstall
                      ? '#9CA3AF'
                      : '#111827',
                  fontWeight: isActive ? 500 : 400,
                }}
              >
                {language === 'pt-BR' ? item.labelPt : item.labelEn}
              </button>
            );
          })}
        </aside>

        <div
          style={{
            flex: 1,
            minWidth: 0,
            overflowY: 'auto',
            fontSize: '12px',
            color: '#1F2937',
            lineHeight: '18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            paddingRight: '4px',
          }}
        >
          {step === 'deployment' && (
            <>
              <p style={{ margin: 0, fontWeight: 600 }}>
                {t('Select the deployment operation', 'Selecione a operação de implantação')}
              </p>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#9CA3AF' }}>
                <input type="radio" name="deploy-mode" disabled />
                <span>
                  {t(
                    'Add a domain controller to an existing domain (Future version)',
                    'Adicionar um controlador de domínio a um domínio existente (Versão futura)'
                  )}
                </span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#9CA3AF' }}>
                <input type="radio" name="deploy-mode" disabled />
                <span>
                  {t(
                    'Add a new domain to an existing forest (Future version)',
                    'Adicionar um novo domínio a uma floresta existente (Versão futura)'
                  )}
                </span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="deploy-mode"
                  checked={deploymentMode === 'new-forest'}
                  onChange={() => setDeploymentMode('new-forest')}
                />
                <span style={{ fontWeight: 500 }}>
                  {t('Add a new forest', 'Adicionar uma nova floresta')}
                </span>
              </label>

              <div
                style={{
                  marginLeft: '22px',
                  marginTop: '4px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <span style={{ fontWeight: 600 }}>
                  {t(
                    'Specify the domain information for this operation',
                    'Especifique as informações de domínio para esta operação'
                  )}
                </span>
                <label htmlFor="opn-ad-root-domain">
                  {t('Root domain name:', 'Nome de domínio raiz:')}
                </label>
                <input
                  id="opn-ad-root-domain"
                  type="text"
                  value={rootDomain}
                  onChange={(e) => setRootDomain(e.target.value)}
                  placeholder="ad.empresa.lan"
                  style={fieldInputStyle}
                />
                {normalizedDomain.endsWith('.local') && (
                  <div
                    style={{
                      border: '1px solid #F59E0B',
                      backgroundColor: '#FFFBEB',
                      color: '#92400E',
                      padding: '6px 8px',
                      fontSize: '11.5px',
                    }}
                  >
                    {t(
                      'Warning: .local domains conflict with mDNS/Avahi (RFC 6762) on Linux/macOS clients. Prefer .lan, .internal, or a subdomain of your company domain (e.g., ad.company.com).',
                      'Atenção: domínios .local conflitam com mDNS/Avahi (RFC 6762) em clientes Linux/macOS. Prefira .lan, .internal ou um subdomínio interno da empresa (ex.: ad.empresa.com.br).'
                    )}
                  </div>
                )}
                {!domainValid && (
                  <span style={{ color: '#B91C1C', fontSize: '11.5px' }}>
                    {t(
                      'Enter a valid FQDN domain name (e.g., corp.local or company.internal).',
                      'Informe um nome de domínio FQDN válido (ex.: empresa.local).'
                    )}
                  </span>
                )}
              </div>
            </>
          )}

          {step === 'options' && (
            <>
              <p style={{ margin: 0, fontWeight: 600 }}>
                {t(
                  'Select functional level of the new forest and root domain',
                  'Selecione o nível funcional da nova floresta e do domínio raiz'
                )}
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: '190px 1fr', gap: '8px', alignItems: 'center' }}>
                <label htmlFor="opn-ad-forest-lvl">
                  {t('Forest functional level:', 'Nível funcional da floresta:')}
                </label>
                <select
                  id="opn-ad-forest-lvl"
                  value={forestLevel}
                  onChange={(e) => {
                    const next = e.target.value as '2008_R2' | '2012_R2' | '2016';
                    setForestLevel(next);
                    if (next === '2016') {
                      setDomainLevel('2016');
                    } else if (next === '2012_R2' && domainLevel === '2008_R2') {
                      setDomainLevel('2012_R2');
                    }
                  }}
                  style={fieldInputStyle}
                >
                  <option value="2016">Windows Server 2016 (Samba 4 AD DC)</option>
                  <option value="2012_R2">Windows Server 2012 R2</option>
                  <option value="2008_R2">Windows Server 2008 R2 (Samba Classic)</option>
                </select>

                <label htmlFor="opn-ad-domain-lvl">
                  {t('Domain functional level:', 'Nível funcional do domínio:')}
                </label>
                <select
                  id="opn-ad-domain-lvl"
                  value={domainLevel}
                  onChange={(e) => setDomainLevel(e.target.value as '2008_R2' | '2012_R2' | '2016')}
                  style={fieldInputStyle}
                >
                  <option value="2016">Windows Server 2016 (Samba 4 AD DC)</option>
                  {(forestLevel === '2012_R2' || forestLevel === '2008_R2') && (
                    <option value="2012_R2">Windows Server 2012 R2</option>
                  )}
                  {forestLevel === '2008_R2' && (
                    <option value="2008_R2">Windows Server 2008 R2 (Samba Classic)</option>
                  )}
                </select>
              </div>

              <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontWeight: 600 }}>
                  {t('Specify domain controller capabilities', 'Especifique os recursos do controlador de domínio')}
                </span>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={installDns}
                    onChange={(e) => setInstallDns(e.target.checked)}
                    style={{ width: '14px', height: '14px', accentColor: '#0078D4', margin: 0 }}
                  />
                  <span>{t('Domain Name System (DNS) server (Samba Internal DNS)', 'Servidor DNS (Samba Internal DNS)')}</span>
                </label>
                {!installDns && (
                  <div style={{ fontSize: '11.5px', color: '#B45309', paddingLeft: '22px' }}>
                    {t(
                      'Warning: without Samba Internal DNS, Windows clients will not locate the AD DC unless an external DNS server with AD SRV records is configured.',
                      'Atenção: sem o Samba Internal DNS, as estações Windows não localizarão o AD DC a menos que exista um servidor DNS externo configurado com os registros SRV do domínio.'
                    )}
                  </div>
                )}
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#4B5563' }}>
                  <input
                    type="checkbox"
                    checked
                    disabled
                    style={{ width: '14px', height: '14px', accentColor: '#0078D4', margin: 0 }}
                  />
                  <span>{t('Global Catalog (GC)', 'Catálogo Global (GC)')}</span>
                </label>
              </div>

              <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontWeight: 600 }}>
                  {t(
                    'Type the Directory Services Restore Mode (DSRM) / Domain Administrator password',
                    'Digite a senha do Modo de Restauração dos Serviços de Diretório (DSRM) / Administrador do Domínio'
                  )}
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: '190px 1fr', gap: '8px', alignItems: 'center' }}>
                  <label htmlFor="opn-ad-pass">{t('Password:', 'Senha:')}</label>
                  <input
                    id="opn-ad-pass"
                    type="password"
                    value={dsrmPassword}
                    onChange={(e) => setDsrmPassword(e.target.value)}
                    style={fieldInputStyle}
                  />
                  <label htmlFor="opn-ad-pass-confirm">{t('Confirm password:', 'Confirmar senha:')}</label>
                  <input
                    id="opn-ad-pass-confirm"
                    type="password"
                    value={dsrmConfirm}
                    onChange={(e) => setDsrmConfirm(e.target.value)}
                    style={fieldInputStyle}
                  />
                </div>
                {dsrmPassword.length > 0 && !passwordComplexityOk && (
                  <div style={{ fontSize: '11.5px', color: '#B91C1C' }}>
                    {t(
                      'Password must be at least 8 characters with 3 of 4 classes (uppercase, lowercase, numbers, symbols) and must not contain "administrator" or the NetBIOS name.',
                      'A senha deve ter ao menos 8 caracteres combinando 3 de 4 tipos (maiúsculas, minúsculas, números, símbolos) e não conter "administrator" nem o NetBIOS.'
                    )}
                  </div>
                )}
                {!passwordValid && (
                  <span style={{ color: '#6B7280', fontSize: '11.5px' }}>
                    {t(
                      'Password must be at least 8 characters long and both fields must match.',
                      'A senha deve ter no mínimo 8 caracteres e coincidir nos dois campos.'
                    )}
                  </span>
                )}
              </div>
            </>
          )}

          {step === 'dns' && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                  padding: '8px 10px',
                  border: '1px solid #D1D5DB',
                  backgroundColor: '#F9FAFB',
                }}
              >
                <Info16Filled style={{ color: '#2563EB', flexShrink: 0, marginTop: '2px' }} />
                <span>
                  {t(
                    'A delegation for this DNS server cannot be created because the authoritative parent zone cannot be found or it does not run Windows DNS server. This is normal when creating a new root forest.',
                    'Não é possível criar uma delegação para este servidor DNS porque a zona pai autoritativa não foi encontrada. Isso é esperado ao criar uma nova floresta raiz.'
                  )}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label htmlFor="opn-ad-dns-fwd" style={{ fontWeight: 600 }}>
                    {t('Primary DNS Forwarder:', 'Forwarder Primário:')}
                  </label>
                  <input
                    id="opn-ad-dns-fwd"
                    type="text"
                    value={dnsForwarder}
                    onChange={(e) => setDnsForwarder(e.target.value)}
                    placeholder="1.1.1.1"
                    style={fieldInputStyle}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label htmlFor="opn-ad-dns-fwd2" style={{ fontWeight: 600 }}>
                    {t('Secondary DNS Forwarder (optional):', 'Forwarder Secundário (opcional):')}
                  </label>
                  <input
                    id="opn-ad-dns-fwd2"
                    type="text"
                    value={dnsForwarderSecondary}
                    onChange={(e) => setDnsForwarderSecondary(e.target.value)}
                    placeholder={t('e.g. 8.8.8.8 (optional)', 'ex.: 8.8.8.8 (opcional)')}
                    style={fieldInputStyle}
                  />
                </div>

                {!forwardersValid && (
                  <span style={{ color: '#DC2626', fontSize: '11.5px' }}>
                    {t(
                      'Enter valid IPv4 addresses for DNS forwarders (e.g., 1.1.1.1).',
                      'Informe endereços IPv4 válidos para os encaminhadores DNS (ex.: 1.1.1.1).'
                    )}
                  </span>
                )}

                <span style={{ color: '#6B7280', fontSize: '11.5px' }}>
                  {t(
                    'External queries not belonging to the internal Active Directory zone will be forwarded to these IPs.',
                    'Consultas externas fora da zona interna do Active Directory serão encaminhadas para estes IPs.'
                  )}
                </span>
              </div>
            </>
          )}

          {step === 'additional' && (
            <>
              <p style={{ margin: 0 }}>
                {t(
                  'Verify the NetBIOS name assigned to the domain and change it if necessary.',
                  'Verifique o nome NetBIOS atribuído ao domínio e altere-o se necessário.'
                )}
              </p>
              <label htmlFor="opn-ad-netbios" style={{ fontWeight: 600 }}>
                {t('The NetBIOS domain name:', 'O nome de domínio NetBIOS:')}
              </label>
              <input
                id="opn-ad-netbios"
                type="text"
                maxLength={15}
                value={netbiosName}
                onChange={(e) => {
                  setNetbiosEdited(true);
                  setNetbiosName(e.target.value.toUpperCase());
                }}
                style={fieldInputStyle}
              />
              {!netbiosValid && (
                <span style={{ color: '#B91C1C', fontSize: '11.5px' }}>
                  {t(
                    'Use 1 to 15 uppercase alphanumeric characters or hyphens.',
                    'Use de 1 a 15 caracteres alfanuméricos maiúsculos ou hífen.'
                  )}
                </span>
              )}
            </>
          )}

          {step === 'paths' && (
            <>
              <p style={{ margin: 0 }}>
                {t(
                  'Specify the location of the Samba 4 AD DC database, log files, and SYSVOL on Ubuntu:',
                  'Especifique o local do banco de dados do Samba 4 AD DC, arquivos de log e pasta SYSVOL no Ubuntu:'
                )}
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: '8px', alignItems: 'center' }}>
                <span>{t('Database folder:', 'Pasta do banco de dados:')}</span>
                <input type="text" readOnly value="/var/lib/samba/private" style={{ ...fieldInputStyle, backgroundColor: '#F3F4F6' }} />
                <span>{t('Log files folder:', 'Pasta de arquivos de log:')}</span>
                <input type="text" readOnly value="/var/log/samba" style={{ ...fieldInputStyle, backgroundColor: '#F3F4F6' }} />
                <span>{t('SYSVOL folder:', 'Pasta SYSVOL:')}</span>
                <input type="text" readOnly value="/var/lib/samba/sysvol" style={{ ...fieldInputStyle, backgroundColor: '#F3F4F6' }} />
              </div>
            </>
          )}

          {step === 'review' && (
            <>
              <p style={{ margin: 0, fontWeight: 600 }}>
                {t('Review your selections:', 'Revise suas seleções:')}
              </p>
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
                <span>• {t('Configure this server as the first Samba 4 AD DC in a new forest.', 'Configurar este servidor como o primeiro Samba 4 AD DC em uma nova floresta.')}</span>
                <span>• {t('New domain name:', 'Novo nome de domínio:')} <strong>{normalizedDomain}</strong></span>
                <span>• {t('NetBIOS domain name:', 'Nome de domínio NetBIOS:')} <strong>{netbiosName}</strong></span>
                <span>• {t('Forest / Domain Functional Level:', 'Nível Funcional Floresta / Domínio:')} Windows Server {forestLevel.replace('_', ' ')}</span>
                <span>• {t('DNS Server:', 'Servidor DNS:')} {installDns ? 'Samba Internal DNS' : 'None'} ({t('Forwarders', 'Encaminhadores')}: {combinedForwarders})</span>
                <span>• {t('Global Catalog:', 'Catálogo Global:')} {t('Yes', 'Sim')}</span>
                <span>• {t('Database / SYSVOL:', 'Banco de dados / SYSVOL:')} /var/lib/samba/private • /var/lib/samba/sysvol</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setShowScript((prev) => !prev)}
                  style={{ ...winBtnBase, whiteSpace: 'nowrap' }}
                >
                  {showScript
                    ? t('Hide script', 'Ocultar script')
                    : t('View script', 'Exibir script')}
                </button>
                {showScript && (
                  <button
                    type="button"
                    onClick={() => {
                      const textToCopy = scriptPreview || provisionScriptPreview;
                      void navigator.clipboard?.writeText(textToCopy).then(() => {
                        setScriptCopied(true);
                        window.setTimeout(() => setScriptCopied(false), 1800);
                      });
                    }}
                    style={{ ...winBtnBase, whiteSpace: 'nowrap' }}
                  >
                    {scriptCopied
                      ? t('Copied!', 'Copiado!')
                      : t('Copy script', 'Copiar script')}
                  </button>
                )}
              </div>

              {showScript && (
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
                    maxHeight: '165px',
                    overflowY: 'auto',
                    userSelect: 'text',
                  }}
                >
                  {scriptLoading
                    ? t('Loading exact backend script...', 'Carregando script real do servidor...')
                    : scriptPreview || provisionScriptPreview}
                </pre>
              )}
            </>
          )}

          {step === 'prereq' && (
            <>
              {prereqsLoading ? (
                <p style={{ margin: 0 }}>
                  {t('Checking prerequisites on the server...', 'Verificando pré-requisitos no servidor...')}
                </p>
              ) : prereqsError ? (
                <div
                  style={{
                    border: '1px solid #FCA5A5',
                    backgroundColor: '#FEF2F2',
                    padding: '8px 10px',
                    color: '#991B1B',
                  }}
                >
                  {prereqsError}
                </div>
              ) : (
                <>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '8px 10px',
                      border: `1px solid ${prereqs?.passed ? '#D1D5DB' : '#FCA5A5'}`,
                      backgroundColor: prereqs?.passed ? '#F3F4F6' : '#FEF2F2',
                      color: prereqs?.passed ? '#1F2937' : '#991B1B',
                    }}
                  >
                    {prereqs?.passed ? (
                      <CheckmarkCircle16Filled style={{ color: '#16A34A', flexShrink: 0 }} />
                    ) : (
                      <ErrorCircle16Filled style={{ color: '#DC2626', flexShrink: 0 }} />
                    )}
                    <span>
                      {prereqs?.passed
                        ? t(
                            'All prerequisite checks passed successfully. Click "Install" to begin promotion.',
                            'Todas as verificações de pré-requisitos foram concluídas com sucesso. Clique em "Instalar" para iniciar a promoção.'
                          )
                        : t(
                            'One or more prerequisite checks failed. Resolve the issues below before promoting.',
                            'Uma ou mais verificações de pré-requisitos falharam. Resolva os itens abaixo antes de promover.'
                          )}
                    </span>
                  </div>

                  <div
                    style={{
                      border: '1px solid #D1D5DB',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    {(prereqs?.checks ?? []).map((chk) => (
                      <div key={chk.id} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {chk.ok ? (
                          <CheckmarkCircle16Filled style={{ color: '#16A34A', flexShrink: 0 }} />
                        ) : (
                          <ErrorCircle16Filled style={{ color: '#DC2626', flexShrink: 0 }} />
                        )}
                        <span>{chk.message}</span>
                      </div>
                    ))}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#4B5563', marginTop: '4px' }}>
                      <Info16Filled style={{ color: '#2563EB', flexShrink: 0 }} />
                      <span>
                        {t(
                          `Target Realm / NetBIOS: ${normalizedDomain.toUpperCase()} (${netbiosName})`,
                          `Realm / NetBIOS de destino: ${normalizedDomain.toUpperCase()} (${netbiosName})`
                        )}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {step === 'install' && (() => {
            const pct = promoteJob?.percent ?? (promoteStarting ? 5 : 0);
            const hasError = promoteJob?.status === 'error' || Boolean(promoteError);
            const isCompleted = promoteJob?.status === 'completed';

            return (
              <>
                <div style={{ fontSize: '13px', color: '#1E293B', marginBottom: '2px' }}>
                  {t('View promotion progress', 'Exibir progresso da promoção')}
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
                        {t(
                          'Active Directory Domain Services promotion',
                          'Promoção do Active Directory Domain Services'
                        )}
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
                      ? t(
                          `This server was successfully configured as a domain controller (${normalizedDomain}).`,
                          `Este servidor foi configurado com sucesso como controlador de domínio (${normalizedDomain}).`
                        )
                      : hasError
                        ? t(
                            `Domain controller promotion failed (${normalizedDomain}).`,
                            `Falha na promoção a controlador de domínio (${normalizedDomain}).`
                          )
                        : t(
                            `Promoting ${hostname} to Active Directory Domain Controller (${normalizedDomain})...`,
                            `Promovendo ${hostname} a Controlador de Domínio Active Directory (${normalizedDomain})...`
                          )}
                  </div>
                </div>

                {promoteError && (
                  <div
                    style={{
                      flexShrink: 0,
                      border: '1px solid #FCA5A5',
                      backgroundColor: '#FEF2F2',
                      padding: '8px 10px',
                      color: '#991B1B',
                      fontSize: '12px',
                      lineHeight: '1.45',
                      minHeight: '54px',
                      maxHeight: '140px',
                      overflowY: 'auto',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                    }}
                  >
                    {promoteError}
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
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '3px',
                      paddingBottom: promoteJob && promoteJob.logs.length > 0 ? '8px' : 0,
                      borderBottom:
                        promoteJob && promoteJob.logs.length > 0 ? '1px solid #E5E7EB' : 'none',
                    }}
                  >
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#111827' }}>
                      Active Directory Domain Services ({promoteJob?.realm?.toLowerCase() || normalizedDomain})
                    </div>
                    {promoteJob?.logFile && (
                      <div style={{ fontSize: '11px', color: '#475569', paddingLeft: '12px', fontFamily: 'monospace' }}>
                        {t('Log file:', 'Arquivo de log:')} {promoteJob.logFile}
                      </div>
                    )}
                    <div style={{ fontSize: '12px', color: '#334155', paddingLeft: '12px' }}>
                      {isCompleted
                        ? t(
                            'Samba 4 AD DC provisioned and active on this server.',
                            'Samba 4 AD DC provisionado e ativo neste servidor.'
                          )
                        : hasError
                          ? t(
                              'Review the execution log below to inspect the promotion error.',
                              'Revise o log de execução abaixo para analisar o erro da promoção.'
                            )
                          : t(
                              'Provisioning Samba 4 AD DC, Kerberos, and internal DNS via opnserver-authd...',
                              'Provisionando Samba 4 AD DC, Kerberos e DNS interno via opnserver-authd...'
                            )}
                    </div>
                  </div>

                  {promoteJob && promoteJob.logs.length > 0 && (
                    <pre
                      style={{
                        margin: 0,
                        padding: '8px 10px',
                        maxHeight: '165px',
                        overflowY: 'auto',
                        backgroundColor: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        color: '#1E293B',
                        fontSize: '11px',
                        lineHeight: '1.45',
                        userSelect: 'text',
                      }}
                    >
                      {promoteJob.logs.join('\n')}
                    </pre>
                  )}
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
          justifyContent: 'flex-end',
          gap: '8px',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          disabled={currentIdx === 0 || step === 'install'}
          onClick={handlePrev}
          style={{
            ...winBtnBase,
            opacity: currentIdx === 0 || step === 'install' ? 0.55 : 1,
            cursor: currentIdx === 0 || step === 'install' ? 'default' : 'pointer',
          }}
        >
          &lt; {t('Previous', 'Anterior')}
        </button>
        <button
          type="button"
          disabled={!canAdvanceCurrent || step === 'prereq' || step === 'install'}
          onClick={handleNext}
          style={{
            ...winBtnBase,
            borderColor:
              canAdvanceCurrent && step !== 'prereq' && step !== 'install'
                ? '#0078D7'
                : '#ADADAD',
            opacity: !canAdvanceCurrent || step === 'prereq' || step === 'install' ? 0.55 : 1,
            cursor:
              !canAdvanceCurrent || step === 'prereq' || step === 'install'
                ? 'default'
                : 'pointer',
          }}
        >
          {t('Next', 'Próximo')} &gt;
        </button>
        <button
          type="button"
          disabled={step !== 'prereq' || prereqsLoading || (prereqs !== null && !prereqs.passed) || promoteStarting}
          onClick={() => void handleStartPromotion()}
          style={{
            ...winBtnBase,
            borderColor: step === 'prereq' && prereqs?.passed ? '#0078D7' : '#ADADAD',
            opacity: step !== 'prereq' || prereqsLoading || (prereqs !== null && !prereqs.passed) || promoteStarting ? 0.55 : 1,
            cursor: step !== 'prereq' || prereqsLoading || (prereqs !== null && !prereqs.passed) || promoteStarting ? 'default' : 'pointer',
          }}
        >
          {t('Install', 'Instalar')}
        </button>
        <button type="button" onClick={onClose} style={winBtnBase}>
          {step === 'install' ? t('Close', 'Fechar') : t('Cancel', 'Cancelar')}
        </button>
      </div>
    </div>
  );
}
