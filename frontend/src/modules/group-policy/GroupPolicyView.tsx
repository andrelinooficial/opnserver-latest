import { useEffect, useState } from 'react';
import {
  Button,
  Divider,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  makeStyles,
} from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  ArrowRight20Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  PanelLeft20Regular,
  QuestionCircle20Regular,
} from '@fluentui/react-icons';
import { fetchAdOverview } from '../../services/adService';
import { useI18n } from '../../i18n/I18nContext';

type GpoNodeId =
  | 'root'
  | 'forest'
  | 'domains'
  | 'domain'
  | 'gpo-default-domain'
  | 'ou-domain-controllers'
  | 'gpo-default-dc'
  | 'gpos-folder'
  | 'wmi-filters'
  | 'starter-gpos'
  | 'sites'
  | 'modeling'
  | 'results';

type GpoTab = 'content' | 'scope' | 'details' | 'settings' | 'delegation';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#FFFFFF',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
  },
  menuBar: {
    height: '24px',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    padding: '0 6px',
    backgroundColor: '#FFFFFF',
    borderBottom: '1px solid #E5E7EB',
    flexShrink: 0,
  },
  menuBarBtn: {
    minWidth: 'auto',
    height: '20px',
    padding: '0 8px',
    fontSize: '12px',
    fontWeight: 400,
    color: '#111827',
    borderRadius: '2px',
  },
  toolbar: {
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    padding: '0 6px',
    backgroundColor: '#F5F6F7',
    borderBottom: '1px solid #D1D5DB',
    flexShrink: 0,
  },
  toolbarBtn: {
    minWidth: '24px',
    width: '24px',
    height: '24px',
    padding: 0,
    borderRadius: '2px',
  },
  body: {
    flex: 1,
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
  },
  treePane: {
    display: 'flex',
    flexDirection: 'column',
    padding: '4px 2px',
    backgroundColor: '#FFFFFF',
    overflowY: 'auto',
    overflowX: 'auto',
    flexShrink: 0,
  },
  resizeHandle: {
    width: '4px',
    cursor: 'col-resize',
    borderLeft: '1px solid #D1D5DB',
    backgroundColor: '#F3F4F6',
    flexShrink: 0,
    touchAction: 'none',
    ':hover': {
      backgroundColor: '#93C5FD',
    },
  },
  treeRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    height: '21px',
    padding: '0 6px',
    borderRadius: '2px',
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: '#111827',
    width: '100%',
    whiteSpace: 'nowrap',
    fontSize: '12px',
    ':hover': {
      backgroundColor: '#E5F3FF',
    },
  },
  treeRowActive: {
    backgroundColor: '#CCE8FF',
    border: '1px solid #99D1FF',
    ':hover': {
      backgroundColor: '#CCE8FF',
    },
  },
  treeChevron: {
    width: '14px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#6B7280',
    flexShrink: 0,
  },
  contentPane: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    backgroundColor: '#F5F6F7',
    padding: '10px 12px 12px',
    overflow: 'hidden',
  },
  contentHeading: {
    fontSize: '15px',
    fontWeight: 700,
    color: '#111827',
    marginBottom: '8px',
  },
  tabsRow: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '2px',
    paddingLeft: '2px',
  },
  tabBtn: {
    height: '24px',
    padding: '0 10px',
    fontSize: '12px',
    border: '1px solid #D1D5DB',
    borderBottom: 'none',
    backgroundColor: '#EAECEF',
    color: '#374151',
    cursor: 'pointer',
    borderTopLeftRadius: '2px',
    borderTopRightRadius: '2px',
  },
  tabBtnActive: {
    backgroundColor: '#FFFFFF',
    color: '#111827',
    position: 'relative',
    top: '1px',
    paddingBottom: '1px',
    borderBottom: '1px solid #FFFFFF',
  },
  tabSurface: {
    flex: 1,
    minHeight: 0,
    backgroundColor: '#FFFFFF',
    border: '1px solid #D1D5DB',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
  },
  mmcTable: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '12px',
    color: '#111827',
    tableLayout: 'fixed',
  },
  mmcTh: {
    textAlign: 'left',
    fontWeight: 400,
    fontSize: '12px',
    color: '#4B5563',
    padding: '4px 8px',
    borderBottom: '1px solid #E5E7EB',
    borderRight: '1px solid #E5E7EB',
    backgroundColor: '#FFFFFF',
    userSelect: 'none',
    position: 'sticky',
    top: 0,
    zIndex: 1,
  },
  mmcTr: {
    height: '22px',
    cursor: 'default',
    ':hover': {
      backgroundColor: '#E5F3FF',
    },
  },
  mmcTrSelected: {
    backgroundColor: '#CCE8FF',
    ':hover': {
      backgroundColor: '#CCE8FF',
    },
  },
  mmcTd: {
    padding: '2px 8px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    verticalAlign: 'middle',
  },
  detailsBody: {
    padding: '12px 14px',
    fontSize: '12px',
    color: '#111827',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  statusBar: {
    height: '22px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 8px',
    backgroundColor: '#F5F6F7',
    borderTop: '1px solid #D1D5DB',
    color: '#4B5563',
    fontSize: '11px',
    flexShrink: 0,
  },
});

function GpmRootIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M2 2h8l3 3v9H2z" fill="#FFFFFF" stroke="#4B5563" strokeWidth="1" />
      <line x1="4" y1="6" x2="10" y2="6" stroke="#2563EB" strokeWidth="1.2" />
      <line x1="4" y1="8.5" x2="9" y2="8.5" stroke="#6B7280" strokeWidth="1" />
      <circle cx="11.5" cy="11.5" r="3" fill="#F8D787" stroke="#92400E" strokeWidth="0.9" />
    </svg>
  );
}

function GpmForestIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <polygon points="8,2 14,12.5 2,12.5" fill="#DBEAFE" stroke="#1E3A8A" strokeWidth="1" />
      <circle cx="8" cy="2.5" r="1.4" fill="#2563EB" />
      <circle cx="3" cy="12" r="1.4" fill="#16A34A" />
      <circle cx="13" cy="12" r="1.4" fill="#2563EB" />
    </svg>
  );
}

function GpmFolderIcon({ badge }: { badge?: 'wmi' | 'starter' | 'site' | 'ou' }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h4.8l1.2 1.5H14.5v8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <path d="M1.5 5.2h13v7.8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      {badge === 'ou' && (
        <rect x="8.5" y="7.5" width="5.8" height="5.5" rx="0.5" fill="#FFFFFF" stroke="#1E40AF" strokeWidth="0.9" />
      )}
      {badge === 'wmi' && (
        <polygon points="9,8 14,8 12,10.5 12,13 11,13 11,10.5" fill="#374151" />
      )}
      {badge === 'starter' && (
        <rect x="9" y="7.5" width="5" height="6" fill="#E5E7EB" stroke="#374151" strokeWidth="0.8" />
      )}
      {badge === 'site' && (
        <rect x="9.5" y="7.5" width="4.5" height="5.5" fill="#60A5FA" stroke="#1E40AF" strokeWidth="0.8" />
      )}
    </svg>
  );
}

function GpmPolicyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M3 2h7l3 3v9H3z" fill="#FFFFFF" stroke="#4B5563" strokeWidth="1" />
      <line x1="5" y1="6.5" x2="11" y2="6.5" stroke="#2563EB" strokeWidth="1.2" />
      <line x1="5" y1="9" x2="10" y2="9" stroke="#6B7280" strokeWidth="1" />
      <circle cx="11.5" cy="11.5" r="2.6" fill="#FACC15" stroke="#854D0E" strokeWidth="0.9" />
    </svg>
  );
}

