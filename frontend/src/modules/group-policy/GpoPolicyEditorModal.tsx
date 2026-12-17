import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import {
  updateDomainPasswordPolicy,
  updateGpoPolicies,
  type DomainPasswordPolicy,
  type DriveMapItem,
  type GpoDetailsResponse,
  type GpoManagedPolicies,
} from '../../services/gpoService';

type EditorSection = 'restrictions' | 'logon' | 'drives' | 'network' | 'password';

export interface GpoPolicyEditorModalProps {
  open: boolean;
  details: GpoDetailsResponse | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const DRIVE_LETTERS = 'EFGHIJKLMNOPQRSTUVWXYZ'.split('');

const winBtnStyle: React.CSSProperties = {
  minWidth: '84px',
  height: '25px',
  padding: '0 12px',
  fontSize: '12px',
  border: '1px solid #ADADAD',
  backgroundColor: '#E1E1E1',
  color: '#111827',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const winInputStyle: React.CSSProperties = {
  width: '100%',
  height: '26px',
  padding: '2px 8px',
  fontSize: '12px',
  border: '1px solid #8A8A8A',
  backgroundColor: '#FFFFFF',
  color: '#111827',
  boxSizing: 'border-box',
};

export function GpoPolicyEditorModal({ open, details, onClose, onSaved }: GpoPolicyEditorModalProps) {
  const { t } = useI18n();
  const [section, setSection] = useState<EditorSection>('restrictions');
  const [policies, setPolicies] = useState<GpoManagedPolicies | null>(null);
  const [pwPolicy, setPwPolicy] = useState<DomainPasswordPolicy | null>(null);
  const [pwDirty, setPwDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isDefaultDomainPolicy =
    details?.gpo.guid.toUpperCase() === '{31B2F340-016D-11D2-945F-00C04FB984F9}';

  useEffect(() => {
    if (open && details) {
      setSection(isDefaultDomainPolicy && details.domainPasswordPolicy ? 'password' : 'restrictions');
      setPolicies(JSON.parse(JSON.stringify(details.policies)) as GpoManagedPolicies);
      setPwPolicy(details.domainPasswordPolicy ? { ...details.domainPasswordPolicy } : null);
      setPwDirty(false);
      setErrorMsg(null);
      setSaving(false);
    }
  }, [open, details, isDefaultDomainPolicy]);

  if (!open || !details || !policies) {
    return null;
  }

  const updateDrive = (idx: number, patch: Partial<DriveMapItem>) => {
    setPolicies((prev) => {
      if (!prev) return prev;
      const nextDrives = prev.driveMaps.map((item, i) => (i === idx ? { ...item, ...patch } : item));
      return { ...prev, driveMaps: nextDrives };
    });
  };

  const addDrive = () => {
    setPolicies((prev) => {
      if (!prev) return prev;
      const used = new Set(prev.driveMaps.map((d) => d.letter.toUpperCase()));
      const nextLetter = DRIVE_LETTERS.find((l) => !used.has(l)) ?? 'Z';
      return {
        ...prev,
        driveMaps: [
          ...prev.driveMaps,
          { letter: nextLetter, path: '\\\\servidor\\compartilhamento', label: '', reconnect: true, action: 'U' },
        ],
      };
    });
  };

  const removeDrive = (idx: number) => {
    setPolicies((prev) => {
      if (!prev) return prev;
      return { ...prev, driveMaps: prev.driveMaps.filter((_, i) => i !== idx) };
    });
  };

  async function handleSave() {
    if (!details || !policies || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await updateGpoPolicies(details.gpo.guid, policies);
      if (isDefaultDomainPolicy && pwPolicy && pwDirty) {
        await updateDomainPasswordPolicy(pwPolicy);
      }
      onSaved(
        t(
          `Policies saved to SYSVOL (v${res.userVersion}/${res.machineVersion}). Run "gpupdate /force" on Windows workstations.`,
          `Diretivas salvas no SYSVOL (v${res.userVersion}/${res.machineVersion}). Execute "gpupdate /force" nas estações Windows.`
        )
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('Failed to save GPO policies.', 'Falha ao salvar diretivas da GPO.'));
    } finally {
      setSaving(false);
    }
  }

  const navItems: Array<{ id: EditorSection; label: string }> = [
    ...(isDefaultDomainPolicy && pwPolicy
      ? [{ id: 'password' as EditorSection, label: t('Password & Lockout Policy', 'Senhas e Bloqueio de Conta') }]
      : []),
    { id: 'restrictions', label: t('Workstation Restrictions', 'Restrições de Estação') },
    { id: 'logon', label: t('Logon & Screen Security', 'Segurança de Logon e Tela') },
    { id: 'drives', label: t('Network Drive Maps', 'Unidades de Rede (Drive Maps)') },
    { id: 'network', label: t('Windows Update & Proxy', 'Windows Update e Proxy') },
  ];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.38)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 4200,
      }}
    >
      <div
        role="dialog"
        aria-label={t('Group Policy Management Editor', 'Editor de Gerenciamento de Política de Grupo')}
        style={{
          width: '820px',
          maxWidth: '95vw',
          height: '560px',
          maxHeight: '90vh',
          backgroundColor: '#FFFFFF',
          border: '1px solid #8A8A8A',
          boxShadow: '0 12px 34px rgba(0, 0, 0, 0.3)',
          display: 'flex',
          flexDirection: 'column',
          fontFamily: "'Segoe UI', system-ui, sans-serif",
        }}
      >
        {/* Título */}
        <div
          style={{
            padding: '8px 12px',
            backgroundColor: '#F3F4F6',
            borderBottom: '1px solid #D1D5DB',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '12.5px',
            fontWeight: 600,
            color: '#111827',
          }}
        >
          <span>
            {t('Group Policy Editor', 'Editor de Política de Grupo')} — {details.gpo.displayName}
          </span>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            style={{ ...winBtnStyle, minWidth: '24px', height: '22px', padding: 0 }}
          >
            ×
          </button>
        </div>

