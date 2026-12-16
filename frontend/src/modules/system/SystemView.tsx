import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Link,
  MessageBar,
  MessageBarBody,
  Spinner,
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
import { useAuth } from '../../hooks/useAuth';
import {
  fetchAppearanceSettings,
  fetchSystemInfo,
  updateWatermarkSetting,
  type SystemInfoResponse,
} from '../../services/systemService';
import { PersonalizationDialog } from '../../components/PersonalizationDialog';
import { SystemPropertiesWindow } from '../../components/SystemPropertiesWindow';
import { useI18n } from '../../i18n/I18nContext';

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
  brandLockup: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '2px',
    userSelect: 'none',
    paddingRight: '8px',
    paddingTop: '10px',
  },
  brandWordmark: {
    fontFamily: "'Segoe UI', system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
    fontSize: '36px',
    lineHeight: '1',
    letterSpacing: '-0.6px',
    color: '#0078D4',
    WebkitFontSmoothing: 'antialiased',
  },
  brandOpn: {
    fontWeight: 700,
  },
  brandServer: {
    fontWeight: 400,
  },
  brandSymbol: {
    width: '34px',
    height: '34px',
    objectFit: 'contain',
    marginTop: '-26px',
    marginLeft: '4px',
    flexShrink: 0,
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
  const { t } = useI18n();
  const { session } = useAuth();
  const username = session?.username ?? 'opnserver';
  const [info, setInfo] = useState<SystemInfoResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [personalizationOpen, setPersonalizationOpen] = useState(false);
  const [showWatermark, setShowWatermark] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem('opnserver.desktop.watermark.v1');
      return stored === null ? true : stored !== '0';
    } catch {
      return true;
    }
  });

  const loadSystemInfo = useCallback(async () => {
    setLoading(true);
    try {
      const [res, appearance] = await Promise.all([
        fetchSystemInfo(),
        fetchAppearanceSettings().catch(() => null),
      ]);
      setInfo(res);
      if (appearance && typeof appearance.showWatermark === 'boolean') {
        setShowWatermark(appearance.showWatermark);
      }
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

  async function handleSaveWatermark(nextValue: boolean) {
    await updateWatermarkSetting(username, nextValue).catch(() => null);
    setShowWatermark(nextValue);
    try {
      window.localStorage.setItem(
        'opnserver.desktop.watermark.v1',
        nextValue ? '1' : '0'
      );
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(
      new CustomEvent('opnserver:watermark-updated', { detail: nextValue })
    );
  }

  useEffect(() => {
    void loadSystemInfo();
  }, [loadSystemInfo]);

  return (
    <div className={styles.root}>
      <div className={styles.headerRow}>
        <Title3 className={styles.pageTitle}>
          {t(
            'View basic information about your server',
            'Exibir informações básicas sobre o servidor'
          )}
        </Title3>
        <Button
          size="small"
          appearance="subtle"
          icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
          onClick={() => void loadSystemInfo()}
        >
          {t('Refresh', 'Atualizar')}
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
            {t('OPNServer edition', 'Edição do OPNServer')}
          </Text>
          <div className={styles.dividerLine} />
        </div>

        <div className={styles.editionGrid}>
          <div className={styles.editionText}>
            <Text weight="semibold" size={300}>
              {info?.opnserverVersion ?? 'OPNServer Ver. 1.0.0'}
            </Text>
            <Text size={200}>
              {info?.osVersion ?? 'Ubuntu Server 26.04'}
            </Text>
            <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
              {t(
                'Open-source Linux infrastructure server administration platform.',
                'Plataforma open-source para administração de servidores de infraestrutura Linux.'
              )}
            </Text>
          </div>

          <div className={styles.brandLockup} aria-label="OPNServer V1">
            <span className={styles.brandWordmark}>
              <strong className={styles.brandOpn}>OPN</strong>
              <span className={styles.brandServer}>Server</span>
            </span>
            <img
              src="/icons/icon-logo/icon-flow-square.svg"
              alt="OPNServer V1"
              className={styles.brandSymbol}
              draggable={false}
            />
          </div>
        </div>
      </section>

      {/* Sistema / Hardware */}
      <section className={styles.section}>
        <div className={styles.sectionDividerRow}>
          <Text size={200} className={styles.sectionTitle}>
            {t('System', 'Sistema')}
          </Text>
          <div className={styles.dividerLine} />
        </div>

        <div className={styles.detailsLayout}>
          <div className={styles.kvTable}>
            <Text size={200} className={styles.kvLabel}>
              {t('Processor:', 'Processador:')}
            </Text>
            <Text size={200}>{info?.processor ?? '—'}</Text>

            <Text size={200} className={styles.kvLabel}>
              {t('Installed memory (RAM):', 'Memória instalada (RAM):')}
            </Text>
            <Text size={200}>
              {info ? `${info.memoryTotalGb.toFixed(2)} GB` : '—'}
            </Text>

            <Text size={200} className={styles.kvLabel}>
              {t('Storage:', 'Armazenamento:')}
            </Text>
            <Text size={200}>{info?.storageSummary ?? '—'}</Text>

            <Text size={200} className={styles.kvLabel}>
              {t('System type:', 'Tipo de sistema:')}
            </Text>
            <Text size={200}>
              {info?.architecture ?? 'Ubuntu Server 26.04 (64-bit)'}
            </Text>
          </div>
        </div>
      </section>

      {/* Nome do servidor, domínio e configurações */}
      <section className={styles.section}>
        <div className={styles.sectionDividerRow}>
          <Text size={200} className={styles.sectionTitle}>
            {t(
              'Computer name, domain, and workgroup settings',
              'Nome do servidor, domínio e configurações'
            )}
          </Text>
          <div className={styles.dividerLine} />
        </div>

        <div className={styles.detailsLayout}>
          <div className={styles.kvTable}>
            <Text size={200} className={styles.kvLabel}>
              {t('Computer name:', 'Nome do servidor:')}
            </Text>
            <Text size={200}>{info?.hostname ?? '—'}</Text>

            <Text size={200} className={styles.kvLabel}>
              {t('Full computer name:', 'Nome completo do servidor:')}
            </Text>
            <Text size={200}>{info?.fqdn ?? '—'}</Text>

            <Text size={200} className={styles.kvLabel}>
              {t('Active Directory Domain:', 'Domínio Active Directory:')}
            </Text>
            <Text size={200}>{info?.domainName ?? '—'}</Text>
          </div>

          <Link
            className={styles.changeAction}
            onClick={() => setPropertiesOpen(true)}
          >
            <Shield20Filled style={{ color: '#0078d4' }} />
            <span>{t('Change settings', 'Alterar configurações')}</span>
          </Link>
        </div>
      </section>

      {/* Data, hora, NTP e Wallpaper */}
      <section className={styles.section}>
        <div className={styles.sectionDividerRow}>
          <Text size={200} className={styles.sectionTitle}>
            {t(
              'Date, time, and personalization',
              'Data, hora e personalização do painel'
            )}
          </Text>
          <div className={styles.dividerLine} />
        </div>

        <div className={styles.controlsRow}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Clock20Regular />
            <Text size={200}>
              {t('Time zone:', 'Fuso horário:')}{' '}
              <strong>{info?.timezone ?? 'America/Sao_Paulo'}</strong>
            </Text>
          </span>

          <Text size={200} style={{ color: tokens.colorNeutralForeground3 }}>
            {t('Managed via Ubuntu Chrony', 'Gerenciado via Chrony Ubuntu')}
          </Text>
        </div>

        <div className={styles.controlsRow} style={{ marginTop: '10px' }}>
          <Button
            size="small"
            appearance="outline"
            icon={<Image20Regular />}
            onClick={() => setPersonalizationOpen(true)}
          >
            {t('Personalization', 'Personalização')}
          </Button>
        </div>
      </section>

      <SystemPropertiesWindow
        open={propertiesOpen}
        info={info}
        username={username}
        showWatermark={showWatermark}
        onClose={() => setPropertiesOpen(false)}
        onSaveWatermark={handleSaveWatermark}
        onOpenPersonalization={() => setPersonalizationOpen(true)}
        onSystemInfoChanged={loadSystemInfo}
      />
      <PersonalizationDialog
        open={personalizationOpen}
        mode="both"
        onClose={() => setPersonalizationOpen(false)}
      />
    </div>
  );
}
