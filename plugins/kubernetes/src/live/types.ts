import type { Owner, Texts } from '../api/objects.ts';

export interface Slim {
  id: string;
  space: string;
  name: string;
  labels: Texts;
  marks: Texts;
  owner?: Owner | undefined;
  created?: number | undefined;
}
export interface Port {
  name?: string;
  inside: number;
  outside?: number;
  protocol: 'tcp' | 'udp';
}
export interface Ending {
  reason: string;
  message?: string | undefined;
  exit?: number | undefined;
  startedAt?: number | undefined;
  at?: number | undefined;
}
export interface Container {
  name: string;
  image: string;
  digest?: string | undefined;
  cpu?: number | undefined;
  cpuLimit?: number | undefined;
  memory?: number | undefined;
  memoryLimit?: number | undefined;
  ports: Port[];
  devices: string[];
  mounts: { inside: string; outside?: string; claim?: string }[];
  state: 'running' | 'waiting' | 'ended' | 'unknown';
  reason?: string | undefined;
  message?: string | undefined;
  since?: number | undefined;
  exit?: number | undefined;
  ready: boolean;
  restarts: number;
  last?: Ending | undefined;
}
export interface Folder {
  path: string;
  server?: string;
  type: 'folder' | 'share';
  mount: string;
}
export interface Pod extends Slim {
  node?: string | undefined;
  phase: string;
  reason?: string | undefined;
  message?: string | undefined;
  started?: number | undefined;
  ended?: number | undefined;
  deleting?: number | undefined;
  ip?: string | undefined;
  hostNetwork: boolean;
  ready: boolean;
  readySince?: number | undefined;
  unscheduled?: string | undefined;
  containers: Container[];
  inits: Container[];
  claims: string[];
  folders: Folder[];
}
export type WorkloadKind = 'Deployment' | 'StatefulSet' | 'DaemonSet';
export interface Workload extends Slim {
  kind: WorkloadKind;
  stopped?: boolean;
  podLabels: Texts;
  selector: Texts;
  wanted: number;
  ready: number;
  updated: number;
  current: boolean;
  stalled?: string | undefined;
  containers: { name: string; image: string }[];
  claims: string[];
  mentions: string[];
}
export interface CronJob extends Slim {
  schedule: string;
  zone?: string | undefined;
  suspended: boolean;
  lastAt?: number | undefined;
  podLabels: Texts;
}
export interface Job extends Slim {
  started?: number | undefined;
  ended?: number | undefined;
  active: number;
  result?: 'succeeded' | 'failed' | undefined;
  problem?: string | undefined;
  suspended: boolean;
  hook: boolean;
}
export interface Node extends Slim {
  labels: Texts;
  ready: 'yes' | 'no' | 'unknown';
  since?: number | undefined;
  message?: string | undefined;
  pressures: { type: string; since?: number | undefined; message?: string | undefined }[];
  cordoned: boolean;
  taints: { key: string; value?: string; effect: string }[];
  cores?: number | undefined;
  memory?: number | undefined;
  disk?: number | undefined;
  freeMemory?: number | undefined;
  freeCores?: number | undefined;
  addresses: { type: string; address: string }[];
  machineId: string;
  uuid: string;
  bootId: string;
  kernel: string;
  system: string;
  runtime: string;
  version: string;
  arch: string;
  provider: string;
}
export interface Service extends Slim {
  type: string;
  selector: Texts;
  clusterIp?: string | undefined;
  loadBalancerClass?: string | undefined;
  externalName?: string | undefined;
  entries: string[];
  ports: Port[];
}
export interface Rule {
  host: string;
  path?: string | undefined;
  service?: string | undefined;
  serviceSpace?: string | undefined;
  port?: string | undefined;
}
export interface Ingress extends Slim {
  source: 'Ingress' | 'HTTPRoute' | 'IngressRoute';
  className?: string | undefined;
  secure: string[] | 'all' | 'none';
  secrets: string[];
  rules: Rule[];
  parents: string[];
  middlewares: string[];
  entries: string[];
}
export interface Gateway extends Slim {
  className: string;
  listeners: { name: string; protocol: string; port: number; hostname?: string; secrets: string[] }[];
  entries: string[];
}
export interface Claim extends Slim {
  phase: string;
  size?: number | undefined;
  asked?: number | undefined;
  className?: string | undefined;
  volume?: string | undefined;
  modes: string[];
  resizing?: string | undefined;
}
export interface Volume extends Slim {
  phase: string;
  size?: number | undefined;
  className?: string | undefined;
  policy?: string | undefined;
  claim?: { space: string; name: string; uid?: string } | undefined;
  source: {
    type: 'folder' | 'share' | 'disk' | 'driver';
    driver?: string;
    path?: string;
    server?: string;
    handle?: string;
  };
  since?: number | undefined;
  nodes?: string[] | undefined;
}
export interface StorageClass extends Slim {
  provisioner: string;
  grows: boolean;
  standard: boolean;
  waits: boolean;
}
export interface ClassInfo extends Slim {
  controller: string;
  standard: boolean;
}
export interface Certificate extends Slim {
  hosts: string[];
  secret: string;
  issuer: string;
  expires?: number | undefined;
  issued?: number | undefined;
  ready: boolean;
  message?: string | undefined;
  changed?: number | undefined;
  failed?: number | undefined;
  failure?: string | undefined;
}
export interface Notice extends Slim {
  reason: string;
  message: string;
  on: { kind: string; space: string; name: string; uid: string };
  first?: number | undefined;
  last: number;
  count: number;
}
export interface Postgres extends Slim {
  wanted: number;
  ready: number;
  phase: string;
  image?: string | undefined;
  hibernated: boolean;
}
export interface VirtualMachine extends Slim {
  status: string;
  running: boolean;
}
export type NamedOnly = Slim;
