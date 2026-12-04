import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  MessageBar,
  MessageBarBody,
  Spinner,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  AppsList20Regular,
  ArrowUpload16Regular,
  ChevronRight16Regular,
  Delete16Regular,
  Dismiss20Regular,
  Image20Regular,
  LockClosed20Regular,
  Person20Regular,
} from '@fluentui/react-icons';
import { useAuth } from '../hooks/useAuth';
import {
  deleteAvatarImage,
  deleteUploadedWallpaper,
  fetchAppearanceSettings,
  fetchUploadedWallpapers,
  fetchUserPreferences,
  saveStartMenuPreference,
  updateDesktopWallpaper,
  updateLockWallpaper,
  uploadAvatarImage,
  uploadWallpaperImage,
  type StartMenuStyle,
  type UploadedWallpaperItem,
} from '../services/systemService';

interface PersonalizationDialogProps {
  open: boolean;
  mode: 'both' | 'desktop-only';
  onClose: () => void;
  onDesktopWallpaperChanged?: (nextUrl: string) => void;
}

const DEFAULT_DESKTOP_WALLPAPER = '/images/wallpapers/bg01.jpg';
const DEFAULT_LOCK_WALLPAPER = '/images/wallpapers/bg02.jpg';

const BUILTIN_WALLPAPERS = [
  { label: 'Tema 01', url: '/images/wallpapers/bg01.jpg' },
  { label: 'Tema 02', url: '/images/wallpapers/bg02.jpg' },
  { label: 'Tema 03', url: '/images/wallpapers/bg03.jpg' },
  { label: 'Tema 04', url: '/images/wallpapers/bg04.jpg' },
  { label: 'Tema 05', url: '/images/wallpapers/bg05.jpg' },
  { label: 'Tema 06', url: '/images/wallpapers/bg06.jpg' },
];

function normalizeWallpaperUrl(url: string | undefined, fallback: string): string {
  if (!url || url === '/images/background.jpg' || url === '/images/background-lock.jpg' || url === '/images/logon.jpg') {
    return fallback;
  }
  return url;
}

const useStyles = makeStyles({
  surface: {
    width: 'min(740px, calc(100vw - 32px))',
    maxWidth: '740px',
    backgroundColor: '#f3f4f6',
    padding: '20px 24px',
    borderRadius: '10px',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '16px',
  },
  title: {
    fontSize: '24px',
    fontWeight: 600,
    color: '#1b1b1b',
  },
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: '18px',
    padding: 0,
  },
  heroRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '24px',
    flexWrap: 'wrap',
  },
  monitorFrame: {
    width: '240px',
    height: '148px',
    borderRadius: '10px',
    border: '6px solid #111827',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    position: 'relative',
    overflow: 'hidden',
    boxShadow: tokens.shadow16,
    flexShrink: 0,
  },
  miniWindow: {
    position: 'absolute',
    right: '14px',
    top: '20px',
    bottom: '16px',
    width: '104px',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: '6px',
    padding: '10px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
  },
  miniLines: {
    display: 'flex',
    flexDirection: 'column',
    gap: '5px',
  },
  miniLine: {
    height: '3px',
    borderRadius: '2px',
    backgroundColor: '#9ca3af',
  },
  miniAccentBtn: {
    alignSelf: 'flex-end',
    width: '22px',
    height: '8px',
    borderRadius: '2px',
    backgroundColor: '#0078d4',
  },
  themePickerCol: {
    flex: 1,
    minWidth: '240px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  thumbsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    gap: '10px',
  },
  thumbCard: {
    position: 'relative',
    height: '76px',
    borderRadius: '6px',
    border: '2px solid transparent',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    cursor: 'pointer',
    overflow: 'hidden',
    padding: 0,
    boxShadow: '0 1px 4px rgba(0,0,0,0.12)',
    ':hover': {
      borderTopColor: '#60a5fa',
      borderRightColor: '#60a5fa',
      borderBottomColor: '#60a5fa',
      borderLeftColor: '#60a5fa',
    },
  },
  thumbCardSelected: {
    borderTopColor: '#0078d4',
    borderRightColor: '#0078d4',
    borderBottomColor: '#0078d4',
    borderLeftColor: '#0078d4',
  },
  thumbMiniCard: {
    position: 'absolute',
    right: '6px',
    bottom: '6px',
    width: '28px',
    height: '30px',
    borderRadius: '4px',
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingBottom: '4px',
    boxShadow: '0 2px 6px rgba(0,0,0,0.2)',
  },
  thumbMiniPill: {
    width: '14px',
    height: '4px',
    borderRadius: '2px',
    backgroundColor: '#0078d4',
  },
  thumbDeleteBtn: {
    position: 'absolute',
    top: '4px',
    right: '4px',
    width: '22px',
    height: '22px',
    borderRadius: '50%',
    border: 'none',
    backgroundColor: 'rgba(185, 28, 28, 0.88)',
    color: '#ffffff',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#b91c1c',
    },
  },
  settingsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  settingRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    padding: '12px 16px',
    backgroundColor: '#ffffff',
    borderRadius: '6px',
    border: '1px solid #e5e7eb',
    cursor: 'pointer',
    textAlign: 'left',
    ':hover': {
      backgroundColor: '#f9fafb',
    },
  },
  settingRowActive: {
    borderTopColor: '#0078d4',
    borderRightColor: '#0078d4',
    borderBottomColor: '#0078d4',
    borderLeftColor: '#0078d4',
    backgroundColor: '#f0f7ff',
  },
  settingRowLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '14px',
  },
  settingRowText: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  settingRowRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    color: '#6b7280',
  },
});

