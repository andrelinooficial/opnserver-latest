import { apiRequest } from './apiClient';

export type AdObjectType =
  | 'Usuário'
  | 'Grupo de Segurança'
  | 'Computador'
  | 'Unidade Organizacional'
  | 'Contêiner';

export interface AdContainerNode {
  dn: string;
  name: string;
  kind: 'domain' | 'ou' | 'container' | 'builtin' | 'dc';
  protected?: boolean;
  children?: AdContainerNode[];
}

export interface AdDirectoryObject {
  dn: string;
  name: string;
  samAccountName?: string;
  type: AdObjectType;
  description: string;
  enabled?: boolean;
  autoDisabledByLogonHours?: boolean;
  protected?: boolean;
}

export interface AdOverviewResponse {
  domainName: string;
  netbiosName: string;
  containers: AdContainerNode[];
  savestates: AdDirectoryObject[];
  hideSystemUsersAndGroups?: boolean;
}

export function fetchAdOverview() {
  return apiRequest<AdOverviewResponse>('/ad/overview');
}

export function saveAdViewPreferences(hideSystemUsersAndGroups: boolean) {
  return apiRequest<{ ok: boolean; hideSystemUsersAndGroups: boolean }>('/ad/preferences', {
    method: 'POST',
    body: JSON.stringify({ hideSystemUsersAndGroups }),
  });
}

export function fetchAdObjects(containerDn: string) {
  const query = encodeURIComponent(containerDn);
  return apiRequest<AdDirectoryObject[]>(`/ad/objects?dn=${query}`);
}

export interface CreateAdOuPayload {
  name: string;
  parentDn: string;
  protectFromDeletion?: boolean;
}

export interface CreateAdOuResponse {
  ok: boolean;
  dn: string;
  name: string;
}

