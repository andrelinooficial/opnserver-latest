import { apiRequest } from './apiClient';

export interface AuthSessionResponse {
  username: string;
  groups: string[];
  authMode?: 'local' | 'samba_ad';
  mustChangePassword?: boolean;
  adProvisioned: boolean;
  initialPasswordChanged: boolean;
  domainName: string | null;
}

export interface ProvisioningStatusResponse {
  adProvisioned: boolean;
  initialPasswordChanged: boolean;
  domainName: string | null;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface ChangePasswordResponse {
  detail: string;
  mustChangePassword?: boolean;
  initialPasswordChanged?: boolean;
}

export function loginApi(username: string, password: string) {
  return apiRequest<AuthSessionResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function fetchCurrentSessionApi() {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 5000);
  try {
    return await apiRequest<AuthSessionResponse>('/auth/me', {
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function logoutApi() {
  return apiRequest<{ detail: string }>('/auth/logout', {
    method: 'POST',
  });
}

export function fetchProvisioningStatusApi() {
  return apiRequest<ProvisioningStatusResponse>('/auth/provisioning-status');
}

export function changeAdministratorPasswordApi(payload: ChangePasswordPayload) {
  return apiRequest<ChangePasswordResponse>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
