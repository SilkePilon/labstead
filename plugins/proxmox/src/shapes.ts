import type { GuestType } from './places.ts';

interface Load {
  cpu?: number;
  maxcpu?: number;
  mem?: number;
  maxmem?: number;
  disk?: number;
  maxdisk?: number;
  uptime?: number;
}
export interface NodeEntry extends Load {
  type: 'node';
  id: string;
  node: string;
  status: 'online' | 'offline' | 'unknown';
}
export interface GuestEntry extends Load {
  type: GuestType;
  id: string;
  node: string;
  vmid: number;
  name?: string;
  status: string;
  template?: number | boolean;
  tags?: string;
  lock?: string;
  hastate?: string;
  netin?: number;
  netout?: number;
}
export interface StorageEntry {
  type: 'storage';
  id: string;
  storage: string;
  node: string;
  status: string;
  shared?: number | boolean;
  plugintype?: string;
  content?: string;
  disk?: number;
  maxdisk?: number;
}
export type Resource = NodeEntry | GuestEntry | StorageEntry;

export interface ClusterEntry {
  type: 'cluster';
  name: string;
  quorate: number | boolean;
  nodes: number;
}
export interface MemberEntry {
  type: 'node';
  name: string;
  ip?: string;
  online?: number | boolean;
  local?: number | boolean;
}
export type StatusEntry = ClusterEntry | MemberEntry;

export interface StorageConfig {
  storage: string;
  type: string;
  path?: string;
  pool?: string;
  vgname?: string;
  thinpool?: string;
  server?: string;
  export?: string;
  share?: string;
  disable?: number | boolean;
}
export type Config = Record<string, string | number | undefined>;
