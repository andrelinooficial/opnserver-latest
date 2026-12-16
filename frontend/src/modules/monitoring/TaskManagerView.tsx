import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  MessageBar,
  MessageBarBody,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  Title3,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  AppsList20Regular,
  ArrowClockwise20Regular,
  DataTrending20Regular,
  People20Regular,
  Settings20Regular,
  Wrench20Regular,
} from '@fluentui/react-icons';
import { ServiceStatusBadge } from '../../components/ServiceStatusBadge';
import {
  fetchMonitoringOverview,
  type ServerMonitoringOverview,
} from '../../services/monitoringService';

type TaskManagerSection = 'processes' | 'performance' | 'users' | 'services';
type PerformanceResource = 'cpu' | 'memory' | 'storage' | 'network';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    height: '100%',
    minHeight: 0,
    backgroundColor: tokens.colorNeutralBackground2,
  },
  sidebar: {
    width: '196px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    padding: '10px 8px',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground2,
    flexShrink: 0,
  },
  navGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  navItem: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '8px 12px',
    borderRadius: tokens.borderRadiusMedium,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: tokens.colorNeutralForeground1,
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground1Hover,
    },
  },
  navItemActive: {
    backgroundColor: tokens.colorNeutralBackground1,
    fontWeight: tokens.fontWeightSemibold,
    boxShadow: tokens.shadow2,
  },
  main: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    backgroundColor: tokens.colorNeutralBackground1,
  },
  topBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '12px 18px',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  statusBanner: {
    margin: '10px 18px 0',
  },
  performanceBody: {
    flex: 1,
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
  },
  resourceList: {
    width: '210px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '12px',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    overflowY: 'auto',
    flexShrink: 0,
  },
  resourceCard: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '8px',
    borderRadius: tokens.borderRadiusMedium,
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground2,
    },
  },
  resourceCardActive: {
    backgroundColor: tokens.colorNeutralBackground2,
    borderTopColor: tokens.colorNeutralStroke1,
    borderRightColor: tokens.colorNeutralStroke1,
    borderBottomColor: tokens.colorNeutralStroke1,
    borderLeftColor: tokens.colorNeutralStroke1,
  },
  miniChartBox: {
    width: '54px',
    height: '40px',
    border: `1px solid ${tokens.colorBrandStroke1}`,
    backgroundColor: tokens.colorNeutralBackground1,
    flexShrink: 0,
  },
  resourceMeta: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
  },
  detailPanel: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    padding: '16px 20px',
    gap: '12px',
    overflowY: 'auto',
  },
  detailHeader: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: '12px',
  },
  chartLabelRow: {
    display: 'flex',
    justifyContent: 'space-between',
    color: tokens.colorNeutralForeground3,
  },
  chartContainer: {
    width: '100%',
    height: '210px',
    border: `1px solid ${tokens.colorBrandStroke1}`,
    backgroundColor: tokens.colorNeutralBackground1,
  },
  statsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
    gap: '12px 20px',
    paddingTop: '6px',
  },
  statItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  statLabel: {
    color: tokens.colorNeutralForeground3,
  },
  tableWrap: {
    flex: 1,
    padding: '12px 18px',
    overflowY: 'auto',
  },
});

