import { apiRequest } from './apiClient';

export type GpoStatusValue = 'enabled' | 'user_disabled' | 'computer_disabled' | 'disabled';

export interface GpoSummary {
  guid: string;
  dn: string;
  displayName: string;
  flags: number;
  status: GpoStatusValue;
  versionNumber: number;
  userVersion: number;
  machineVersion: number;
  fileSysPath: string;
  machineExtensions: string;
  userExtensions: string;
  whenCreated: string;
  whenChanged: string;
  isProtected: boolean;
}

export interface GpoContainerLink {
  gpoDn: string;
  guid: string;
  displayName: string;
  gpoStatus: string;
  options: number;
  enabled: boolean;
  enforced: boolean;
  order: number;
}

export interface GpoContainer {
  dn: string;
  name: string;
  kind: 'domain' | 'ou';
  blockInheritance: boolean;
  links: GpoContainerLink[];
}

export interface GpoOverviewResponse {
  ok: boolean;
  domain: string;
  netbios: string;
  baseDn: string;
  gpos: GpoSummary[];
  containers: GpoContainer[];
}

export interface GpoLinkedLocation {
  containerDn: string;
  containerName: string;
  containerKind: 'domain' | 'ou';
  enabled: boolean;
  enforced: boolean;
  order: number;
}

export interface DriveMapItem {
  letter: string;
  path: string;
  label: string;
  reconnect: boolean;
  action: 'U' | 'C' | 'R' | 'D';
}

export interface SrpAllowedPathItem {
  path: string;
  description: string;
}

export interface GpoAppControl {
  restrictRunEnabled: boolean;
  restrictRunAllowedApps: string[];
  srpEnabled: boolean;
  srpAllowWindowsSystemRoot: boolean;
  srpExcludeLocalAdmins: boolean;
  srpAllowedPaths: SrpAllowedPathItem[];
}

export interface GpoManagedPolicies {
  restrictions: {
    disableCmd: boolean;
    disableRegedit: boolean;
    disableControlPanel: boolean;
    disableTaskManager: boolean;
    blockRemovableStorage: boolean;
  };
  appControl?: GpoAppControl;
  logonSecurity: {
    legalNoticeCaption: string;
    legalNoticeText: string;
    cachedLogonsCount: number | null;
    screenLockTimeoutSec: number | null;
    wallpaperPath: string;
  };
  networkAndUpdates: {
    noAutoRebootWithLoggedOnUsers: boolean;
    proxyEnabled: boolean;
    proxyServer: string;
    proxyOverride: string;
  };
  driveMaps: DriveMapItem[];
  rawUserEntriesCount?: number;
  rawMachineEntriesCount?: number;
}

export interface DomainPasswordPolicy {
  complexity: 'on' | 'off';
  minPwdLength: number;
  historyLength: number;
  minPwdAge: number;
  maxPwdAge: number;
  accountLockoutThreshold: number;
  accountLockoutDuration: number;
  resetAccountLockoutAfter: number;
}

export interface GpoSecurityTrustee {
  sid: string;
  name: string;
}

export interface GpoDetailsResponse {
  ok: boolean;
  gpo: GpoSummary;
  linkedTo: GpoLinkedLocation[];
  securityFiltering?: GpoSecurityTrustee[];
  policies: GpoManagedPolicies;
  domainPasswordPolicy?: DomainPasswordPolicy;
}

export function fetchGpoOverview() {
  return apiRequest<GpoOverviewResponse>('/gpo/overview');
}

export function fetchGpoDetails(guid: string) {
  return apiRequest<GpoDetailsResponse>(`/gpo/items/${encodeURIComponent(guid)}`);
}

export function createGpo(name: string) {
  return apiRequest<{ ok: boolean; gpo: GpoSummary | null }>('/gpo/items', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export function deleteGpo(guid: string) {
  return apiRequest<{ ok: boolean; guid: string }>(`/gpo/items/${encodeURIComponent(guid)}`, {
    method: 'DELETE',
  });
}

export function setGpoStatus(guid: string, status: GpoStatusValue) {
  return apiRequest<{ ok: boolean; guid: string; flags: number; status: GpoStatusValue }>(
    `/gpo/items/${encodeURIComponent(guid)}/status`,
    {
      method: 'PUT',
      body: JSON.stringify({ status }),
    }
  );
}

export function updateGpoPolicies(guid: string, policies: GpoManagedPolicies) {
  return apiRequest<{
    ok: boolean;
    guid: string;
    versionNumber: number;
    userVersion: number;
    machineVersion: number;
    policies: GpoManagedPolicies;
  }>(`/gpo/items/${encodeURIComponent(guid)}/policies`, {
    method: 'PUT',
    body: JSON.stringify(policies),
  });
}

export function setGpoSecurityFiltering(guid: string, trustees: string[]) {
  return apiRequest<{ ok: boolean; guid: string; securityFiltering: GpoSecurityTrustee[] }>(
    `/gpo/items/${encodeURIComponent(guid)}/security-filtering`,
    {
      method: 'PUT',
      body: JSON.stringify({ trustees }),
    }
  );
}

export function setGpoLink(payload: {
  guid: string;
  containerDn: string;
  enabled?: boolean;
  enforced?: boolean;
}) {
  return apiRequest<{ ok: boolean; containerDn: string; guid: string; enabled: boolean; enforced: boolean }>(
    '/gpo/links',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function deleteGpoLink(payload: { guid: string; containerDn: string }) {
  return apiRequest<{ ok: boolean; containerDn: string; guid: string }>('/gpo/links', {
    method: 'DELETE',
    body: JSON.stringify(payload),
  });
}

export function reorderGpoLinks(containerDn: string, orderedGuids: string[]) {
  return apiRequest<{ ok: boolean; containerDn: string; orderedGuids: string[] }>('/gpo/links/reorder', {
    method: 'PUT',
    body: JSON.stringify({ containerDn, orderedGuids }),
  });
}

export function setOuBlockInheritance(containerDn: string, blockInheritance: boolean) {
  return apiRequest<{ ok: boolean; containerDn: string; blockInheritance: boolean }>('/gpo/inheritance', {
    method: 'PUT',
    body: JSON.stringify({ containerDn, blockInheritance }),
  });
}

export function fetchDomainPasswordPolicy() {
  return apiRequest<{ ok: boolean; policy: DomainPasswordPolicy }>('/gpo/password-policy');
}

export function updateDomainPasswordPolicy(policy: Partial<DomainPasswordPolicy>) {
  return apiRequest<{ ok: boolean; policy: DomainPasswordPolicy }>('/gpo/password-policy', {
    method: 'PUT',
    body: JSON.stringify(policy),
  });
}
