import type { Change, PullName, Reach, Restart, Setup, SetupFault } from '@labstead/sdk';
import { z } from 'zod';
import { call, read } from './call.ts';

export interface Step {
  text: string;
  time: number;
  state: 'busy' | 'done' | 'failed';
}
export interface Task {
  id: string;
  what: string;
  kind: 'action' | 'update' | 'change' | 'install' | 'scan' | 'assistant';
  action?: string;
  plugin?: string;
  on?: { kind: string; id: string; name: string };
  by: { id: string; name: string; kind: string };
  state: 'waiting' | 'approval' | 'busy' | 'done' | 'failed' | 'declined' | 'stopped';
  steps: Step[];
  done: number | null;
  note?: string;
  fault?: string;
  input?: Record<string, unknown>;
  result?: unknown;
  log?: TaskLog & { last: string };
  started: number;
  ended: number | null;
}
export interface TaskLog {
  id: string;
  lines: number;
}
export type LineLevel = 'warn' | 'error';
export interface TaskLine {
  at: number;
  time: number;
  text: string;
  level?: LineLevel;
  part?: string;
}
export interface TaskLines {
  lines: TaskLine[];
  total: number;
}
export interface Issue {
  id: string;
  rule: string;
  tone: 'look' | 'bad';
  title: string;
  why?: string;
  kind?: string;
  on?: string;
  app?: string;
  since: number;
  ended: number | null;
  muted: boolean;
  fix?: { action: string; label: string; input?: Record<string, unknown> };
  opens?: string;
}
export type SeriesPoint = [time: number, value: number | null, low?: number, high?: number];
export interface Series {
  kind: string;
  id: string;
  field: string;
  step: number;
  points: SeriesPoint[];
}
export interface SeriesBucket {
  time: number;
  sum: number | null;
  mean: number | null;
  low: number | null;
  high: number | null;
}
export interface SeriesSums {
  kind: string;
  id: string;
  field: string;
  list: SeriesBucket[];
}
export interface OwnCheck {
  id: string;
  name: string;
  target: string;
  every: number;
}
export type SaveWay = 'direct' | 'commit' | 'pull';
export interface PendingChange {
  id: string;
  title: string;
  change: SetupChange;
  files: Change[];
  state: 'opening' | 'open' | 'merging' | 'syncing' | 'starting';
  pull?: {
    id: string;
    link: string;
    name?: PullName;
    checks?: 'running' | 'passed' | 'failed';
    blocked?: string;
  };
  task?: string;
  since: number;
}
export interface SetupView {
  setup: Setup;
  locks: Partial<Record<keyof Setup, string>>;
  machineLocks: Record<string, string>;
  restarts: (keyof Setup)[];
  way: SaveWay;
  pulls?: PullName | null;
  pending?: PendingChange;
  file?: { path: string; repo?: string };
  use: {
    memory: { peak: number | null; now: number | null; advice: number | null };
    cpu: { peak: number | null; now: number | null };
  };
}
export interface AppFile {
  path: string;
  text: string;
  version: string;
  repo?: string;
  writes: boolean;
  hidden: string[];
}
export interface AppPlan {
  way: SaveWay;
  pulls?: PullName | null;
  files: Change[];
  faults: SetupFault[];
  restarts: boolean;
  down: number | null;
}
export interface AppChange {
  id: string;
  time: number;
  who: string;
  icon: string;
  what: string;
  from?: string;
  to?: string;
  undo: boolean;
  broke?: boolean;
  link?: string;
}
export interface LogRow {
  time: number;
  from?: string;
  level: 'error' | 'warn' | 'info' | 'debug';
  text: string;
}

const target = { kind: z.string().max(80), id: z.string().max(300) };
const setup = z.object({
  image: z.string().max(400).optional(),
  memory: z.number().int().positive().nullable().optional(),
  reserved: z.number().int().positive().nullable().optional(),
  cpu: z.number().positive().nullable().optional(),
  wait: z.number().positive().nullable().optional(),
  replicas: z.number().int().min(0).max(50).optional(),
  restart: z.enum(['always', 'failure', 'never'] satisfies Restart[]).optional(),
  reach: z.enum(['public', 'private', 'local'] satisfies Reach[]).optional(),
  machines: z.array(z.string()).optional(),
  storage: z.array(z.object({ id: z.string(), size: z.number().positive() })).optional(),
  variables: z
    .array(
      z.object({
        name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_.-]*$/),
        value: z.string().max(20_000).optional(),
        secret: z.string().optional(),
      }),
    )
    .optional(),
});
export type SetupChange = z.infer<typeof setup>;
const files = z
  .array(z.object({ path: z.string().max(1000), version: z.string().max(80), text: z.string().max(1_000_000) }))
  .min(1)
  .max(20);
export type FileEdit = z.infer<typeof files>[number];
const wanted = z
  .object({ id: target.id, change: setup.optional(), files: files.optional() })
  .refine(({ change, files }) => Boolean(change) !== Boolean(files), 'Give change or files');

