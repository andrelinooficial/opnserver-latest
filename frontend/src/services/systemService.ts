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
  timezone: string;
  ntpEnabled: boolean;
  wallpaperUrl: string;
}

export interface AppearanceResponse {
  lockWallpaperUrl: string;
  defaultWallpaperUrl: string;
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

export function fetchAppearanceSettings() {
  return apiRequest<AppearanceResponse>('/system/appearance');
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
