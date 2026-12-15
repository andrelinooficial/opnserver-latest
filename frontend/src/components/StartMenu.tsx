import { useEffect, useMemo, useState, type ReactElement } from 'react';
import {
  Avatar,
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Input,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Text,
  makeStyles,
  mergeClasses,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  ChevronLeft16Regular,
  ChevronRight16Regular,
  Desktop20Regular,
  LockClosed20Regular,
  Person20Filled,
  PersonSwap20Regular,
  Pin20Regular,
  Power20Regular,
  Search20Regular,
  Settings20Regular,
  SignOut20Regular,
} from '@fluentui/react-icons';
import { ModuleIcon } from './ModuleIcon';
import {
  OPN_MODULES,
  getModuleDescription,
  getModuleTitle,
  getModulesByCategory,
  type OpnModuleCategory,
  type OpnModuleDefinition,
  type OpnModuleId,
} from '../modules/registry';
import {
  fetchAppearanceSettings,
  type StartMenuStyle,
} from '../services/systemService';
import { useI18n } from '../i18n/I18nContext';

interface StartMenuProps {
  menuRef?: React.RefObject<HTMLDivElement>;
  username?: string;
  menuStyle?: StartMenuStyle;
  desktopShortcutIds: OpnModuleId[];
  pinnedModules: OpnModuleId[];
  onSelectModule: (moduleId: OpnModuleId) => void;
  onSendToDesktop: (moduleId: OpnModuleId) => void;
  onPinToTaskbar: (moduleId: OpnModuleId) => void;
  onLockScreen?: () => void;
  onSwitchUser?: () => void;
  onPowerAction?: (action: 'restart' | 'shutdown') => void;
}

const useStyles = makeStyles({
  container: {
    position: 'absolute',
    bottom: '50px',
    left: '8px',
    width: 'min(540px, calc(100vw - 16px))',
    height: 'min(650px, calc(100vh - 58px))',
    minHeight: 'min(560px, calc(100vh - 58px))',
    maxHeight: 'min(680px, calc(100vh - 58px))',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: 'rgba(243, 246, 252, 0.94)',
    backdropFilter: 'blur(24px)',
    border: '1px solid rgba(0, 0, 0, 0.08)',
    borderRadius: '10px',
    boxShadow: tokens.shadow64,
    overflow: 'hidden',
    zIndex: 1000,
  },
  searchHeader: {
    padding: '18px 20px 12px',
    flexShrink: 0,
  },
  searchHeaderMinimal: {
    padding: '14px 14px 10px',
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    padding: '4px 16px 14px 20px',
    gap: '16px',
    overflowY: 'auto',
    flex: 1,
    scrollbarWidth: 'thin',
    scrollbarColor: 'rgba(0, 0, 0, 0.22) transparent',
    '::-webkit-scrollbar': {
      width: '5px',
    },
    '::-webkit-scrollbar-track': {
      backgroundColor: 'transparent',
    },
    '::-webkit-scrollbar-thumb': {
      backgroundColor: 'rgba(0, 0, 0, 0.2)',
      borderRadius: '999px',
    },
    '::-webkit-scrollbar-thumb:hover': {
      backgroundColor: 'rgba(0, 0, 0, 0.36)',
    },
  },
  searchInput: {
    width: '100%',
    backgroundColor: tokens.colorNeutralBackground1,
    borderRadius: tokens.borderRadiusMedium,
  },
  sectionHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pinnedGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gap: '8px',
  },
  pinnedTile: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: '6px',
    padding: '10px 6px',
    borderRadius: tokens.borderRadiusMedium,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'center',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.72)',
    },
  },
  tileLabel: {
    fontSize: '12px',
    lineHeight: '15px',
    color: tokens.colorNeutralForeground1,
    wordBreak: 'break-word',
  },
  recommendedGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: '6px',
  },
  recommendedItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '8px 10px',
    borderRadius: tokens.borderRadiusMedium,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.72)',
    },
  },
  recommendedText: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
  },
  recommendedDesc: {
    color: tokens.colorNeutralForeground3,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  allAppsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  footer: {
    height: '52px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: '20px',
    paddingRight: '16px',
    backgroundColor: 'rgba(232, 236, 244, 0.85)',
    borderTop: '1px solid rgba(0, 0, 0, 0.06)',
    flexShrink: 0,
  },
  profileButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '6px 10px',
    borderRadius: tokens.borderRadiusMedium,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.7)',
    },
  },
  powerButton: {
    width: '36px',
    height: '36px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: tokens.borderRadiusMedium,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    color: tokens.colorNeutralForeground1,
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.7)',
    },
  },
  footerActions: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  containerMinimal: {
    width: 'min(300px, calc(100vw - 16px))',
    height: 'min(590px, calc(100vh - 58px))',
    minHeight: 'min(560px, calc(100vh - 58px))',
    maxHeight: 'min(590px, calc(100vh - 58px))',
  },
  bodyMinimal: {
    padding: '2px 10px 10px 14px',
    gap: '12px',
  },
  minimalCategoryList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  minimalCategoryGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  minimalCategoryLabel: {
    padding: '2px 8px 4px',
    fontSize: '11px',
    fontWeight: 600,
    letterSpacing: '0.04em',
    textTransform: 'uppercase',
    color: tokens.colorNeutralForeground3,
  },
  minimalItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    width: '100%',
    padding: '7px 8px',
    borderRadius: tokens.borderRadiusMedium,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: tokens.colorNeutralForeground1,
    transitionProperty: 'background-color',
    transitionDuration: '120ms',
    ':hover': {
      backgroundColor: 'rgba(255, 255, 255, 0.78)',
    },
  },
});

