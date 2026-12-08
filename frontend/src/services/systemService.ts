import { apiRequest } from './apiClient';

export interface SystemInfoResponse {
  opnserverVersion: string;
  osVersion: string;
  architecture: string;
  processor: string;
  memoryTotalGb: number;
  storageSummary: string;
  hostname: string;
  fqdn: string;
  domainName: string;
  computerDescription?: string;
  timezone: string;
  ntpEnabled: boolean;
  wallpaperUrl: string;
}

export type StartMenuStyle = 'standard' | 'minimal';
export type UiLanguage = 'en-US' | 'pt-BR';

export interface AppearanceResponse {
  lockWallpaperUrl: string;
  defaultWallpaperUrl: string;
  showWatermark?: boolean;
  startMenuStyle?: StartMenuStyle;
  avatarUrl?: string;
  adminAvatarUrl?: string;
  language?: UiLanguage;
}

export interface UserPreferencesResponse {
  ad_username: string;
  wallpaper_url: string;
  theme_mode: 'light' | 'dark';
  desktop_layout_json: string | null;
}

export function fetchSystemInfo() {
  return apiRequest<SystemInfoResponse>('/system/info');
}

export function fetchAppearanceSettings(username?: string) {
  const query = username
    ? `?username=${encodeURIComponent(username)}`
    : '';
  return apiRequest<AppearanceResponse>(`/system/appearance${query}`);
}

export function fetchUserPreferences(username: string) {
  return apiRequest<UserPreferencesResponse>(
    `/system/preferences?username=${encodeURIComponent(username)}`
  );
}

export async function updateDesktopWallpaper(
  username: string,
  wallpaperUrl: string
): Promise<UserPreferencesResponse> {
  const current = await fetchUserPreferences(username).catch(() => ({
    ad_username: username,
    wallpaper_url: '/images/wallpapers/bg01.jpg',
    theme_mode: 'light' as const,
    desktop_layout_json: null,
  }));

  return apiRequest<UserPreferencesResponse>(
    `/system/preferences?username=${encodeURIComponent(username)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        wallpaper_url: wallpaperUrl,
        theme_mode: current.theme_mode || 'light',
        desktop_layout_json: current.desktop_layout_json ?? null,
      }),
    }
  );
}

export function updateLockWallpaper(username: string, wallpaperUrl: string) {
  return apiRequest<{ lockWallpaperUrl: string }>(
    `/system/appearance/lock-wallpaper?username=${encodeURIComponent(username)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ wallpaper_url: wallpaperUrl }),
    }
  );
}

export function updateWatermarkSetting(
  username: string,
  showWatermark: boolean
) {
  return apiRequest<{ showWatermark: boolean }>(
    `/system/appearance/watermark?username=${encodeURIComponent(username)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ showWatermark }),
    }
  );
}

export function updateLanguageSetting(username: string, language: UiLanguage) {
  return apiRequest<{ language: UiLanguage }>(
    `/system/appearance/language?username=${encodeURIComponent(username)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ language }),
    }
  );
}

export function updateStartMenuStyle(
  username: string,
  startMenuStyle: StartMenuStyle
) {
  return apiRequest<{ startMenuStyle: StartMenuStyle }>(
    `/system/appearance/start-menu?username=${encodeURIComponent(username)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ startMenuStyle }),
    }
  );
}

/**
 * Persiste o tipo de Menu Iniciar no SQLite tanto nas preferências do usuário
 * (`user_preferences.desktop_layout_json`) quanto na configuração global
 * (`app_settings.ui.start_menu_style`) para garantir restauração após logout/login.
 */
export async function saveStartMenuPreference(
  username: string,
  startMenuStyle: StartMenuStyle
): Promise<StartMenuStyle> {
  const [current] = await Promise.all([
    fetchUserPreferences(username).catch(() => ({
      ad_username: username,
      wallpaper_url: '/images/wallpapers/bg01.jpg',
      theme_mode: 'light' as const,
      desktop_layout_json: null,
    })),
    updateStartMenuStyle(username, startMenuStyle),
  ]);

  let parsedLayout: Record<string, unknown> = {};
  if (current.desktop_layout_json) {
    try {
      const parsed = JSON.parse(current.desktop_layout_json) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        parsedLayout = parsed as Record<string, unknown>;
      }
    } catch {
      parsedLayout = {};
    }
  }

  await apiRequest<UserPreferenceResponseCompat>(
    `/system/preferences?username=${encodeURIComponent(username)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        wallpaper_url: current.wallpaper_url || '/images/wallpapers/bg01.jpg',
        theme_mode: current.theme_mode || 'light',
        desktop_layout_json: JSON.stringify({
          ...parsedLayout,
          startMenuStyle,
        }),
      }),
    }
  );

  return startMenuStyle;
}