export function PersonalizationDialog({
  open,
  mode,
  onClose,
  onDesktopWallpaperChanged,
}: PersonalizationDialogProps) {
  const styles = useStyles();
  const { session } = useAuth();
  const username = session?.username ?? 'Administrator';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTarget, setActiveTarget] = useState<'desktop' | 'lock'>('desktop');
  const [desktopUrl, setDesktopUrl] = useState(DEFAULT_DESKTOP_WALLPAPER);
  const [lockUrl, setLockUrl] = useState(DEFAULT_LOCK_WALLPAPER);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [startMenuStyle, setStartMenuStyle] =
    useState<StartMenuStyle>('standard');
  const [uploadedItems, setUploadedItems] = useState<UploadedWallpaperItem[]>(
    []
  );
  const [pendingDelete, setPendingDelete] =
    useState<UploadedWallpaperItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    intent: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setActiveTarget('desktop');
    setFeedback(null);
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const [prefs, appearance, uploads] = await Promise.all([
          fetchUserPreferences(username).catch(() => null),
          fetchAppearanceSettings(username).catch(() => null),
          fetchUploadedWallpapers().catch(() => []),
        ]);
        if (cancelled) return;
        setAvatarUrl(appearance?.avatarUrl ?? '');
        if (prefs?.wallpaper_url) {
          setDesktopUrl(
            normalizeWallpaperUrl(prefs.wallpaper_url, DEFAULT_DESKTOP_WALLPAPER)
          );
        }
        if (appearance?.lockWallpaperUrl) {
          setLockUrl(
            normalizeWallpaperUrl(
              appearance.lockWallpaperUrl,
              DEFAULT_LOCK_WALLPAPER
            )
          );
        }
        let userMenuStyle: StartMenuStyle | null = null;
        if (prefs?.desktop_layout_json) {
          try {
            const parsed = JSON.parse(prefs.desktop_layout_json) as {
              startMenuStyle?: unknown;
            };
            if (
              parsed?.startMenuStyle === 'standard' ||
              parsed?.startMenuStyle === 'minimal'
            ) {
              userMenuStyle = parsed.startMenuStyle;
            }
          } catch {
            // Ignore malformed desktop layout JSON
          }
        }
        if (userMenuStyle) {
          setStartMenuStyle(userMenuStyle);
        } else if (
          appearance?.startMenuStyle === 'standard' ||
          appearance?.startMenuStyle === 'minimal'
        ) {
          setStartMenuStyle(appearance.startMenuStyle);
        }
        setUploadedItems(uploads);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, username]);

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await uploadAvatarImage(username, file);
      setAvatarUrl(res.avatarUrl);
      window.dispatchEvent(
        new CustomEvent('opnserver:avatar-changed', {
          detail: { avatarUrl: res.avatarUrl },
        })
      );
      setFeedback({
        intent: 'success',
        text: 'Foto de perfil atualizada com sucesso.',
      });
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Falha ao enviar foto de perfil.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveAvatar() {
    setSaving(true);
    setFeedback(null);
    try {
      await deleteAvatarImage(username);
      setAvatarUrl('');
      window.dispatchEvent(
        new CustomEvent('opnserver:avatar-changed', {
          detail: { avatarUrl: '' },
        })
      );
      setFeedback({
        intent: 'success',
        text: 'Foto de perfil removida.',
      });
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Falha ao remover foto de perfil.',
      });
    } finally {
      setSaving(false);
    }
  }

  const effectiveTarget = mode === 'desktop-only' ? 'desktop' : activeTarget;
  const activePreviewUrl = effectiveTarget === 'desktop' ? desktopUrl : lockUrl;

  async function applyWallpaper(url: string) {
    setSaving(true);
    setFeedback(null);
    try {
      if (effectiveTarget === 'desktop') {
        await updateDesktopWallpaper(username, url);
        setDesktopUrl(url);
        onDesktopWallpaperChanged?.(url);
        window.dispatchEvent(
          new CustomEvent('opnserver:wallpaper-updated', { detail: url })
        );
        setFeedback({
          intent: 'success',
          text: `Tela de fundo atualizada para ${username}.`,
        });
      } else {
        await updateLockWallpaper(username, url);
        setLockUrl(url);
        setFeedback({
          intent: 'success',
          text: 'Imagem da tela de logon atualizada com sucesso.',
        });
      }
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Falha ao salvar papel de parede no banco de dados.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleStartMenuStyleChange(nextStyle: StartMenuStyle) {
    if (nextStyle === startMenuStyle || saving) {
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await saveStartMenuPreference(username, nextStyle);
      setStartMenuStyle(nextStyle);
      window.dispatchEvent(
        new CustomEvent('opnserver:start-menu-updated', { detail: nextStyle })
      );
      setFeedback({
        intent: 'success',
        text:
          nextStyle === 'minimal'
            ? 'Menu Iniciar alterado para o modo minimalista por categorias.'
            : 'Menu Iniciar alterado para o modo padrão.',
      });
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Falha ao salvar o estilo do Menu Iniciar.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await uploadWallpaperImage(effectiveTarget, username, file);
      const updatedUploads = await fetchUploadedWallpapers().catch(() => []);
      setUploadedItems(updatedUploads);
      if (effectiveTarget === 'desktop') {
        setDesktopUrl(res.url);
        onDesktopWallpaperChanged?.(res.url);
        window.dispatchEvent(
          new CustomEvent('opnserver:wallpaper-updated', { detail: res.url })
        );
        setFeedback({
          intent: 'success',
          text: 'Imagem personalizada aplicada à área de trabalho e salva no servidor.',
        });
      } else {
        setLockUrl(res.url);
        setFeedback({
          intent: 'success',
          text: 'Imagem personalizada aplicada à tela de logon e salva no servidor.',
        });
      }
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Falha ao enviar imagem personalizada.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeleteUploaded() {
    if (!pendingDelete) {
      return;
    }
    const targetItem = pendingDelete;
    setPendingDelete(null);
    setSaving(true);
    setFeedback(null);
    try {
      const res = await deleteUploadedWallpaper(targetItem.filename, username);
      setUploadedItems((prev) =>
        prev.filter((item) => item.filename !== targetItem.filename)
      );
      if (desktopUrl === res.deletedUrl) {
        setDesktopUrl(res.desktopFallbackUrl);
        onDesktopWallpaperChanged?.(res.desktopFallbackUrl);
        window.dispatchEvent(
          new CustomEvent('opnserver:wallpaper-updated', {
            detail: res.desktopFallbackUrl,
          })
        );
      }
      if (lockUrl === res.deletedUrl) {
        setLockUrl(res.lockFallbackUrl);
      }
      setFeedback({
        intent: 'success',
        text: 'Imagem personalizada excluída com sucesso.',
      });
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Falha ao excluir imagem personalizada.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(_e, data) => {
          if (!data.open) {
            onClose();
          }
        }}
      >
      <DialogSurface
        className={styles.surface}
        onClick={(e) => e.stopPropagation()}
      >
        <DialogBody style={{ display: 'block' }}>
          <div className={styles.header}>
            <Text className={styles.title}>
              {mode === 'desktop-only'
                ? 'Tela de fundo da área de trabalho'
                : 'Personalização'}
            </Text>
            <Button
              appearance="subtle"
              icon={<Dismiss20Regular />}
              aria-label="Fechar"
              onClick={onClose}
            />
          </div>

          <DialogContent className={styles.content}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              style={{ display: 'none' }}
              onChange={(e) => void handleFileUpload(e)}
            />
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              style={{ display: 'none' }}
              onChange={(e) => void handleAvatarUpload(e)}
            />

            {loading ? (
              <Spinner size="small" label="Carregando configurações..." />
            ) : (
              <>
                <div className={styles.heroRow}>
                  <div
                    className={styles.monitorFrame}
                    style={{ backgroundImage: `url("${activePreviewUrl}")` }}
                  >
                    {effectiveTarget === 'desktop' && (
                      <div className={styles.miniWindow}>
                        <div className={styles.miniLines}>
                          <div className={styles.miniLine} style={{ width: '75%' }} />
                          <div className={styles.miniLine} style={{ width: '90%' }} />
                          <div className={styles.miniLine} style={{ width: '60%' }} />
                        </div>
                        <div className={styles.miniAccentBtn} />
                      </div>
                    )}
                  </div>

                  <div className={styles.themePickerCol}>
                    <Text size={300} weight="semibold">
                      {effectiveTarget === 'desktop'
                        ? 'Selecionar uma imagem para a área de trabalho'
                        : 'Selecionar uma imagem para a tela de logon'}
                    </Text>

                    <div className={styles.thumbsGrid}>
                      {BUILTIN_WALLPAPERS.map((item) => {
                        const selected = activePreviewUrl === item.url;
                        return (
                          <button
                            key={item.url}
                            type="button"
                            disabled={saving}
                            title={`${item.label} (padrão do sistema)`}
                            className={`${styles.thumbCard} ${
                              selected ? styles.thumbCardSelected : ''
                            }`}
                            style={{ backgroundImage: `url("${item.url}")` }}
                            onClick={() => void applyWallpaper(item.url)}
                          >
                            <div className={styles.thumbMiniCard}>
                              <div className={styles.thumbMiniPill} />
                            </div>
                          </button>
                        );
                      })}

                      {uploadedItems.map((item) => {
                        const selected = activePreviewUrl === item.url;
                        return (
                          <div
                            key={item.filename}
                            role="button"
                            tabIndex={0}
                            title={`Imagem enviada (${item.filename})`}
                            className={`${styles.thumbCard} ${
                              selected ? styles.thumbCardSelected : ''
                            }`}
                            style={{ backgroundImage: `url("${item.url}")` }}
                            onClick={() => !saving && void applyWallpaper(item.url)}
                            onKeyDown={(e) => {
                              if ((e.key === 'Enter' || e.key === ' ') && !saving) {
                                void applyWallpaper(item.url);
                              }
                            }}
                          >
                            <button
                              type="button"
                              className={styles.thumbDeleteBtn}
                              title="Excluir imagem enviada"
                              aria-label={`Excluir ${item.filename}`}
                              disabled={saving}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPendingDelete(item);
                              }}
                            >
                              <Delete16Regular />
                            </button>
                            <div className={styles.thumbMiniCard}>
                              <div className={styles.thumbMiniPill} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className={styles.settingsList}>
                  <div
                    role="button"
                    tabIndex={0}
                    className={`${styles.settingRow} ${
                      effectiveTarget === 'desktop' ? styles.settingRowActive : ''
                    }`}
                    onClick={() => {
                      setActiveTarget('desktop');
                      setFeedback(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        setActiveTarget('desktop');
                      }
                    }}
                  >
                    <div className={styles.settingRowLeft}>
                      <Image20Regular />
                      <div className={styles.settingRowText}>
                        <Text size={300} weight="semibold">
                          Tela de fundo
                        </Text>
                        <Text
                          size={200}
                          style={{ color: tokens.colorNeutralForeground3 }}
                        >
                          Imagem da área de trabalho do usuário ({username})
                        </Text>
                      </div>
                    </div>
                    <div className={styles.settingRowRight}>
                      <Button
                        size="small"
                        appearance="secondary"
                        icon={<ArrowUpload16Regular />}
                        disabled={saving}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveTarget('desktop');
                          fileInputRef.current?.click();
                        }}
                      >
                        Procurar fotos
                      </Button>
                      <ChevronRight16Regular />
                    </div>
                  </div>

                  {mode === 'both' && (
                    <div
                      role="button"
                      tabIndex={0}
                      className={`${styles.settingRow} ${
                        effectiveTarget === 'lock' ? styles.settingRowActive : ''
                      }`}
                      onClick={() => {
                        setActiveTarget('lock');
                        setFeedback(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          setActiveTarget('lock');
                        }
                      }}
                    >
                      <div className={styles.settingRowLeft}>
                        <LockClosed20Regular />
                        <div className={styles.settingRowText}>
                          <Text size={300} weight="semibold">
                            Tela de bloqueio (Logon)
                          </Text>
                          <Text
                            size={200}
                            style={{ color: tokens.colorNeutralForeground3 }}
                          >
                            Imagem exibida na tela de logon do servidor
                          </Text>
                        </div>
                      </div>
                      <div className={styles.settingRowRight}>
                        <Button
                          size="small"
                          appearance="secondary"
                          icon={<ArrowUpload16Regular />}
                          disabled={saving}
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveTarget('lock');
                            fileInputRef.current?.click();
                          }}
                        >
                          Procurar fotos
                        </Button>
                        <ChevronRight16Regular />
                      </div>
                    </div>
                  )}

                  {mode === 'both' && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingRowLeft}>
                        {avatarUrl ? (
                          <img
                            src={avatarUrl}
                            alt="Foto de perfil"
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '50%',
                              objectFit: 'cover',
                              border: '1px solid rgba(0, 0, 0, 0.14)',
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <Person20Regular />
                        )}
                        <div className={styles.settingRowText}>
                          <Text size={300} weight="semibold">
                            Foto de perfil
                          </Text>
                          <Text
                            size={200}
                            style={{ color: tokens.colorNeutralForeground3 }}
                          >
                            Imagem exibida no login e no Menu Iniciar (PNG, JPG ou WEBP até 2 MB)
                          </Text>
                        </div>
                      </div>
                      <div className={styles.settingRowRight}>
                        {avatarUrl && (
                          <Button
                            size="small"
                            appearance="subtle"
                            icon={<Delete16Regular />}
                            disabled={saving}
                            onClick={() => void handleRemoveAvatar()}
                          >
                            Remover
                          </Button>
                        )}
                        <Button
                          size="small"
                          appearance="secondary"
                          icon={<ArrowUpload16Regular />}
                          disabled={saving}
                          onClick={() => avatarInputRef.current?.click()}
                        >
                          Procurar foto
                        </Button>
                      </div>
                    </div>
                  )}

                  {mode === 'both' && (
                    <div className={styles.settingRow}>
                      <div className={styles.settingRowLeft}>
                        <AppsList20Regular />
                        <div className={styles.settingRowText}>
                          <Text size={300} weight="semibold">
                            Menu Iniciar
                          </Text>
                          <Text
                            size={200}
                            style={{ color: tokens.colorNeutralForeground3 }}
                          >
                            Escolha entre o layout padrão ou minimalista por categorias
                          </Text>
                        </div>
                      </div>
                      <div className={styles.settingRowRight}>
                        <Button
                          size="small"
                          appearance={
                            startMenuStyle === 'standard'
                              ? 'primary'
                              : 'secondary'
                          }
                          disabled={saving}
                          onClick={() =>
                            void handleStartMenuStyleChange('standard')
                          }
                        >
                          Padrão
                        </Button>
                        <Button
                          size="small"
                          appearance={
                            startMenuStyle === 'minimal'
                              ? 'primary'
                              : 'secondary'
                          }
                          disabled={saving}
                          onClick={() =>
                            void handleStartMenuStyleChange('minimal')
                          }
                        >
                          Minimalista
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {feedback && (
              <MessageBar intent={feedback.intent}>
                <MessageBarBody>{feedback.text}</MessageBarBody>
              </MessageBar>
            )}
          </DialogContent>
        </DialogBody>
      </DialogSurface>
      </Dialog>

      <Dialog
        open={pendingDelete !== null}
        onOpenChange={(_e, data) => {
          if (!data.open) {
            setPendingDelete(null);
          }
        }}
      >
        <DialogSurface onClick={(e) => e.stopPropagation()}>
          <DialogBody>
            <DialogTitle>Excluir imagem enviada?</DialogTitle>
            <DialogContent>
              Deseja excluir permanentemente a imagem &ldquo;
              {pendingDelete?.filename}&rdquo;? Se ela estiver em uso, o sistema
              voltará para a imagem padrão.
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setPendingDelete(null)}
              >
                Cancelar
              </Button>
              <Button
                appearance="primary"
                onClick={() => void confirmDeleteUploaded()}
              >
                Excluir
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </>
  );
}