const MINIMAL_CATEGORY_SECTIONS: Array<{
  category: OpnModuleCategory;
  label: string;
  labelEn: string;
}> = [
  { category: 'core', label: 'Módulos Principais', labelEn: 'Core Server Roles' },
  { category: 'system-program', label: 'Recursos do Sistema', labelEn: 'System Tools' },
  { category: 'infra-support', label: 'Sistema & Suporte', labelEn: 'Administration & Support' },
];

const RECOMMENDED_IDS: OpnModuleId[] = [
  'dashboard',
  'system',
  'network',
  'security',
];

export function StartMenu({
  menuRef,
  username = 'opnserver',
  menuStyle = 'standard',
  desktopShortcutIds,
  pinnedModules,
  onSelectModule,
  onSendToDesktop,
  onPinToTaskbar,
  onLockScreen,
  onSwitchUser,
  onPowerAction,
}: StartMenuProps) {
  const styles = useStyles();
  const { language, t } = useI18n();
  const [search, setSearch] = useState('');
  const [showAllApps, setShowAllApps] = useState(false);
  const [pendingPowerAction, setPendingPowerAction] = useState<
    'restart' | 'shutdown' | null
  >(null);
  const [avatarUrl, setAvatarUrl] = useState('');
  const displayUsername = username.replace(/^\.\\/, '') || 'opnserver';

  useEffect(() => {
    let cancelled = false;
    fetchAppearanceSettings(username)
      .then((res) => {
        if (!cancelled) {
          setAvatarUrl(res.avatarUrl ?? '');
        }
      })
      .catch(() => {});

    const handleAvatarChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ avatarUrl?: string }>).detail;
      if (typeof detail?.avatarUrl === 'string') {
        setAvatarUrl(detail.avatarUrl);
      }
    };
    window.addEventListener('opnserver:avatar-changed', handleAvatarChanged);
    return () => {
      cancelled = true;
      window.removeEventListener('opnserver:avatar-changed', handleAvatarChanged);
    };
  }, [username]);

  const query = search.trim().toLowerCase();
  const isSearching = query.length > 0;

  const filteredModules = useMemo(() => {
    const base = [...OPN_MODULES].sort((a, b) =>
      getModuleTitle(a, language).localeCompare(getModuleTitle(b, language), language)
    );
    if (!query) {
      return base;
    }
    return base.filter(
      (mod) =>
        getModuleTitle(mod, language).toLowerCase().includes(query) ||
        getModuleDescription(mod, language).toLowerCase().includes(query)
    );
  }, [query, language]);

  const recommendedModules = useMemo(
    () =>
      RECOMMENDED_IDS.map((id) => OPN_MODULES.find((m) => m.id === id)).filter(
        (m): m is OpnModuleDefinition => Boolean(m)
      ),
    []
  );

  function wrapWithContextMenu(mod: OpnModuleDefinition, trigger: ReactElement) {
    const isOnDesktop = desktopShortcutIds.includes(mod.id);
    const isPinned = pinnedModules.includes(mod.id);

    return (
      <Menu key={mod.id} openOnContext>
        <MenuTrigger disableButtonEnhancement>{trigger}</MenuTrigger>
        <MenuPopover>
          <MenuList>
            <MenuItem
              icon={<Desktop20Regular />}
              disabled={isOnDesktop}
              onClick={() => onSendToDesktop(mod.id)}
            >
              {isOnDesktop
                ? t('Already on desktop', 'Já está na área de trabalho')
                : t('Send to desktop', 'Enviar para a área de trabalho')}
            </MenuItem>
            <MenuItem
              icon={<Pin20Regular />}
              disabled={isPinned}
              onClick={() => onPinToTaskbar(mod.id)}
            >
              {isPinned
                ? t('Already pinned to taskbar', 'Já fixado na barra de tarefas')
                : t('Pin to taskbar', 'Fixar na barra de tarefas')}
            </MenuItem>
          </MenuList>
        </MenuPopover>
      </Menu>
    );
  }

  const isMinimal = menuStyle === 'minimal';

  return (
    <div
      ref={menuRef}
      className={mergeClasses(
        styles.container,
        isMinimal && styles.containerMinimal
      )}
      role="menu"
      aria-label={t('OPNServer Start Menu', 'Menu Iniciar OPNServer')}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        className={mergeClasses(
          styles.searchHeader,
          isMinimal && styles.searchHeaderMinimal
        )}
      >
        <Input
          className={styles.searchInput}
          appearance="outline"
          contentBefore={<Search20Regular />}
          placeholder={
            isMinimal
              ? t('Filter modules...', 'Filtrar módulos...')
              : t('Type here to search', 'Digite aqui para pesquisar')
          }
          value={search}
          onChange={(_, data) => setSearch(data.value)}
          autoFocus
        />
      </div>

      <div className={mergeClasses(styles.body, isMinimal && styles.bodyMinimal)}>

        {isMinimal ? (
          <div className={styles.minimalCategoryList}>
            {MINIMAL_CATEGORY_SECTIONS.map((section) => {
              const items = getModulesByCategory(section.category).filter(
                (mod) =>
                  !isSearching ||
                  getModuleTitle(mod, language).toLowerCase().includes(query) ||
                  getModuleDescription(mod, language).toLowerCase().includes(query)
              );
              if (items.length === 0) {
                return null;
              }
              return (
                <div key={section.category} className={styles.minimalCategoryGroup}>
                  <span className={styles.minimalCategoryLabel}>
                    {language === 'pt-BR' ? section.label : section.labelEn}
                  </span>
                  {items.map((mod) =>
                    wrapWithContextMenu(
                      mod,
                      <button
                        type="button"
                        role="menuitem"
                        className={styles.minimalItem}
                        onClick={() => onSelectModule(mod.id)}
                      >
                        <ModuleIcon module={mod} size={20} />
                        <Text size={200} weight="medium">
                          {getModuleTitle(mod, language)}
                        </Text>
                      </button>
                    )
                  )}
                </div>
              );
            })}
            {isSearching && filteredModules.length === 0 && (
              <Text
                size={200}
                style={{
                  padding: tokens.spacingVerticalM,
                  textAlign: 'center',
                  color: tokens.colorNeutralForeground3,
                }}
              >
                {t('No modules found.', 'Nenhum módulo encontrado.')}
              </Text>
            )}
          </div>
        ) : isSearching || showAllApps ? (
          <>
            <div className={styles.sectionHeader}>
              <Text weight="semibold" size={300}>
                {isSearching
                  ? t('Results', 'Resultados')
                  : t('All apps', 'Todos os aplicativos')}
              </Text>
              {!isSearching && (
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<ChevronLeft16Regular />}
                  onClick={() => setShowAllApps(false)}
                >
                  {t('Back', 'Voltar')}
                </Button>
              )}
            </div>

            <div className={styles.allAppsList}>
              {filteredModules.map((mod) =>
                wrapWithContextMenu(
                  mod,
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.recommendedItem}
                    onClick={() => onSelectModule(mod.id)}
                  >
                    <ModuleIcon module={mod} size={24} />
                    <div className={styles.recommendedText}>
                      <Text weight="semibold" size={200}>
                        {getModuleTitle(mod, language)}
                      </Text>
                      <Text size={100} className={styles.recommendedDesc}>
                        {getModuleDescription(mod, language)}
                      </Text>
                    </div>
                  </button>
                )
              )}
              {filteredModules.length === 0 && (
                <Text
                  size={200}
                  style={{
                    padding: tokens.spacingVerticalM,
                    textAlign: 'center',
                    color: tokens.colorNeutralForeground3,
                  }}
                >
                  {t('No modules found.', 'Nenhum módulo encontrado.')}
                </Text>
              )}
            </div>
          </>
        ) : (
          <>
            <div className={styles.sectionHeader}>
              <Text weight="semibold" size={300}>
                {t('Pinned', 'Fixados')}
              </Text>
              <Button
                size="small"
                appearance="outline"
                icon={<ChevronRight16Regular />}
                iconPosition="after"
                onClick={() => setShowAllApps(true)}
              >
                {t('All apps', 'Todos os aplicativos')}
              </Button>
            </div>

            <div className={styles.pinnedGrid}>
              {OPN_MODULES.map((mod) =>
                wrapWithContextMenu(
                  mod,
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.pinnedTile}
                    onClick={() => onSelectModule(mod.id)}
                  >
                    <ModuleIcon module={mod} size={36} />
                    <span className={styles.tileLabel}>{getModuleTitle(mod, language)}</span>
                  </button>
                )
              )}
            </div>

            <div className={styles.sectionHeader}>
              <Text weight="semibold" size={300}>
                {t('Quick access', 'Acesso rápido')}
              </Text>
            </div>

            <div className={styles.recommendedGrid}>
              {recommendedModules.map((mod) =>
                wrapWithContextMenu(
                  mod,
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.recommendedItem}
                    onClick={() => onSelectModule(mod.id)}
                  >
                    <ModuleIcon module={mod} size={24} />
                    <div className={styles.recommendedText}>
                      <Text weight="semibold" size={200}>
                        {getModuleTitle(mod, language)}
                      </Text>
                      <Text size={100} className={styles.recommendedDesc}>
                        {getModuleDescription(mod, language)}
                      </Text>
                    </div>
                  </button>
                )
              )}
            </div>
          </>
        )}
      </div>

      <div className={styles.footer}>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <button
              type="button"
              className={styles.profileButton}
              aria-label={t('User options', 'Opções do usuário')}
            >
              {avatarUrl ? (
                <Avatar
                  name={displayUsername}
                  size={28}
                  image={{ src: avatarUrl }}
                />
              ) : (
                <span
                  aria-hidden="true"
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    backgroundColor: '#e2e8f0',
                    border: '1px solid rgba(15, 23, 42, 0.12)',
                    color: '#475569',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Person20Filled style={{ width: '18px', height: '18px' }} />
                </span>
              )}
              <Text size={200} weight="semibold">
                {displayUsername}
              </Text>
            </button>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuItem
                icon={<LockClosed20Regular />}
                onClick={() => onLockScreen?.()}
              >
                {t('Lock screen', 'Bloquear tela')}
              </MenuItem>
              <MenuItem
                icon={<PersonSwap20Regular />}
                onClick={() => onSwitchUser?.()}
              >
                {t('Switch user', 'Trocar usuário')}
              </MenuItem>
              <MenuItem
                icon={<SignOut20Regular />}
                onClick={() => onSwitchUser?.()}
              >
                {t('Sign out', 'Sair da sessão')}
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>

        <div className={styles.footerActions}>
          <button
            type="button"
            className={styles.powerButton}
            aria-label={t('System settings', 'Configurações do sistema')}
            title={t('System settings', 'Configurações do sistema')}
            onClick={() => onSelectModule('system')}
          >
            <Settings20Regular />
          </button>

          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <button
                type="button"
                className={styles.powerButton}
                aria-label={t('Power options', 'Opções de energia do servidor')}
                title={t('Shut down or restart server', 'Desligar ou reiniciar servidor')}
              >
                <Power20Regular />
              </button>
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                <MenuItem
                  icon={<ArrowClockwise20Regular />}
                  onClick={() => setPendingPowerAction('restart')}
                >
                  {t('Restart server', 'Reiniciar servidor')}
                </MenuItem>
                <MenuItem
                  icon={<Power20Regular />}
                  onClick={() => setPendingPowerAction('shutdown')}
                >
                  {t('Shut down server', 'Desligar servidor')}
                </MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>
        </div>
      </div>

      <Dialog
        open={pendingPowerAction !== null}
        onOpenChange={(_, data) => {
          if (!data.open) {
            setPendingPowerAction(null);
          }
        }}
      >
        <DialogSurface onClick={(event) => event.stopPropagation()}>
          <DialogBody>
            <DialogTitle>
              {pendingPowerAction === 'shutdown'
                ? t('Confirm server shutdown', 'Confirmar desligamento do servidor')
                : t('Confirm server restart', 'Confirmar reinicialização do servidor')}
            </DialogTitle>
            <DialogContent>
              {pendingPowerAction === 'shutdown'
                ? t(
                    'This operation will stop OPNServer services and shut down Ubuntu Server 26.04.',
                    'Esta operação encerrará os serviços do OPNServer e desligará o servidor Ubuntu Server 26.04.'
                  )
                : t(
                    'This operation will restart Ubuntu Server 26.04 and temporarily interrupt services.',
                    'Esta operação reiniciará o servidor Ubuntu Server 26.04 e interromperá temporariamente os serviços.'
                  )}
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setPendingPowerAction(null)}
              >
                {t('Cancel', 'Cancelar')}
              </Button>
              <Button
                appearance="primary"
                onClick={() => {
                  if (pendingPowerAction) {
                    onPowerAction?.(pendingPowerAction);
                  }
                  setPendingPowerAction(null);
                }}
              >
                {t('Confirm', 'Confirmar')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
