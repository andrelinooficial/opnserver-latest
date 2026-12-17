import { apiRequest } from './apiClient';

export type ServerRoleId = 'ad-ds' | 'dns' | 'fileserver' | 'dhcp';

export interface RolesStage1Preflight {
  diskFreeMb?: number;
  diskOk?: boolean;
  hostname?: string;
  hostnameOk?: boolean;
  staticIpOk?: boolean;
  dpkgOk?: boolean;
}

export interface RolesStatusResponse {
  installedRoles: string[];
  incompleteRoles?: string[];
  adPromoted: boolean;
  requiresPromotion: boolean;
  smbdActiveWarning?: boolean;
  activeInstallJobId?: string;
  activePromoteJobId?: string;
  preflight?: RolesStage1Preflight;
  sambaVersion: string;
  rolePackages?: Record<string, string[]>;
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
  logFile?: string;
  error: string | null;
}

export interface RolesInstallPreviewResponse {
  roles: string[];
  packages: string[];
  script: string;
}

export function fetchRolesStatus() {
  return apiRequest<RolesStatusResponse>('/roles/status');
}

export function fetchRolesInstallPreview(roles: ServerRoleId[]) {
  return apiRequest<RolesInstallPreviewResponse>('/roles/install/preview', {
    method: 'POST',
    body: JSON.stringify({ roles }),
  });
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

export interface AdPromotePreviewPayload {
  realm: string;
  netbios: string;
  dnsBackend: 'SAMBA_INTERNAL' | 'NONE';
  dnsForwarder: string;
  functionLevel?: '2008_R2' | '2012_R2' | '2016';
}

export interface AdPromotePreviewResponse {
  realm: string;
  netbios: string;
  script: string;
}

export interface AdPromoteJobStatus {
  jobId: string;
  realm: string;
  netbios: string;
  status: 'running' | 'completed' | 'error';
  percent: number;
  currentStep: string;
  logs: string[];
  logFile?: string;
  error: string | null;
}

export function fetchAdPrereqs() {
  return apiRequest<AdPrereqsResponse>('/roles/ad/prereqs');
}

export function fetchAdPromotePreview(payload: AdPromotePreviewPayload) {
  return apiRequest<AdPromotePreviewResponse>('/roles/ad/promote/preview', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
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
