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

export interface AdPrereqCheck {
  id: string;
  ok: boolean;
  message: string;
}

export interface AdPrereqsResponse {
  passed: boolean;
  hostname: string;
  primaryIp: string;
  checks: AdPrereqCheck[];
}

export interface AdPromotePayload {
  realm: string;
  netbios: string;
  adminPassword: string;
  dnsBackend: 'SAMBA_INTERNAL' | 'NONE';
  dnsForwarder: string;
  functionLevel?: '2008_R2' | '2012_R2' | '2016';
}

export interface AdPromoteJobStatus {
  jobId: string;
  realm: string;
  netbios: string;
  status: 'running' | 'completed' | 'error';
  percent: number;
  currentStep: string;
  logs: string[];
  error: string | null;
}

export function fetchAdPrereqs() {
  return apiRequest<AdPrereqsResponse>('/roles/ad/prereqs');
}

export function startAdPromotion(payload: AdPromotePayload) {
  return apiRequest<{ jobId: string; alreadyRunning?: boolean }>('/roles/ad/promote', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAdPromoteStatus(jobId: string) {
  return apiRequest<AdPromoteJobStatus>(
    `/roles/ad/promote/status/${encodeURIComponent(jobId)}`
  );
}
