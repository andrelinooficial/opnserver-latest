import { useEffect, useState } from 'react';
import {
  Button,
  Checkbox,
  Spinner,
  makeStyles,
} from '@fluentui/react-components';
import {
  Dismiss16Regular,
  LockClosed16Regular,
  Person16Regular,
  People16Regular,
} from '@fluentui/react-icons';
import {
  fetchExplorerEntryProperties,
  type ExplorerEntryPropertiesResponse,
} from '../services/explorerService';
import { useI18n } from '../i18n/I18nContext';
import { Win11FolderIcon } from './Win11FolderIcon';
import { Win11TextFileIcon } from './Win11TextFileIcon';

interface EntryPropertiesWindowProps {
  targetPath: string | null;
  onClose: () => void;
}

type PropertiesTab = 'general' | 'security' | 'details';
type PrincipalRole = 'owner' | 'group' | 'others';

const useStyles = makeStyles({
  window: {
    position: 'fixed',
    zIndex: 945,
    width: 'min(386px, calc(100vw - 24px))',
    backgroundColor: '#f0f0f0',
    border: '1px solid #a0a0a0',
    borderRadius: '6px',
    boxShadow: '0 14px 36px rgba(15, 23, 42, 0.25)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    fontSize: '12px',
    color: '#111827',
  },
  titleBar: {
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 4px 0 10px',
    backgroundColor: '#f5f5f5',
    userSelect: 'none',
    cursor: 'default',
  },
  titleLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    minWidth: 0,
    flex: 1,
  },
  titleText: {
    fontSize: '12px',
    fontWeight: 400,
    color: '#374151',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  tabsBar: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '2px',
    padding: '8px 10px 0',
    backgroundColor: '#f0f0f0',
  },
  tabBtn: {
    height: '22px',
    padding: '0 10px',
    border: '1px solid #d9d9d9',
    borderBottom: 'none',
    backgroundColor: '#f5f5f5',
    color: '#374151',
    fontSize: '12px',
    cursor: 'pointer',
    borderTopLeftRadius: '2px',
    borderTopRightRadius: '2px',
  },
  tabBtnActive: {
    backgroundColor: '#ffffff',
    color: '#111827',
    height: '24px',
    position: 'relative',
    top: '1px',
    zIndex: 2,
    borderBottom: '1px solid #ffffff',
  },
  tabBody: {
    margin: '0 10px',
    padding: '16px 14px 14px',
    backgroundColor: '#ffffff',
    border: '1px solid #d9d9d9',
    minHeight: '380px',
    maxHeight: '460px',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  heroRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
  },
  nameBox: {
    flex: 1,
    padding: '4px 7px',
    border: '1px solid #7a7a7a',
    backgroundColor: '#ffffff',
    borderRadius: '1px',
    fontSize: '12px',
    color: '#111827',
    wordBreak: 'break-word',
  },
  divider: {
    height: '1px',
    backgroundColor: '#d9d9d9',
    margin: '0',
  },
  propGrid: {
    display: 'grid',
    gridTemplateColumns: '104px 1fr',
    rowGap: '8px',
    columnGap: '10px',
    alignItems: 'start',
  },
  propLabel: {
    color: '#111827',
  },
  propValue: {
    color: '#111827',
    wordBreak: 'break-word',
  },
  attrCol: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
  },
  securityList: {
    border: '1px solid #d1d5db',
    borderRadius: '2px',
    overflow: 'hidden',
  },
  securityRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    width: '100%',
    padding: '6px 8px',
    border: 'none',
    backgroundColor: '#ffffff',
    textAlign: 'left',
    fontSize: '12px',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#eff6ff',
    },
  },
  securityRowActive: {
    backgroundColor: '#cce8ff',
    ':hover': {
      backgroundColor: '#cce8ff',
    },
  },
  permTable: {
    width: '100%',
    borderCollapse: 'collapse',
    border: '1px solid #d1d5db',
    fontSize: '12px',
  },
  permTh: {
    textAlign: 'left',
    padding: '4px 8px',
    backgroundColor: '#f9fafb',
    borderBottom: '1px solid #e5e7eb',
    fontWeight: 500,
    color: '#4b5563',
  },
  permTd: {
    padding: '4px 8px',
    borderBottom: '1px solid #f3f4f6',
  },
  detailsTable: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '12px',
  },
  detailsTdLabel: {
    width: '125px',
    padding: '5px 6px',
    color: '#4b5563',
    borderBottom: '1px solid #f3f4f6',
    verticalAlign: 'top',
  },
  detailsTdValue: {
    padding: '5px 6px',
    color: '#111827',
    borderBottom: '1px solid #f3f4f6',
    wordBreak: 'break-word',
  },
  footer: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
    padding: '10px',
    backgroundColor: '#f0f0f0',
  },
  winBtn: {
    minWidth: '74px',
    height: '24px',
    padding: '0 12px',
    fontSize: '12px',
    border: '1px solid #adadad',
    borderRadius: '2px',
    backgroundColor: '#e1e1e1',
    color: '#111827',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#e5f1fb',
      borderTopColor: '#0078d7',
      borderRightColor: '#0078d7',
      borderBottomColor: '#0078d7',
      borderLeftColor: '#0078d7',
    },
  },
});

