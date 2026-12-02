import { apiRequest } from './apiClient';

export type DnsRecordType =
  | 'A'
  | 'AAAA'
  | 'CNAME'
  | 'MX'
  | 'NS'
  | 'TXT'
  | 'SRV'
  | 'PTR'
  | 'SOA';

export type DnsZoneKind = 'forward' | 'reverse';

export interface DnsZone {
  name: string;
  kind: DnsZoneKind;
  backend: string;
  is_ad_integrated?: boolean;
}

export interface DnsRecord {
  id: string;
  zone: string;
  name: string;
  type: DnsRecordType;
  data: string;
  ttl?: number;
  timestamp: string;
  protected?: boolean;
}

export interface DnsOverviewResponse {
  server_name: string;
  domain: string;
  service_status: string;
  forward_zones: DnsZone[];
  reverse_zones: DnsZone[];
}

export interface CreateDnsRecordPayload {
  zone: string;
  name: string;
  type: DnsRecordType;
  data: string;
  priority?: number;
  weight?: number;
  port?: number;
}

export interface CreateDnsZonePayload {
  name: string;
  kind: DnsZoneKind;
}

export function fetchDnsOverview(): Promise<DnsOverviewResponse> {
  return apiRequest<DnsOverviewResponse>('/api/dns/overview');
}

export function fetchDnsZoneRecords(zoneName: string): Promise<DnsRecord[]> {
  return apiRequest<DnsRecord[]>(
    `/api/dns/zones/${encodeURIComponent(zoneName)}/records`
  );
}

export function createDnsRecord(
  payload: CreateDnsRecordPayload
): Promise<DnsRecord> {
  return apiRequest<DnsRecord>('/api/dns/records', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteDnsRecord(
  zoneName: string,
  recordId: string
): Promise<void> {
  return apiRequest<void>(
    `/api/dns/zones/${encodeURIComponent(zoneName)}/records/${encodeURIComponent(
      recordId
    )}`,
    {
      method: 'DELETE',
    }
  );
}

export function createDnsZone(payload: CreateDnsZonePayload): Promise<DnsZone> {
  return apiRequest<DnsZone>('/api/dns/zones', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