export const things = {
  'items.name': call(
    'change',
    'Gives an item its own name or logo. Empty puts the original back',
  )(
    z.object({
      ...target,
      name: z.string().trim().max(60).nullable().optional(),
      logo: z.string().max(200).nullable().optional(),
    }),
  ),
  'items.icon': call<{ logo: string | null }>(
    'change',
    'Reads the icon of the website of an app. The name of the logo, or null when there is none',
  )(z.object(target)),
  'items.hide': call('change', 'Hides an item, or shows it again')(z.object({ ...target, hidden: z.boolean() })),
  'items.join': call(
    'change',
    'Joins items that are the same thing, seen by several plugins',
  )(z.object({ kind: target.kind, ids: z.array(z.string()).min(2).max(10) })),
  'items.split': call('change', 'Splits an item that was joined into its separate parts')(z.object(target)),
  'actions.run': call<Task>(
    'status',
    'Runs an action of a plugin, such as restarting an app. The action has its own permission',
  )(
    z
      .object({ action: z.string().max(160), ...target, input: z.record(z.string(), z.unknown()).default({}) })
      .partial({ kind: true, id: true }),
  ),
  'tasks.stop': call('status', 'Stops a running task')(z.object({ id: z.string() })),
  'tasks.log': read<TaskLines>(
    'logs',
    'Reads the log of a task after a line number, such as the output of a package manager',
  )(
    z.object({
      id: z.string().max(80),
      after: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(6000).default(2000),
    }),
  ),
  'tasks.approve': call<Task>(
    'status',
    'Approves or declines a task that waits for approval',
  )(z.object({ id: z.string(), yes: z.boolean() })),
  'questions.ask': read<unknown>(
    'status',
    'Asks a plugin a question, such as which programs use the most memory',
  )(
    z
      .object({ question: z.string().max(160), ...target, input: z.record(z.string(), z.unknown()).default({}) })
      .partial({ kind: true, id: true }),
  ),
  'series.read': read<Series[]>(
    'status',
    'Reads the history of one or more fields as points for a chart',
  )(
    z.object({
      of: z
        .array(z.object({ ...target, field: z.string().max(80) }))
        .min(1)
        .max(80),
      from: z.number(),
      to: z.number().optional(),
      points: z.number().int().min(2).max(1200).default(140),
    }),
  ),
  'series.sums': read<SeriesSums[]>(
    'status',
    'Adds up the history of one or more fields per hour or per day',
  )(
    z.object({
      of: z
        .array(z.object({ ...target, field: z.string().max(80) }))
        .min(1)
        .max(80),
      from: z.number(),
      to: z.number().optional(),
      by: z.enum(['hour', 'day']),
    }),
  ),
  'metrics.query': read<{ name: string; points: SeriesPoint[] }[]>(
    'status',
    'Sends a query to the connected metrics database',
  )(
    z.object({
      query: z.string().max(4000),
      from: z.number(),
      to: z.number().optional(),
      points: z.number().int().min(2).max(1200).default(140),
    }),
  ),
  'alerts.mute': call(
    'alerts',
    'Mutes one alert, or all of them, until a time',
  )(z.object({ id: z.string().nullable(), until: z.number().nullable() })),
  'alerts.test': call<{ ok: boolean; fault?: string }>(
    'plugins',
    'Sends a test message to an alert channel',
  )(z.object({ channel: z.string() })),
  'issues.past': read<Issue[]>(
    'status',
    'Lists alerts that have ended',
  )(
    z.object({
      days: z.number().min(1).max(90).default(30),
      kind: target.kind.optional(),
      id: target.id.optional(),
      app: target.id.optional(),
      limit: z.number().int().min(1).max(500).default(100),
    }),
  ),
  'checks.save': call<OwnCheck>(
    'change',
    'Adds or changes an uptime check',
  )(
    z.object({
      id: target.id.optional(),
      name: z.string().trim().min(1).max(60),
      target: z.string().trim().min(1).max(500),
      every: z.number().int().min(20_000).max(86_400_000).optional(),
    }),
  ),
  'checks.remove': call('change', 'Removes an uptime check')(z.object({ id: target.id })),
  'checks.pause': call(
    'alerts',
    'Pauses an uptime check, or resumes it',
  )(z.object({ id: target.id, paused: z.boolean() })),
  'checks.run': call('jobs', 'Runs an uptime check now')(z.object({ id: target.id })),
  'logs.ignore': call(
    'alerts',
    'Ignores a log error, or shows it again',
  )(z.object({ id: target.id, ignored: z.boolean().default(true) })),
  'push.add': call(
    'anyone',
    'Turns on push notifications for this browser',
  )(
    z.object({
      endpoint: z.string().url(),
      keys: z.object({ p256dh: z.string(), auth: z.string() }),
      name: z.string().max(60),
    }),
  ),
  'push.remove': call('anyone', 'Turns off push notifications for this browser')(z.object({ endpoint: z.string() })),
  'apps.setup': read<SetupView>(
    'status',
    'Reads the settings of an app, such as its image, memory and variables',
  )(z.object({ id: target.id })),
  'apps.files': call<AppFile[]>('change', 'Reads the files that describe an app')(z.object({ id: target.id })),
  'apps.plan': call<AppPlan>('change', 'Shows what would change in the files, without changing anything')(wanted),
  'apps.apply': call<Task>('change', 'Changes the settings of an app, directly or through git')(wanted),
  'apps.changes': read<AppChange[]>(
    'status',
    'Lists the latest changes of an app',
  )(z.object({ id: target.id, days: z.number().max(365).default(30) })),
  'apps.merge': call<Task>(
    'change',
    'Merges a proposed change of an app',
  )(z.object({ id: target.id, change: z.string() })),
  'apps.close': call(
    'change',
    'Closes a proposed change of an app without merging it',
  )(z.object({ id: target.id, change: z.string() })),
  'apps.undo': call<Task>(
    'change',
    'Undoes an earlier change of an app',
  )(z.object({ id: target.id, change: z.string() })),
  'apps.reveal': call<{ value: string }>(
    'secrets',
    'Shows the value of one secret variable',
  )(z.object({ id: target.id, name: z.string() })),
};
