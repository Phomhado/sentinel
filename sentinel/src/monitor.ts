export interface Capacity {
  total: number;
  used: number;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  startTime: number;
  cpuUsage: number;
  memoryUsage: number;
  canTerminate: boolean;
}

export interface Snapshot {
  cpuUsage: number | null;
  memory: Capacity | null;
  disk: Capacity | null;
  network: { receivedPerSecond: number; transmittedPerSecond: number } | null;
  uptime: number;
  processes: ProcessInfo[];
}

export const refreshIntervals = [1000, 2000, 5000, 10000] as const;
export const defaultRefresh = 2000;
export const refreshKey = "sentinel.refresh-ms";

export function parseRefresh(value: string | null): number {
  return refreshIntervals.find((interval) => interval === Number(value)) ?? defaultRefresh;
}

export type SortKey = "name" | "pid" | "cpuUsage" | "memoryUsage";

export function selectProcesses(
  processes: readonly ProcessInfo[],
  query: string,
  key: SortKey,
  ascending: boolean,
): ProcessInfo[] {
  const needle = query.trim().toLowerCase();
  const direction = ascending ? 1 : -1;
  return processes
    .filter((process) => process.name.toLowerCase().includes(needle) || String(process.pid).includes(needle))
    .sort((left, right) => {
      const comparison = key === "name"
        ? left.name.localeCompare(right.name)
        : left[key] - right[key];
      return direction * comparison || left.pid - right.pid;
    });
}

export function usagePercent(capacity: Capacity | null): number | null {
  return capacity && capacity.total > 0 ? capacity.used / capacity.total * 100 : null;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${Math.round(bytes)} B`;
}