export function GroupPolicyView() {
  const styles = useStyles();
  const { t } = useI18n();
  const [domainName, setDomainName] = useState('opnserver.local');
  const [selectedNode, setSelectedNode] = useState<GpoNodeId>('root');
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<GpoTab>('content');
  const [treeVisible, setTreeVisible] = useState(true);
  const [treeWidth, setTreeWidth] = useState(265);
  const [resizing, setResizing] = useState<{ startX: number; startWidth: number } | null>(null);

  const [forestExpanded, setForestExpanded] = useState(true);
  const [domainsExpanded, setDomainsExpanded] = useState(true);
  const [domainExpanded, setDomainExpanded] = useState(true);
  const [dcOuExpanded, setDcOuExpanded] = useState(false);
  const [gposExpanded, setGposExpanded] = useState(false);

  useEffect(() => {
    void fetchAdOverview()
      .then((res) => {
        if (res.domainName) {
          setDomainName(res.domainName);
        }
      })
      .catch(() => {
        /* mantém padrão local */
      });
  }, []);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (event: PointerEvent) => {
      const next = Math.min(420, Math.max(190, resizing.startWidth + (event.clientX - resizing.startX)));
      setTreeWidth(next);
    };
    const onUp = () => setResizing(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizing]);

  const isGpoSelected =
    selectedNode === 'gpo-default-domain' || selectedNode === 'gpo-default-dc';

  const selectTreeNode = (id: GpoNodeId) => {
    setSelectedNode(id);
    setSelectedRowKey(null);
    if (id === 'gpo-default-domain' || id === 'gpo-default-dc') {
      setActiveTab('scope');
    } else {
      setActiveTab('content');
    }
  };

  const getHeadingTitle = () => {
    switch (selectedNode) {
      case 'root':
        return t('Group Policy Management', 'Gerenciamento de Política de Grupo');
      case 'forest':
        return `${t('Forest', 'Floresta')}: ${domainName}`;
      case 'domains':
        return t('Domains', 'Domínios');
      case 'domain':
        return domainName;
      case 'gpo-default-domain':
        return 'Default Domain Policy';
      case 'ou-domain-controllers':
        return 'Domain Controllers';
      case 'gpo-default-dc':
        return 'Default Domain Controllers Policy';
      case 'gpos-folder':
        return t('Group Policy Objects', 'Objetos de Política de Grupo');
      case 'wmi-filters':
        return t('WMI Filters', 'Filtros WMI');
      case 'starter-gpos':
        return t('Starter GPOs', 'GPOs de Início');
      case 'sites':
        return 'Sites';
      case 'modeling':
        return t('Group Policy Modeling', 'Modelagem da Política de Grupo');
      case 'results':
        return t('Group Policy Results', 'Resultados da Política de Grupo');
    }
  };

  const renderContentRows = () => {
    if (selectedNode === 'root') {
      return [
        {
          key: 'forest-row',
          icon: <GpmForestIcon />,
          name: `${t('Forest', 'Floresta')}: ${domainName}`,
          extra: t('Active Directory Forest', 'Floresta do Active Directory'),
        },
      ];
    }
    if (selectedNode === 'forest') {
      return [
        {
          key: 'domains',
          icon: <GpmFolderIcon />,
          name: t('Domains', 'Domínios'),
          extra: t('Domains container', 'Contêiner de domínios'),
        },
        {
          key: 'sites',
          icon: <GpmFolderIcon badge="site" />,
          name: 'Sites',
          extra: t('Active Directory Sites', 'Sites do Active Directory'),
        },
        {
          key: 'modeling',
          icon: <GpmRootIcon />,
          name: t('Group Policy Modeling', 'Modelagem da Política de Grupo'),
          extra: t('RSoP Simulation', 'Simulação RSoP'),
        },
        {
          key: 'results',
          icon: <GpmRootIcon />,
          name: t('Group Policy Results', 'Resultados da Política de Grupo'),
          extra: t('Applied results', 'Resultados aplicados'),
        },
      ];
    }
    if (selectedNode === 'domains') {
      return [
        {
          key: 'domain',
          icon: <GpmForestIcon />,
          name: domainName,
          extra: t('Samba 4 AD DC Domain', 'Domínio Samba 4 AD DC'),
        },
      ];
    }
    if (selectedNode === 'domain') {
      return [
        {
          key: 'gpo-ddp',
          icon: <GpmPolicyIcon />,
          name: 'Default Domain Policy',
          extra: t('Linked GPO (Enabled)', 'GPO vinculada (Habilitado)'),
        },
        {
          key: 'ou-dc',
          icon: <GpmFolderIcon badge="ou" />,
          name: 'Domain Controllers',
          extra: t('Organizational Unit', 'Unidade Organizacional'),
        },
        {
          key: 'gpos',
          icon: <GpmFolderIcon />,
          name: t('Group Policy Objects', 'Objetos de Política de Grupo'),
          extra: t('GPOs repository', 'Repositório de GPOs'),
        },
      ];
    }
    if (selectedNode === 'ou-domain-controllers') {
      return [
        {
          key: 'gpo-ddcp',
          icon: <GpmPolicyIcon />,
          name: 'Default Domain Controllers Policy',
          extra: t('Linked GPO (Enabled)', 'GPO vinculada (Habilitado)'),
        },
      ];
    }
    if (selectedNode === 'gpos-folder') {
      return [
        {
          key: 'gpo-ddp',
          icon: <GpmPolicyIcon />,
          name: 'Default Domain Policy',
          extra: t('Enabled', 'Ativo'),
        },
        {
          key: 'gpo-ddcp',
          icon: <GpmPolicyIcon />,
          name: 'Default Domain Controllers Policy',
          extra: t('Enabled', 'Ativo'),
        },
      ];
    }
    return [];
  };

  const rows = renderContentRows();

  return (
    <div className={styles.root}>
      {/* Barra de Menus MMC */}
      <div className={styles.menuBar}>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" className={styles.menuBarBtn}>
              {t('File', 'Arquivo')}
            </Button>
          </MenuTrigger>
          <MenuPopover className="opn-mmc-menu-popover">
            <MenuList>
              <MenuItem onClick={() => selectTreeNode('root')}>
                {t('Refresh console', 'Atualizar console')}
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" className={styles.menuBarBtn}>
              {t('Action', 'Ação')}
            </Button>
          </MenuTrigger>
          <MenuPopover className="opn-mmc-menu-popover">
            <MenuList>
              <MenuItem disabled>
                {t('New Group Policy Object...', 'Novo Objeto de Política de Grupo...')}
              </MenuItem>
              <MenuItem disabled>
                {t('Link an Existing GPO...', 'Vincular um GPO Existente...')}
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
        <Button
          appearance="subtle"
          className={styles.menuBarBtn}
          onClick={() => setTreeVisible((prev) => !prev)}
        >
          {t('View', 'Exibir')}
        </Button>
        <Button appearance="subtle" className={styles.menuBarBtn}>
          {t('Window', 'Janela')}
        </Button>
        <Button appearance="subtle" className={styles.menuBarBtn}>
          {t('Help', 'Ajuda')}
        </Button>
      </div>

      {/* Barra de Ferramentas MMC */}
      <div className={styles.toolbar}>
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowLeft20Regular style={{ color: '#2563EB' }} />}
          aria-label={t('Back', 'Voltar')}
          onClick={() => selectTreeNode('root')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowRight20Regular />}
          aria-label={t('Forward', 'Avançar')}
          disabled
        />
        <Divider vertical style={{ height: '18px', margin: '0 3px' }} />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<PanelLeft20Regular style={{ color: '#2563EB' }} />}
          title={t('Show/Hide console tree', 'Mostrar/Ocultar árvore do console')}
          aria-label={t('Show/Hide tree', 'Mostrar/Ocultar árvore')}
          onClick={() => setTreeVisible((prev) => !prev)}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowClockwise20Regular style={{ color: '#16A34A' }} />}
          title={t('Refresh', 'Atualizar')}
          aria-label={t('Refresh', 'Atualizar')}
          onClick={() => selectTreeNode(selectedNode)}
        />
        <Divider vertical style={{ height: '18px', margin: '0 3px' }} />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<QuestionCircle20Regular style={{ color: '#2563EB' }} />}
          title={t('Help', 'Ajuda')}
          aria-label={t('Help', 'Ajuda')}
        />
      </div>

      {/* Corpo dividido */}
      <div className={styles.body}>
        {treeVisible && (
          <>
            <aside className={styles.treePane} style={{ width: `${treeWidth}px` }}>
              <button
                type="button"
                className={`${styles.treeRow} ${
                  selectedNode === 'root' ? styles.treeRowActive : ''
                }`}
                onClick={() => selectTreeNode('root')}
              >
                <GpmRootIcon />
                <span>{t('Group Policy Management', 'Gerenciamento de Política de Grupo')}</span>
              </button>

              {/* Floresta */}
              <button
                type="button"
                className={`${styles.treeRow} ${
                  selectedNode === 'forest' ? styles.treeRowActive : ''
                }`}
                style={{ paddingLeft: '14px' }}
                onClick={() => {
                  setForestExpanded((prev) => !prev);
                  selectTreeNode('forest');
                }}
              >
                <span className={styles.treeChevron}>
                  {forestExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                </span>
                <GpmForestIcon />
                <span>{t('Forest', 'Floresta')}: {domainName}</span>
              </button>

              {forestExpanded && (
                <>
                  {/* Domínios */}
                  <button
                    type="button"
                    className={`${styles.treeRow} ${
                      selectedNode === 'domains' ? styles.treeRowActive : ''
                    }`}
                    style={{ paddingLeft: '28px' }}
                    onClick={() => {
                      setDomainsExpanded((prev) => !prev);
                      selectTreeNode('domains');
                    }}
                  >
                    <span className={styles.treeChevron}>
                      {domainsExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                    </span>
                    <GpmFolderIcon />
                    <span>{t('Domains', 'Domínios')}</span>
                  </button>

                  {domainsExpanded && (
                    <>
                      <button
                        type="button"
                        className={`${styles.treeRow} ${
                          selectedNode === 'domain' ? styles.treeRowActive : ''
                        }`}
                        style={{ paddingLeft: '42px' }}
                        onClick={() => {
                          setDomainExpanded((prev) => !prev);
                          selectTreeNode('domain');
                        }}
                      >
                        <span className={styles.treeChevron}>
                          {domainExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                        </span>
                        <GpmForestIcon />
                        <span>{domainName}</span>
                      </button>

                      {domainExpanded && (
                        <>
                          <button
                            type="button"
                            className={`${styles.treeRow} ${
                              selectedNode === 'gpo-default-domain' ? styles.treeRowActive : ''
                            }`}
                            style={{ paddingLeft: '62px' }}
                            onClick={() => selectTreeNode('gpo-default-domain')}
                          >
                            <span className={styles.treeChevron} />
                            <GpmPolicyIcon />
                            <span>Default Domain Policy</span>
                          </button>

                          <button
                            type="button"
                            className={`${styles.treeRow} ${
                              selectedNode === 'ou-domain-controllers' ? styles.treeRowActive : ''
                            }`}
                            style={{ paddingLeft: '58px' }}
                            onClick={() => {
                              setDcOuExpanded((prev) => !prev);
                              selectTreeNode('ou-domain-controllers');
                            }}
                          >
                            <span className={styles.treeChevron}>
                              {dcOuExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                            </span>
                            <GpmFolderIcon badge="ou" />
                            <span>Domain Controllers</span>
                          </button>

                          {dcOuExpanded && (
                            <button
                              type="button"
                              className={`${styles.treeRow} ${
                                selectedNode === 'gpo-default-dc' ? styles.treeRowActive : ''
                              }`}
                              style={{ paddingLeft: '78px' }}
                              onClick={() => selectTreeNode('gpo-default-dc')}
                            >
                              <span className={styles.treeChevron} />
                              <GpmPolicyIcon />
                              <span>Default Domain Controllers Policy</span>
                            </button>
                          )}

                          <button
                            type="button"
                            className={`${styles.treeRow} ${
                              selectedNode === 'gpos-folder' ? styles.treeRowActive : ''
                            }`}
                            style={{ paddingLeft: '58px' }}
                            onClick={() => {
                              setGposExpanded((prev) => !prev);
                              selectTreeNode('gpos-folder');
                            }}
                          >
                            <span className={styles.treeChevron}>
                              {gposExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
                            </span>
                            <GpmFolderIcon />
                            <span>{t('Group Policy Objects', 'Objetos de Política de Grupo')}</span>
                          </button>

                          {gposExpanded && (
                            <>
                              <button
                                type="button"
                                className={`${styles.treeRow} ${
                                  selectedNode === 'gpo-default-domain' ? styles.treeRowActive : ''
                                }`}
                                style={{ paddingLeft: '78px' }}
                                onClick={() => selectTreeNode('gpo-default-domain')}
                              >
                                <span className={styles.treeChevron} />
                                <GpmPolicyIcon />
                                <span>Default Domain Policy</span>
                              </button>
                              <button
                                type="button"
                                className={`${styles.treeRow} ${
                                  selectedNode === 'gpo-default-dc' ? styles.treeRowActive : ''
                                }`}
                                style={{ paddingLeft: '78px' }}
                                onClick={() => selectTreeNode('gpo-default-dc')}
                              >
                                <span className={styles.treeChevron} />
                                <GpmPolicyIcon />
                                <span>Default Domain Controllers Policy</span>
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            className={`${styles.treeRow} ${
                              selectedNode === 'wmi-filters' ? styles.treeRowActive : ''
                            }`}
                            style={{ paddingLeft: '58px' }}
                            onClick={() => selectTreeNode('wmi-filters')}
                          >
                            <span className={styles.treeChevron}>
                              <ChevronRight16Regular />
                            </span>
                            <GpmFolderIcon badge="wmi" />
                            <span>{t('WMI Filters', 'Filtros WMI')}</span>
                          </button>

                          <button
                            type="button"
                            className={`${styles.treeRow} ${
                              selectedNode === 'starter-gpos' ? styles.treeRowActive : ''
                            }`}
                            style={{ paddingLeft: '58px' }}
                            onClick={() => selectTreeNode('starter-gpos')}
                          >
                            <span className={styles.treeChevron}>
                              <ChevronRight16Regular />
                            </span>
                            <GpmFolderIcon badge="starter" />
                            <span>{t('Starter GPOs', 'GPOs de Início')}</span>
                          </button>
                        </>
                      )}
                    </>
                  )}

                  {/* Sites */}
                  <button
                    type="button"
                    className={`${styles.treeRow} ${
                      selectedNode === 'sites' ? styles.treeRowActive : ''
                    }`}
                    style={{ paddingLeft: '28px' }}
                    onClick={() => selectTreeNode('sites')}
                  >
                    <span className={styles.treeChevron}>
                      <ChevronRight16Regular />
                    </span>
                    <GpmFolderIcon badge="site" />
                    <span>Sites</span>
                  </button>

                  {/* Modelagem e Resultados */}
                  <button
                    type="button"
                    className={`${styles.treeRow} ${
                      selectedNode === 'modeling' ? styles.treeRowActive : ''
                    }`}
                    style={{ paddingLeft: '42px' }}
                    onClick={() => selectTreeNode('modeling')}
                  >
                    <GpmRootIcon />
                    <span>{t('Group Policy Modeling', 'Modelagem da Política de Grupo')}</span>
                  </button>

                  <button
                    type="button"
                    className={`${styles.treeRow} ${
                      selectedNode === 'results' ? styles.treeRowActive : ''
                    }`}
                    style={{ paddingLeft: '42px' }}
                    onClick={() => selectTreeNode('results')}
                  >
                    <GpmRootIcon />
                    <span>{t('Group Policy Results', 'Resultados da Política de Grupo')}</span>
                  </button>
                </>
              )}
            </aside>

            <div
              role="separator"
              aria-orientation="vertical"
              className={styles.resizeHandle}
              onPointerDown={(event) => {
                event.preventDefault();
                setResizing({ startX: event.clientX, startWidth: treeWidth });
              }}
            />
          </>
        )}

        {/* Painel direito estilo Windows GPMC */}
        <main className={styles.contentPane}>
          <div className={styles.contentHeading}>{getHeadingTitle()}</div>

          <div className={styles.tabsRow}>
            {isGpoSelected ? (
              <>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${
                    activeTab === 'scope' ? styles.tabBtnActive : ''
                  }`}
                  onClick={() => setActiveTab('scope')}
                >
                  {t('Scope', 'Escopo')}
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${
                    activeTab === 'details' ? styles.tabBtnActive : ''
                  }`}
                  onClick={() => setActiveTab('details')}
                >
                  {t('Details', 'Detalhes')}
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${
                    activeTab === 'settings' ? styles.tabBtnActive : ''
                  }`}
                  onClick={() => setActiveTab('settings')}
                >
                  {t('Settings', 'Configurações')}
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${
                    activeTab === 'delegation' ? styles.tabBtnActive : ''
                  }`}
                  onClick={() => setActiveTab('delegation')}
                >
                  {t('Delegation', 'Delegação')}
                </button>
              </>
            ) : (
              <button
                type="button"
                className={`${styles.tabBtn} ${styles.tabBtnActive}`}
              >
                {t('Contents', 'Conteúdo')}
              </button>
            )}
          </div>

          <div className={styles.tabSurface}>
            {!isGpoSelected ? (
              <table className={styles.mmcTable}>
                <thead>
                  <tr>
                    <th className={styles.mmcTh} style={{ width: '48%' }}>
                      {t('Name', 'Nome')}
                    </th>
                    <th className={styles.mmcTh} style={{ width: '52%' }}>
                      {t('Description', 'Descrição')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.key}
                      className={`${styles.mmcTr} ${
                        selectedRowKey === row.key ? styles.mmcTrSelected : ''
                      }`}
                      onClick={() => setSelectedRowKey(row.key)}
                    >
                      <td className={styles.mmcTd}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          {row.icon}
                          <span>{row.name}</span>
                        </span>
                      </td>
                      <td className={styles.mmcTd}>{row.extra}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td
                        colSpan={2}
                        style={{ padding: '10px 12px', color: '#6B7280', fontSize: '12px' }}
                      >
                        {t(
                          'No items displayed in this container. Samba 4 AD DC GPO integration will be connected in the next steps.',
                          'Nenhum item exibido neste contêiner. A integração com GPOs do Samba 4 AD DC será conectada nas próximas etapas.'
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              <div className={styles.detailsBody}>
                <strong>{getHeadingTitle()}</strong>
                <span>{t('Domain', 'Domínio')}: {domainName}</span>
                <span>
                  {t('Current tab', 'Aba atual')}:{' '}
                  {activeTab === 'scope'
                    ? t(
                        'Scope (Links and Security Filtering)',
                        'Escopo (Links e Filtragem de Segurança)'
                      )
                    : activeTab === 'details'
                      ? t(
                          'Details (Status, Version, and Owner)',
                          'Detalhes (Status, Versão e Proprietário)'
                        )
                      : activeTab === 'settings'
                        ? t(
                            'Settings (Computer and User Policies)',
                            'Configurações (Políticas de Computador e Usuário)'
                          )
                        : t(
                            'Delegation (GPO Permissions)',
                            'Delegação (Permissões do GPO)'
                          )}
                </span>
                <span style={{ color: '#6B7280' }}>
                  {t(
                    'Reading and editing GPOs via samba-tool gpo will be integrated in the next step.',
                    'Leitura e edição real de GPOs via samba-tool gpo será integrada na próxima etapa.'
                  )}
                </span>
              </div>
            )}
          </div>
        </main>
      </div>

      <div className={styles.statusBar}>
        <span>
          {isGpoSelected
            ? t('GPO selected', 'GPO selecionado')
            : `${rows.length} ${rows.length === 1 ? t('object', 'objeto') : t('objects', 'objetos')}`}
        </span>
        <span>
          {t('Group Policy Management', 'Gerenciamento de Política de Grupo')} • {domainName}
        </span>
      </div>
    </div>
  );
}
