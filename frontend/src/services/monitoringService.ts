import { apiRequest, type ServiceHealthState } from './apiClient';

export interface CpuMetrics {
  model: string;
  usagePercent: number;
  speedGhz: number;
  baseSpeedGhz: number;
  sockets: number;
  cores: number;
  logicalProcessors: number;
  processesCount: number;
  threadsCount: number;
  uptimeSeconds: number;
  history: number[];
}

export interface MemoryMetrics {
  usedGb: number;
  totalGb: number;
  usagePercent: number;
  history: number[];
}

export interface StorageDiskMetrics {
  device: string;
  mountpoint: string;
  usedGb: number;
  totalGb: number;
  usagePercent: number;
}

export interface NetworkInterfaceMetrics {
  name: string;
  ipAddress: string;
  rxKbps: number;
  txKbps: number;
  status: string;
}

export interface ServiceMonitorItem {
  name: string;
  displayName: string;
  status: ServiceHealthState;
  pid: number | null;
}

export interface ProcessMonitorItem {
  pid: number;
  name: string;
  user: string;
  cpuPercent: number;
  memoryMb: number;
  status: string;
}

export interface ServerMonitoringOverview {
  hostname: string;
  osVersion: string;
  cpu: CpuMetrics;
  memory: MemoryMetrics;
  disks: StorageDiskMetrics[];
  interfaces: NetworkInterfaceMetrics[];
  services: ServiceMonitorItem[];
  processes: ProcessMonitorItem[];
}

export function fetchMonitoringOverview() {
  return apiRequest<ServerMonitoringOverview>('/monitoring/overview');
}
