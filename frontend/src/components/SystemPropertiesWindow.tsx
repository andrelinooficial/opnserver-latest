import { useEffect, useState } from 'react';
import {
  Checkbox,
  Input,
  MessageBar,
  MessageBarBody,
  Text,
  makeStyles,
} from '@fluentui/react-components';
import { Dismiss16Regular } from '@fluentui/react-icons';
import {
  updateComputerDescription,
  updateSystemIdentity,
  type SystemInfoResponse,
} from '../services/systemService';

interface SystemPropertiesWindowProps {
  open: boolean;
  info: SystemInfoResponse | null;
  username: string;
  showWatermark: boolean;
  onClose: () => void;
  onSaveWatermark: (nextValue: boolean) => Promise<void>;
  onOpenPersonalization: () => void;
  onSystemInfoChanged?: () => Promise<void> | void;
}

const useStyles = makeStyles({
  window: {
    position: 'fixed',
    width: '412px',
    maxWidth: 'calc(100vw - 24px)',
    backgroundColor: '#f0f0f0',
    border: '1px solid #adadad',
    borderRadius: '4px',
    boxShadow: '0 10px 32px rgba(0, 0, 0, 0.24)',
    zIndex: 920,
    display: 'flex',
    flexDirection: 'column',
    userSelect: 'none',
    overflow: 'hidden',
    fontFamily: "'Segoe UI', sans-serif",
  },
  titleBar: {
    height: '30px',
    backgroundColor: '#ffffff',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: '10px',
    cursor: 'grab',
    ':active': {
      cursor: 'grabbing',
    },
  },
  titleText: {
    fontSize: '12px',
    color: '#374151',
    fontWeight: 400,
  },
  closeBtn: {
    width: '38px',
    height: '30px',
    border: 'none',
    backgroundColor: 'transparent',
    color: '#374151',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#e81123',
      color: '#ffffff',
    },
  },
  body: {
    padding: '10px 10px 12px',
    display: 'flex',
    flexDirection: 'column',
  },
  tabStrip: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '1px',
    paddingLeft: '2px',
    position: 'relative',
    zIndex: 2,
  },
  tabBtn: {
    padding: '4px 7px',
    fontSize: '11.5px',
    backgroundColor: '#f0f0f0',
    border: '1px solid #d4d4d4',
    borderBottomColor: '#d4d4d4',
    color: '#1b1b1b',
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    ':hover': {
      backgroundColor: '#e5f1fb',
    },
  },
  tabBtnActive: {
    padding: '5px 8px 6px',
    backgroundColor: '#ffffff',
    borderBottomColor: '#ffffff',
    marginBottom: '-1px',
  },
  tabPanel: {
    backgroundColor: '#ffffff',
    border: '1px solid #d4d4d4',
    padding: '12px',
    height: '352px',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  fieldset: {
    border: '1px solid #dcdcdc',
    borderRadius: '2px',
    padding: '8px 10px 10px',
    margin: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  legend: {
    fontSize: '12px',
    color: '#1b1b1b',
    padding: '0 4px',
  },
  fieldsetDesc: {
    fontSize: '12px',
    color: '#1b1b1b',
    lineHeight: '1.35',
  },
  winBtnRow: {
    display: 'flex',
    justifyContent: 'flex-end',
  },
  winBtn: {
    minWidth: '96px',
    height: '24px',
    padding: '0 10px',
    fontSize: '12px',
    backgroundColor: '#fdfdfd',
    border: '1px solid #adadad',
    borderRadius: '2px',
    color: '#1b1b1b',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#e5f1fb',
      borderTopColor: '#0078d7',
      borderRightColor: '#0078d7',
      borderBottomColor: '#0078d7',
      borderLeftColor: '#0078d7',
    },
    ':disabled': {
      opacity: 0.55,
      cursor: 'default',
    },
  },
  footer: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
    marginTop: '10px',
  },
  footerBtn: {
    width: '76px',
    height: '24px',
    fontSize: '12px',
    backgroundColor: '#fdfdfd',
    border: '1px solid #adadad',
    borderRadius: '2px',
    color: '#1b1b1b',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#e5f1fb',
      borderTopColor: '#0078d7',
      borderRightColor: '#0078d7',
      borderBottomColor: '#0078d7',
      borderLeftColor: '#0078d7',
    },
    ':disabled': {
      backgroundColor: '#e6e6e6',
      color: '#888888',
      borderTopColor: '#cccccc',
      borderRightColor: '#cccccc',
      borderBottomColor: '#cccccc',
      borderLeftColor: '#cccccc',
      cursor: 'default',
    },
  },
  footerBtnPrimary: {
    border: '1px solid #0078d7',
  },
});

