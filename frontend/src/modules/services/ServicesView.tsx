import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Divider,
  Input,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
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
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  Info20Regular,
  Play20Regular,
  Search20Regular,
  Settings16Regular,
  Settings20Regular,
  Stop20Regular,
} from '@fluentui/react-icons';
import {
  fetchLinuxServiceLogs,
  fetchLinuxServices,
  runLinuxServiceAction,
  type LinuxServiceItem,
  type SystemdServiceAction,
} from '../../services/systemdService';
import { useI18n } from '../../i18n/I18nContext';

type ViewTab = 'extended' | 'standard';

interface ContextMenuState {
  x: number;
  y: number;
}

const STATUS_LABELS: Record<LinuxServiceItem['status'], string> = {
  running: 'Em Execução',
  stopped: 'Parado',
  failed: 'Falha',
  inactive: 'Inativo',
};

const STARTUP_LABELS: Record<LinuxServiceItem['startup_type'], string> = {
  automatic: 'Automático',
  manual: 'Manual',
  disabled: 'Desativado',
};

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#FFFFFF',
  },
  menuBar: {
    height: '28px',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    padding: '0 8px',
    backgroundColor: '#F6F6F6',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
  },
  menuBarBtn: {
    minWidth: 'auto',
    height: '24px',
    padding: '0 8px',
    fontSize: '12px',
  },
  toolbar: {
    height: '36px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    padding: '0 8px',
    backgroundColor: '#FAFAFA',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
  },
  toolbarGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  body: {
    flex: 1,
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
  },
  leftTree: {
    width: '185px',
    padding: '6px 4px',
    backgroundColor: '#FFFFFF',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
  },
  treeItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    width: '100%',
    padding: '4px 8px',
    border: 'none',
    borderRadius: '3px',
    backgroundColor: '#CCE4F7',
    color: tokens.colorNeutralForeground1,
    fontWeight: tokens.fontWeightSemibold,
    cursor: 'default',
    textAlign: 'left',
  },
  mainPane: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    overflow: 'hidden',
  },
  mmcHeader: {
    height: '28px',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '0 10px',
    backgroundImage: 'linear-gradient(180deg, #DDE8F6 0%, #C7D8EE 100%)',
    borderBottom: '1px solid #9CB4D4',
    color: '#1E293B',
    flexShrink: 0,
  },
  splitContent: {
    flex: 1,
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
  },
  extendedPanel: {
    width: '215px',
    padding: '12px',
    backgroundImage: 'linear-gradient(180deg, #F5F8FC 0%, #EBF1F8 100%)',
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    overflowY: 'auto',
    flexShrink: 0,
  },
  actionLink: {
    border: 'none',
    backgroundColor: 'transparent',
    padding: 0,
    textAlign: 'left',
    color: '#0066CC',
    fontSize: '12.5px',
    cursor: 'pointer',
    fontFamily: tokens.fontFamilyBase,
    ':hover': {
      textDecoration: 'underline',
    },
    ':disabled': {
      color: '#94A3B8',
      cursor: 'default',
      textDecoration: 'none',
    },
  },
  tableSection: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    overflow: 'hidden',
  },
  bannerWrap: {
    padding: '8px 12px 0',
  },
  tableWrap: {
    flex: 1,
    overflowY: 'auto',
    backgroundColor: '#FFFFFF',
  },
  selectedRow: {
    backgroundColor: '#E5F1FB',
  },
  bottomTabs: {
    height: '26px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 10px',
    backgroundColor: '#F3F3F3',
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
  },
  tabGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
  },
  tabBtn: {
    height: '22px',
    padding: '0 10px',
    border: '1px solid transparent',
    borderRadius: '2px',
    backgroundColor: 'transparent',
    fontSize: '12px',
    cursor: 'pointer',
    color: '#334155',
    fontFamily: tokens.fontFamilyBase,
  },
  tabBtnActive: {
    backgroundColor: '#FFFFFF',
    border: `1px solid ${tokens.colorNeutralStroke1}`,
    fontWeight: tokens.fontWeightSemibold,
    color: '#0F172A',
  },
  contextMenu: {
    position: 'fixed',
    zIndex: 9999,
    minWidth: '210px',
    backgroundColor: '#F2F2F2',
    border: '1px solid #B9B9B9',
    boxShadow: '2px 4px 12px rgba(0, 0, 0, 0.18)',
    padding: '3px 0',
    display: 'flex',
    flexDirection: 'column',
  },
  contextMenuItem: {
    display: 'flex',
    alignItems: 'center',
    padding: '5px 20px 5px 14px',
    border: 'none',
    backgroundColor: 'transparent',
    textAlign: 'left',
    fontSize: '12.5px',
    color: '#1F1F1F',
    cursor: 'pointer',
    fontFamily: tokens.fontFamilyBase,
    ':hover': {
      backgroundColor: '#D6E8F8',
    },
    ':disabled': {
      color: '#8E8E8E',
      cursor: 'default',
      ':hover': {
        backgroundColor: 'transparent',
      },
    },
  },
  contextDivider: {
    height: '1px',
    backgroundColor: '#D5D5D5',
    margin: '3px 8px',
  },
  logsBox: {
    marginTop: '10px',
    padding: '8px',
    backgroundColor: '#0F172A',
    color: '#E2E8F0',
    borderRadius: '4px',
    fontFamily: "'Consolas', monospace",
    fontSize: '11.5px',
    maxHeight: '180px',
    overflowY: 'auto',
    whiteSpace: 'pre-wrap',
  },
});