function formatSizeDetailed(
  bytes: number,
  isPt: boolean
): string {
  const exact = bytes.toLocaleString(isPt ? 'pt-BR' : 'en-US');
  if (bytes < 1024) {
    return `${exact} bytes`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB (${exact} bytes)`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB (${exact} bytes)`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB (${exact} bytes)`;
}

function parseRwxTriple(permString: string, role: PrincipalRole) {
  const offset = role === 'owner' ? 1 : role === 'group' ? 4 : 7;
  const slice = permString.slice(offset, offset + 3);
  return {
    read: slice[0] === 'r',
    write: slice[1] === 'w',
    execute: slice[2] !== '-' && Boolean(slice[2]),
  };
}

export function EntryPropertiesWindow({
  targetPath,
  onClose,
}: EntryPropertiesWindowProps) {
  const styles = useStyles();
  const { isPt, t } = useI18n();
  const [tab, setTab] = useState<PropertiesTab>('general');
  const [selectedRole, setSelectedRole] = useState<PrincipalRole>('owner');
  const [propsData, setPropsData] =
    useState<ExplorerEntryPropertiesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState({ x: 200, y: 90 });
  const [drag, setDrag] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (!targetPath) return;
    setTab('general');
    setSelectedRole('owner');
    const baseWidth = Math.min(410, window.innerWidth - 24);
    const baseX = Math.max(12, Math.round((window.innerWidth - baseWidth) / 2));
    const baseY = Math.max(24, Math.round((window.innerHeight - 460) / 2));
    setPos({ x: baseX, y: baseY });

    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchExplorerEntryProperties(targetPath)
      .then((res) => {
        if (!cancelled) {
          setPropsData(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPropsData(null);
          setError(
            err instanceof Error
              ? err.message
              : t(
                  'Could not load properties.',
                  'Não foi possível carregar as propriedades.'
                )
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [targetPath, t]);

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const nextX = Math.max(
        8,
        Math.min(window.innerWidth - 160, drag.origX + (e.clientX - drag.startX))
      );
      const nextY = Math.max(
        8,
        Math.min(window.innerHeight - 80, drag.origY + (e.clientY - drag.startY))
      );
      setPos({ x: nextX, y: nextY });
    };
    const onUp = () => setDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [drag]);

  if (!targetPath) {
    return null;
  }

  const displayName = propsData?.name ?? targetPath.split('/').filter(Boolean).pop() ?? targetPath;
  const formatDateTime = (iso?: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(isPt ? 'pt-BR' : 'en-US', {
      dateStyle: 'full',
      timeStyle: 'medium',
    });
  };

  const getTypeLabel = (data: ExplorerEntryPropertiesResponse) => {
    if (data.isDirectory) {
      return t('File folder', 'Pasta de arquivos');
    }
    const ext = data.extension;
    if (ext === '.txt') return t('Text Document (.txt)', 'Documento de Texto (.txt)');
    if (ext === '.iso') return t('Disc Image File (.iso)', 'Arquivo de Imagem de Disco (.iso)');
    if (ext === '.img') return t('Disc Image (.img)', 'Imagem de Disco (.img)');
    if (ext === '.log') return t('Log File (.log)', 'Arquivo de Log (.log)');
    if (ext === '.json') return t('JSON File (.json)', 'Arquivo JSON (.json)');
    if (ext === '.conf' || ext === '.cfg') return t('Configuration File', 'Arquivo de Configuração');
    if (ext) return `${ext.replace('.', '').toUpperCase()} ${t('File', 'Arquivo')} (${ext})`;
    return t('File', 'Arquivo');
  };

  const rolePerms = propsData
    ? parseRwxTriple(propsData.permissionsString, selectedRole)
    : { read: false, write: false, execute: false };

  const titleText = t(`${displayName} Properties`, `Propriedades de ${displayName}`);

  return (
    <div
      role="dialog"
      aria-label={titleText}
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
        <div className={styles.titleLeft}>
          {propsData?.isDirectory ? (
            <Win11FolderIcon size={16} />
          ) : (
            <Win11TextFileIcon size={16} />
          )}
          <span className={styles.titleText}>{titleText}</span>
        </div>
        <Button
          appearance="subtle"
          size="small"
          icon={<Dismiss16Regular />}
          aria-label={t('Close', 'Fechar')}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
        />
      </div>

      <div className={styles.tabsBar}>
        <button
          type="button"
          className={`${styles.tabBtn} ${tab === 'general' ? styles.tabBtnActive : ''}`}
          onClick={() => setTab('general')}
        >
          {t('General', 'Geral')}
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${tab === 'security' ? styles.tabBtnActive : ''}`}
          onClick={() => setTab('security')}
        >
          {t('Security', 'Segurança')}
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${tab === 'details' ? styles.tabBtnActive : ''}`}
          onClick={() => setTab('details')}
        >
          {t('Details', 'Detalhes')}
        </button>
      </div>

      <div className={styles.tabBody}>
        {loading ? (
          <Spinner size="small" label={t('Loading properties...', 'Carregando propriedades...')} />
        ) : error ? (
          <div style={{ color: '#b91c1c' }}>{error}</div>
        ) : propsData ? (
          <>
            {tab === 'general' && (
              <>
                <div className={styles.heroRow}>
                  {propsData.isDirectory ? (
                    <Win11FolderIcon size={36} />
                  ) : (
                    <Win11TextFileIcon size={36} />
                  )}
                  <div className={styles.nameBox}>{propsData.name}</div>
                </div>

                <div className={styles.divider} />

                <div className={styles.propGrid}>
                  <span className={styles.propLabel}>{t('Type:', 'Tipo:')}</span>
                  <span className={styles.propValue}>{getTypeLabel(propsData)}</span>

                  <span className={styles.propLabel}>{t('Location:', 'Local:')}</span>
                  <span className={styles.propValue}>{propsData.parentDir}</span>

                  <span className={styles.propLabel}>{t('Size:', 'Tamanho:')}</span>
                  <span className={styles.propValue}>
                    {formatSizeDetailed(propsData.sizeBytes, isPt)}
                  </span>

                  <span className={styles.propLabel}>
                    {t('Size on disk:', 'Tamanho em disco:')}
                  </span>
                  <span className={styles.propValue}>
                    {formatSizeDetailed(propsData.sizeOnDiskBytes, isPt)}
                  </span>

                  {propsData.isDirectory && (
                    <>
                      <span className={styles.propLabel}>{t('Contains:', 'Contém:')}</span>
                      <span className={styles.propValue}>
                        {t(
                          `${propsData.containsFiles} Files, ${propsData.containsFolders} Folders`,
                          `${propsData.containsFiles} Arquivos, ${propsData.containsFolders} Pastas`
                        )}
                      </span>
                    </>
                  )}
                </div>

                <div className={styles.divider} />

                <div className={styles.propGrid}>
                  <span className={styles.propLabel}>{t('Created:', 'Criado em:')}</span>
                  <span className={styles.propValue}>{formatDateTime(propsData.createdAt)}</span>

                  <span className={styles.propLabel}>{t('Modified:', 'Modificado em:')}</span>
                  <span className={styles.propValue}>{formatDateTime(propsData.modifiedAt)}</span>

                  <span className={styles.propLabel}>{t('Accessed:', 'Acessado em:')}</span>
                  <span className={styles.propValue}>{formatDateTime(propsData.accessedAt)}</span>
                </div>

                <div className={styles.divider} />

                <div className={styles.propGrid}>
                  <span className={styles.propLabel}>{t('Attributes:', 'Atributos:')}</span>
                  <div className={styles.attrCol}>
                    <Checkbox
                      checked={propsData.readOnly}
                      disabled
                      label={
                        propsData.isDirectory
                          ? t('Read-only (Only applies to files in folder)', 'Somente leitura (arquivos da pasta)')
                          : t('Read-only', 'Somente leitura')
                      }
                    />
                    <Checkbox
                      checked={propsData.hidden}
                      disabled
                      label={t('Hidden', 'Oculto')}
                    />
                  </div>
                </div>
              </>
            )}

            {tab === 'security' && (
              <>
                <div>
                  <div style={{ color: '#4b5563', marginBottom: '2px' }}>
                    {t('Object name:', 'Nome do objeto:')}
                  </div>
                  <div style={{ wordBreak: 'break-all', fontWeight: 500 }}>
                    {propsData.path}
                  </div>
                </div>

                <div>
                  <div style={{ color: '#4b5563', marginBottom: '4px' }}>
                    {t('Group or user names:', 'Nomes de grupo ou de usuário:')}
                  </div>
                  <div className={styles.securityList}>
                    <button
                      type="button"
                      className={`${styles.securityRow} ${
                        selectedRole === 'owner' ? styles.securityRowActive : ''
                      }`}
                      onClick={() => setSelectedRole('owner')}
                    >
                      <Person16Regular />
                      <span>
                        {t('Owner', 'Proprietário')} ({propsData.owner})
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.securityRow} ${
                        selectedRole === 'group' ? styles.securityRowActive : ''
                      }`}
                      onClick={() => setSelectedRole('group')}
                    >
                      <People16Regular />
                      <span>
                        {t('Group', 'Grupo')} ({propsData.group})
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.securityRow} ${
                        selectedRole === 'others' ? styles.securityRowActive : ''
                      }`}
                      onClick={() => setSelectedRole('others')}
                    >
                      <People16Regular />
                      <span>{t('Everyone (Others)', 'Todos (Outros)')}</span>
                    </button>
                  </div>
                </div>

                <div>
                  <div style={{ color: '#4b5563', marginBottom: '4px' }}>
                    {t('Permissions:', 'Permissões:')} ({propsData.permissionsString} • {propsData.permissionsOctal})
                  </div>
                  <table className={styles.permTable}>
                    <thead>
                      <tr>
                        <th className={styles.permTh}>{t('Permission', 'Permissão')}</th>
                        <th className={styles.permTh} style={{ width: '70px' }}>{t('Allow', 'Permitir')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className={styles.permTd}>{t('Read', 'Leitura')}</td>
                        <td className={styles.permTd}>
                          <Checkbox checked={rolePerms.read} disabled />
                        </td>
                      </tr>
                      <tr>
                        <td className={styles.permTd}>{t('Write', 'Gravação')}</td>
                        <td className={styles.permTd}>
                          <Checkbox checked={rolePerms.write} disabled />
                        </td>
                      </tr>
                      <tr>
                        <td className={styles.permTd}>
                          {propsData.isDirectory
                            ? t('List folder contents', 'Listar conteúdo da pasta')
                            : t('Read & execute', 'Leitura e execução')}
                        </td>
                        <td className={styles.permTd}>
                          <Checkbox checked={rolePerms.execute} disabled />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    color: '#4b5563',
                    fontSize: '11.5px',
                    marginTop: '2px',
                  }}
                >
                  <LockClosed16Regular style={{ flexShrink: 0 }} />
                  <span>
                    {t(
                      'Samba 4 AD / Windows ACLs (acl_xattr) for SMB shares will be managed from this tab.',
                      'As ACLs do Samba 4 AD / Windows (acl_xattr) para compartilhamentos SMB serão gerenciadas nesta guia.'
                    )}
                  </span>
                </div>
              </>
            )}

            {tab === 'details' && (
              <table className={styles.detailsTable}>
                <tbody>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Name', 'Nome')}</td>
                    <td className={styles.detailsTdValue}>{propsData.name}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Type', 'Tipo')}</td>
                    <td className={styles.detailsTdValue}>{getTypeLabel(propsData)}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Format / Ext', 'Formato / Ext.')}</td>
                    <td className={styles.detailsTdValue}>
                      {propsData.extension || (propsData.isDirectory ? t('Folder', 'Pasta') : '—')}
                    </td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>MIME Type</td>
                    <td className={styles.detailsTdValue}>{propsData.mimeType}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Folder path', 'Caminho completo')}</td>
                    <td className={styles.detailsTdValue}>{propsData.path}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Owner', 'Proprietário')}</td>
                    <td className={styles.detailsTdValue}>{propsData.owner}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('Group', 'Grupo')}</td>
                    <td className={styles.detailsTdValue}>{propsData.group}</td>
                  </tr>
                  <tr>
                    <td className={styles.detailsTdLabel}>{t('POSIX Mode', 'Modo POSIX')}</td>
                    <td className={styles.detailsTdValue}>
                      {propsData.permissionsString} ({propsData.permissionsOctal})
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
          </>
        ) : null}
      </div>

      <div className={styles.footer}>
        <button type="button" className={styles.winBtn} onClick={onClose}>
          OK
        </button>
        <button type="button" className={styles.winBtn} onClick={onClose}>
          {t('Cancel', 'Cancelar')}
        </button>
        <button
          type="button"
          className={styles.winBtn}
          disabled
          style={{ color: '#6b7280', cursor: 'default' }}
        >
          {t('Apply', 'Aplicar')}
        </button>
      </div>
    </div>
  );
}