export function SystemPropertiesWindow({
  open,
  info,
  username,
  showWatermark,
  onClose,
  onSaveWatermark,
  onOpenPersonalization,
  onSystemInfoChanged,
}: SystemPropertiesWindowProps) {
  const styles = useStyles();
  const [tab, setTab] = useState<
    'computer' | 'hardware' | 'advanced' | 'protection' | 'remote'
  >('computer');
  const [descriptionInput, setDescriptionInput] = useState(
    info?.computerDescription ?? ''
  );
  const [computerFeedback, setComputerFeedback] = useState<string | null>(null);
  const [newHostname, setNewHostname] = useState(info?.hostname ?? '');
  const [membershipType, setMembershipType] = useState<'domain' | 'workgroup'>(
    'workgroup'
  );
  const [domainNameInput, setDomainNameInput] = useState('');
  const [workgroupInput, setWorkgroupInput] = useState('WORKGROUP');
  const [changeIdentityOpen, setChangeIdentityOpen] = useState(false);
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityFeedback, setIdentityFeedback] = useState<string | null>(null);
  const [draftWatermark, setDraftWatermark] = useState(showWatermark);
  const [saving, setSaving] = useState(false);

  const [pos, setPos] = useState({ x: 180, y: 70 });
  const [drag, setDrag] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [identityPos, setIdentityPos] = useState({ x: 216, y: 100 });
  const [identityDrag, setIdentityDrag] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setDraftWatermark(showWatermark);
      setDescriptionInput(info?.computerDescription ?? '');
      setComputerFeedback(null);
      setNewHostname(info?.hostname ?? '');
      const currentDomain = info?.domainName ?? 'WORKGROUP';
      if (currentDomain.toUpperCase() === 'WORKGROUP') {
        setMembershipType('workgroup');
        setWorkgroupInput(currentDomain);
        setDomainNameInput('');
      } else {
        setMembershipType('domain');
        setDomainNameInput(currentDomain);
        setWorkgroupInput('');
      }
      setChangeIdentityOpen(false);
      setIdentityFeedback(null);
      setIdentityBusy(false);
      const baseX = Math.max(16, Math.round((window.innerWidth - 412) / 2));
      const baseY = Math.max(16, Math.round((window.innerHeight - 460) / 2));
      setPos({ x: baseX, y: baseY });
      setIdentityPos({ x: baseX + 36, y: baseY + 30 });
    }
  }, [
    open,
    showWatermark,
    info?.hostname,
    info?.domainName,
    info?.computerDescription,
  ]);

  useEffect(() => {
    if (!identityDrag) {
      return;
    }
    function onMove(e: PointerEvent) {
      if (!identityDrag) return;
      const nextX = Math.min(
        Math.max(0, identityDrag.origX + (e.clientX - identityDrag.startX)),
        Math.max(0, window.innerWidth - 340)
      );
      const nextY = Math.min(
        Math.max(0, identityDrag.origY + (e.clientY - identityDrag.startY)),
        Math.max(0, window.innerHeight - 80)
      );
      setIdentityPos({ x: nextX, y: nextY });
    }
    function onUp() {
      setIdentityDrag(null);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [identityDrag]);

  useEffect(() => {
    if (!drag) {
      return;
    }
    function onMove(e: PointerEvent) {
      if (!drag) return;
      const nextX = Math.min(
        Math.max(0, drag.origX + (e.clientX - drag.startX)),
        Math.max(0, window.innerWidth - 412)
      );
      const nextY = Math.min(
        Math.max(0, drag.origY + (e.clientY - drag.startY)),
        Math.max(0, window.innerHeight - 80)
      );
      setPos({ x: nextX, y: nextY });
    }
    function onUp() {
      setDrag(null);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [drag]);

  if (!open) {
    return null;
  }

  async function handleApplyIdentity() {
    setIdentityBusy(true);
    setIdentityFeedback(null);
    try {
      const res = await updateSystemIdentity({
        hostname: newHostname.trim(),
        membershipType,
        domainName:
          membershipType === 'domain' ? domainNameInput.trim() : undefined,
        workgroupName:
          membershipType === 'workgroup'
            ? workgroupInput.trim() || 'WORKGROUP'
            : undefined,
      });
      await onSystemInfoChanged?.();
      setComputerFeedback(
        res.message ??
          `Nome do computador alterado para "${res.hostname}" no Ubuntu.`
      );
      setChangeIdentityOpen(false);
    } catch (err) {
      setIdentityFeedback(
        err instanceof Error
          ? err.message
          : 'Não foi possível aplicar a alteração de identidade.'
      );
    } finally {
      setIdentityBusy(false);
    }
  }

  const hasDescriptionChanged =
    descriptionInput.trim() !== (info?.computerDescription ?? '').trim();

  async function handleApply() {
    setSaving(true);
    setComputerFeedback(null);
    try {
      if (draftWatermark !== showWatermark) {
        await onSaveWatermark(draftWatermark);
      }
      if (hasDescriptionChanged) {
        await updateComputerDescription(descriptionInput.trim());
        await onSystemInfoChanged?.();
        setComputerFeedback('Descrição do computador atualizada.');
      }
    } catch (err) {
      setComputerFeedback(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a descrição do computador.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Propriedades do Sistema"
      className={styles.window}
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className={styles.titleBar}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          setDrag({
            startX: e.clientX,
            startY: e.clientY,
            origX: pos.x,
            origY: pos.y,
          });
        }}
      >
        <span className={styles.titleText}>Propriedades do Sistema</span>
        <button
          type="button"
          className={styles.closeBtn}
          aria-label="Fechar"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
        >
          <Dismiss16Regular />
        </button>
      </div>

      <div className={styles.body}>
        <div className={styles.tabStrip}>
          {(
            [
              ['computer', 'Nome do Computador'],
              ['hardware', 'Hardware'],
              ['advanced', 'Avançado'],
              ['protection', 'Proteção do Sistema'],
              ['remote', 'Remoto'],
            ] as const
          ).map(([key, label]) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                className={`${styles.tabBtn} ${active ? styles.tabBtnActive : ''}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className={styles.tabPanel}>
          {tab === 'computer' && (
            <>
              <span className={styles.fieldsetDesc}>
                O OPNServer usa as informações a seguir para identificar este
                computador na rede.
              </span>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '155px 1fr',
                  alignItems: 'center',
                  rowGap: '8px',
                  columnGap: '10px',
                  padding: '6px 0',
                }}
              >
                <span className={styles.fieldsetDesc}>
                  Descrição do computador:
                </span>
                <Input
                  size="small"
                  value={descriptionInput}
                  maxLength={255}
                  placeholder="Ex.: Servidor principal OPNServer"
                  onChange={(_, data) => setDescriptionInput(data.value)}
                />

                <span className={styles.fieldsetDesc}>
                  Nome completo do computador:
                </span>
                <Text size={200} weight="semibold">
                  {info?.fqdn ?? '—'}
                </Text>

                <span className={styles.fieldsetDesc}>
                  {(info?.domainName ?? 'WORKGROUP').toUpperCase() === 'WORKGROUP'
                    ? 'Grupo de trabalho:'
                    : 'Domínio:'}
                </span>
                <Text size={200}>{info?.domainName ?? 'WORKGROUP'}</Text>
              </div>

              {computerFeedback && (
                <MessageBar intent="success" style={{ marginTop: '6px' }}>
                  <MessageBarBody>{computerFeedback}</MessageBarBody>
                </MessageBar>
              )}

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  marginTop: '12px',
                  paddingTop: '12px',
                  borderTop: '1px solid #e5e7eb',
                }}
              >
                <span className={styles.fieldsetDesc} style={{ flex: 1 }}>
                  Para renomear este computador ou alterar seu domínio ou grupo,
                  clique em Alterar.
                </span>
                <button
                  type="button"
                  className={styles.winBtn}
                  style={{ minWidth: '82px' }}
                  onClick={() => setChangeIdentityOpen(true)}
                >
                  Alterar...
                </button>
              </div>
            </>
          )}

          {tab === 'hardware' && (
            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>Recursos do Servidor</legend>
              <Text size={200}>
                <strong>Processador:</strong> {info?.processor ?? '—'}
              </Text>
              <Text size={200}>
                <strong>Memória RAM:</strong>{' '}
                {info ? `${info.memoryTotalGb.toFixed(2)} GB` : '—'}
              </Text>
              <Text size={200}>
                <strong>Armazenamento:</strong> {info?.storageSummary ?? '—'}
              </Text>
              <Text size={200}>
                <strong>Arquitetura:</strong> {info?.architecture ?? '—'}
              </Text>
            </fieldset>
          )}

          {tab === 'advanced' && (
            <>
              <span className={styles.fieldsetDesc}>
                Para tirar o máximo proveito destas alterações, é preciso ter
                feito logon como administrador.
              </span>

              <fieldset className={styles.fieldset}>
                <legend className={styles.legend}>Desempenho</legend>
                <span className={styles.fieldsetDesc}>
                  Efeitos visuais, marca d&apos;água da área de trabalho e uso de
                  memória
                </span>
                <Checkbox
                  label="Exibir marca d'água na área de trabalho"
                  checked={draftWatermark}
                  onChange={(_e, data) =>
                    setDraftWatermark(Boolean(data.checked))
                  }
                />
                <div className={styles.winBtnRow}>
                  <button
                    type="button"
                    className={styles.winBtn}
                    onClick={onOpenPersonalization}
                  >
                    Configurações...
                  </button>
                </div>
              </fieldset>

              <fieldset className={styles.fieldset}>
                <legend className={styles.legend}>Perfis de Usuário</legend>
                <span className={styles.fieldsetDesc}>
                  Configurações da área de trabalho relativas à entrada ({username})
                </span>
                <div className={styles.winBtnRow}>
                  <button
                    type="button"
                    className={styles.winBtn}
                    onClick={onOpenPersonalization}
                  >
                    Configurações...
                  </button>
                </div>
              </fieldset>

              <fieldset className={styles.fieldset}>
                <legend className={styles.legend}>
                  Inicialização e Recuperação
                </legend>
                <span className={styles.fieldsetDesc}>
                  Fuso: {info?.timezone ?? 'America/Sao_Paulo'} | NTP:{' '}
                  {info?.ntpEnabled ? 'Ativo' : 'Inativo'}
                </span>
              </fieldset>
            </>
          )}

          {tab === 'protection' && (
            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>Backups e Rollback</legend>
              <span className={styles.fieldsetDesc}>
                Backups automáticos salvos em <code>/var/www/backups/</code> pelo{' '}
                <code>update.sh</code> e restauráveis via <code>rollback.sh</code>.
              </span>
            </fieldset>
          )}

          {tab === 'remote' && (
            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>Acesso Remoto Web</legend>
              <span className={styles.fieldsetDesc}>
                Painel HTTPS via Nginx na porta <strong>8001</strong> com API
                FastAPI isolada em loopback (<code>127.0.0.1:8000</code>).
              </span>
            </fieldset>
          )}
        </div>

        <div className={styles.footer}>
          <button
            type="button"
            className={`${styles.footerBtn} ${styles.footerBtnPrimary}`}
            disabled={saving}
            onClick={async () => {
              await handleApply();
              onClose();
            }}
          >
            OK
          </button>
          <button
            type="button"
            className={styles.footerBtn}
            disabled={saving}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            type="button"
            className={styles.footerBtn}
            disabled={saving || (draftWatermark === showWatermark && !hasDescriptionChanged)}
            onClick={() => void handleApply()}
          >
            Aplicar
          </button>
        </div>
      </div>

      {changeIdentityOpen && (
        <div
          role="dialog"
          aria-label="Alterações de Nome/Domínio do Computador"
          className={styles.window}
          style={{
            width: '340px',
            left: `${identityPos.x}px`,
            top: `${identityPos.y}px`,
            zIndex: 930,
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className={styles.titleBar}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              setIdentityDrag({
                startX: e.clientX,
                startY: e.clientY,
                origX: identityPos.x,
                origY: identityPos.y,
              });
            }}
          >
            <span className={styles.titleText}>
              Alterações de Nome/Domínio do Computador
            </span>
            <button
              type="button"
              className={styles.closeBtn}
              aria-label="Fechar"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setChangeIdentityOpen(false)}
            >
              <Dismiss16Regular />
            </button>
          </div>

          <div
            style={{
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              backgroundColor: '#f0f0f0',
            }}
          >
            <span className={styles.fieldsetDesc}>
              Você pode alterar o nome e a associação deste computador. As
              alterações podem afetar o acesso a recursos de rede.
            </span>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label
                htmlFor="opn-computer-name"
                className={styles.fieldsetDesc}
              >
                Nome do computador:
              </label>
              <Input
                id="opn-computer-name"
                size="small"
                value={newHostname}
                onChange={(_, data) => setNewHostname(data.value)}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <span className={styles.fieldsetDesc}>
                Nome completo do computador:
              </span>
              <span className={styles.fieldsetDesc} style={{ fontWeight: 600 }}>
                {newHostname.trim() || info?.hostname || 'opnserver'}
                {membershipType === 'domain' && domainNameInput.trim()
                  ? `.${domainNameInput.trim()}`
                  : ''}
              </span>
            </div>

            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>Membro de</legend>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="radio"
                  name="opn-membership"
                  checked={membershipType === 'domain'}
                  onChange={() => setMembershipType('domain')}
                />
                <span>Domínio:</span>
              </label>
              <div style={{ paddingLeft: '20px' }}>
                <Input
                  size="small"
                  style={{ width: '100%' }}
                  disabled={membershipType !== 'domain'}
                  value={domainNameInput}
                  onChange={(_, data) => setDomainNameInput(data.value)}
                  placeholder="Ex.: empresa.local"
                />
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  cursor: 'pointer',
                  marginTop: '4px',
                }}
              >
                <input
                  type="radio"
                  name="opn-membership"
                  checked={membershipType === 'workgroup'}
                  onChange={() => setMembershipType('workgroup')}
                />
                <span>Grupo de trabalho:</span>
              </label>
              <div style={{ paddingLeft: '20px' }}>
                <Input
                  size="small"
                  style={{ width: '100%' }}
                  disabled={membershipType !== 'workgroup'}
                  value={workgroupInput}
                  onChange={(_, data) => setWorkgroupInput(data.value)}
                  placeholder="WORKGROUP"
                />
              </div>
            </fieldset>

            {identityFeedback && (
              <MessageBar intent="warning">
                <MessageBarBody>{identityFeedback}</MessageBarBody>
              </MessageBar>
            )}

            <div className={styles.footer} style={{ marginTop: '4px' }}>
              <button
                type="button"
                className={`${styles.footerBtn} ${styles.footerBtnPrimary}`}
                disabled={identityBusy || !newHostname.trim()}
                onClick={() => void handleApplyIdentity()}
              >
                OK
              </button>
              <button
                type="button"
                className={styles.footerBtn}
                disabled={identityBusy}
                onClick={() => {
                  setIdentityFeedback(null);
                  setChangeIdentityOpen(false);
                }}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
