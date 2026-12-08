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
import { useI18n } from '../i18n/I18nContext';

interface PersonalizationDialogProps {
  open: boolean;
  mode: 'both' | 'desktop-only';
  onClose: () => void;
  onDesktopWallpaperChanged?: (nextUrl: string) => void;
}

const DEFAULT_DESKTOP_WALLPAPER = '/images/wallpapers/bg01.jpg';
const DEFAULT_LOCK_WALLPAPER = '/images/wallpapers/bg02.jpg';

const BUILTIN_WALLPAPERS = [
  { en: 'Theme 01', pt: 'Tema 01', url: '/images/wallpapers/bg01.jpg' },
  { en: 'Theme 02', pt: 'Tema 02', url: '/images/wallpapers/bg02.jpg' },
  { en: 'Theme 03', pt: 'Tema 03', url: '/images/wallpapers/bg03.jpg' },
  { en: 'Theme 04', pt: 'Tema 04', url: '/images/wallpapers/bg04.jpg' },
  { en: 'Theme 05', pt: 'Tema 05', url: '/images/wallpapers/bg05.jpg' },
  { en: 'Theme 06', pt: 'Tema 06', url: '/images/wallpapers/bg06.jpg' },
];

function normalizeWallpaperUrl(url: string | undefined, fallback: string): string {
  if (!url || url === '/images/background.jpg' || url === '/images/background-lock.jpg' || url === '/images/logon.jpg') {
    return fallback;
  }
  return url;
}

function preloadImages(urls: string[], timeoutMs = 4000): Promise<void> {
  const uniqueUrls = Array.from(new Set(urls.filter(Boolean)));
  if (uniqueUrls.length === 0) {
    return Promise.resolve();
  }
  const loaders = uniqueUrls.map(
    (src) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => resolve();
        img.onerror = () => resolve();
        img.src = src;
      })
  );
  const timeout = new Promise<void>((resolve) => {
    window.setTimeout(resolve, timeoutMs);
  });
  return Promise.race([Promise.all(loaders).then(() => undefined), timeout]);
}

