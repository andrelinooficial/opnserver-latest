import { apiRequest } from './apiClient';

export type NotepadLineEnding = 'LF' | 'CRLF';

export interface ServerTextFileResponse {
  path: string;
  name: string;
  content: string;
  encoding: string;
  lineEnding: NotepadLineEnding;
  sizeBytes: number;
  readOnly?: boolean;
}

export interface SaveServerTextFilePayload {
  path: string;
  content: string;
  lineEnding: NotepadLineEnding;
}

export interface SaveServerTextFileResponse {
  path: string;
  sizeBytes: number;
  savedAt: string;
}

/**
 * Estrutura preparada para leitura real de arquivos de texto no Ubuntu Server
 * (equivalente web ao editor nano via API controlada do backend).
 */
export function readServerTextFile(
  path: string
): Promise<ServerTextFileResponse> {
  const query = new URLSearchParams({ path });
  return apiRequest<ServerTextFileResponse>(`/explorer/file?${query.toString()}`);
}

/**
 * Estrutura preparada para gravação real de arquivos de texto no Ubuntu Server
 * respeitando diretórios autorizados, permissões Linux e auditoria no backend.
 */
export function saveServerTextFile(
  payload: SaveServerTextFilePayload
): Promise<SaveServerTextFileResponse> {
  return apiRequest<SaveServerTextFileResponse>('/explorer/file', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}
