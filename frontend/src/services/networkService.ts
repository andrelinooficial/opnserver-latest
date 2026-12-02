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

export function applyNetworkIpv4Config(
  interfaceName: string,
  payload: NetworkIpv4Payload
) {
  return apiRequest<{ rollbackTimeoutSeconds: number; detail: string }>(
    `/network/interfaces/${encodeURIComponent(interfaceName)}/ipv4`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    }
  );
}
