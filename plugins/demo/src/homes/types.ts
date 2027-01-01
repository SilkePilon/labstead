import type { Rhythm } from '../noise.ts';

export type HomeId = 'home' | 'cluster';
export type Need =
  | 'outage'
  | 'build'
  | 'breaking'
  | 'rights'
  | 'sessions'
  | 'config'
  | 'files'
  | 'data'
  | 'retired'
  | 'oneway'
  | 'reboot'
  | 'security'
  | 'restart';

export interface DiskSpec {
  id: string;
  name: string;
  type: 'ssd' | 'hdd' | 'card';
  size: number;
  model: string;
  lifeLeft?: number;
  written?: number;
  temperature: number;
  path: string;
  pool?: string;
  problem?: string;
}
export interface MachineSpec {
  id: string;
  name: string;
  shape: 'mini' | 'board' | 'nas';
  model: string;
  chip: string;
  arch: 'amd64' | 'arm64';
  os: string;
  osVersion: string;
  kernel: string;
  role?: string;
  threads: number;
  memory: number;
  memoryUsed: number;
  disk: number;
  diskUsed: number;
  cpu: number;
  temperature: number;
  watts: number;
  down: number;
  up: number;
  booted: number;
  rhythm: Rhythm;
  ip: string;
  disks: DiskSpec[];
  rebootReason?: string;
  plugged?: { name: string; path: string; id: string };
}

export interface PartSpec {
  id: string;
  image?: string;
  version?: string;
  share: number;
  machines?: string[];
  database?: string;
  crashes?: { perDay: number; reason: string; code: number };
  everywhere?: boolean;
}
export interface AppSpec {
  id: string;
  name: string;
  logo: string;
  about: string;
  category: string;
  version: string;
  image: string;
  cpu: number;
  memory: number;
  port: number;
  answer?: number;
  reach?: 'public' | 'private' | 'local';
  host?: string;
  protection?: 'none' | 'password' | 'twoFactor' | 'single';
  unusedOutside?: number;
  machines: string[];
  rhythm?: Rhythm;
  parts?: PartSpec[];
  stats?: [value: number, unit: string][];
  memoryLimit?: number;
  memoryReserved?: number;
  cpuLimit?: number;
  space?: string;
  chart?: { name: string; source: string; version: string };
  variables?: Record<string, string>;
  secrets?: string[];
  volumes?: { id: string; name: string; path: string; size?: number; grows?: boolean }[];
  outage?: { every: number; minutes: number; reason: string };
  outOfSync?: string;
}

export interface UpdateSpec {
  id: string;
  app?: string;
  part?: string;
  name?: string;
  type?: 'app' | 'chart' | 'packages' | 'firmware' | 'platform' | 'appliance';
  machines?: string[];
  installed?: string;
  next?: string;
  size?: 'major' | 'minor' | 'patch' | 'packages';
  every: number;
  released: number;
  waits: number;
  state?: 'review' | 'ready' | 'blocked';
  needs?: Need[];
  checks?: [name: string, value: string, note?: string, result?: 'ok' | 'look' | 'stop'][];
  notes: string[];
  download?: number;
  downtime?: number;
  undo?: boolean;
  after?: string;
  problem?: string;
  packages?: [name: string, installed: string, available: string, security?: boolean][];
  affects?: string[];
  severity?: 'low' | 'medium' | 'high';
  fails?: string;
}

export interface VolumeSpec {
  id: string;
  name: string;
  apps: string[];
  type: 'volume' | 'folder' | 'share' | 'dataset';
  used: number;
  size: number;
  perDay: number;
  path: string;
  pool?: string;
  copies?: [healthy: number, wanted: number];
  grows?: boolean;
  problem?: string;
}
export interface DeviceSpec {
  id: string;
  name: string;
  type: 'laptop' | 'desktop' | 'phone' | 'tablet' | 'tv' | 'nas' | 'server' | 'router' | 'smart' | 'accessPoint';
  os?: string;
  owner?: string;
  network: 'cable' | 'wifi' | 'private';
  connection?: 'direct' | 'relayed';
  through?: string;
  latency: number;
  down: number;
  up: number;
  away?: [from: number, to: number];
  offline?: boolean;
  blocked?: boolean;
  apps?: string[];
  shares?: string[];
}
export interface JobSpec {
  id: string;
  name: string;
  every: number;
  at: number;
  took: number;
  fails?: { odd: boolean; problem: string } | { every: number; problem: string };
  app?: string;
  machine?: string;
  schedule?: string;
}
export interface FolderSpec {
  id: string;
  name: string;
  type:
    | 'series'
    | 'movies'
    | 'music'
    | 'books'
    | 'photos'
    | 'videos'
    | 'files'
    | 'downloads'
    | 'containers'
    | 'logs'
    | 'other';
  size: number;
  perMonth: number;
  items?: number;
  path: string;
  volume?: string;
  app?: string;
  largest: [name: string, size: number, usedDaysAgo: number, unused?: string, items?: number][];
}
export interface UnusedSpec {
  id: string;
  name: string;
  type: 'media' | 'downloads' | 'images' | 'volumes' | 'logs';
  size: number;
  items?: number;
  reason: string;
  returns?: boolean;
}
export interface SiteSpec {
  id: string;
  name: string;
  host: string;
  visitors: number;
  answer: number;
  errors: number;
  version: string;
  deployed: number;
  app?: string;
}
export interface RepoSpec {
  id: string;
  name: string;
  pulls: number;
  issues: number;
  private: boolean;
  pushed: number;
}

export interface HomeSpec {
  id: HomeId;
  platform: {
    id: string;
    name: string;
    type: 'containers' | 'cluster';
    version: string;
    logo: string;
    machines: string[];
    shared: boolean;
  };
  machines: MachineSpec[];
  apps: AppSpec[];
  updates: UpdateSpec[];
  volumes: VolumeSpec[];
  pools: {
    id: string;
    name: string;
    used: number;
    size: number;
    perDay: number;
    layout: string;
    disks: string[];
    checked: number;
    machine?: string;
  }[];
  folders: FolderSpec[];
  unused: UnusedSpec[];
  syncFolders: { id: string; name: string; size: number; items: number; devices: number; busy?: boolean }[];
  devices: DeviceSpec[];
  jobs: JobSpec[];
  workflows: (JobSpec & { about: string; perDay: number })[];
  sites: SiteSpec[];
  repos: RepoSpec[];
  adblock: { app: string; name: string; queries: number; share: number; listed: number };
  vpn: { app: string; provider: string };
  media: { server: string; movies: string; series: string; downloads: string; requests: string };
  repo: string;
  folder: string;
}