export function createAdOu(payload: CreateAdOuPayload) {
  return apiRequest<CreateAdOuResponse>('/ad/ou', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function setAdOuProtection(dn: string, protectedFlag: boolean) {
  return apiRequest<{ ok: boolean; dn: string; protected: boolean }>(
    '/ad/ou/protection',
    {
      method: 'PATCH',
      body: JSON.stringify({ dn, protected: protectedFlag }),
    }
  );
}

export function deleteAdOu(dn: string, forceSubtree = true) {
  return apiRequest<{ ok: boolean; deletedDn: string }>('/ad/ou/delete', {
    method: 'POST',
    body: JSON.stringify({ dn, forceSubtree }),
  });
}

export function moveAdComputer(dn: string, targetOuDn: string) {
  return apiRequest<{
    ok: boolean;
    oldDn: string;
    newDn: string;
    targetOuDn: string;
  }>('/ad/computer/move', {
    method: 'POST',
    body: JSON.stringify({ dn, targetOuDn }),
  });
}

export function moveAdUser(dn: string, targetOuDn: string) {
  return apiRequest<{
    ok: boolean;
    oldDn: string;
    newDn: string;
    targetOuDn: string;
  }>('/ad/user/move', {
    method: 'POST',
    body: JSON.stringify({ dn, targetOuDn }),
  });
}

export function deleteAdComputer(dn: string) {
  return apiRequest<{ ok: boolean; deletedDn: string; name?: string }>(
    '/ad/computer/delete',
    {
      method: 'POST',
      body: JSON.stringify({ dn }),
    }
  );
}

export interface AdComputerDetails {
  dn: string;
  name: string;
  samAccountName: string;
  dnsHostName: string;
  description: string;
  location: string;
  operatingSystem: string;
  operatingSystemVersion: string;
  operatingSystemServicePack: string;
  enabled: boolean;
  isDomainController: boolean;
  primaryGroupId: string;
  primaryGroupDn: string;
  primaryGroupName: string;
  memberOf: AdUserGroupMembership[];
  whenCreated: string;
  whenChanged: string;
}

export interface UpdateAdComputerPayload {
  dn: string;
  description: string;
  location: string;
  memberOfDns?: string[];
}

export function setAdComputerStatus(dn: string, enabled: boolean) {
  return apiRequest<{
    ok: boolean;
    dn: string;
    name?: string;
    samAccountName?: string;
    enabled: boolean;
  }>('/ad/computer/status', {
    method: 'POST',
    body: JSON.stringify({ dn, enabled }),
  });
}

export function resetAdComputerAccount(dn: string) {
  return apiRequest<{
    ok: boolean;
    dn: string;
    name?: string;
    samAccountName?: string;
  }>('/ad/computer/reset', {
    method: 'POST',
    body: JSON.stringify({ dn }),
  });
}

export function fetchAdComputerDetails(dn: string) {
  return apiRequest<{ ok: boolean; computer: AdComputerDetails }>(
    `/ad/computer/details?dn=${encodeURIComponent(dn)}`
  );
}

export function updateAdComputer(payload: UpdateAdComputerPayload) {
  return apiRequest<{
    ok: boolean;
    dn: string;
    name?: string;
    samAccountName?: string;
  }>('/ad/computer/update', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface CreateAdUserPayload {
  parentDn: string;
  firstName: string;
  initials: string;
  lastName: string;
  fullName: string;
  userLogonName: string;
  samAccountName: string;
  password: string;
  mustChangePassword: boolean;
  cannotChangePassword: boolean;
  passwordNeverExpires: boolean;
  accountDisabled: boolean;
  templateDn?: string;
  office?: string;
  description?: string;
  profilePath?: string;
  scriptPath?: string;
  homeDirectory?: string;
  homeDrive?: string;
  logonHours?: boolean[];
  accountExpiresNever?: boolean;
  accountExpiresDate?: string;
  memberOfDns?: string[];
}

export interface CreateAdUserResponse {
  ok: boolean;
  dn: string;
  samAccountName: string;
  fullName: string;
  upn: string;
  parentDn: string;
}

export function createAdUser(payload: CreateAdUserPayload) {
  return apiRequest<CreateAdUserResponse>('/ad/user', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteAdUser(dn: string) {
  return apiRequest<{
    ok: boolean;
    deletedDn: string;
    name?: string;
    samAccountName?: string;
  }>('/ad/user/delete', {
    method: 'POST',
    body: JSON.stringify({ dn }),
  });
}

export interface AdUserGroupMembership {
  dn: string;
  name: string;
  isPrimary: boolean;
}

export interface AdGroupItem {
  dn: string;
  name: string;
  samAccountName: string;
  description: string;
}

export interface AdUserDetails {
  ok: boolean;
  dn: string;
  cn: string;
  domainName: string;
  netbiosName: string;
  firstName: string;
  initials: string;
  lastName: string;
  displayName: string;
  description: string;
  office: string;
  telephone: string;
  email: string;
  webPage: string;
  userLogonName: string;
  samAccountName: string;
  mustChangePassword: boolean;
  cannotChangePassword: boolean;
  passwordNeverExpires: boolean;
  accountDisabled: boolean;
  autoDisabledByLogonHours?: boolean;
  isLockedOut: boolean;
  logonHours?: boolean[];
  profilePath?: string;
  scriptPath?: string;
  homeDirectory?: string;
  homeDrive?: string;
  primaryGroupName?: string;
  memberOfGroups?: AdUserGroupMembership[];
  accountExpiresNever?: boolean;
  accountExpiresDate?: string;
}

export interface UpdateAdUserPayload {
  dn: string;
  firstName: string;
  initials: string;
  lastName: string;
  displayName: string;
  description: string;
  office: string;
  telephone: string;
  email: string;
  webPage: string;
  userLogonName: string;
  samAccountName: string;
  mustChangePassword: boolean;
  cannotChangePassword: boolean;
  passwordNeverExpires: boolean;
  accountDisabled: boolean;
  unlockAccount: boolean;
  logonHours?: boolean[];
  profilePath?: string;
  scriptPath?: string;
  homeDirectory?: string;
  homeDrive?: string;
  memberOfDns?: string[];
  accountExpiresNever?: boolean;
  accountExpiresDate?: string;
}

export function fetchAdGroups() {
  return apiRequest<AdGroupItem[]>('/ad/groups');
}

export interface CreateAdGroupPayload {
  parentDn: string;
  name: string;
  samAccountName: string;
  groupScope: 'Global' | 'Domain' | 'Universal';
  groupType: 'Security' | 'Distribution';
  description?: string;
}

export function createAdGroup(payload: CreateAdGroupPayload) {
  return apiRequest<{
    ok: boolean;
    dn: string;
    name: string;
    samAccountName: string;
    groupScope: string;
    groupType: string;
    parentDn: string;
  }>('/ad/group', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface AdPrincipalItem {
  dn: string;
  name: string;
  samAccountName: string;
  type: 'Usuário' | 'Computador' | 'Grupo de Segurança';
  description?: string;
}

export interface AdGroupDetails {
  ok: boolean;
  dn: string;
  name: string;
  samAccountName: string;
  description: string;
  email: string;
  groupScope: 'Global' | 'Domain' | 'Universal';
  groupType: 'Security' | 'Distribution';
  isSystemGroup: boolean;
  members: AdPrincipalItem[];
  memberOfGroups: AdUserGroupMembership[];
}

export interface UpdateAdGroupPayload {
  dn: string;
  samAccountName: string;
  description: string;
  email: string;
  memberDns: string[];
  memberOfDns: string[];
}

export function fetchAdPrincipals() {
  return apiRequest<AdPrincipalItem[]>('/ad/principals');
}

export function fetchAdGroupDetails(dn: string) {
  return apiRequest<AdGroupDetails>(`/ad/group/details?dn=${encodeURIComponent(dn)}`);
}

export function updateAdGroup(payload: UpdateAdGroupPayload) {
  return apiRequest<AdGroupDetails>('/ad/group/update', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteAdGroup(dn: string) {
  return apiRequest<{
    ok: boolean;
    deletedDn: string;
    name?: string;
    samAccountName?: string;
  }>('/ad/group/delete', {
    method: 'POST',
    body: JSON.stringify({ dn }),
  });
}

export function fetchAdUserDetails(dn: string) {
  return apiRequest<AdUserDetails>(`/ad/user/details?dn=${encodeURIComponent(dn)}`);
}

export function updateAdUser(payload: UpdateAdUserPayload) {
  return apiRequest<AdUserDetails>('/ad/user/update', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface AdOuDetails {
  ok: boolean;
  dn: string;
  name: string;
  description: string;
  isDomainControllers: boolean;
  protected?: boolean;
  oldDn?: string;
  newDn?: string;
}

export function fetchAdOuDetails(dn: string) {
  return apiRequest<AdOuDetails>(`/ad/ou/details?dn=${encodeURIComponent(dn)}`);
}

export function updateAdOu(payload: { dn: string; name: string; description: string }) {
  return apiRequest<AdOuDetails>('/ad/ou/update', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function resetAdUserPassword(payload: {
  dn: string;
  newPassword: string;
  mustChangePassword: boolean;
  unlockAccount: boolean;
}) {
  return apiRequest<{
    ok: boolean;
    dn: string;
    samAccountName?: string;
    name?: string;
  }>('/ad/user/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function setAdUserStatus(dn: string, enabled: boolean) {
  return apiRequest<{
    ok: boolean;
    dn: string;
    samAccountName?: string;
    name?: string;
    enabled: boolean;
  }>('/ad/user/status', {
    method: 'POST',
    body: JSON.stringify({ dn, enabled }),
  });
}
