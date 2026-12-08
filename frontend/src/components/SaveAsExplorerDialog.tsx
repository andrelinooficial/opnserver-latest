import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Input,
  Spinner,
  makeStyles,
} from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  ArrowUp20Regular,
  Desktop20Regular,
  Document20Regular,
  FolderAdd20Regular,
  HardDrive20Regular,
} from '@fluentui/react-icons';
import {
  createExplorerFolder,
  fetchExplorerDirectory,
  fetchLinuxDisks,
  fetchUserFolder,
  type ExplorerEntry,
  type LinuxDiskInfo,
  type UserFolderKey,
} from '../services/explorerService';
import { useI18n } from '../i18n/I18nContext';

export interface SaveAsExplorerDialogProps {
  open: boolean;
  mode: 'save' | 'open';
  username?: string;
  initialFileName?: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (fullPath: string) => void;
}

const QUICK_FOLDERS: Array<{ key: UserFolderKey; label: string }> = [
  { key: 'desktop', label: 'Área de Trabalho' },
  { key: 'documents', label: 'Documentos' },
  { key: 'downloads', label: 'Downloads' },
  { key: 'pictures', label: 'Imagens' },
  { key: 'videos', label: 'Vídeos' },
];

const useStyles = makeStyles({
  surface: {
    width: '720px',
    maxWidth: '94vw',
    padding: '12px 14px',
    borderRadius: '6px',
  },
  title: {
    fontSize: '14px',
    fontWeight: 600,
    marginBottom: '8px',
  },
  topBar: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    marginBottom: '8px',
  },
  addressBox: {
    flex: 1,
    height: '28px',
    display: 'flex',
    alignItems: 'center',
    padding: '0 10px',
    border: '1px solid #D1D5DB',
    borderRadius: '4px',
    backgroundColor: '#FFFFFF',
    fontSize: '12px',
    color: '#111827',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  splitArea: {
    display: 'flex',
    height: '300px',
    border: '1px solid #D1D5DB',
    borderRadius: '4px',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  sidebar: {
    width: '185px',
    borderRight: '1px solid #E5E7EB',
    backgroundColor: '#F9FAFB',
    padding: '6px 4px',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    flexShrink: 0,
  },
  sidebarSection: {
    fontSize: '11px',
    fontWeight: 600,
    color: '#6B7280',
    padding: '4px 8px 2px',
  },
  sidebarBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    width: '100%',
    height: '26px',
    padding: '0 8px',
    border: 'none',
    borderRadius: '3px',
    backgroundColor: 'transparent',
    color: '#111827',
    fontSize: '12px',
    cursor: 'pointer',
    textAlign: 'left',
    ':hover': {
      backgroundColor: '#E5F3FF',
    },
  },
  sidebarBtnActive: {
    backgroundColor: '#CCE8FF',
  },
  listArea: {
    flex: 1,
    overflowY: 'auto',
    padding: '4px 0',
    backgroundColor: '#FFFFFF',
  },
  entryRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    width: '100%',
    height: '26px',
    padding: '0 10px',
    border: 'none',
    backgroundColor: 'transparent',
    color: '#111827',
    fontSize: '12px',
    cursor: 'pointer',
    textAlign: 'left',
    ':hover': {
      backgroundColor: '#E5F3FF',
    },
  },
  entryRowSelected: {
    backgroundColor: '#CCE8FF',
  },
  entryName: {
    flex: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  entryType: {
    fontSize: '11px',
    color: '#6B7280',
    flexShrink: 0,
  },
  footerForm: {
    marginTop: '10px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  formRow: {
    display: 'grid',
    gridTemplateColumns: '64px 1fr 180px',
    alignItems: 'center',
    gap: '8px',
    fontSize: '12px',
  },
  actionsRow: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
    marginTop: '4px',
  },
  errorText: {
    fontSize: '12px',
    color: '#B91C1C',
  },
});

function FolderIconSmall() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h4.8l1.2 1.5H14.5v8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <path d="M1.5 5.2h13v7.8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
    </svg>
  );
}

