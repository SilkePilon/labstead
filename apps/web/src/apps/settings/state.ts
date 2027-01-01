import type { AppPlan, CallInput, PendingChange, SetupView, Task } from '@labstead/protocol';
import type { Setup } from '@labstead/sdk';
import { useEffect, useMemo, useState } from 'react';
import { useFormat } from '../../format';
import { faultOf, run } from '../../live/call';
import { type ReadState, useCall, useItems, useTask, useTasks } from '../../live/hooks';
import { signal } from '../../state/signal';
import { type Draft, merged, type Row, rowsOf, tidied } from './spec';

type Applied = Omit<CallInput<'apps.apply'>, 'id'>;
interface Work {
  phase: 'asking' | 'sent' | 'done';
  task?: string;
  fault?: string;
}
const KEY = 'drafts';
const kept = (): Record<string, Draft> => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, Draft>;
  } catch {
    return {};
  }
};
const drafts = signal<{ of: Record<string, Draft> }>({ of: kept() });
const works = signal<{ of: Record<string, Work | undefined> }>({ of: {} });

const write = (id: string, draft: Draft | null) => {
  drafts.set(({ of }) => {
    const { [id]: _, ...rest } = of;
    return { of: draft && Object.keys(draft).length ? { ...rest, [id]: draft } : rest };
  });
  try {
    sessionStorage.setItem(KEY, JSON.stringify(drafts.get().of));
  } catch {
    return;
  }
};
const work = (id: string, next: Work | undefined) => works.set(({ of }) => ({ of: { ...of, [id]: next } }));

const DONE_MS = 1900;
const BUSY_MS = 1500;
const IDLE_MS = 30_000;
const waiting: ReadonlySet<Task['state']> = new Set(['waiting', 'approval', 'busy']);

export type Stage =
  'idle' | 'asking' | 'approval' | 'opening' | 'open' | 'writing' | 'syncing' | 'starting' | 'done' | 'failed';
const stageOf = (pending: PendingChange | undefined, task: Task | undefined, own: Work | undefined): Stage => {
  if (own?.phase === 'asking') return 'asking';
  if (own?.phase === 'done') return 'done';
  if (task?.state === 'approval') return 'approval';
  if (pending?.state === 'open' && !(task && waiting.has(task.state))) return 'open';
  if (pending)
    return pending.state === 'merging'
      ? 'writing'
      : pending.state === 'open'
        ? 'writing'
        : pending.state === 'opening'
          ? pending.pull
            ? 'opening'
            : 'writing'
          : pending.state;
  if (task && waiting.has(task.state)) return 'writing';
  if (own?.phase === 'sent' && task?.state === 'done') return 'done';
  if (own?.fault || (task && (task.state === 'failed' || task.state === 'declined' || task.state === 'stopped') && own))
    return 'failed';
  return 'idle';
};

