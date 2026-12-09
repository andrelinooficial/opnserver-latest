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
  children?: AdContainerNode[];
}

export interface AdDirectoryObject {
  dn: string;
  name: string;
  type: AdObjectType;
  description: string;
  enabled?: boolean;
}

export interface AdOverviewResponse {
  domainName: string;
  netbiosName: string;
  containers: AdContainerNode[];
  savestates: AdDirectoryObject[];
}

export function fetchAdOverview() {
  return apiRequest<AdOverviewResponse>('/ad/overview');
}

export function fetchAdObjects(containerDn: string) {
  const query = encodeURIComponent(containerDn);
  return apiRequest<AdDirectoryObject[]>(`/ad/objects?dn=${query}`);
}

export interface CreateAdOuPayload {
  name: string;
  parentDn: string;
  description?: string;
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
