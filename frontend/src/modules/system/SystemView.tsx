import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Input,
  Link,
  MessageBar,
  MessageBarBody,
  Spinner,
  Switch,
  Text,
  Title3,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  Clock20Regular,
  Image20Regular,
  Shield20Filled,
} from '@fluentui/react-icons';
import {
  fetchSystemInfo,
  type SystemInfoResponse,
} from '../../services/systemService';
import { PersonalizationDialog } from '../../components/PersonalizationDialog';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    padding: '20px 28px',
    gap: '18px',
    backgroundColor: '#ffffff',
    overflowY: 'auto',
  },
  headerRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pageTitle: {
    color: '#005a9e',
    fontWeight: 400,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  sectionDividerRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  sectionTitle: {
    color: '#005a9e',
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  dividerLine: {
    flex: 1,
    height: '1px',
    backgroundColor: '#d9d9d9',
  },
  editionGrid: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '24px',
    paddingLeft: '20px',
    flexWrap: 'wrap',
  },
  editionText: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  logoImg: {
    maxHeight: '86px',
    width: 'auto',
    objectFit: 'contain',
  },
  detailsLayout: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: '24px',
    paddingLeft: '20px',
    flexWrap: 'wrap',
  },
  kvTable: {
    display: 'grid',
    gridTemplateColumns: '210px 1fr',
    rowGap: '8px',
    columnGap: '16px',
    flex: 1,
    minWidth: '300px',
  },
  kvLabel: {
    color: tokens.colorNeutralForeground2,
  },
  changeAction: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    paddingTop: '2px',
  },
  controlsRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
    paddingLeft: '20px',
    flexWrap: 'wrap',
  },
});