export interface AppSetup {
  state: ReadState;
  fault?: string;
  view?: SetupView;
  base: Setup;
  now: Setup;
  draft: Draft;
  rows: Row[];
  stage: Stage;
  task?: Task;
  trouble?: string;
  pending?: PendingChange;
  restarts: boolean;
  again: () => Promise<void>;
}
const nothing: Draft = {};
export function useSetup(id: string, on = true): AppSetup {
  const format = useFormat();
  const draft = drafts.use(({ of }) => of[id]) ?? nothing;
  const own = works.use(({ of }) => of[id]);
  const { items: machines } = useItems('machine');
  const running = useTasks().find((task) => task.kind === 'change' && task.on?.id === id && waiting.has(task.state));
  const task = useTask(own?.task) ?? running;
  const active = Boolean(running) || own?.phase === 'asking';
  const {
    data: view,
    state,
    fault,
    again,
  } = useCall('apps.setup', on ? { id } : null, { every: active ? BUSY_MS : IDLE_MS, fresh: 2000 });
  const pending = view?.pending;
  const finished = own?.phase === 'sent' && task && !waiting.has(task.state) ? task.state : undefined;

  useEffect(() => {
    if (!finished) return;
    let gone = false;
    void again().then(() => {
      if (gone) return;
      const proposed = (task?.result as { state?: string } | undefined)?.state === 'open';
      if (finished !== 'done') return;
      if (proposed) {
        write(id, null);
        work(id, undefined);
      } else work(id, { phase: 'done' });
    });
    return () => {
      gone = true;
    };
  }, [finished]);
  const done = own?.phase === 'done';
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => {
      write(id, null);
      work(id, undefined);
    }, DONE_MS);
    return () => clearTimeout(timer);
  }, [done, id]);
  useEffect(() => {
    if (on && !active) void again();
  }, [active]);

  const nameOf = (machine: string) => machineOf(machines, machine)?.name ?? machine;
  return useMemo(() => {
    const base = view?.setup ?? {};
    const change = pending ? (pending.change as Draft) : draft;
    const now = merged(base, change);
    const rows = view ? rowsOf(base, now, format, nameOf) : [];
    return {
      state,
      fault,
      view,
      base,
      now,
      draft: change,
      rows,
      stage: stageOf(pending, task, own),
      task,
      trouble: own?.fault ?? task?.fault,
      pending,
      restarts: rows.some(({ key }) => view?.restarts.includes(key)),
      again,
    };
  }, [view, draft, own, task, state, fault, machines, format]);
}

type Machines = readonly { id: string; name: string; from: { id: string }[]; hostnames?: string[] }[];
export const machineOf = <M extends Machines[number]>(machines: readonly M[], name: string): M | undefined =>
  machines.find(({ id }) => id === name) ??
  machines.find(
    (machine) =>
      machine.from.some(({ id }) => id === name) || machine.hostnames?.includes(name) || machine.name === name,
  );

export const put = (id: string, base: Setup, next: Draft) => {
  if (works.get().of[id]?.phase === 'asking') return;
  work(id, undefined);
  write(id, tidied(base, { ...drafts.get().of[id], ...next }));
};
export const change = (id: string, base: Setup, edit: (draft: Draft) => Draft) => {
  work(id, undefined);
  write(id, tidied(base, edit(drafts.get().of[id] ?? {})));
};
export const discard = (id: string) => {
  work(id, undefined);
  write(id, null);
};

async function start(id: string, ask: () => Promise<Task>) {
  work(id, { phase: 'asking' });
  try {
    const task = await ask();
    work(id, { phase: 'sent', task: task.id });
  } catch (error) {
    work(id, { phase: 'sent', fault: faultOf(error) });
  }
}
export const apply = (id: string, input: Applied) => start(id, () => run('apps.apply', { id, ...input }));
export const merge = (id: string, pending: PendingChange) =>
  start(id, () => run('apps.merge', { id, change: pending.id }));
export async function closePull(id: string, pending: PendingChange, again: () => Promise<void>) {
  await run('apps.close', { id, change: pending.id });
  write(id, pending.change as Draft);
  await again();
}
export const forgetWork = (id: string) => work(id, undefined);

const PAUSE = 450;
export function usePlan(id: string, change: Applied | null): { plan?: AppPlan; fault?: string; busy: boolean } {
  const key = change ? JSON.stringify(change) : '';
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(key), key ? PAUSE : 0);
    return () => clearTimeout(timer);
  }, [key]);
  const input = settled ? ({ id, ...(JSON.parse(settled) as Applied) } as CallInput<'apps.plan'>) : null;
  const { data, fault, state } = useCall('apps.plan', input, { fresh: 20_000 });
  const [last, setLast] = useState<AppPlan>();
  useEffect(() => {
    if (data) setLast(data);
  }, [data]);
  return {
    plan: key ? (data ?? last) : undefined,
    fault: settled === key ? fault : undefined,
    busy: Boolean(key) && (settled !== key || state === 'loading'),
  };
}
