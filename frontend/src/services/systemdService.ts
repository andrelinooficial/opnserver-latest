import { apiRequest } from './apiClient';

export type SystemdServiceAction =
  | 'start'
  | 'stop'
  | 'restart'
  | 'enable'
  | 'disable';

export interface LinuxServiceItem {
  unit: string;
  display_name: string;
  description: string;
  status: 'running' | 'stopped' | 'failed' | 'inactive';
  startup_type: 'automatic' | 'manual' | 'disabled';
  logon_as: string;
  sub_state?: string;
  pid?: number | null;
  authorized?: boolean;
}

export interface LinuxServiceLogsResponse {
  unit: string;
  lines: string[];
}

export function fetchLinuxServices(): Promise<LinuxServiceItem[]> {
  return apiRequest<LinuxServiceItem[]>('/api/services');
}

export function runLinuxServiceAction(
  unit: string,
  action: SystemdServiceAction
): Promise<LinuxServiceItem> {
  return apiRequest<LinuxServiceItem>(
    `/api/services/${encodeURIComponent(unit)}/action`,
    {
      method: 'POST',
      body: JSON.stringify({ action }),
    }
  );
}

export function fetchLinuxServiceLogs(
  unit: string
): Promise<LinuxServiceLogsResponse> {
  return apiRequest<LinuxServiceLogsResponse>(
    `/api/services/${encodeURIComponent(unit)}/logs`
  );
}
