import { apiRequest } from './apiClient';

export interface FileServerShare {
  name: string;
  path: string;
  comment: string;
  browseable: boolean;
  readOnly: boolean;
  abe: boolean;
  hidden: boolean;
  protected: boolean;
  uncPath: string;
  existsOnDisk: boolean;
  allowedGroups: string[];
}

export interface FileServerSharesResponse {
  ok: boolean;
  serviceStatus: string;
  smbHealthy: boolean;
  serverName: string;
  defaultRoot: string;
  shares: FileServerShare[];
}

export interface AuthorizedFolderItem {
  name: string;
  path: string;
}

export interface AuthorizedFoldersResponse {
  ok: boolean;
  path: string;
  folders: AuthorizedFolderItem[];
}

export type SharePermissionAccess = 'full' | 'change' | 'read' | 'deny' | 'none';
export type FilesystemAclPerms = 'rwx' | 'r-x' | 'r--' | '---' | '-wx' | '--x';

export interface SharePermissionEntry {
  principal: string;
  isGroup: boolean;
  access: SharePermissionAccess;
}

export interface FilesystemAclEntry {
  principal: string;
  isGroup: boolean;
  perms: FilesystemAclPerms;
}

export interface SharePermissionsResponse {
  ok: boolean;
  name: string;
  path: string;
  sharePermissions: SharePermissionEntry[];
  filesystemAcls: FilesystemAclEntry[];
}

export interface SmbSessionItem {
  sessionId: string;
  username: string;
  groupname: string;
  remoteMachine: string;
  hostname: string;
  dialect: string;
}

export interface SmbOpenFileItem {
  fileId: string;
  servicePath: string;
  filename: string;
  username: string;
}

export interface SmbSessionsResponse {
  ok: boolean;
  sessions: SmbSessionItem[];
  openFiles: SmbOpenFileItem[];
}

export function fetchFileServerShares(): Promise<FileServerSharesResponse> {
  return apiRequest<FileServerSharesResponse>('/fileserver/shares');
}

export function fetchAuthorizedFolders(path = '/srv/shares'): Promise<AuthorizedFoldersResponse> {
  return apiRequest<AuthorizedFoldersResponse>(
    `/fileserver/folders?path=${encodeURIComponent(path)}`
  );
}

export function createFileServerShare(payload: {
  name: string;
  path: string;
  comment: string;
  browseable: boolean;
  readOnly: boolean;
  abe: boolean;
  maxConnections?: number;
}): Promise<{ ok: boolean; name: string; path: string }> {
  return apiRequest<{ ok: boolean; name: string; path: string }>('/fileserver/shares', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateFileServerShare(payload: {
  name: string;
  comment: string;
  browseable: boolean;
  readOnly: boolean;
  abe: boolean;
  maxConnections?: number;
}): Promise<{ ok: boolean; name: string }> {
  return apiRequest<{ ok: boolean; name: string }>('/fileserver/shares/update', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteFileServerShare(name: string): Promise<{ ok: boolean; name: string }> {
  return apiRequest<{ ok: boolean; name: string }>('/fileserver/shares/delete', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export function fetchSharePermissions(name: string): Promise<SharePermissionsResponse> {
  return apiRequest<SharePermissionsResponse>(
    `/fileserver/permissions?name=${encodeURIComponent(name)}`
  );
}

export function saveSharePermissions(payload: {
  name: string;
  sharePermissions: SharePermissionEntry[];
  filesystemAcls?: FilesystemAclEntry[];
  recursive?: boolean;
}): Promise<{ ok: boolean; name: string }> {
  return apiRequest<{ ok: boolean; name: string }>('/fileserver/permissions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchSmbSessions(): Promise<SmbSessionsResponse> {
  return apiRequest<SmbSessionsResponse>('/fileserver/sessions');
}

export interface PathAclsResponse {
  ok: boolean;
  path: string;
  editable: boolean;
  inheritanceDisabled?: boolean;
  acls: FilesystemAclEntry[];
}

export function fetchPathAcls(path: string): Promise<PathAclsResponse> {
  return apiRequest<PathAclsResponse>(
    `/fileserver/path-acls?path=${encodeURIComponent(path)}`
  );
}

export function savePathAcls(payload: {
  path: string;
  acls: FilesystemAclEntry[];
  recursive: boolean;
  inheritanceDisabled?: boolean;
}): Promise<{ ok: boolean; path: string; inheritanceDisabled?: boolean }> {
  return apiRequest<{ ok: boolean; path: string; inheritanceDisabled?: boolean }>('/fileserver/path-acls', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function closeSmbSession(payload: {
  clientIp?: string;
  shareName?: string;
}): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/fileserver/sessions/close', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
