import type { Draft, update } from '@labstead/sdk';
import { z } from 'zod';
import { call, read } from './call.ts';
import type { Task, TaskLog } from './things.ts';

type UpdateFields = Draft<typeof update>;
export type UpdateType = UpdateFields['type'];
export type UpdateSize = NonNullable<UpdateFields['size']>;
export type UpdateNeed = NonNullable<UpdateFields['needs']>[number];
export type UpdateTracking = NonNullable<UpdateFields['tracking']>;
export type UpdateState = UpdateFields['state'] | 'ready';
export type Grade = 'ok' | 'look' | 'stop';

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const rulesSchema = z.object({
  small: z.enum(['auto', 'manual']),
  major: z.enum(['auto', 'manual']),
  security: z.boolean(),
  age: z.union([z.literal(0), z.literal(1), z.literal(3), z.literal(7)]),
  window: z.object({ from: clock, to: clock }).nullable(),
  parallel: z.union([z.literal(1), z.literal(3), z.literal(0)]),
  group: z.boolean(),
  failure: z.enum(['undo', 'tell']),
});
export type UpdateRules = z.infer<typeof rulesSchema>;
export const policySchema = z.object({
  how: z.enum(['auto', 'manual', 'off']).optional(),
  pin: z.boolean().optional(),
  pre: z.boolean().optional(),
});
export type UpdatePolicy = z.infer<typeof policySchema>;

export interface UpdateTarget {
  kind: 'app' | 'machine' | 'platform' | 'site';
  id: string;
  name: string;
  logo?: string;
}
export interface UpdateCheck {
  id: string;
  name: string;
  icon: string;
  value: string;
  note?: string;
  result: Grade;
}
export interface UpdateFile {
  path: string;
  before: string;
  after: string;
  repo?: string;
  branch?: string;
}
export interface UpdateStep {
  id: 'write' | 'sync' | 'stop' | 'copy' | 'install' | 'start' | 'verify';
  icon: string;
  name: string;
  state: 'waiting' | 'busy' | 'done' | 'failed';
  at?: number;
  text?: string;
}
export interface UpdateEffect {
  memory?: [before: number, after: number];
  errors?: [before: number, after: number];
  response?: [before: number, after: number];
}
export interface Waiting {
  id: string;
  tracked: string;
  target: UpdateTarget;
  type: UpdateType;
  size?: UpdateSize;
  installed: string;
  available: string;
  releasedAt: number | null;
  state: UpdateState;
  grade: Grade;
  needs: UpdateNeed[];
  verdict: string;
  checks: UpdateCheck[];
  notes: { text: string[]; link?: string } | null;
  packages?: NonNullable<UpdateFields['packages']>;
  download?: number;
  machines: string[];
  affects: string[];
  downtime: { expected: number | null; last: number[]; measured?: boolean };
  files: UpdateFile[];
  takes: number | null;
  plannedAt: number | null;
  planned?: 'rule' | 'time' | 'idle';
  steps: UpdateStep[];
  effect?: UpdateEffect;
  installedAt?: number;
  task?: string;
  log?: TaskLog;
  undo: boolean;
  loses?: boolean;
  after?: string;
  move?: { machine: string; name: string };
  fix?: { state: 'busy' | 'ready' | 'failed'; step: string; note?: string };
  problem?: string;
}
export interface Past {
  id: string;
  target: UpdateTarget;
  type: UpdateType;
  size?: UpdateSize;
  installed: string;
  available: string;
  startedAt: number;
  endedAt: number;
  automatic: boolean;
  state: 'installed' | 'failed' | 'rolledBack';
  downtime: number | null;
  steps: UpdateStep[];
  files: UpdateFile[];
  effect: UpdateEffect;
  problem?: string;
  log?: TaskLog;
  undo: boolean;
  loses?: boolean;
}
export interface Tracked {
  id: string;
  target: UpdateTarget;
  type: UpdateType;
  installed: string;
  available: string | null;
  source: string;
  tracking: UpdateTracking;
  place: { label: 'File' | 'Scope'; text: string } | null;
  checkedAt: number | null;
  installedAt: number | null;
  locks: { pin?: string; pre?: string };
  held?: string;
  policy: UpdatePolicy;
  update?: string;
}
export interface OtherUpdater {
  id: string;
  name: string;
  logo?: string;
  facts: { icon: string; text: string }[];
  active: boolean;
  takenAt?: number;
  steps: string[];
}
export interface UpdatePreview {
  automatic: number;
  manual: number;
  prevented: number;
  days: { automatic: number; manual: number; failed: number }[];
}

const id = z.string().max(300);
export const updates = {
  'updates.check': call(
    'status',
    'Looks for updates now, for everything or for one item',
  )(z.object({ id: id.optional() })),
  'updates.install': call(
    'updates',
    'Installs updates now, at a time, in the maintenance window or when the app is idle',
  )(
    z.object({
      ids: z.array(id).min(1).max(200),
      when: z.union([z.literal('now'), z.literal('window'), z.literal('idle'), z.number()]),
      anyway: z.boolean().optional(),
    }),
  ),
  'updates.cancel': call('updates', 'Cancels an update that is scheduled')(z.object({ id })),
  'updates.skip': call('updates', 'Skips an update, or offers it again')(z.object({ id, skip: z.boolean() })),
  'updates.undo': call('updates', 'Rolls back an installed update')(z.object({ id })),
  'updates.past': read<Past[]>(
    'status',
    'Lists updates that were installed, failed or rolled back',
  )(z.object({ before: z.number().optional(), limit: z.number().int().min(1).max(200).default(60) })),
  'updates.tracked': read<Tracked[]>(
    'status',
    'Lists everything that is checked for updates, with its version',
  )(z.object({})),
  'updates.policy': call('updates', 'Changes how one item is updated')(z.object({ id, policy: policySchema })),
  'updates.rules': call('updates', 'Changes the rules for all updates')(rulesSchema.partial()),
  'updates.preview': call<UpdatePreview>('status', 'Shows what other rules would do, without saving them')(rulesSchema),
  'updates.others': read<OtherUpdater[]>(
    'status',
    'Lists other programs that install updates, such as Watchtower',
  )(z.object({})),
  'updates.take': call<Task>(
    'updates',
    'Takes over updates from another program',
  )(z.object({ from: z.string().max(80) })),
  'updates.back': call<Task>('updates', 'Gives updates back to another program')(z.object({ to: z.string().max(80) })),
  'updates.prompt': call<{ text: string }>(
    'status',
    'Writes a text about a failed update for an AI agent',
  )(z.object({ id })),
  'updates.mend': call('updates', 'Lets the assistant look for a fix for a failed update')(z.object({ id })),
};
