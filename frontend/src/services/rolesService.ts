import { apiRequest } from './apiClient';

export type ServerRoleId = 'ad-ds' | 'dns' | 'fileserver' | 'dhcp';

export interface RolesStatusResponse {
  installedRoles: string[];
  adPromoted: boolean;
  requiresPromotion: boolean;
  sambaVersion: string;
}

export interface RoleInstallJobStatus {
  jobId: string;
  roles: string[];
  status: 'running' | 'completed' | 'error';
  percent: number;
  currentStep: string;
  logs: string[];
  requiresPromotion: boolean;
  installedRoles: string[];
  error: string | null;
}

export function fetchRolesStatus() {
  return apiRequest<RolesStatusResponse>('/roles/status');
}

export function startRolesInstallation(roles: ServerRoleId[]) {
  return apiRequest<{ jobId: string; alreadyRunning?: boolean }>('/roles/install', {
    method: 'POST',
    body: JSON.stringify({ roles }),
  });
}

export function fetchRolesInstallStatus(jobId: string) {
  return apiRequest<RoleInstallJobStatus>(
    `/roles/install/status/${encodeURIComponent(jobId)}`
  );
}
