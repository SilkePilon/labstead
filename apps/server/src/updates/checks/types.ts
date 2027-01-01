import type {
  Grade,
  UpdateCheck,
  UpdateFile,
  UpdateNeed,
  UpdateSize,
  UpdateTarget,
  UpdateType,
} from '@labstead/protocol';
import type { SetupAnswer } from '@labstead/sdk';
import type { MovePlan } from '../move/index.ts';
import type { App, Found, Lane, Machine, NotesFound, Offer, Part, Platform, Reported, Wanted } from '../types.ts';

export interface Pending {
  id: string;
  tracked: string;
  target: UpdateTarget;
  type: UpdateType;
  size?: UpdateSize;
  lane: Lane;
  installed: string;
  available: string;
  releasedAt: number | null;
  seenAt: number;
  notes: NotesFound | null;
  wanted?: Wanted;
  offer?: Offer;
  found?: Found;
  reported?: Reported;
}
export interface Earlier {
  available: string;
  state: 'installed' | 'failed' | 'rolledBack';
  downtime: number | null;
  problem?: string;
  blameless?: boolean;
  at: number;
}
export interface Scene {
  now: number;
  app?: App;
  parts: Part[];
  machines: Machine[];
  others: Machine[];
  platform?: Platform;
  streams: number;
  setup?: SetupAnswer;
  files: UpdateFile[];
  earlier: Earlier[];
  issues?: { open: number; last?: number };
  siblings: Pending[];
  plugin?: Reported;
  refusal?: string;
  closed?: string;
  move?: MovePlan;
}
export interface Finding {
  icon?: string;
  name?: string;
  value?: string;
  note?: string;
  result?: Grade;
  needs?: UpdateNeed[];
  verdict?: string;
  after?: string;
  move?: { machine: string; name: string };
  oneway?: boolean;
}
export interface Check {
  id: string;
  weight: number;
  run(pending: Pending, scene: Scene): Finding | Finding[] | undefined;
}
export interface Assessment {
  grade: Grade;
  needs: UpdateNeed[];
  verdict: string;
  checks: UpdateCheck[];
  after?: string;
  move?: Finding['move'];
  undo: boolean;
}
