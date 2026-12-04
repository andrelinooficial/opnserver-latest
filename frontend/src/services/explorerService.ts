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
  protected?: boolean;
}

export type UserFolderKey =
  | 'desktop'
  | 'documents'
  | 'downloads'
  | 'pictures'
  | 'videos';

export interface ExplorerDirectoryResponse {
  currentPath: string;
  authorizedRoots: string[];
  entries: ExplorerEntry[];
}

export interface UserFolderResponse extends ExplorerDirectoryResponse {
  folderKey: UserFolderKey;
  label: string;
  username: string;
  provisioned: boolean;
}

export type ExplorerClipboardOperation = 'copy' | 'cut';

export interface ExplorerPasteRequest {
  operation: ExplorerClipboardOperation;
  sourcePaths: string[];
  destinationDir: string;
}

export interface ExplorerPasteResponse {
  operation: ExplorerClipboardOperation;
  processedCount: number;
  destinationDir: string;
  message: string;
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

export function fetchUserFolder(folder: UserFolderKey, username?: string) {
  const params = new URLSearchParams({ folder });
  if (username) {
    params.set('username', username);
  }
  return apiRequest<UserFolderResponse>(`/explorer/user-folder?${params.toString()}`);
}

export function pasteExplorerEntries(payload: ExplorerPasteRequest) {
  return apiRequest<ExplorerPasteResponse>('/explorer/paste', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchFileServerOverview() {
  return apiRequest<FileServerOverviewResponse>('/fileserver/shares');
}

export interface CreateFolderPayload {
  parentPath: string;
  folderName: string;
}

export interface CreateFolderResponse {
  path: string;
  name: string;
}

export function createExplorerFolder(payload: CreateFolderPayload) {
  return apiRequest<CreateFolderResponse>('/explorer/mkdir', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function renameExplorerEntry(path: string, newName: string) {
  return apiRequest<{ path: string; name: string }>('/explorer/rename', {
    method: 'POST',
    body: JSON.stringify({ path, newName }),
  });
}

export function deleteExplorerEntry(path: string) {
  const query = new URLSearchParams({ path });
  return apiRequest<{ deleted: string }>(`/explorer/entry?${query.toString()}`, {
    method: 'DELETE',
  });
}
