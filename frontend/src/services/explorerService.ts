import { apiRequest, type ServiceHealthState } from './apiClient';

export interface LinuxDiskInfo {
  device: string;
  mountpoint: string;
  filesystem: string;
  usedGb: number;
  totalGb: number;
  freeGb: number;
  usagePercent: number;
}

export interface ExplorerEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  sizeBytes: number;
  owner: string;
  group: string;
  permissions: string;
  modifiedAt: string;
}

export interface ExplorerDirectoryResponse {
  currentPath: string;
  authorizedRoots: string[];
  entries: ExplorerEntry[];
}

export interface SmbShareInfo {
  name: string;
  path: string;
  comment: string;
  readOnly: boolean;
  allowedGroups: string[];
}

export interface FileServerOverviewResponse {
  serviceStatus: ServiceHealthState;
  shares: SmbShareInfo[];
}

export function fetchLinuxDisks() {
  return apiRequest<LinuxDiskInfo[]>('/explorer/disks');
}

export function fetchExplorerDirectory(path: string) {
  const query = encodeURIComponent(path);
  return apiRequest<ExplorerDirectoryResponse>(`/explorer/list?path=${query}`);
}

export function fetchFileServerOverview() {
  return apiRequest<FileServerOverviewResponse>('/fileserver/shares');
}