        {/* Corpo dividido */}
        <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
          {/* Navegação lateral */}
          <aside
            style={{
              width: '225px',
              backgroundColor: '#F8FAFC',
              borderRight: '1px solid #D1D5DB',
              padding: '8px 6px',
              display: 'flex',
              flexDirection: 'column',
              gap: '3px',
              flexShrink: 0,
            }}
          >
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  style={{
                    textAlign: 'left',
                    padding: '7px 10px',
                    fontSize: '12px',
                    borderRadius: '2px',
                    border: active ? '1px solid #99D1FF' : '1px solid transparent',
                    backgroundColor: active ? '#CCE8FF' : 'transparent',
                    color: '#111827',
                    fontWeight: active ? 600 : 400,
                    cursor: 'pointer',
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </aside>

          {/* Formulário da seção */}
          <main
            style={{
              flex: 1,
              padding: '14px 18px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              fontSize: '12px',
              color: '#111827',
            }}
          >
            {errorMsg && (
              <div
                style={{
                  border: '1px solid #FCA5A5',
                  backgroundColor: '#FEF2F2',
                  color: '#991B1B',
                  padding: '8px 10px',
                  fontSize: '12px',
                }}
              >
                {errorMsg}
              </div>
            )}

            {section === 'restrictions' && (
              <>
                <div style={{ fontWeight: 600, fontSize: '13px' }}>
                  {t('Common Workstation Restrictions (User Configuration)', 'Restrições Comuns de Estação (Configuração de Usuário)')}
                </div>
                <p style={{ margin: 0, color: '#4B5563' }}>
                  {t(
                    'Applied to Windows 10/11 users via User/Registry.pol.',
                    'Aplicadas aos usuários Windows 10/11 via User/Registry.pol.'
                  )}
                </p>

                {[
                  {
                    key: 'disableCmd' as const,
                    title: t('Block Command Prompt (CMD)', 'Bloquear Prompt de Comando (CMD)'),
                    desc: 'DisableCMD = 2',
                  },
                  {
                    key: 'disableRegedit' as const,
                    title: t('Block Registry Editor (regedit)', 'Bloquear Editor de Registro (regedit)'),
                    desc: 'DisableRegistryTools = 1',
                  },
                  {
                    key: 'disableControlPanel' as const,
                    title: t('Block Control Panel and Windows Settings', 'Bloquear Painel de Controle e Configurações do Windows'),
                    desc: 'NoControlPanel = 1',
                  },
                  {
                    key: 'disableTaskManager' as const,
                    title: t('Block Task Manager', 'Bloquear Gerenciador de Tarefas (TaskMgr)'),
                    desc: 'DisableTaskMgr = 1',
                  },
                  {
                    key: 'blockRemovableStorage' as const,
                    title: t('Block Removable Storage / USB Drives', 'Bloquear Armazenamento Removível / Pen Drives USB'),
                    desc: 'RemovableStorageDevices\\Deny_All = 1 (Usuário + Computador)',
                  },
                ].map((opt) => (
                  <label
                    key={opt.key}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '8px',
                      padding: '8px 10px',
                      border: '1px solid #E5E7EB',
                      backgroundColor: '#FAFAFA',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={policies.restrictions[opt.key]}
                      onChange={(e) =>
                        setPolicies((prev) =>
                          prev
                            ? {
                                ...prev,
                                restrictions: { ...prev.restrictions, [opt.key]: e.target.checked },
                              }
                            : prev
                        )
                      }
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <span style={{ fontWeight: 600 }}>{opt.title}</span>
                      <span style={{ fontSize: '11px', color: '#6B7280', fontFamily: 'monospace' }}>{opt.desc}</span>
                    </div>
                  </label>
                ))}
              </>
            )}

            {section === 'logon' && (
              <>
                <div style={{ fontWeight: 600, fontSize: '13px' }}>
                  {t('Logon Security, Screen Lock & Wallpaper', 'Segurança de Logon, Bloqueio de Tela e Papel de Parede')}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label htmlFor="gpo-legal-caption">{t('Legal notice title (pre-logon):', 'Título do aviso legal pré-logon:')}</label>
                  <input
                    id="gpo-legal-caption"
                    type="text"
                    maxLength={128}
                    placeholder={t('e.g. Authorized Access Only', 'Ex.: Acesso Restrito — Empresa')}
                    value={policies.logonSecurity.legalNoticeCaption}
                    onChange={(e) =>
                      setPolicies((prev) =>
                        prev ? { ...prev, logonSecurity: { ...prev.logonSecurity, legalNoticeCaption: e.target.value } } : prev
                      )
                    }
                    style={winInputStyle}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label htmlFor="gpo-legal-text">{t('Legal notice message:', 'Mensagem do aviso legal pré-logon:')}</label>
                  <textarea
                    id="gpo-legal-text"
                    rows={3}
                    maxLength={1024}
                    placeholder={t('Message displayed before Windows sign-in...', 'Mensagem exibida antes do login no Windows...')}
                    value={policies.logonSecurity.legalNoticeText}
                    onChange={(e) =>
                      setPolicies((prev) =>
                        prev ? { ...prev, logonSecurity: { ...prev.logonSecurity, legalNoticeText: e.target.value } } : prev
                      )
                    }
                    style={{ ...winInputStyle, height: 'auto', padding: '6px 8px', resize: 'vertical' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label htmlFor="gpo-screen-timeout">{t('Auto screen lock timeout (seconds, 60–86400):', 'Bloqueio automático de tela (segundos, 60–86400):')}</label>
                    <input
                      id="gpo-screen-timeout"
                      type="number"
                      min={60}
                      max={86400}
                      placeholder={t('Blank = not configured (e.g. 600)', 'Vazio = não configurado (ex.: 600)')}
                      value={policies.logonSecurity.screenLockTimeoutSec ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        setPolicies((prev) =>
                          prev
                            ? {
                                ...prev,
                                logonSecurity: {
                                  ...prev.logonSecurity,
                                  screenLockTimeoutSec: raw === '' ? null : Number(raw),
                                },
                              }
                            : prev
                        );
                      }}
                      style={winInputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label htmlFor="gpo-cached-logons">{t('Cached offline logons (0–50):', 'Cache de logons offline (0–50):')}</label>
                    <input
                      id="gpo-cached-logons"
                      type="number"
                      min={0}
                      max={50}
                      placeholder={t('Blank = Windows default (10)', 'Vazio = padrão Windows (10)')}
                      value={policies.logonSecurity.cachedLogonsCount ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        setPolicies((prev) =>
                          prev
                            ? {
                                ...prev,
                                logonSecurity: {
                                  ...prev.logonSecurity,
                                  cachedLogonsCount: raw === '' ? null : Number(raw),
                                },
                              }
                            : prev
                        );
                      }}
                      style={winInputStyle}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label htmlFor="gpo-wallpaper">{t('Corporate desktop wallpaper (UNC path):', 'Papel de parede corporativo padrão (caminho UNC):')}</label>
                  <input
                    id="gpo-wallpaper"
                    type="text"
                    maxLength={260}
                    placeholder="\\dc.empresa.com.br\netlogon\wallpaper.jpg"
                    value={policies.logonSecurity.wallpaperPath}
                    onChange={(e) =>
                      setPolicies((prev) =>
                        prev ? { ...prev, logonSecurity: { ...prev.logonSecurity, wallpaperPath: e.target.value } } : prev
                      )
                    }
                    style={winInputStyle}
                  />
                </div>
              </>
            )}

            {section === 'drives' && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontWeight: 600, fontSize: '13px' }}>
                    {t('Network Drive Maps (Drives.xml — GPP)', 'Mapeamento de Unidades de Rede (Drives.xml — GPP)')}
                  </span>
                  <button type="button" style={winBtnStyle} onClick={addDrive}>
                    + {t('Add drive', 'Adicionar unidade')}
                  </button>
                </div>

                {policies.driveMaps.length === 0 ? (
                  <div style={{ color: '#6B7280', padding: '10px', border: '1px dashed #D1D5DB' }}>
                    {t(
                      'No network drives configured. Click "+ Add drive" to map an SMB share automatically at Windows logon.',
                      'Nenhuma unidade de rede configurada. Clique em "+ Adicionar unidade" para mapear uma pasta SMB automaticamente no logon.'
                    )}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {policies.driveMaps.map((dm, idx) => (
                      <div
                        key={`drive-${idx}`}
                        style={{
                          border: '1px solid #D1D5DB',
                          backgroundColor: '#FAFAFA',
                          padding: '8px 10px',
                          display: 'grid',
                          gridTemplateColumns: '68px 1fr 140px auto',
                          gap: '8px',
                          alignItems: 'center',
                        }}
                      >
                        <select
                          value={dm.letter}
                          onChange={(e) => updateDrive(idx, { letter: e.target.value })}
                          style={winInputStyle}
                        >
                          {DRIVE_LETTERS.map((l) => (
                            <option key={l} value={l}>{`${l}:`}</option>
                          ))}
                        </select>
                        <input
                          type="text"
                          placeholder="\\servidor\pasta"
                          value={dm.path}
                          onChange={(e) => updateDrive(idx, { path: e.target.value })}
                          style={winInputStyle}
                        />
                        <input
                          type="text"
                          placeholder={t('Label (optional)', 'Rótulo (opcional)')}
                          value={dm.label}
                          onChange={(e) => updateDrive(idx, { label: e.target.value })}
                          style={winInputStyle}
                        />
                        <button
                          type="button"
                          style={{ ...winBtnStyle, minWidth: 'auto', padding: '0 8px', color: '#991B1B' }}
                          onClick={() => removeDrive(idx)}
                        >
                          {t('Remove', 'Remover')}
                        </button>
                        <label style={{ gridColumn: '1 / -1', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px' }}>
                          <input
                            type="checkbox"
                            checked={dm.reconnect}
                            onChange={(e) => updateDrive(idx, { reconnect: e.target.checked })}
                          />
                          <span>{t('Reconnect at sign-in', 'Reconectar automaticamente no logon')}</span>
                        </label>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {section === 'network' && (
              <>
                <div style={{ fontWeight: 600, fontSize: '13px' }}>
                  {t('Windows Update & Corporate Proxy', 'Windows Update e Proxy Corporativo')}
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px',
                    padding: '8px 10px',
                    border: '1px solid #E5E7EB',
                    backgroundColor: '#FAFAFA',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={policies.networkAndUpdates.noAutoRebootWithLoggedOnUsers}
                    onChange={(e) =>
                      setPolicies((prev) =>
                        prev
                          ? {
                              ...prev,
                              networkAndUpdates: {
                                ...prev.networkAndUpdates,
                                noAutoRebootWithLoggedOnUsers: e.target.checked,
                              },
                            }
                          : prev
                      )
                    }
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <span style={{ fontWeight: 600 }}>
                      {t('Prevent automatic Windows Update restart with logged-on users', 'Impedir reinicialização automática do Windows Update com usuário logado')}
                    </span>
                    <span style={{ fontSize: '11px', color: '#6B7280', fontFamily: 'monospace' }}>
                      NoAutoRebootWithLoggedOnUsers = 1
                    </span>
                  </div>
                </label>

                <div style={{ border: '1px solid #E5E7EB', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 600, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={policies.networkAndUpdates.proxyEnabled}
                      onChange={(e) =>
                        setPolicies((prev) =>
                          prev
                            ? {
                                ...prev,
                                networkAndUpdates: { ...prev.networkAndUpdates, proxyEnabled: e.target.checked },
                              }
                            : prev
                        )
                      }
                    />
                    <span>{t('Enable corporate HTTP/HTTPS proxy', 'Habilitar Proxy corporativo HTTP/HTTPS')}</span>
                  </label>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label htmlFor="gpo-proxy-srv">{t('Proxy server (host:port):', 'Servidor proxy (host:porta):')}</label>
                    <input
                      id="gpo-proxy-srv"
                      type="text"
                      disabled={!policies.networkAndUpdates.proxyEnabled}
                      placeholder="192.168.2.1:3128"
                      value={policies.networkAndUpdates.proxyServer}
                      onChange={(e) =>
                        setPolicies((prev) =>
                          prev
                            ? {
                                ...prev,
                                networkAndUpdates: { ...prev.networkAndUpdates, proxyServer: e.target.value },
                              }
                            : prev
                        )
                      }
                      style={winInputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label htmlFor="gpo-proxy-ovr">{t('Bypass proxy for addresses (semicolon-separated):', 'Exceções de proxy (separadas por ponto e vírgula):')}</label>
                    <input
                      id="gpo-proxy-ovr"
                      type="text"
                      disabled={!policies.networkAndUpdates.proxyEnabled}
                      placeholder="*.opnserver.com.br;192.168.2.*;<local>"
                      value={policies.networkAndUpdates.proxyOverride}
                      onChange={(e) =>
                        setPolicies((prev) =>
                          prev
                            ? {
                                ...prev,
                                networkAndUpdates: { ...prev.networkAndUpdates, proxyOverride: e.target.value },
                              }
                            : prev
                        )
                      }
                      style={winInputStyle}
                    />
                  </div>
                </div>
              </>
            )}

            {section === 'password' && pwPolicy && (
              <>
                <div style={{ fontWeight: 600, fontSize: '13px' }}>
                  {t('Domain Password & Account Lockout Policy (Default Domain Policy)', 'Política de Senha e Bloqueio de Conta do Domínio')}
                </div>
                <p style={{ margin: 0, color: '#4B5563' }}>
                  {t(
                    'Applied domain-wide via samba-tool domain passwordsettings.',
                    'Aplicada a todo o domínio Active Directory via samba-tool domain passwordsettings.'
                  )}
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 14px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Password complexity:', 'Complexidade de senha:')}</label>
                    <select
                      value={pwPolicy.complexity}
                      onChange={(e) => {
                        setPwDirty(true);
                        setPwPolicy({ ...pwPolicy, complexity: e.target.value as 'on' | 'off' });
                      }}
                      style={winInputStyle}
                    >
                      <option value="on">{t('Enabled (Recommended)', 'Habilitada (Recomendado)')}</option>
                      <option value="off">{t('Disabled', 'Desabilitada')}</option>
                    </select>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Minimum password length:', 'Tamanho mínimo da senha:')}</label>
                    <input
                      type="number"
                      min={0}
                      max={128}
                      value={pwPolicy.minPwdLength}
                      onChange={(e) => {
                        setPwDirty(true);
                        setPwPolicy({ ...pwPolicy, minPwdLength: Number(e.target.value) });
                      }}
                      style={winInputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Password history (remembered):', 'Histórico de senhas (0–24):')}</label>
                    <input
                      type="number"
                      min={0}
                      max={24}
                      value={pwPolicy.historyLength}
                      onChange={(e) => {
                        setPwDirty(true);
                        setPwPolicy({ ...pwPolicy, historyLength: Number(e.target.value) });
                      }}
                      style={winInputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Maximum password age (days, 0=never):', 'Idade máxima da senha (dias, 0=nunca):')}</label>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={pwPolicy.maxPwdAge}
                      onChange={(e) => {
                        setPwDirty(true);
                        setPwPolicy({ ...pwPolicy, maxPwdAge: Number(e.target.value) });
                      }}
                      style={winInputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Minimum password age (days):', 'Idade mínima da senha (dias):')}</label>
                    <input
                      type="number"
                      min={0}
                      max={998}
                      value={pwPolicy.minPwdAge}
                      onChange={(e) => {
                        setPwDirty(true);
                        setPwPolicy({ ...pwPolicy, minPwdAge: Number(e.target.value) });
                      }}
                      style={winInputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Account lockout threshold (0=disabled):', 'Tentativas até bloqueio (0=desativado):')}</label>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={pwPolicy.accountLockoutThreshold}
                      onChange={(e) => {
                        setPwDirty(true);
                        setPwPolicy({ ...pwPolicy, accountLockoutThreshold: Number(e.target.value) });
                      }}
                      style={winInputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Lockout duration (minutes):', 'Duração do bloqueio (minutos):')}</label>
                    <input
                      type="number"
                      min={0}
                      max={99999}
                      value={pwPolicy.accountLockoutDuration}
                      onChange={(e) => {
                        setPwDirty(true);
                        setPwPolicy({ ...pwPolicy, accountLockoutDuration: Number(e.target.value) });
                      }}
                      style={winInputStyle}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <label>{t('Reset lockout counter after (minutes):', 'Zerar contador de falhas após (minutos):')}</label>
                    <input
                      type="number"
                      min={0}
                      max={99999}
                      value={pwPolicy.resetAccountLockoutAfter}
                      onChange={(e) => {
                        setPwDirty(true);
                        setPwPolicy({ ...pwPolicy, resetAccountLockoutAfter: Number(e.target.value) });
                      }}
                      style={winInputStyle}
                    />
                  </div>
                </div>
              </>
            )}
          </main>
        </div>

        {/* Rodapé */}
        <div
          style={{
            padding: '8px 14px',
            backgroundColor: '#F3F4F6',
            borderTop: '1px solid #D1D5DB',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span style={{ fontSize: '11px', color: '#4B5563' }}>
            {t(
              'Saving updates Registry.pol / Drives.xml and increments versionNumber in sam.ldb + GPT.INI.',
              'Salvar grava Registry.pol / Drives.xml e incrementa versionNumber no sam.ldb + GPT.INI.'
            )}
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              style={{ ...winBtnStyle, borderColor: '#0078D4', fontWeight: 600 }}
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? t('Saving...', 'Salvando...') : t('Save & Apply', 'Salvar e Aplicar')}
            </button>
            <button type="button" style={winBtnStyle} disabled={saving} onClick={onClose}>
              {t('Cancel', 'Cancelar')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