export function SaveAsExplorerDialog({
  open,
  mode,
  username,
  initialFileName = 'Sem título.txt',
  busy = false,
  onClose,
  onConfirm,
}: SaveAsExplorerDialogProps) {
  const styles = useStyles();
  const { t } = useI18n();
  const [activeQuickKey, setActiveQuickKey] = useState<UserFolderKey | null>('documents');
  const [currentPath, setCurrentPath] = useState<string>('');
  const [entries, setEntries] = useState<ExplorerEntry[]>([]);
  const [disks, setDisks] = useState<LinuxDiskInfo[]>([]);
  const [selectedEntryPath, setSelectedEntryPath] = useState<string | null>(null);
  const [fileNameInput, setFileNameInput] = useState(initialFileName);
  const [fileFilter, setFileFilter] = useState<'txt' | 'all'>('txt');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDirectory = useCallback(async (path: string) => {
    setLoading(true);
    setError(null);
    setSelectedEntryPath(null);
    setActiveQuickKey(null);
    try {
      const res = await fetchExplorerDirectory(path || '/');
      setCurrentPath(res.currentPath);
      setEntries(res.entries);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível abrir o diretório.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadQuickFolder = useCallback(
    async (key: UserFolderKey) => {
      setLoading(true);
      setError(null);
      setSelectedEntryPath(null);
      setActiveQuickKey(key);
      try {
        const res = await fetchUserFolder(key, username);
        setCurrentPath(res.currentPath);
        setEntries(res.entries);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar a pasta pessoal.'
        );
      } finally {
        setLoading(false);
      }
    },
    [username]
  );

  useEffect(() => {
    if (!open) return;
    const baseName = initialFileName && initialFileName !== 'Sem título'
      ? initialFileName
      : 'Sem título.txt';
    setFileNameInput(baseName);
    setError(null);
    void loadQuickFolder('documents');
    void fetchLinuxDisks()
      .then(setDisks)
      .catch(() => setDisks([]));
  }, [open, initialFileName, loadQuickFolder]);

  const handleGoUp = () => {
    if (!currentPath || currentPath === '/') return;
    const parts = currentPath.split('/').filter(Boolean);
    parts.pop();
    const parent = parts.length === 0 ? '/' : `/${parts.join('/')}`;
    void loadDirectory(parent);
  };

  const handleCreateFolder = async () => {
    if (!currentPath) return;
    const folderName = window.prompt(
      t('New folder name:', 'Nome da nova pasta:'),
      t('New folder', 'Nova pasta')
    );
    if (!folderName || !folderName.trim()) return;
    setLoading(true);
    setError(null);
    try {
      await createExplorerFolder({
        parentPath: currentPath,
        folderName: folderName.trim(),
      });
      window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
      await loadDirectory(currentPath);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('Could not create folder.', 'Não foi possível criar a pasta.')
      );
      setLoading(false);
    }
  };

  const handleConfirm = () => {
    if (!currentPath) return;
    const rawName = fileNameInput.trim();
    if (!rawName) return;

    if (rawName.startsWith('/')) {
      onConfirm(rawName);
      return;
    }

    const finalName =
      mode === 'save' && fileFilter === 'txt' && !rawName.includes('.')
        ? `${rawName}.txt`
        : rawName;
    const sep = currentPath.endsWith('/') ? '' : '/';
    onConfirm(`${currentPath}${sep}${finalName}`);
  };

  const visibleEntries = entries.filter((entry) => {
    if (entry.isDirectory) return true;
    if (fileFilter === 'all') return true;
    return entry.name.toLowerCase().endsWith('.txt');
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(_e, data) => {
        if (!data.open && !busy) onClose();
      }}
    >
      <DialogSurface className={styles.surface}>
        <DialogBody>
          <DialogTitle className={styles.title}>
            {mode === 'save' ? 'Salvar como' : 'Abrir arquivo'}
          </DialogTitle>
          <DialogContent>
            {/* Barra superior de navegação */}
            <div className={styles.topBar}>
              <Button
                size="small"
                appearance="subtle"
                icon={<ArrowUp20Regular />}
                title="Um nível acima"
                disabled={!currentPath || currentPath === '/' || loading}
                onClick={handleGoUp}
              />
              <div className={styles.addressBox} title={currentPath}>
                {currentPath || 'Carregando...'}
              </div>
              {mode === 'save' && (
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<FolderAdd20Regular />}
                  title={t('New folder', 'Nova pasta')}
                  disabled={!currentPath || loading}
                  onClick={() => void handleCreateFolder()}
                />
              )}
              <Button
                size="small"
                appearance="subtle"
                icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
                title="Atualizar"
                disabled={!currentPath || loading}
                onClick={() => void loadDirectory(currentPath)}
              />
            </div>

            {/* Área dividida: pastas à esquerda + conteúdo à direita */}
            <div className={styles.splitArea}>
              <aside className={styles.sidebar}>
                <div className={styles.sidebarSection}>Acesso rápido</div>
                {QUICK_FOLDERS.map((folder) => (
                  <button
                    key={folder.key}
                    type="button"
                    className={`${styles.sidebarBtn} ${
                      activeQuickKey === folder.key ? styles.sidebarBtnActive : ''
                    }`}
                    onClick={() => void loadQuickFolder(folder.key)}
                  >
                    <FolderIconSmall />
                    <span>{folder.label}</span>
                  </button>
                ))}

                <div className={styles.sidebarSection} style={{ marginTop: '6px' }}>
                  Este Computador
                </div>
                <button
                  type="button"
                  className={`${styles.sidebarBtn} ${
                    !activeQuickKey && currentPath === '/' ? styles.sidebarBtnActive : ''
                  }`}
                  onClick={() => void loadDirectory('/')}
                >
                  <Desktop20Regular style={{ width: '16px', height: '16px', flexShrink: 0 }} />
                  <span>Raiz (/)</span>
                </button>
                {disks.map((disk) => (
                  <button
                    key={disk.mountpoint}
                    type="button"
                    className={`${styles.sidebarBtn} ${
                      !activeQuickKey && currentPath === disk.mountpoint
                        ? styles.sidebarBtnActive
                        : ''
                    }`}
                    onClick={() => void loadDirectory(disk.mountpoint)}
                  >
                    <HardDrive20Regular style={{ width: '16px', height: '16px', flexShrink: 0 }} />
                    <span>{disk.mountpoint}</span>
                  </button>
                ))}
              </aside>

              <div className={styles.listArea}>
                {visibleEntries.map((entry) => {
                  const isSelected = selectedEntryPath === entry.path;
                  return (
                    <button
                      key={entry.path}
                      type="button"
                      className={`${styles.entryRow} ${
                        isSelected ? styles.entryRowSelected : ''
                      }`}
                      onClick={() => {
                        setSelectedEntryPath(entry.path);
                        if (!entry.isDirectory) {
                          setFileNameInput(entry.name);
                        }
                      }}
                      onDoubleClick={() => {
                        if (entry.isDirectory) {
                          void loadDirectory(entry.path);
                        } else if (mode === 'open') {
                          onConfirm(entry.path);
                        } else {
                          setFileNameInput(entry.name);
                          onConfirm(entry.path);
                        }
                      }}
                    >
                      {entry.isDirectory ? (
                        <FolderIconSmall />
                      ) : (
                        <Document20Regular
                          style={{ width: '16px', height: '16px', color: '#475569', flexShrink: 0 }}
                        />
                      )}
                      <span className={styles.entryName}>{entry.name}</span>
                      <span className={styles.entryType}>
                        {entry.isDirectory ? 'Pasta' : 'Arquivo'}
                      </span>
                    </button>
                  );
                })}
                {!loading && visibleEntries.length === 0 && (
                  <div style={{ padding: '14px', fontSize: '12px', color: '#6B7280' }}>
                    Nenhum item correspondente nesta pasta.
                  </div>
                )}
              </div>
            </div>

            {/* Barra inferior estilo Windows (Nome + Tipo + Salvar/Cancelar) */}
            <div className={styles.footerForm}>
              <div className={styles.formRow}>
                <label htmlFor="opn-save-as-name">Nome:</label>
                <Input
                  id="opn-save-as-name"
                  size="small"
                  value={fileNameInput}
                  onChange={(_e, data) => setFileNameInput(data.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && fileNameInput.trim() && !busy) {
                      handleConfirm();
                    }
                  }}
                />
                <select
                  aria-label="Tipo de arquivo"
                  value={fileFilter}
                  onChange={(e) => setFileFilter(e.target.value as 'txt' | 'all')}
                  style={{
                    height: '26px',
                    fontSize: '12px',
                    border: '1px solid #D1D5DB',
                    borderRadius: '4px',
                    padding: '0 6px',
                    backgroundColor: '#FFFFFF',
                  }}
                >
                  <option value="txt">Documentos de texto (*.txt)</option>
                  <option value="all">Todos os arquivos (*.*)</option>
                </select>
              </div>

              {error && <div className={styles.errorText}>{error}</div>}

              <div className={styles.actionsRow}>
                <Button
                  appearance="primary"
                  size="small"
                  disabled={busy || loading || !fileNameInput.trim() || !currentPath}
                  onClick={handleConfirm}
                >
                  {busy
                    ? 'Processando...'
                    : mode === 'save'
                      ? 'Salvar'
                      : 'Abrir'}
                </Button>
                <Button
                  appearance="secondary"
                  size="small"
                  disabled={busy}
                  onClick={onClose}
                >
                  Cancelar
                </Button>
              </div>
            </div>
          </DialogContent>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