function formatUptime(seconds?: number): string {
  if (seconds === undefined || seconds === null) {
    return '—';
  }
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${days}:${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

function buildPolylinePoints(values: number[], width: number, height: number): string {
  if (!values.length) {
    return '';
  }
  const stepX = values.length > 1 ? width / (values.length - 1) : width;
  return values
    .map((val, idx) => {
      const clamped = Math.min(100, Math.max(0, val));
      const x = idx * stepX;
      const y = height - (clamped / 100) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

function renderGridChart(history: number[], strokeColor: string, fillColor: string) {
  const width = 600;
  const height = 200;
  const points = buildPolylinePoints(history, width, height);
  const areaPoints = points ? `0,${height} ${points} ${width},${height}` : '';

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      {Array.from({ length: 9 }).map((_, idx) => {
        const x = ((idx + 1) * width) / 10;
        return (
          <line
            key={`v-${idx}`}
            x1={x}
            y1={0}
            x2={x}
            y2={height}
            stroke="rgba(0, 120, 212, 0.14)"
            strokeWidth="1"
          />
        );
      })}
      {Array.from({ length: 4 }).map((_, idx) => {
        const y = ((idx + 1) * height) / 5;
        return (
          <line
            key={`h-${idx}`}
            x1={0}
            y1={y}
            x2={width}
            y2={y}
            stroke="rgba(0, 120, 212, 0.14)"
            strokeWidth="1"
          />
        );
      })}
      {areaPoints && <polygon points={areaPoints} fill={fillColor} />}
      {points && (
        <polyline
          points={points}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2"
        />
      )}
    </svg>
  );
}

export function TaskManagerView() {
  const styles = useStyles();
  const [section, setSection] = useState<TaskManagerSection>('performance');
  const [resource, setResource] = useState<PerformanceResource>('cpu');
  const [data, setData] = useState<ServerMonitoringOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    try {
      const overview = await fetchMonitoringOverview();
      setData(overview);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível conectar à API de monitoramento.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMetrics();
    const timer = window.setInterval(() => {
      void loadMetrics();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadMetrics]);

  const cpu = data?.cpu;
  const memory = data?.memory;
  const disks = data?.disks ?? [];
  const criticalSystemDisks = disks.filter(
    (d) =>
      (d.mountpoint === '/' || d.mountpoint === '/var' || d.mountpoint.startsWith('/var/')) &&
      d.usagePercent >= 85
  );
  const interfaces = data?.interfaces ?? [];

  return (
    <div className={styles.root}>
      <aside className={styles.sidebar}>
        <div className={styles.navGroup}>
          <button
            type="button"
            className={`${styles.navItem} ${
              section === 'processes' ? styles.navItemActive : ''
            }`}
            onClick={() => setSection('processes')}
          >
            <AppsList20Regular />
            <Text size={200}>Processos</Text>
          </button>
          <button
            type="button"
            className={`${styles.navItem} ${
              section === 'performance' ? styles.navItemActive : ''
            }`}
            onClick={() => setSection('performance')}
          >
            <DataTrending20Regular />
            <Text size={200}>Desempenho</Text>
          </button>
          <button
            type="button"
            className={`${styles.navItem} ${
              section === 'users' ? styles.navItemActive : ''
            }`}
            onClick={() => setSection('users')}
          >
            <People20Regular />
            <Text size={200}>Usuários</Text>
          </button>
          <button
            type="button"
            className={`${styles.navItem} ${
              section === 'services' ? styles.navItemActive : ''
            }`}
            onClick={() => setSection('services')}
          >
            <Wrench20Regular />
            <Text size={200}>Serviços</Text>
          </button>
        </div>

        <button
          type="button"
          className={styles.navItem}
          onClick={() => void loadMetrics()}
        >
          <Settings20Regular />
          <Text size={200}>Atualizar agora</Text>
        </button>
      </aside>

      <section className={styles.main}>
        <header className={styles.topBar}>
          <Title3>
            {section === 'performance' && 'Desempenho'}
            {section === 'processes' && 'Processos'}
            {section === 'users' && 'Usuários'}
            {section === 'services' && 'Serviços'}
          </Title3>
          <Button
            size="small"
            appearance="subtle"
            icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
            onClick={() => void loadMetrics()}
          >
            Atualizar
          </Button>
        </header>

        {error && (
          <MessageBar intent="warning" className={styles.statusBanner}>
            <MessageBarBody>
              Aguardando dados reais do backend FastAPI (`/api/monitoring/overview`): {error}
            </MessageBarBody>
          </MessageBar>
        )}

        {section === 'performance' && (
          <div className={styles.performanceBody}>
            <div className={styles.resourceList}>
              <button
                type="button"
                className={`${styles.resourceCard} ${
                  resource === 'cpu' ? styles.resourceCardActive : ''
                }`}
                onClick={() => setResource('cpu')}
              >
                <div className={styles.miniChartBox}>
                  {renderGridChart(
                    cpu?.history ?? [],
                    '#0078d4',
                    'rgba(0, 120, 212, 0.2)'
                  )}
                </div>
                <div className={styles.resourceMeta}>
                  <Text weight="semibold" size={200}>
                    CPU
                  </Text>
                  <Text size={100}>
                    {cpu ? `${cpu.usagePercent}% ${cpu.speedGhz.toFixed(2)} GHz` : '—'}
                  </Text>
                </div>
              </button>

              <button
                type="button"
                className={`${styles.resourceCard} ${
                  resource === 'memory' ? styles.resourceCardActive : ''
                }`}
                onClick={() => setResource('memory')}
              >
                <div className={styles.miniChartBox}>
                  {renderGridChart(
                    memory?.history ?? [],
                    '#744da9',
                    'rgba(116, 77, 169, 0.2)'
                  )}
                </div>
                <div className={styles.resourceMeta}>
                  <Text weight="semibold" size={200}>
                    Memória
                  </Text>
                  <Text size={100}>
                    {memory
                      ? `${memory.usedGb.toFixed(1)}/${memory.totalGb.toFixed(1)} GB (${memory.usagePercent}%)`
                      : '—'}
                  </Text>
                </div>
              </button>

              <button
                type="button"
                className={`${styles.resourceCard} ${
                  resource === 'storage' ? styles.resourceCardActive : ''
                }`}
                onClick={() => setResource('storage')}
              >
                <div className={styles.miniChartBox} />
                <div className={styles.resourceMeta}>
                  <Text weight="semibold" size={200}>
                    Armazenamento
                  </Text>
                  <Text size={100} style={criticalSystemDisks.length > 0 ? { color: '#b91c1c', fontWeight: 600 } : undefined}>
                    {disks[0] ? `${disks[0].usagePercent}% (${disks[0].mountpoint})` : '—'}
                    {criticalSystemDisks.length > 0 ? ' • Alerta' : ''}
                  </Text>
                </div>
              </button>

              <button
                type="button"
                className={`${styles.resourceCard} ${
                  resource === 'network' ? styles.resourceCardActive : ''
                }`}
                onClick={() => setResource('network')}
              >
                <div className={styles.miniChartBox} />
                <div className={styles.resourceMeta}>
                  <Text weight="semibold" size={200}>
                    Rede
                  </Text>
                  <Text size={100}>
                    {interfaces[0]
                      ? `${interfaces[0].name} (${interfaces[0].ipAddress})`
                      : '—'}
                  </Text>
                </div>
              </button>
            </div>

            <div className={styles.detailPanel}>
              {resource === 'cpu' && (
                <>
                  <div className={styles.detailHeader}>
                    <Title3>CPU</Title3>
                    <Text weight="semibold">{cpu?.model ?? 'Ubuntu Server 26.04 Host CPU'}</Text>
                  </div>
                  <div className={styles.chartLabelRow}>
                    <Text size={100}>% de Utilização</Text>
                    <Text size={100}>100%</Text>
                  </div>
                  <div className={styles.chartContainer}>
                    {renderGridChart(
                      cpu?.history ?? [],
                      '#0078d4',
                      'rgba(0, 120, 212, 0.22)'
                    )}
                  </div>
                  <div className={styles.chartLabelRow}>
                    <Text size={100}>60 segundos</Text>
                    <Text size={100}>0</Text>
                  </div>
                  <div className={styles.statsGrid}>
                    <div className={styles.statItem}>
                      <Text size={100} className={styles.statLabel}>Utilização</Text>
                      <Title3>{cpu ? `${cpu.usagePercent}%` : '—'}</Title3>
                    </div>
                    <div className={styles.statItem}>
                      <Text size={100} className={styles.statLabel}>Velocidade</Text>
                      <Title3>{cpu ? `${cpu.speedGhz.toFixed(2)} GHz` : '—'}</Title3>
                    </div>
                    <div className={styles.statItem}>
                      <Text size={100} className={styles.statLabel}>Processos</Text>
                      <Title3>{cpu ? cpu.processesCount : '—'}</Title3>
                    </div>
                    <div className={styles.statItem}>
                      <Text size={100} className={styles.statLabel}>Threads</Text>
                      <Title3>{cpu ? cpu.threadsCount : '—'}</Title3>
                    </div>
                    <div className={styles.statItem}>
                      <Text size={100} className={styles.statLabel}>Núcleos / Lógicos</Text>
                      <Text weight="semibold">
                        {cpu ? `${cpu.cores} / ${cpu.logicalProcessors}` : '—'}
                      </Text>
                    </div>
                    <div className={styles.statItem}>
                      <Text size={100} className={styles.statLabel}>Tempo de atividade</Text>
                      <Text weight="semibold">{formatUptime(cpu?.uptimeSeconds)}</Text>
                    </div>
                  </div>
                </>
              )}

              {resource === 'memory' && (
                <>
                  <div className={styles.detailHeader}>
                    <Title3>Memória</Title3>
                    <Text weight="semibold">
                      {memory ? `${memory.totalGb.toFixed(1)} GB` : '—'}
                    </Text>
                  </div>
                  <div className={styles.chartContainer}>
                    {renderGridChart(
                      memory?.history ?? [],
                      '#744da9',
                      'rgba(116, 77, 169, 0.22)'
                    )}
                  </div>
                  <div className={styles.statsGrid}>
                    <div className={styles.statItem}>
                      <Text size={100} className={styles.statLabel}>Em uso</Text>
                      <Title3>{memory ? `${memory.usedGb.toFixed(1)} GB` : '—'}</Title3>
                    </div>
                    <div className={styles.statItem}>
                      <Text size={100} className={styles.statLabel}>Percentual</Text>
                      <Title3>{memory ? `${memory.usagePercent}%` : '—'}</Title3>
                    </div>
                  </div>
                </>
              )}

              {resource === 'storage' && (
                <>
                  <Title3>Armazenamento</Title3>
                  {criticalSystemDisks.length > 0 && (
                    <div
                      role="alert"
                      style={{
                        padding: '8px 12px',
                        border: `1px solid ${criticalSystemDisks.some((d) => d.usagePercent >= 92) ? '#dc2626' : '#d97706'}`,
                        backgroundColor: criticalSystemDisks.some((d) => d.usagePercent >= 92) ? '#fef2f2' : '#fffbeb',
                        color: criticalSystemDisks.some((d) => d.usagePercent >= 92) ? '#991b1b' : '#92400e',
                        fontSize: '12px',
                        lineHeight: 1.4,
                      }}
                    >
                      <strong>Alerta de espaço em disco:</strong>{' '}
                      {criticalSystemDisks
                        .map((d) => `${d.mountpoint} (${d.usagePercent}%)`)
                        .join(', ')}{' '}
                      ultrapassou 85% de uso. Disco cheio pode interromper SQLite, Samba AD e o login administrativo.
                    </div>
                  )}
                  <Table size="small">
                    <TableHeader>
                      <TableRow>
                        <TableHeaderCell>Dispositivo</TableHeaderCell>
                        <TableHeaderCell>Ponto de montagem</TableHeaderCell>
                        <TableHeaderCell>Uso</TableHeaderCell>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {disks.map((disk) => (
                        <TableRow key={disk.device}>
                          <TableCell>{disk.device}</TableCell>
                          <TableCell>{disk.mountpoint}</TableCell>
                          <TableCell>
                            {disk.usedGb.toFixed(1)} / {disk.totalGb.toFixed(1)} GB ({disk.usagePercent}%)
                          </TableCell>
                        </TableRow>
                      ))}
                      {disks.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={3}>Nenhum dado real de disco carregado.</TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </>
              )}

              {resource === 'network' && (
                <>
                  <Title3>Interfaces de Rede</Title3>
                  <Table size="small">
                    <TableHeader>
                      <TableRow>
                        <TableHeaderCell>Interface</TableHeaderCell>
                        <TableHeaderCell>IPv4</TableHeaderCell>
                        <TableHeaderCell>Recebimento / Envio</TableHeaderCell>
                        <TableHeaderCell>Estado</TableHeaderCell>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {interfaces.map((iface) => (
                        <TableRow key={iface.name}>
                          <TableCell>{iface.name}</TableCell>
                          <TableCell>{iface.ipAddress}</TableCell>
                          <TableCell>
                            R: {iface.rxKbps} Kbps / S: {iface.txKbps} Kbps
                          </TableCell>
                          <TableCell>{iface.status}</TableCell>
                        </TableRow>
                      ))}
                      {interfaces.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={4}>Nenhuma interface carregada.</TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </>
              )}
            </div>
          </div>
        )}

        {section === 'processes' && (
          <div className={styles.tableWrap}>
            <Table size="small">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>PID</TableHeaderCell>
                  <TableHeaderCell>Processo</TableHeaderCell>
                  <TableHeaderCell>Usuário</TableHeaderCell>
                  <TableHeaderCell>CPU</TableHeaderCell>
                  <TableHeaderCell>Memória</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.processes ?? []).map((proc) => (
                  <TableRow key={proc.pid}>
                    <TableCell>{proc.pid}</TableCell>
                    <TableCell>{proc.name}</TableCell>
                    <TableCell>{proc.user}</TableCell>
                    <TableCell>{proc.cpuPercent}%</TableCell>
                    <TableCell>{proc.memoryMb.toFixed(1)} MB</TableCell>
                  </TableRow>
                ))}
                {(data?.processes ?? []).length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5}>Nenhum processo real carregado.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}

        {section === 'services' && (
          <div className={styles.tableWrap}>
            <Table size="small">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Serviço</TableHeaderCell>
                  <TableHeaderCell>Unidade systemd</TableHeaderCell>
                  <TableHeaderCell>PID</TableHeaderCell>
                  <TableHeaderCell>Estado</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.services ?? []).map((svc) => (
                  <TableRow key={svc.name}>
                    <TableCell>{svc.displayName}</TableCell>
                    <TableCell>{svc.name}</TableCell>
                    <TableCell>{svc.pid ?? '—'}</TableCell>
                    <TableCell>
                      <ServiceStatusBadge status={svc.status} />
                    </TableCell>
                  </TableRow>
                ))}
                {(data?.services ?? []).length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>Nenhum serviço autorizado carregado.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}

        {section === 'users' && (
          <div className={styles.tableWrap}>
            <Text>
              Sessões administrativas ativas no painel serão listadas a partir da integração com o Samba Active Directory.
            </Text>
          </div>
        )}
      </section>
    </div>
  );
}
