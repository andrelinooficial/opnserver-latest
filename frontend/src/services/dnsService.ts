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

export type DnsMutableRecordType = 'A' | 'CNAME' | 'PTR' | 'MX' | 'TXT';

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
  server_ip?: string;
  domain: string;
  service_status: string;
  dns_healthy?: boolean;
  resolution_ok?: boolean;
  resolution_detail?: string;
  forward_zones: DnsZone[];
  reverse_zones: DnsZone[];
}

export interface CreateDnsRecordPayload {
  zone: string;
  name: string;
  type: DnsMutableRecordType;
  data: string;
  priority?: number;
  createPtr?: boolean;
}

export interface CreateDnsRecordResponse {
  record: DnsRecord;
  ptrCreated: boolean;
  ptrMessage: string;
}

export interface UpdateDnsRecordPayload {
  zone: string;
  name: string;
  type: DnsMutableRecordType;
  oldData: string;
  newData: string;
  oldPriority?: number;
  newPriority?: number;
}

export interface DeleteDnsRecordPayload {
  zone: string;
  name: string;
  type: DnsMutableRecordType;
  data: string;
  priority?: number;
}

export interface CreateDnsZonePayload {
  name: string;
  kind: DnsZoneKind;
}

export interface DnsForwardersResponse {
  forwarders: string[];
}

export interface DnsLookupResponse {
  query: string;
  recordType: string;
  answers: string[];
}

export function fetchDnsOverview(): Promise<DnsOverviewResponse> {
  return apiRequest<DnsOverviewResponse>('/dns/overview');
}

export function fetchDnsZoneRecords(zoneName: string): Promise<DnsRecord[]> {
  return apiRequest<DnsRecord[]>(
    `/dns/zones/${encodeURIComponent(zoneName)}/records`
  );
}

export function createDnsZone(payload: CreateDnsZonePayload): Promise<DnsZone> {
  return apiRequest<DnsZone>('/dns/zones', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteDnsZone(name: string): Promise<{ ok: boolean; zone: string }> {
  return apiRequest<{ ok: boolean; zone: string }>('/dns/zones/delete', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export function createDnsRecord(
  payload: CreateDnsRecordPayload
): Promise<CreateDnsRecordResponse> {
  return apiRequest<CreateDnsRecordResponse>('/dns/records', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateDnsRecord(
  payload: UpdateDnsRecordPayload
): Promise<DnsRecord> {
  return apiRequest<DnsRecord>('/dns/records/update', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteDnsRecord(
  payload: DeleteDnsRecordPayload
): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/dns/records/delete', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchDnsForwarders(): Promise<DnsForwardersResponse> {
  return apiRequest<DnsForwardersResponse>('/dns/forwarders');
}

export function updateDnsForwarders(
  forwarders: string[]
): Promise<{ ok: boolean; forwarders: string[] }> {
  return apiRequest<{ ok: boolean; forwarders: string[] }>('/dns/forwarders/update', {
    method: 'POST',
    body: JSON.stringify({ forwarders }),
  });
}

export function testDnsLookup(
  query: string,
  recordType: 'A' | 'CNAME' | 'PTR' | 'MX' | 'TXT' | 'NS' | 'SRV'
): Promise<DnsLookupResponse> {
  return apiRequest<DnsLookupResponse>('/dns/lookup', {
    method: 'POST',
    body: JSON.stringify({ query, recordType }),
  });
}