export function ServicesView() {
  const styles = useStyles();
  const { t } = useI18n();
  const [services, setServices] = useState<LinuxServiceItem[]>([]);
  const [selectedUnit, setSelectedUnit] = useState<string | null>(null);
  const [viewTab, setViewTab] = useState<ViewTab>('extended');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const [propsOpen, setPropsOpen] = useState(false);
  const [serviceLogs, setServiceLogs] = useState<string[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const loadServices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchLinuxServices();
      setServices(list);
    } catch (err) {
      setServices([]);
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar os serviços systemd no backend.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  useEffect(() => {
    if (!contextMenu) {
      return;
    }
    const close = () => setContextMenu(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContextMenu(null);
      }
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  const filteredServices = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return services;
    }
    return services.filter(
      (svc) =>
        svc.display_name.toLowerCase().includes(query) ||
        svc.unit.toLowerCase().includes(query) ||
        svc.description.toLowerCase().includes(query)
    );
  }, [services, search]);

  const selectedService = useMemo(
    () => services.find((svc) => svc.unit === selectedUnit) ?? null,
    [services, selectedUnit]
  );

  const handleServiceAction = async (action: SystemdServiceAction) => {
    if (!selectedService) {
      return;
    }
    setContextMenu(null);
    setActionBusy(true);
    setActionError(null);
    try {
      const updated = await runLinuxServiceAction(selectedService.unit, action);
      setServices((prev) =>
        prev.map((item) => (item.unit === updated.unit ? updated : item))
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : `Falha ao executar ação "${action}" no serviço ${selectedService.unit}.`
      );
    } finally {
      setActionBusy(false);
    }
  };

  const openProperties = async () => {
    if (!selectedService) {
      return;
    }
    setContextMenu(null);
    setPropsOpen(true);
    setLoadingLogs(true);
    setServiceLogs([]);
    try {
      const res = await fetchLinuxServiceLogs(selectedService.unit);
      setServiceLogs(res.lines);
    } catch {
      setServiceLogs(['Logs indisponíveis: aguardando endpoint /api/services/{unit}/logs.']);
    } finally {
      setLoadingLogs(false);
    }
  };

  const isRunning = selectedService?.status === 'running';

  return (
    <div className={styles.root}>
      {/* Barra de Menus MMC */}
      <div className={styles.menuBar}>
        <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
          {t('File', 'Arquivo')}
        </Button>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
              {t('Action', 'Ação')}
            </Button>
          </MenuTrigger>
          <MenuPopover className="opn-mmc-menu-popover">
            <MenuList>
              <MenuItem
                disabled={!selectedService || isRunning || actionBusy}
                onClick={() => void handleServiceAction('start')}
              >
                {t('Start', 'Iniciar')}
              </MenuItem>
              <MenuItem
                disabled={!selectedService || !isRunning || actionBusy}
                onClick={() => void handleServiceAction('stop')}
              >
                {t('Stop', 'Parar')}
              </MenuItem>
              <MenuItem
                disabled={!selectedService || actionBusy}
                onClick={() => void handleServiceAction('restart')}
              >
                {t('Restart', 'Reiniciar')}
              </MenuItem>
              <MenuItem
                disabled={!selectedService || actionBusy}
                onClick={() => void handleServiceAction('enable')}
              >
                {t('Enable automatic startup', 'Habilitar inicialização automática')}
              </MenuItem>
              <MenuItem
                disabled={!selectedService || actionBusy}
                onClick={() => void handleServiceAction('disable')}
              >
                {t('Disable automatic startup', 'Desabilitar inicialização automática')}
              </MenuItem>
              <MenuItem
                disabled={!selectedService}
                onClick={() => void openProperties()}
              >
                {t('Properties', 'Propriedades')}
              </MenuItem>
              <MenuItem onClick={() => void loadServices()}>{t('Refresh', 'Atualizar')}</MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
              {t('View', 'Exibir')}
            </Button>
          </MenuTrigger>
          <MenuPopover className="opn-mmc-menu-popover">
            <MenuList>
              <MenuItem onClick={() => setViewTab('extended')}>{t('Extended', 'Estendido')}</MenuItem>
              <MenuItem onClick={() => setViewTab('standard')}>{t('Standard', 'Padrão')}</MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
        <Button appearance="subtle" size="small" className={styles.menuBarBtn}>
          {t('Help', 'Ajuda')}
        </Button>
      </div>

      {/* Barra de Ferramentas MMC */}
      <div className={styles.toolbar}>
        <div className={styles.toolbarGroup}>
          <Button
            size="small"
            appearance="subtle"
            icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
            aria-label={t('Refresh', 'Atualizar')}
            title={t('Refresh systemd services list', 'Atualizar lista de serviços systemd')}
            onClick={() => void loadServices()}
          />
          <Divider vertical style={{ height: '20px', margin: '0 2px' }} />
          <Button
            size="small"
            appearance="subtle"
            icon={<Play20Regular style={{ color: '#107C10' }} />}
            disabled={!selectedService || isRunning || actionBusy}
            title={t('Start service', 'Iniciar serviço')}
            onClick={() => void handleServiceAction('start')}
          >
            {t('Start', 'Iniciar')}
          </Button>
          <Button
            size="small"
            appearance="subtle"
            icon={<Stop20Regular style={{ color: '#C42B1C' }} />}
            disabled={!selectedService || !isRunning || actionBusy}
            title={t('Stop service', 'Parar serviço')}
            onClick={() => void handleServiceAction('stop')}
          >
            {t('Stop', 'Parar')}
          </Button>
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowClockwise20Regular style={{ color: '#0078D4' }} />}
            disabled={!selectedService || actionBusy}
            title={t('Restart service', 'Reiniciar serviço')}
            onClick={() => void handleServiceAction('restart')}
          >
            {t('Restart', 'Reiniciar')}
          </Button>
          <Divider vertical style={{ height: '20px', margin: '0 2px' }} />
          <Button
            size="small"
            appearance="subtle"
            icon={<Info20Regular />}
            disabled={!selectedService}
            title={t('Service properties', 'Propriedades do serviço')}
            onClick={() => void openProperties()}
          >
            {t('Properties', 'Propriedades')}
          </Button>
        </div>

        <Input
          size="small"
          contentBefore={<Search20Regular />}
          placeholder={t('Filter systemd services...', 'Filtrar serviços systemd...')}
          value={search}
          onChange={(_, data) => setSearch(data.value)}
          style={{ width: '230px' }}
        />
      </div>

      {/* Corpo: Árvore à esquerda + Painel Serviços (local) */}
      <div className={styles.body}>
        <aside className={styles.leftTree}>
          <button type="button" className={styles.treeItem}>
            <Settings20Regular style={{ color: '#0078D4', flexShrink: 0 }} />
            <Text size={200}>{t('Services (Local)', 'Serviços (local)')}</Text>
          </button>
        </aside>

        <div className={styles.mainPane}>
          <div className={styles.mmcHeader}>
            <Settings16Regular style={{ color: '#0078D4' }} />
            <Text size={200} weight="semibold">
              {t('Services (Local)', 'Serviços (local)')}
            </Text>
          </div>

          <div className={styles.splitContent}>
            {viewTab === 'extended' && (
              <div className={styles.extendedPanel}>
                {selectedService ? (
                  <>
                    <Text size={300} weight="semibold">
                      {selectedService.display_name}
                    </Text>
                    <Text
                      size={100}
                      style={{ color: tokens.colorNeutralForeground3 }}
                    >
                      Unit: {selectedService.unit}
                    </Text>
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        margin: '4px 0',
                      }}
                    >
                      {!isRunning && (
                        <button
                          type="button"
                          className={styles.actionLink}
                          disabled={actionBusy}
                          onClick={() => void handleServiceAction('start')}
                        >
                          Iniciar o serviço
                        </button>
                      )}
                      {isRunning && (
                        <>
                          <button
                            type="button"
                            className={styles.actionLink}
                            disabled={actionBusy}
                            onClick={() => void handleServiceAction('stop')}
                          >
                            Parar o serviço
                          </button>
                          <button
                            type="button"
                            className={styles.actionLink}
                            disabled={actionBusy}
                            onClick={() => void handleServiceAction('restart')}
                          >
                            Reiniciar o serviço
                          </button>
                        </>
                      )}
                    </div>
                    <Text size={200}>Descrição:</Text>
                    <Text
                      size={200}
                      style={{ color: tokens.colorNeutralForeground2 }}
                    >
                      {selectedService.description || 'Sem descrição cadastrada.'}
                    </Text>
                  </>
                ) : (
                  <Text size={200}>
                    Selecione um item para exibir sua descrição.
                  </Text>
                )}
              </div>
            )}

            <div className={styles.tableSection}>
              {(error || actionError) && (
                <div className={styles.bannerWrap}>
                  <MessageBar intent={actionError ? 'error' : 'warning'}>
                    <MessageBarBody>
                      {actionError ??
                        `Serviços systemd ainda não conectados no backend (${error}). Quando a API /api/services estiver ativa no Ubuntu Server 26.04, todos os serviços autorizados em execução serão listados aqui.`}
                    </MessageBarBody>
                  </MessageBar>
                </div>
              )}

              <div className={styles.tableWrap}>
                <Table size="small" aria-label="Serviços Linux systemd">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>{t('Name', 'Nome')}</TableHeaderCell>
                      <TableHeaderCell>{t('Description', 'Descrição')}</TableHeaderCell>
                      <TableHeaderCell>{t('Status', 'Status')}</TableHeaderCell>
                      <TableHeaderCell>{t('Startup Type', 'Tipo de Inicialização')}</TableHeaderCell>
                      <TableHeaderCell>{t('Log On As', 'Fazer Logon como')}</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredServices.map((svc) => (
                      <TableRow
                        key={svc.unit}
                        className={
                          selectedUnit === svc.unit
                            ? styles.selectedRow
                            : undefined
                        }
                        onClick={() => setSelectedUnit(svc.unit)}
                        onDoubleClick={() => void openProperties()}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          setSelectedUnit(svc.unit);
                          setContextMenu({
                            x: event.clientX,
                            y: event.clientY,
                          });
                        }}
                      >
                        <TableCell>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            <Settings16Regular
                              style={{ color: '#0078D4', flexShrink: 0 }}
                            />
                            <span>{svc.display_name}</span>
                          </div>
                        </TableCell>
                        <TableCell>{svc.description}</TableCell>
                        <TableCell>{STATUS_LABELS[svc.status]}</TableCell>
                        <TableCell>
                          {STARTUP_LABELS[svc.startup_type]}
                        </TableCell>
                        <TableCell>{svc.logon_as}</TableCell>
                      </TableRow>
                    ))}
                    {!loading && filteredServices.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={5}>
                          <Text
                            size={200}
                            style={{ color: tokens.colorNeutralForeground3 }}
                          >
                            Nenhum serviço Linux carregado. Conecte o endpoint{' '}
                            <code>/api/services</code> para listar os serviços{' '}
                            <code>systemd</code> em execução no Ubuntu Server 26.04.
                          </Text>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>

          {/* Abas inferiores Estendido / Padrão */}
          <div className={styles.bottomTabs}>
            <div className={styles.tabGroup}>
              <button
                type="button"
                className={`${styles.tabBtn} ${
                  viewTab === 'extended' ? styles.tabBtnActive : ''
                }`}
                onClick={() => setViewTab('extended')}
              >
                Estendido
              </button>
              <button
                type="button"
                className={`${styles.tabBtn} ${
                  viewTab === 'standard' ? styles.tabBtnActive : ''
                }`}
                onClick={() => setViewTab('standard')}
              >
                Padrão
              </button>
            </div>
            <Text size={100} style={{ color: tokens.colorNeutralForeground3 }}>
              {filteredServices.length} serviço(s) • systemd Ubuntu Server 26.04
            </Text>
          </div>
        </div>
      </div>

      {/* Menu de Contexto (Botão Direito) estilo services.msc */}
      {contextMenu && selectedService && (
        <div
          className={styles.contextMenu}
          style={{
            left: `${Math.min(contextMenu.x, window.innerWidth - 230)}px`,
            top: `${Math.min(contextMenu.y, window.innerHeight - 240)}px`,
          }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className={styles.contextMenuItem}
            disabled={isRunning || actionBusy}
            onClick={() => void handleServiceAction('start')}
          >
            Iniciar
          </button>
          <button
            type="button"
            className={styles.contextMenuItem}
            disabled={!isRunning || actionBusy}
            onClick={() => void handleServiceAction('stop')}
          >
            Parar
          </button>
          <button
            type="button"
            className={styles.contextMenuItem}
            disabled={actionBusy}
            onClick={() => void handleServiceAction('restart')}
          >
            Reiniciar
          </button>
          <div className={styles.contextDivider} />
          <button
            type="button"
            className={styles.contextMenuItem}
            disabled={
              selectedService.startup_type === 'automatic' || actionBusy
            }
            onClick={() => void handleServiceAction('enable')}
          >
            Habilitar inicialização automática
          </button>
          <button
            type="button"
            className={styles.contextMenuItem}
            disabled={selectedService.startup_type === 'disabled' || actionBusy}
            onClick={() => void handleServiceAction('disable')}
          >
            Desabilitar inicialização automática
          </button>
          <div className={styles.contextDivider} />
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => void openProperties()}
          >
            Propriedades
          </button>
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              setContextMenu(null);
              void loadServices();
            }}
          >
            Atualizar
          </button>
        </div>
      )}

      {/* Diálogo de Propriedades e Logs do Serviço */}
      <Dialog
        open={propsOpen}
        onOpenChange={(_, data) => setPropsOpen(data.open)}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>
              Propriedades de {selectedService?.display_name ?? 'Serviço'}
            </DialogTitle>
            <DialogContent>
              {selectedService && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <Text size={200}>
                    <strong>Unit systemd:</strong> {selectedService.unit}
                  </Text>
                  <Text size={200}>
                    <strong>Status:</strong>{' '}
                    {STATUS_LABELS[selectedService.status]}
                  </Text>
                  <Text size={200}>
                    <strong>Tipo de inicialização:</strong>{' '}
                    {STARTUP_LABELS[selectedService.startup_type]}
                  </Text>
                  <Text size={200}>
                    <strong>Usuário / Conta:</strong> {selectedService.logon_as}
                  </Text>
                  <Text size={200}>
                    <strong>Descrição:</strong>{' '}
                    {selectedService.description || '—'}
                  </Text>
                  <Text size={200} style={{ marginTop: '6px' }}>
                    <strong>Logs recentes (journalctl):</strong>
                  </Text>
                  <div className={styles.logsBox}>
                    {loadingLogs
                      ? 'Consultando logs...'
                      : serviceLogs.join('\n')}
                  </div>
                </div>
              )}
            </DialogContent>
            <DialogActions>
              <Button appearance="primary" onClick={() => setPropsOpen(false)}>
                Fechar
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
