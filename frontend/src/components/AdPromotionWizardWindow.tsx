import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckmarkCircle16Filled,
  Dismiss20Regular,
  Info16Filled,
  Square20Regular,
  Subtract20Regular,
} from '@fluentui/react-icons';
import { useI18n } from '../i18n/I18nContext';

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
  onClose,
}: AdPromotionWizardWindowProps) {
  const { language, t } = useI18n();
  const [step, setStep] = useState<AdPromoteStepId>('deployment');
  const [deploymentMode, setDeploymentMode] = useState<'new-forest'>('new-forest');
  const [rootDomain, setRootDomain] = useState('opnserver.local');
  const [netbiosName, setNetbiosName] = useState('OPNSERVER');
  const [netbiosEdited, setNetbiosEdited] = useState(false);
  const [forestLevel, setForestLevel] = useState('2016');
  const [domainLevel, setDomainLevel] = useState('2016');
  const [installDns, setInstallDns] = useState(true);
  const [dnsForwarder, setDnsForwarder] = useState('1.1.1.1');
  const [dsrmPassword, setDsrmPassword] = useState('');
  const [dsrmConfirm, setDsrmConfirm] = useState('');
  const [showScript, setShowScript] = useState(false);

  const [position, setPosition] = useState({ x: 110, y: 42 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (open && canPromote) {
      setStep('deployment');
      setDeploymentMode('new-forest');
      setNetbiosEdited(false);
      setShowScript(false);
      setPosition({
        x: Math.max(24, Math.round((window.innerWidth - 780) / 2)),
        y: Math.max(24, Math.round((window.innerHeight - 540) / 2)),
      });
    }
  }, [open, canPromote]);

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
  const passwordValid = dsrmPassword.length >= 8 && dsrmPassword === dsrmConfirm;
  const netbiosValid = /^[A-Z0-9-]{1,15}$/.test(netbiosName.trim().toUpperCase());

  const canAdvanceCurrent = useMemo(() => {
    if (step === 'deployment') return domainValid;
    if (step === 'options') return passwordValid;
    if (step === 'additional') return netbiosValid;
    return true;
  }, [step, domainValid, passwordValid, netbiosValid]);

  // Nunca exibe fora do fluxo pós-Etapa 1
  if (!open || !canPromote) {
    return null;
  }

  const currentIdx = PROMOTE_STEPS.findIndex((s) => s.id === step);
  const currentMeta = PROMOTE_STEPS[currentIdx] ?? PROMOTE_STEPS[0];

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
    `  --dns-backend=${installDns ? 'SAMBA_INTERNAL' : 'NONE'} \\`,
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
            src="/images/icons/icon-ad-opnserver.svg"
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
                  placeholder="empresa.local"
                  style={fieldInputStyle}
                />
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
                  onChange={(e) => setForestLevel(e.target.value)}
                  style={fieldInputStyle}
                >
                  <option value="2016">Windows Server 2016 (Samba 4 AD DC)</option>
                  <option value="2012_R2">Windows Server 2012 R2</option>
                </select>

                <label htmlFor="opn-ad-domain-lvl">
                  {t('Domain functional level:', 'Nível funcional do domínio:')}
                </label>
                <select
                  id="opn-ad-domain-lvl"
                  value={domainLevel}
                  onChange={(e) => setDomainLevel(e.target.value)}
                  style={fieldInputStyle}
                >
                  <option value="2016">Windows Server 2016 (Samba 4 AD DC)</option>
                  <option value="2012_R2">Windows Server 2012 R2</option>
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
                  />
                  <span>{t('Domain Name System (DNS) server (Samba Internal DNS)', 'Servidor DNS (Samba Internal DNS)')}</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#4B5563' }}>
                  <input type="checkbox" checked disabled />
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

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
                <label htmlFor="opn-ad-dns-fwd" style={{ fontWeight: 600 }}>
                  {t('DNS Forwarder (upstream resolution):', 'Encaminhador DNS (resolução externa):')}
                </label>
                <input
                  id="opn-ad-dns-fwd"
                  type="text"
                  value={dnsForwarder}
                  onChange={(e) => setDnsForwarder(e.target.value)}
                  placeholder="1.1.1.1"
                  style={fieldInputStyle}
                />
                <span style={{ color: '#6B7280', fontSize: '11.5px' }}>
                  {t(
                    'External queries not belonging to the internal Active Directory zone will be forwarded to this IP.',
                    'Consultas externas fora da zona interna do Active Directory serão encaminhadas para este IP.'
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
                <span>• {t('DNS Server:', 'Servidor DNS:')} {installDns ? 'Samba Internal DNS' : 'None'} ({t('Forwarder', 'Encaminhador')}: {dnsForwarder || '—'})</span>
                <span>• {t('Global Catalog:', 'Catálogo Global:')} {t('Yes', 'Sim')}</span>
                <span>• {t('Database / SYSVOL:', 'Banco de dados / SYSVOL:')} /var/lib/samba/private • /var/lib/samba/sysvol</span>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowScript((prev) => !prev)}
                  style={winBtnBase}
                >
                  {showScript
                    ? t('Hide script', 'Ocultar script')
                    : t('View script', 'Exibir script')}
                </button>
              </div>

              {showScript && (
                <pre
                  style={{
                    margin: 0,
                    padding: '8px 10px',
                    backgroundColor: '#111827',
                    color: '#E5E7EB',
                    fontSize: '11.5px',
                    overflowX: 'auto',
                    userSelect: 'text',
                  }}
                >
                  {provisionScriptPreview}
                </pre>
              )}
            </>
          )}

          {step === 'prereq' && (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 10px',
                  border: '1px solid #86EFAC',
                  backgroundColor: '#F0FDF4',
                  color: '#166534',
                }}
              >
                <CheckmarkCircle16Filled style={{ color: '#16A34A', flexShrink: 0 }} />
                <span>
                  {t(
                    'All prerequisite checks passed successfully. Click "Install" to begin promotion.',
                    'Todas as verificações de pré-requisitos foram concluídas com sucesso. Clique em "Instalar" para iniciar a promoção.'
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
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CheckmarkCircle16Filled style={{ color: '#16A34A' }} />
                  <span>{t('Samba 4 AD DC packages installed (Stage 1 completed)', 'Pacotes do Samba 4 AD DC instalados (Etapa 1 concluída)')}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CheckmarkCircle16Filled style={{ color: '#16A34A' }} />
                  <span>{t(`Valid computer hostname: ${hostname}`, `Hostname do servidor válido: ${hostname}`)}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CheckmarkCircle16Filled style={{ color: '#16A34A' }} />
                  <span>{t(`Target Realm / NetBIOS: ${normalizedDomain.toUpperCase()} (${netbiosName})`, `Realm / NetBIOS de destino: ${normalizedDomain.toUpperCase()} (${netbiosName})`)}</span>
                </div>
              </div>
            </>
          )}

          {step === 'install' && (
            <>
              <p style={{ margin: 0, fontWeight: 600 }}>
                {t(
                  `Promoting ${hostname} to Active Directory Domain Controller (${normalizedDomain})...`,
                  `Promovendo ${hostname} a Controlador de Domínio Active Directory (${normalizedDomain})...`
                )}
              </p>
              <div
                style={{
                  border: '1px solid #93C5FD',
                  backgroundColor: '#EFF6FF',
                  padding: '10px 12px',
                  color: '#1E3A8A',
                }}
              >
                {t(
                  'The promotion wizard UI is ready. Execution of `samba-tool domain provision` via `opnserver-authd` will be connected in Stage 2 after Stage 1 is completed.',
                  'A interface do assistente de promoção está pronta. A execução real de `samba-tool domain provision` via `opnserver-authd` será conectada na Etapa 2 após a conclusão da Etapa 1.'
                )}
              </div>
            </>
          )}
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
          disabled={step !== 'prereq'}
          onClick={() => setStep('install')}
          style={{
            ...winBtnBase,
            borderColor: step === 'prereq' ? '#0078D7' : '#ADADAD',
            opacity: step !== 'prereq' ? 0.55 : 1,
            cursor: step !== 'prereq' ? 'default' : 'pointer',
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
