import { apiRequest } from './apiClient';

export interface AuthSessionResponse {
  username: string;
  groups: string[];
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

export function loginApi(username: string, password: string) {
  return apiRequest<AuthSessionResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export function fetchCurrentSessionApi() {
  return apiRequest<AuthSessionResponse>('/auth/me');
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
  return apiRequest<{ detail: string }>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
