import { apiRequest } from './apiClient';

export interface NetworkInterfaceItem {
  name: string;
  driver: string;
  macAddress: string;
  connected: boolean;
  mode: 'dhcp' | 'static';
  ipAddress: string;
  subnetMask: string;
  gateway: string;
  dnsPrimary: string;
  dnsSecondary: string;
}

export interface NetworkIpv4Payload {
  mode: 'dhcp' | 'static';
  ipAddress: string;
  subnetMask: string;
  gateway: string;
  dnsAuto: boolean;
  dnsPrimary: string;
  dnsSecondary: string;
}

export function fetchNetworkInterfaces() {
  return apiRequest<NetworkInterfaceItem[]>('/network/interfaces');
}

export interface PendingIpv4Rollback {
  pending: boolean;
  interface?: string;
  confirmToken?: string;
  targetIp?: string;
  remainingSeconds?: number;
}

export async function applyNetworkIpv4Config(
  interfaceName: string,
  payload: NetworkIpv4Payload
) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 25000);
  try {
    return await apiRequest<{
      rollbackTimeoutSeconds: number;
      confirmToken: string;
      detail: string;
    }>(`/network/interfaces/${encodeURIComponent(interfaceName)}/ipv4`, {
      method: 'PUT',
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function fetchPendingIpv4Rollback() {
  return apiRequest<PendingIpv4Rollback>('/network/ipv4/pending');
}

export function confirmNetworkIpv4(confirmToken: string) {
  return apiRequest<{ ok: boolean; detail: string }>('/network/ipv4/confirm', {
    method: 'POST',
    body: JSON.stringify({ confirmToken }),
  });
}

export interface PreparedIpv4Summary {
  interface: string;
  mode: 'dhcp' | 'static';
  ipAddress: string;
  subnetMask: string;
  prefixLen: number | null;
  gateway: string;
  dnsAuto: boolean;
  dnsServers: string[];
}

export interface PrepareIpv4Response {
  ok: boolean;
  prepareToken: string;
  timeoutSeconds: number;
  detail: string;
  summary: PreparedIpv4Summary;
}

export function prepareNetworkIpv4Config(
  interfaceName: string,
  payload: NetworkIpv4Payload
) {
  return apiRequest<PrepareIpv4Response>(
    `/network/interfaces/${encodeURIComponent(interfaceName)}/ipv4/prepare`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function applyPreparedNetworkIpv4(prepareToken: string) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 25000);
  try {
    return await apiRequest<{
      ok: boolean;
      detail: string;
      confirmToken: string;
      rollbackTimeoutSeconds: number;
      targetIp: string;
    }>('/network/ipv4/apply-prepared', {
      method: 'POST',
      body: JSON.stringify({ prepareToken }),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function cancelPreparedNetworkIpv4(prepareToken: string) {
  return apiRequest<{ ok: boolean; detail: string }>('/network/ipv4/cancel-prepared', {
    method: 'POST',
    body: JSON.stringify({ prepareToken }),
  });
}

export function rollbackNetworkIpv4(confirmToken: string) {
  return apiRequest<{ ok: boolean; detail: string }>('/network/ipv4/rollback', {
    method: 'POST',
    body: JSON.stringify({ confirmToken }),
  });
}
