export interface About {
  hostname: string;
  kernel: string;
  arch: string;
  offset: number;
  root: boolean;
  os?: string;
  osVersion?: string;
  system: string;
  container?: string;
  virtual?: string;
  machineId?: string;
  uuid?: string;
  macs: string[];
  ips: string[];
  model?: string;
  shape?: 'server' | 'desktop' | 'mini' | 'laptop' | 'board' | 'nas' | 'router';
  chip?: string;
  threads?: number;
  reboot?: string;
}

export interface Counters {
  at: number;
  cpu: { busy: number; total: number }[];
  network: Record<string, { received: number; sent: number }>;
  energy: Record<string, { value: number; range: number }>;
  rested: Record<string, number>;
}

export interface Values {
  cpu?: number;
  bootedAt?: number;
  memoryUsed?: number;
  memorySize?: number;
  swapUsed?: number;
  swapSize?: number;
  load?: number;
  pressure?: number;
  temperature?: number;
  gpu?: number;
  power?: number;
}

export interface Live {
  counters: Counters;
  values: Values;
}

export interface Mount {
  device: string;
  type: string;
  path: string;
  used: number;
  size: number;
  readOnly: boolean;
}
export type Health = 'healthy' | 'rebuilding' | 'degraded' | 'failed';
export interface Pool {
  name: string;
  state: Health;
  used?: number;
  size?: number;
  layout?: string;
  disks: string[];
  progress?: number;
  checkedAt?: number;
  errors?: number;
  problem?: string;
  apart?: boolean;
}
export interface Storage {
  mounts: Mount[];
  pools: Pool[];
}

export interface Disk {
  name: string;
  path: string;
  size?: number;
  type?: 'ssd' | 'hdd' | 'card' | 'usb';
  model?: string;
  serial?: string;
  lifeLeft?: number;
  worn?: boolean;
}
export interface Plugged {
  name: string;
  path?: string;
  id?: string;
}

export const some = <T extends object>(value: T): T =>
  Object.fromEntries(
    Object.entries(value).filter(([, part]) => part !== undefined && part !== '' && !Number.isNaN(part)),
  ) as T;
export const sum = (values: Iterable<number>) => {
  let total = 0;
  for (const value of values) total += value;
  return total;
};