type UserPreferenceResponseCompat = UserPreferencesResponse;

export interface SystemIdentityUpdatePayload {
  hostname: string;
  membershipType: 'domain' | 'workgroup';
  domainName?: string;
  workgroupName?: string;
}

export function updateComputerDescription(description: string) {
  return apiRequest<{ computerDescription: string }>('/system/description', {
    method: 'PUT',
    body: JSON.stringify({ description }),
  });
}

export function updateSystemIdentity(payload: SystemIdentityUpdatePayload) {
  return apiRequest<{
    hostname: string;
    fqdn?: string;
    domainName: string;
    message?: string;
  }>('/system/identity', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export interface UploadedWallpaperItem {
  filename: string;
  url: string;
}

export interface DeleteWallpaperResponse {
  deleted: string;
  deletedUrl: string;
  desktopFallbackUrl: string;
  lockFallbackUrl: string;
}

export function fetchUploadedWallpapers() {
  return apiRequest<UploadedWallpaperItem[]>('/system/wallpapers');
}

export function deleteUploadedWallpaper(filename: string, username: string) {
  return apiRequest<DeleteWallpaperResponse>(
    `/system/wallpapers/${encodeURIComponent(filename)}?username=${encodeURIComponent(username)}`,
    { method: 'DELETE' }
  );
}

export function uploadWallpaperImage(
  target: 'desktop' | 'lock',
  username: string,
  file: File
): Promise<{ url: string; target: 'desktop' | 'lock' }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('Não foi possível ler a imagem selecionada.'));
        return;
      }
      apiRequest<{ url: string; target: 'desktop' | 'lock' }>(
        `/system/wallpapers/upload?username=${encodeURIComponent(username)}`,
        {
          method: 'POST',
          body: JSON.stringify({
            target,
            filename: file.name,
            dataUrl,
          }),
        }
      )
        .then(resolve)
        .catch(reject);
    };
    reader.onerror = () =>
      reject(new Error('Erro ao ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });
}

const ALLOWED_AVATAR_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

export function uploadAvatarImage(
  username: string,
  file: File
): Promise<{ avatarUrl: string }> {
  if (!ALLOWED_AVATAR_MIME_TYPES.has(file.type)) {
    return Promise.reject(
      new Error('Formato inválido. Envie uma imagem PNG, JPG ou WEBP.')
    );
  }
  if (file.size > MAX_AVATAR_BYTES) {
    return Promise.reject(
      new Error('A foto de perfil deve ter no máximo 2 MB.')
    );
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('Não foi possível ler a foto selecionada.'));
        return;
      }
      apiRequest<{ avatarUrl: string }>(
        `/system/avatar/upload?username=${encodeURIComponent(username)}`,
        {
          method: 'POST',
          body: JSON.stringify({
            filename: file.name,
            dataUrl,
          }),
        }
      )
        .then(resolve)
        .catch(reject);
    };
    reader.onerror = () =>
      reject(new Error('Erro ao ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });
}

export function deleteAvatarImage(username: string) {
  return apiRequest<{ avatarUrl: string }>(
    `/system/avatar?username=${encodeURIComponent(username)}`,
    { method: 'DELETE' }
  );
}