const useStyles = makeStyles({
  window: {
    position: 'fixed',
    zIndex: 910,
    width: 'min(740px, calc(100vw - 32px))',
    maxHeight: 'calc(100vh - 64px)',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#f3f4f6',
    border: '1px solid #9ca3af',
    borderRadius: '8px',
    boxShadow: '0 18px 42px rgba(15, 23, 42, 0.28)',
    overflow: 'hidden',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
  },
  titleBar: {
    height: '32px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 6px 0 12px',
    backgroundColor: '#ffffff',
    borderBottom: '1px solid #e5e7eb',
    userSelect: 'none',
    cursor: 'default',
    flexShrink: 0,
  },
  titleBarText: {
    fontSize: '12px',
    fontWeight: 600,
    color: '#111827',
  },
  bodyScroll: {
    padding: '18px 24px 20px',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: '22px',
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
  const { t } = useI18n();
  const { session } = useAuth();
  const username = session?.username ?? 'opnserver';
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
  const [pos, setPos] = useState({ x: 140, y: 56 });
  const [drag, setDrag] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const nextX = Math.max(8, Math.min(window.innerWidth - 220, drag.origX + (e.clientX - drag.startX)));
      const nextY = Math.max(8, Math.min(window.innerHeight - 80, drag.origY + (e.clientY - drag.startY)));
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

  useEffect(() => {
    if (!open) {
      return;
    }
    const baseWidth = Math.min(740, window.innerWidth - 32);
    const baseX = Math.max(16, Math.round((window.innerWidth - baseWidth) / 2));
    const baseY = Math.max(24, Math.round((window.innerHeight - 560) / 2));
    setPos({ x: baseX, y: baseY });
    setActiveTarget('desktop');
    setFeedback(null);
    let cancelled = false;
    document.body.style.cursor = 'progress';
    async function load() {
      setLoading(true);
      try {
        const [prefs, appearance, uploads] = await Promise.all([
          fetchUserPreferences(username).catch(() => null),
          fetchAppearanceSettings(username).catch(() => null),
          fetchUploadedWallpapers().catch(() => []),
        ]);
        if (cancelled) return;
        const resolvedDesktop = prefs?.wallpaper_url
          ? normalizeWallpaperUrl(prefs.wallpaper_url, DEFAULT_DESKTOP_WALLPAPER)
          : desktopUrl;
        const resolvedLock = appearance?.lockWallpaperUrl
          ? normalizeWallpaperUrl(appearance.lockWallpaperUrl, DEFAULT_LOCK_WALLPAPER)
          : lockUrl;
        const resolvedAvatar = appearance?.avatarUrl ?? '';

        setAvatarUrl(resolvedAvatar);
        if (prefs?.wallpaper_url) {
          setDesktopUrl(resolvedDesktop);
        }
        if (appearance?.lockWallpaperUrl) {
          setLockUrl(resolvedLock);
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

        await preloadImages([
          ...BUILTIN_WALLPAPERS.map((item) => item.url),
          ...uploads.map((item) => item.url),
          resolvedDesktop,
          resolvedLock,
          resolvedAvatar,
        ]);
      } finally {
        if (!cancelled) {
          setLoading(false);
          document.body.style.cursor = '';
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      document.body.style.cursor = '';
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
        text: t('Profile picture updated successfully.', 'Foto de perfil atualizada com sucesso.'),
      });
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : t('Failed to upload profile picture.', 'Falha ao enviar foto de perfil.'),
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
        text: t('Profile picture removed.', 'Foto de perfil removida.'),
      });
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : t('Failed to remove profile picture.', 'Falha ao remover foto de perfil.'),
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
          text: t(`Desktop background updated for ${username}.`, `Tela de fundo atualizada para ${username}.`),
        });
      } else {
        await updateLockWallpaper(username, url);
        setLockUrl(url);
        setFeedback({
          intent: 'success',
          text: t('Sign-in screen image updated successfully.', 'Imagem da tela de logon atualizada com sucesso.'),
        });
      }
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : t('Failed to save wallpaper to the database.', 'Falha ao salvar papel de parede no banco de dados.'),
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
            ? t('Start Menu switched to minimalist category mode.', 'Menu Iniciar alterado para o modo minimalista por categorias.')
            : t('Start Menu switched to standard mode.', 'Menu Iniciar alterado para o modo padrão.'),
      });
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : t('Failed to save Start Menu style.', 'Falha ao salvar o estilo do Menu Iniciar.'),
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
          text: t(
            'Custom image applied to desktop and saved on the server.',
            'Imagem personalizada aplicada à área de trabalho e salva no servidor.'
          ),
        });
      } else {
        setLockUrl(res.url);
        setFeedback({
          intent: 'success',
          text: t(
            'Custom image applied to sign-in screen and saved on the server.',
            'Imagem personalizada aplicada à tela de logon e salva no servidor.'
          ),
        });
      }
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : t('Failed to upload custom image.', 'Falha ao enviar imagem personalizada.'),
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
        text: t('Custom image deleted successfully.', 'Imagem personalizada excluída com sucesso.'),
      });
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : t('Failed to delete custom image.', 'Falha ao excluir imagem personalizada.'),
      });
    } finally {
      setSaving(false);
    }
  }

  if (!open || loading) {
    return null;
  }

  return (
    <>
      <div
        role="dialog"
        aria-label={
          mode === 'desktop-only'
            ? t('Desktop Background', 'Tela de fundo da área de trabalho')
            : t('Personalization', 'Personalização')
        }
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
          <span className={styles.titleBarText}>
            {mode === 'desktop-only'
              ? t('Desktop Background', 'Tela de fundo da área de trabalho')
              : t('Personalization', 'Personalização')}
          </span>
          <Button
            appearance="subtle"
            size="small"
            icon={<Dismiss20Regular />}
            aria-label={t('Close', 'Fechar')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClose}
          />
        </div>

        <div className={styles.bodyScroll}>
          <div className={styles.header}>
            <Text className={styles.title}>
              {mode === 'desktop-only'
                ? t('Desktop Background', 'Tela de fundo da área de trabalho')
                : t('Personalization', 'Personalização')}
            </Text>
          </div>

          <div className={styles.content}>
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
              <Spinner size="small" label={t('Loading settings...', 'Carregando configurações...')} />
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
                        ? t('Choose a desktop background image', 'Selecionar uma imagem para a área de trabalho')
                        : t('Choose a sign-in screen image', 'Selecionar uma imagem para a tela de logon')}
                    </Text>

                    <div className={styles.thumbsGrid}>
                      {BUILTIN_WALLPAPERS.map((item) => {
                        const selected = activePreviewUrl === item.url;
                        return (
                          <button
                            key={item.url}
                            type="button"
                            disabled={saving}
                            title={`${t(item.en, item.pt)} (${t('system default', 'padrão do sistema')})`}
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
                            title={t(`Uploaded image (${item.filename})`, `Imagem enviada (${item.filename})`)}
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
                              title={t('Delete uploaded image', 'Excluir imagem enviada')}
                              aria-label={t(`Delete ${item.filename}`, `Excluir ${item.filename}`)}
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
                          {t('Background', 'Tela de fundo')}
                        </Text>
                        <Text
                          size={200}
                          style={{ color: tokens.colorNeutralForeground3 }}
                        >
                          {t(
                            `Desktop image for user (${username})`,
                            `Imagem da área de trabalho do usuário (${username})`
                          )}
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
                        {t('Browse photos', 'Procurar fotos')}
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
                            {t('Lock screen (Sign-in)', 'Tela de bloqueio (Logon)')}
                          </Text>
                          <Text
                            size={200}
                            style={{ color: tokens.colorNeutralForeground3 }}
                          >
                            {t(
                              'Image displayed on the server sign-in screen',
                              'Imagem exibida na tela de logon do servidor'
                            )}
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
                          {t('Browse photos', 'Procurar fotos')}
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
                            alt={t('Profile picture', 'Foto de perfil')}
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
                            {t('Profile picture', 'Foto de perfil')}
                          </Text>
                          <Text
                            size={200}
                            style={{ color: tokens.colorNeutralForeground3 }}
                          >
                            {t(
                              'Image displayed at sign-in and Start Menu (PNG, JPG or WEBP up to 2 MB)',
                              'Imagem exibida no login e no Menu Iniciar (PNG, JPG ou WEBP até 2 MB)'
                            )}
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
                            {t('Remove', 'Remover')}
                          </Button>
                        )}
                        <Button
                          size="small"
                          appearance="secondary"
                          icon={<ArrowUpload16Regular />}
                          disabled={saving}
                          onClick={() => avatarInputRef.current?.click()}
                        >
                          {t('Browse photo', 'Procurar foto')}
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
                            {t('Start Menu', 'Menu Iniciar')}
                          </Text>
                          <Text
                            size={200}
                            style={{ color: tokens.colorNeutralForeground3 }}
                          >
                            {t(
                              'Choose between standard or minimalist layout by category',
                              'Escolha entre o layout padrão ou minimalista por categorias'
                            )}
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
                          {t('Standard', 'Padrão')}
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
                          {t('Minimalist', 'Minimalista')}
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
          </div>
        </div>
      </div>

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
            <DialogTitle>{t('Delete uploaded image?', 'Excluir imagem enviada?')}</DialogTitle>
            <DialogContent>
              {t(
                `Do you want to permanently delete the image "${pendingDelete?.filename}"? If it is in use, the system will revert to the default image.`,
                `Deseja excluir permanentemente a imagem "${pendingDelete?.filename}"? Se ela estiver em uso, o sistema voltará para a imagem padrão.`
              )}
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setPendingDelete(null)}
              >
                {t('Cancel', 'Cancelar')}
              </Button>
              <Button
                appearance="primary"
                onClick={() => void confirmDeleteUploaded()}
              >
                {t('Delete', 'Excluir')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </>
  );
}
