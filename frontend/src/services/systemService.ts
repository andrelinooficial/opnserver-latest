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

export function fetchSystemInfo() {
  return apiRequest<SystemInfoResponse>('/system/info');
}
