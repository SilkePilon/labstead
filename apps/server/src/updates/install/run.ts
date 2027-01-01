import type {
  Me,
  UpdateEffect,
  UpdateFile,
  UpdateSize,
  UpdateStep,
  UpdateTarget,
  UpdateType,
  Waiting,
} from '@labstead/protocol';
import { app as appKind, part as partKind, update as updateKind } from '@labstead/sdk';
import type { ChangeEdit, Core } from '../../core.ts';
import type { Pending } from '../checks/index.ts';
import type { Moving } from '../move/index.ts';
import { parseRef, sourceOf } from '../registry/ref.ts';
import type { RunRow, Store } from '../store.ts';

export type RunState =
  | 'queued'
  | 'copying'
  | 'writing'
  | 'open'
  | 'starting'
  | 'verifying'
  | 'undoing'
  | 'installed'
  | 'failed'
  | 'rolledBack';
export const isOpen = (state: RunState) => !['installed', 'failed', 'rolledBack'].includes(state);

export interface Member {
  id: string;
  tracked: string;
  target: UpdateTarget;
  type: UpdateType;
  size?: UpdateSize;
  installed: string;
  available: string;
  releasedAt: number | null;
  secure: boolean;
  grade: 'ok' | 'look' | 'stop';
  oneway: boolean;
  app?: string;
  machines: string[];
  images: { source: string; before: { tag: string; digest?: string }; tag: string }[];
  layer: number;
  card: Waiting;
  chart?: string;
  edits: ChangeEdit[];
  files?: UpdateFile[];
  move?: Moving;
  reported?: string;
}
export interface Measure {
  memory?: number;
  errors?: number;
  response?: number;
  restarts: number;
  up: boolean;
  apps: string[];
}
export interface Run {
  id: string;
  members: Member[];
  by: { id: string; name: string; kind: Me['kind'] | 'automation' };
  automatic: boolean;
  state: RunState;
  steps: UpdateStep[];
  files: UpdateFile[];
  startedAt: number;
  liveAt?: number;
  endedAt?: number;
  attempts: number;
  task?: string;
  change?: string;
  undoChange?: string;
  link?: string;
  before?: Measure;
  effect: UpdateEffect;
  down: number | null;
  problem?: string;
  undone?: 'rule' | 'user';
  blameless?: boolean;
  took?: number;
}
const runningImages = (core: Core, { app }: Member, source: string) =>
  core.items.all(partKind).flatMap((part) => {
    const ref = part.app === app && part.state !== 'stopped' && part.image ? parseRef(part.image) : undefined;
    if (!ref || sourceOf(ref) !== source) return [];
    return [{ part, tag: ref.tag ?? part.version, digest: part.digest?.replace(/^.*@/, '') ?? ref.digest }];
  });

export const isLive = (core: Core, { members, startedAt }: Pick<Run, 'members' | 'startedAt'>) =>
  members.every((member) => {
    if (member.reported) {
      const item = core.items.one(updateKind, member.reported);
      if (!item || item.state === 'installed') return true;
      return item.installed === member.available || item.available !== member.available;
    }
    if (member.chart) return core.items.one(appKind, member.app!)?.chartVersion === member.chart;
    return member.images.every(({ source, before, tag }) => {
      const own = runningImages(core, member, source);
      return (
        own.length > 0 &&
        own.every((one) => {
          if (one.tag !== tag) return false;
          if (tag !== before.tag) return true;
          return one.digest && before.digest ? one.digest !== before.digest : (one.part.startedAt ?? 0) > startedAt;
        })
      );
    });
  });
export const isBack = (core: Core, { members }: Pick<Run, 'members'>) =>
  members.every((member) => {
    const app = member.app && core.items.one(appKind, member.app);
    if (!app || app.state === 'down' || member.reported) return false;
    if (member.chart) return app.chartVersion === member.installed;
    return member.images.every(({ source, before }) => {
      const own = runningImages(core, member, source);
      return (
        own.length > 0 &&
        own.every(({ tag, digest }) => tag === before.tag && (!before.digest || digest === before.digest))
      );
    });
  });
export type Path = 'direct' | 'git' | 'plugin' | 'move';

const named: Record<UpdateStep['id'], [icon: string, name: string]> = {
  write: ['commit', 'Committed'],
  sync: ['sync', 'Synced'],
  stop: ['stop', 'Stopped'],
  copy: ['move', 'Copied'],
  install: ['download', 'Installed'],
  start: ['restart', 'Started'],
  verify: ['eye', 'Verified'],
};
const paths: Record<Path, UpdateStep['id'][]> = {
  direct: ['write', 'install', 'start', 'verify'],
  git: ['write', 'sync', 'start', 'verify'],
  plugin: ['install', 'start', 'verify'],
  move: ['stop', 'copy', 'start', 'verify'],
};
export const stepsOf = (path: Path): UpdateStep[] =>
  paths[path].map((id) => {
    const [icon, name] =
      path === 'direct' && id === 'write'
        ? ['fileedit', 'File changed']
        : path === 'direct' && id === 'install'
          ? ['download', 'Downloaded']
          : named[id];
    return { id, icon, name, state: 'waiting' };
  });

export const createRuns = (
  store: Store,
  now: () => number,
  { changed, begun }: { changed(run: Run): void; begun(run: Run, step: UpdateStep): void },
) => {
  const open = new Map(store.runs.open<Run>().map(({ run }) => [run.id, run]));
  const save = (run: Run) => {
    const row: RunRow<Run> = {
      id: run.id,
      target: run.members[0]!.tracked,
      state: run.state,
      started: run.startedAt,
      ended: run.endedAt ?? null,
      run,
    };
    store.runs.save(row);
    if (isOpen(run.state)) open.set(run.id, run);
    else open.delete(run.id);
    changed(run);
  };
  return {
    save,
    open: () => [...open.values()],
    of: (pending: Pick<Pending, 'tracked'>) =>
      [...open.values()].find(({ members }) => members.some(({ tracked }) => tracked === pending.tracked)),
    step(run: Run, id: UpdateStep['id'], state: UpdateStep['state'], text?: string) {
      const at = run.steps.findIndex((step) => step.id === id);
      if (at < 0) return;
      if (state === 'busy') begun(run, run.steps[at]!);
      run.steps = run.steps.map((step, i) => {
        if (i < at && state !== 'waiting' && step.state !== 'done')
          return { ...step, state: 'done', at: step.at ?? now() };
        if (i !== at) return step;
        return {
          ...step,
          state,
          at: state === 'done' && step.state === 'done' ? (step.at ?? now()) : now(),
          ...(text && { text }),
        };
      });
      save(run);
    },
  };
};
export type Runs = ReturnType<typeof createRuns>;

export const editsOf = ({ wanted, offer }: Pending): ChangeEdit[] => {
  if (!wanted || !offer) return [];
  if (offer.chart) return [{ kind: 'app', id: wanted.app!, change: { chart: offer.chart.version } }];
  return offer.images.flatMap(({ source, image }) => {
    const running = wanted.images.find((one) => one.source === source);
    const [part] = running?.parts ?? [];
    return part ? [{ kind: 'part' as const, id: part, change: { image } }] : [];
  });
};
