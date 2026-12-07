import { useEffect, useRef, useState } from 'react';
import {
  Dismiss20Regular,
  Square20Regular,
  Subtract20Regular,
} from '@fluentui/react-icons';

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
  onClose: () => void;
}

const WIZARD_STEPS: Array<{ id: WizardStepId; label: string; heading: string }> = [
  { id: 'before', label: 'Antes de Começar', heading: 'Antes de começar' },
  { id: 'type', label: 'Tipo de Instalação', heading: 'Selecionar tipo de instalação' },
  { id: 'server', label: 'Seleção de Servidor', heading: 'Selecionar servidor de destino' },
  { id: 'roles', label: 'Funções do Servidor', heading: 'Selecionar funções do servidor' },
  { id: 'features', label: 'Recursos', heading: 'Selecionar recursos' },
  { id: 'confirm', label: 'Confirmação', heading: 'Confirmar seleções de instalação' },
  { id: 'results', label: 'Resultados', heading: 'Resultados da instalação' },
];

const SERVER_ROLES = [
  {
    id: 'ad-ds',
    label: 'Serviços de Domínio Active Directory (Samba 4 AD DC)',
    description:
      'Provisiona e gerencia o Controlador de Domínio Samba 4 AD DC, permitindo autenticação centralizada, usuários, grupos, computadores e Políticas de Grupo (GPOs).',
  },
  {
    id: 'dns',
    label: 'Servidor DNS (Samba Internal DNS)',
    description:
      'Fornece resolução de nomes interna integrada ao domínio Active Directory para estações Windows e Linux na rede.',
  },
  {
    id: 'dhcp',
    label: 'Servidor DHCP (Kea DHCP)',
    description:
      'Atribui automaticamente endereços IPv4, máscara de sub-rede, gateway e servidores DNS aos dispositivos da rede local.',
  },
  {
    id: 'fileserver',
    label: 'Serviços de Arquivo e Armazenamento (SMB/CIFS)',
    description:
      'Gerencia pastas compartilhadas em rede com permissões integradas ao domínio e controle de acesso.',
  },
];

