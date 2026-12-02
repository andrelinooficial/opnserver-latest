import { apiRequest } from './apiClient';

export interface TerminalSessionInfo {
  connected: boolean;
  username: string;
  hostname: string;
  cwd: string;
  shell: string;
  os_release?: string;
}

export interface TerminalExecuteRequest {
  command: string;
  cwd?: string;
}

export interface TerminalExecuteResponse {
  stdout: string;
  stderr: string;
  exit_code: number;
  cwd: string;
  executed_at: string;
}

export function fetchTerminalSession(): Promise<TerminalSessionInfo> {
  return apiRequest<TerminalSessionInfo>('/api/terminal/session');
}

export function executeTerminalCommand(
  payload: TerminalExecuteRequest
): Promise<TerminalExecuteResponse> {
  return apiRequest<TerminalExecuteResponse>('/api/terminal/execute', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getTerminalWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/terminal/ws`;
}
