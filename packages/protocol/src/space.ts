import { z } from 'zod';
import { call, read } from './call.ts';
import type { Task } from './things.ts';

export type SpaceType =
  | 'series'
  | 'movies'
  | 'music'
  | 'books'
  | 'photos'
  | 'videos'
  | 'files'
  | 'downloads'
  | 'containers'
  | 'apps'
  | 'logs'
  | 'folder'
  | 'other';
export interface SpaceNode {
  id: string;
  name: string;
  bytes: number;
  used: number | null;
  type?: SpaceType;
  changed?: number;
  count?: number;
  added?: number;
  logo?: string;
  icon?: string;
  app?: string;
  note?: string;
  unused?: boolean;
  live?: boolean;
  more?: boolean;
  kids?: SpaceNode[];
}
export type SpaceState = 'waiting' | 'busy' | 'ready' | 'partial' | 'asleep' | 'failed' | 'estimate';
export interface SpaceRoot {
  id: string;
  name: string;
  machine?: string;
  inside?: string;
  total: number;
  free: number;
  scanned: number | null;
  state: SpaceState;
  fault?: string;
  since?: number;
  tree: SpaceNode;
}
export interface SpaceUnused {
  id: string;
  name: string;
  reason?: string;
  type: string;
  bytes: number;
  count?: number;
  machine?: string;
  returns: boolean;
  from: 'scan' | 'plugin';
}
export interface SpaceGrowth {
  used: number;
  total: number;
  perDay: number | null;
  fullIn: number | null;
  points: [time: number, used: number][];
}
export interface SpaceLive {
  busy: boolean;
  version: number;
  next: number | null;
  unused: number;
  roots: Omit<SpaceRoot, 'tree'>[];
}
declare module './live.ts' {
  interface Documents {
    space: SpaceLive;
  }
}

const id = z.string().max(600);
export const space = {
  'space.roots': read<SpaceRoot[]>(
    'status',
    'Lists the disks with what fills them',
  )(z.object({ depth: z.number().int().min(1).max(4).default(2) })),
  'space.open': read<SpaceNode>(
    'status',
    'Opens one folder or group on a disk',
  )(z.object({ root: id, id, depth: z.number().int().min(1).max(3).default(2) })),
  'space.scan': call<Task>(
    'jobs',
    'Scans the disks again',
  )(z.object({ root: id.optional(), wake: z.boolean().default(false) })),
  'space.growth': read<SpaceGrowth>(
    'status',
    'Shows how disk usage changed over time',
  )(z.object({ root: id.optional(), days: z.number().int().min(7).max(400).default(90) })),
  'space.unused': read<SpaceUnused[]>('status', 'Lists data that nothing uses')(z.object({})),
  'space.paths': call<{ path: string; bytes: number }[]>(
    'delete',
    'Lists the folders and files behind unused data',
  )(z.object({ id })),
  'space.clean': call<Task[]>(
    'delete',
    'Deletes unused data',
  )(z.object({ ids: z.array(id).min(1).max(50), bytes: z.number().min(0) })),
};