export function AddRolesWizardWindow({
  open,
  hostname = 'SRV-OPNSERVER',
  ipAddress = 'Local',
  onClose,
}: AddRolesWizardWindowProps) {
  const [step, setStep] = useState<WizardStepId>('before');
  const [installType, setInstallType] = useState<'role-based' | 'remote'>('role-based');
  const [selectedRoles, setSelectedRoles] = useState<string[]>([
    'ad-ds',
    'dns',
    'fileserver',
  ]);
  const [focusedRoleId, setFocusedRoleId] = useState<string>('ad-ds');
  const [skipDefault, setSkipDefault] = useState(false);
  const [autoRestart, setAutoRestart] = useState(false);
  const [position, setPosition] = useState({ x: 110, y: 42 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setStep('before');
      setPosition({
        x: Math.max(24, Math.round((window.innerWidth - 780) / 2)),
        y: Math.max(24, Math.round((window.innerHeight - 540) / 2)),
      });
    }
  }, [open]);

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
            src="/images/icons/icon-gerenciamento-opnserver.svg"
            alt=""
            style={{ width: '16px', height: '16px' }}
            draggable={false}
          />
          <span style={{ fontSize: '12px', color: '#111827' }}>
            Assistente de Adição de Funções e Recursos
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
          {currentStepMeta.heading}
        </span>
        <div style={{ textAlign: 'right', lineHeight: '14px' }}>
          <div style={{ fontSize: '10px', color: '#6B7280', letterSpacing: '0.3px' }}>
            SERVIDOR DE DESTINO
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
                {item.label}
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
                Este assistente ajuda a instalar funções, serviços de função ou recursos no
                servidor OPNServer. Você determina quais serviços serão habilitados com base nas
                necessidades da sua organização, como Controlador de Domínio (Samba 4 AD DC), DNS,
                DHCP ou compartilhamento de arquivos em rede.
              </p>

              <div>
                <div style={{ marginBottom: '4px' }}>
                  Antes de continuar, verifique se estas tarefas foram concluídas:
                </div>
                <ul style={{ margin: 0, paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <li>A conta administrator possui uma senha forte configurada</li>
                  <li>Configurações de rede, como endereço IPv4 estático e DNS, estão definidas</li>
                  <li>As atualizações de segurança do Ubuntu Server 26.04 estão instaladas</li>
                </ul>
              </div>

              <p style={{ margin: 0 }}>
                Se for necessário confirmar que qualquer um dos pré-requisitos anteriores foi
                concluído, feche o assistente, conclua as etapas e depois execute o assistente de
                novo.
              </p>

              <p style={{ margin: 0 }}>Para continuar, clique em Próximo.</p>
            </>
          )}

          {step === 'type' && (
            <>
              <p style={{ margin: 0 }}>Selecione o tipo de instalação:</p>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="installType"
                  checked={installType === 'role-based'}
                  onChange={() => setInstallType('role-based')}
                />
                <div>
                  <div style={{ fontWeight: 600 }}>
                    Instalação baseada em função ou recurso
                  </div>
                  <div style={{ color: '#4B5563', fontSize: '12px' }}>
                    Configure funções, serviços de função ou recursos neste servidor Ubuntu do
                    OPNServer (como Samba 4 AD DC, DNS, Kea DHCP e File Server).
                  </div>
                </div>
              </label>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', opacity: 0.55 }}>
                <input type="radio" name="installType" disabled />
                <div>
                  <div style={{ fontWeight: 600 }}>
                    Instalação de serviços em lote remoto (indisponível)
                  </div>
                  <div style={{ color: '#4B5563', fontSize: '12px' }}>
                    Reservado para provisionamento distribuído em múltiplos servidores.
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
                  {SERVER_ROLES.map((role) => (
                    <label
                      key={role.id}
                      onMouseEnter={() => setFocusedRoleId(role.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '4px 6px',
                        cursor: 'pointer',
                        backgroundColor:
                          focusedRoleId === role.id ? '#E5F3FF' : 'transparent',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selectedRoles.includes(role.id)}
                        onChange={(e) => {
                          setFocusedRoleId(role.id);
                          setSelectedRoles((prev) =>
                            e.target.checked
                              ? [...prev, role.id]
                              : prev.filter((id) => id !== role.id)
                          );
                        }}
                      />
                      <span>{role.label}</span>
                    </label>
                  ))}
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
                  <div style={{ fontWeight: 600, marginBottom: '4px' }}>Descrição</div>
                  <div>{focusedRole.description}</div>
                </div>
              </div>
            </>
          )}

          {step === 'features' && (
            <>
              <p style={{ margin: 0 }}>
                Recursos administrativos habilitados automaticamente para gerenciar as funções
                escolhidas:
              </p>
              <div style={{ border: '1px solid #D1D5DB', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input type="checkbox" checked disabled />
                  <span>Gerenciamento de Política de Grupo (GPMC)</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input type="checkbox" checked disabled />
                  <span>Ferramentas Administrativas do Samba AD (samba-tool / ldb)</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <input type="checkbox" checked disabled />
                  <span>Gerenciamento de Rede Persistente (Netplan)</span>
                </label>
              </div>
            </>
          )}

          {step === 'confirm' && (
            <>
              <p style={{ margin: 0 }}>
                Para instalar as funções, serviços de função ou recursos a seguir, clique em{' '}
                <strong>Instalar</strong>.
              </p>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={autoRestart}
                  onChange={(e) => setAutoRestart(e.target.checked)}
                />
                <span>Reiniciar o servidor de destino automaticamente, se necessário</span>
              </label>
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
                <strong>Resumo das funções selecionadas ({selectedRoles.length}):</strong>
                {SERVER_ROLES.filter((r) => selectedRoles.includes(r.id)).map((r) => (
                  <span key={r.id}>• {r.label}</span>
                ))}
                {selectedRoles.length === 0 && (
                  <span style={{ color: '#6B7280' }}>Nenhuma função selecionada.</span>
                )}
              </div>
            </>
          )}

          {step === 'results' && (
            <>
              <p style={{ margin: 0 }}>
                <strong>Seleção registrada para {hostname}.</strong>
              </p>
              <div
                style={{
                  border: '1px solid #93C5FD',
                  backgroundColor: '#EFF6FF',
                  padding: '10px 12px',
                  color: '#1E3A8A',
                }}
              >
                O assistente visual de Adição de Funções e Recursos está pronto. O provisionamento
                automatizado do Samba 4 AD DC (`samba-tool domain provision`) será conectado nesta
                etapa na sequência do desenvolvimento.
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
              <span>Ignorar esta página, por padrão</span>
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
            &lt; Anterior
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
            Próximo &gt;
          </button>
          <button
            type="button"
            disabled={step !== 'confirm'}
            onClick={() => setStep('results')}
            style={{
              ...winBtnBase,
              borderColor: step === 'confirm' ? '#0078D7' : '#ADADAD',
              opacity: step !== 'confirm' ? 0.55 : 1,
              cursor: step !== 'confirm' ? 'default' : 'pointer',
            }}
          >
            Instalar
          </button>
          <button type="button" onClick={onClose} style={winBtnBase}>
            {step === 'results' ? 'Fechar' : 'Cancelar'}
          </button>
        </div>
      </div>
    </div>
  );
}
