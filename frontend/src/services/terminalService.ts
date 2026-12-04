import { apiRequest } from './apiClient';

export interface TerminalSessionInfo {
  connected: boolean;
  username: string;
  hostname: string;
  cwd: string;
  shell: string;
  os_release?: string;
}

export function fetchTerminalSession(): Promise<TerminalSessionInfo> {
  return apiRequest<TerminalSessionInfo>('/terminal/session');
}

export function getTerminalWebSocketUrl(cols = 100, rows = 28): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/terminal/ws?cols=${cols}&rows=${rows}`;
}