export function SystemView() {
  const styles = useStyles();
  const [info, setInfo] = useState<SystemInfoResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hostnameDialogOpen, setHostnameDialogOpen] = useState(false);
  const [personalizationOpen, setPersonalizationOpen] = useState(false);
  const [newHostname, setNewHostname] = useState('');

  const loadSystemInfo = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchSystemInfo();
      setInfo(res);
      setNewHostname(res.hostname);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Aguardando dados reais do servidor via FastAPI (/api/system/info).'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSystemInfo();
  }, [loadSystemInfo]);

  return (
    <div className={styles.root}>
      <div className={styles.headerRow}>
        <Title3 className={styles.pageTitle}>
          Exibir informações básicas sobre o servidor
        </Title3>
        <Button
          size="small"
          appearance="subtle"
          icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
          onClick={() => void loadSystemInfo()}
        >
          Atualizar
        </Button>
      </div>

      {error && (
        <MessageBar intent="warning">
          <MessageBarBody>{error}</MessageBarBody>
        </MessageBar>
      )}

      {/* Edição do OPNServer + Logo V1 */}
      <section className={styles.section}>
        <div className={styles.sectionDividerRow}>
          <Text size={200} className={styles.sectionTitle}>
            Edição do OPNServer
          </Text>
          <div className={styles.dividerLine} />
        </div>

        <div className={styles.editionGrid}>
          <div className={styles.editionText}>
            <Text weight="semibold" size={300}>
              {info?.opnserverVersion ?? 'OPNServer V1'}
            </Text>
            <Text size={200}>
              {info?.osVersion ?? 'Ubuntu Server 26.04'}
            </Text>
            <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
              Plataforma open-source para administração de servidores de infraestrutura Linux.
            </Text>
          </div>

          <img
            src="/images/logo-v1.png"
            alt="OPNServer V1"
            className={styles.logoImg}
            draggable={false}
          />
        </div>
      </section>

      {/* Sistema / Hardware */}
      <section className={styles.section}>
        <div className={styles.sectionDividerRow}>
          <Text size={200} className={styles.sectionTitle}>
            Sistema
          </Text>
          <div className={styles.dividerLine} />
        </div>

        <div className={styles.detailsLayout}>
          <div className={styles.kvTable}>
            <Text size={200} className={styles.kvLabel}>
              Processador:
            </Text>
            <Text size={200}>{info?.processor ?? '—'}</Text>

            <Text size={200} className={styles.kvLabel}>
              Memória instalada (RAM):
            </Text>
            <Text size={200}>
              {info ? `${info.memoryTotalGb.toFixed(2)} GB` : '—'}
            </Text>

            <Text size={200} className={styles.kvLabel}>
              Armazenamento:
            </Text>
            <Text size={200}>{info?.storageSummary ?? '—'}</Text>

            <Text size={200} className={styles.kvLabel}>
              Tipo de sistema:
            </Text>
            <Text size={200}>
              {info?.architecture ?? 'Ubuntu Server 26.04 (64 bits)'}
            </Text>
          </div>
        </div>
      </section>

      {/* Nome do servidor, domínio e configurações */}
      <section className={styles.section}>
        <div className={styles.sectionDividerRow}>
          <Text size={200} className={styles.sectionTitle}>
            Nome do servidor, domínio e configurações
          </Text>
          <div className={styles.dividerLine} />
        </div>

        <div className={styles.detailsLayout}>
          <div className={styles.kvTable}>
            <Text size={200} className={styles.kvLabel}>
              Nome do servidor:
            </Text>
            <Text size={200}>{info?.hostname ?? '—'}</Text>

            <Text size={200} className={styles.kvLabel}>
              Nome completo do servidor:
            </Text>
            <Text size={200}>{info?.fqdn ?? '—'}</Text>

            <Text size={200} className={styles.kvLabel}>
              Domínio Active Directory:
            </Text>
            <Text size={200}>{info?.domainName ?? '—'}</Text>
          </div>

          <Link
            className={styles.changeAction}
            onClick={() => setHostnameDialogOpen(true)}
          >
            <Shield20Filled style={{ color: '#0078d4' }} />
            <span>Alterar configurações</span>
          </Link>
        </div>
      </section>

      {/* Data, hora, NTP e Wallpaper */}
      <section className={styles.section}>
        <div className={styles.sectionDividerRow}>
          <Text size={200} className={styles.sectionTitle}>
            Data, hora, NTP e personalização do painel
          </Text>
          <div className={styles.dividerLine} />
        </div>

        <div className={styles.controlsRow}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Clock20Regular />
            <Text size={200}>
              Fuso horário: <strong>{info?.timezone ?? 'America/Sao_Paulo'}</strong>
            </Text>
          </span>

          <Switch
            label="Sincronização NTP"
            checked={info?.ntpEnabled ?? true}
            disabled={!info}
          />

          <Button
            size="small"
            appearance="outline"
            icon={<Image20Regular />}
            onClick={() => setPersonalizationOpen(true)}
          >
            Personalização (Papel de Parede)
          </Button>
        </div>
      </section>

      <Dialog
        open={hostnameDialogOpen}
        onOpenChange={(_, data) => {
          if (!data.open) {
            setHostnameDialogOpen(false);
          }
        }}
      >
        <DialogSurface onClick={(event) => event.stopPropagation()}>
          <DialogBody>
            <DialogTitle>Alterar configurações do servidor</DialogTitle>
            <DialogContent>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <Text size={200}>Nome do servidor (hostname):</Text>
                <Input
                  value={newHostname}
                  onChange={(_, data) => setNewHostname(data.value)}
                  placeholder="Ex.: opnserver01"
                />
                <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
                  A alteração será validada e aplicada pelo backend FastAPI quando permitido.
                </Text>
              </div>
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setHostnameDialogOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                appearance="primary"
                disabled={!info}
                onClick={() => setHostnameDialogOpen(false)}
              >
                Aplicar
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
      <PersonalizationDialog
        open={personalizationOpen}
        mode="both"
        onClose={() => setPersonalizationOpen(false)}
      />
    </div>
  );
}
