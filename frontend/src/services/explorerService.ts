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
  protected?: boolean;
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

export interface TransferJobStatus {
  jobId: string;
  operation: ExplorerClipboardOperation;
  status: 'running' | 'paused' | 'completed' | 'cancelled' | 'error';
  percent: number;
  totalBytes: number;
  copiedBytes: number;
  totalItems: number;
  totalFiles: number;
  completedFiles: number;
  currentItemName: string;
  sourceDirName: string;
  destinationDirName: string;
  destinationDir: string;
  speedBytesPerSec: number;
  etaSeconds: number;
  error: string | null;
}

export interface ExplorerEntryPropertiesResponse {
  name: string;
  path: string;
  parentDir: string;
  isDirectory: boolean;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  sizeOnDiskBytes: number;
  containsFiles: number;
  containsFolders: number;
  createdAt: string;
  modifiedAt: string;
  accessedAt: string;
  owner: string;
  group: string;
  permissionsOctal: string;
  permissionsString: string;
  readOnly: boolean;
  hidden: boolean;
  protected: boolean;
}

export function fetchExplorerEntryProperties(path: string) {
  const query = encodeURIComponent(path);
  return apiRequest<ExplorerEntryPropertiesResponse>(
    `/explorer/properties?path=${query}`
  );
}

export function pasteExplorerEntries(payload: ExplorerPasteRequest) {
  return apiRequest<ExplorerPasteResponse>('/explorer/paste', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function startExplorerTransfer(payload: ExplorerPasteRequest) {
  return apiRequest<{ jobId: string; totalBytes: number; totalItems: number }>(
    '/explorer/paste/start',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function fetchTransferStatus(jobId: string) {
  return apiRequest<TransferJobStatus>(
    `/explorer/paste/status/${encodeURIComponent(jobId)}`
  );
}

export function togglePauseTransfer(jobId: string) {
  return apiRequest<TransferJobStatus>(
    `/explorer/paste/pause/${encodeURIComponent(jobId)}`,
    { method: 'POST' }
  );
}

export function cancelTransfer(jobId: string) {
  return apiRequest<TransferJobStatus>(
    `/explorer/paste/cancel/${encodeURIComponent(jobId)}`,
    { method: 'POST' }
  );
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

export function deleteExplorerEntry(path: string, permanent = false) {
  const query = new URLSearchParams({ path });
  if (permanent) {
    query.set('permanent', 'true');
  }
  return apiRequest<{ deleted: string; trashed?: boolean; trashId?: string }>(
    `/explorer/entry?${query.toString()}`,
    {
      method: 'DELETE',
    }
  );
}

export interface TrashEntry {
  id: string;
  name: string;
  originalPath: string;
  originalParent: string;
  deletedAt: string;
  isDirectory: boolean;
  sizeBytes: number;
}

export interface TrashListResponse {
  trashPath: string;
  items: TrashEntry[];
}

export function listTrashEntries() {
  return apiRequest<TrashListResponse>('/explorer/trash');
}

export function restoreTrashEntries(ids: string[], overwrite = false) {
  return apiRequest<{ restored: string[] }>('/explorer/trash/restore', {
    method: 'POST',
    body: JSON.stringify({ ids, overwrite }),
  });
}

export function deleteTrashEntry(id: string) {
  const query = new URLSearchParams({ id });
  return apiRequest<{ deleted: string }>(`/explorer/trash?${query.toString()}`, {
    method: 'DELETE',
  });
}

export function emptyTrash() {
  return apiRequest<{ emptied: number }>('/explorer/trash', {
    method: 'DELETE',
  });
}
