import type { Me, Task, Waiting } from '@labstead/protocol';
import type { ChangeOrder, ChangeRecord, ChangeRun, Core, Who } from '../../src/core.ts';
import { createUpdates, type UpdatesOptions } from '../../src/updates/index.ts';
import { parseRef, writeRef } from '../../src/updates/registry/ref.ts';
import { type FakeCore, fakeCore } from '../fake-core.ts';
import { fast, testClock } from './tools.ts';
import { createWorld, type World } from './world.ts';

export const alex: Me = { id: 'alex', name: 'Alex', kind: 'user', level: 'owner', can: {} as Me['can'], apps: null };
export const who: Who = { me: alex, site: 'home' };
const signal = new AbortController().signal;

export interface HomeOptions extends UpdatesOptions {
  path?: string;
  world?: World;
  clock?: ReturnType<typeof testClock>;
  way?: 'direct' | 'commit' | 'pull';
  seed?: (home: Home) => void;
  automatic?: boolean;
}
export type Home = Awaited<ReturnType<typeof createHome>>;

export const createHome = async ({
  path,
  world = createWorld(),
  clock = testClock(),
  way = 'direct',
  seed,
  automatic = true,
  ...options
}: HomeOptions = {}) => {
  const tasks = new Map<string, Task & { done_: Promise<unknown> }>();
  const records: ChangeRecord[] = [];
  const raised: { id: string; title: string; why?: string }[] = [];
  const breaks = new Map<string, string>();
  const printed: [task: string, text: string, level?: string][] = [];
  const hooks: { run?: (order: ChangeOrder) => void } = {};
  let count = 0;
  let core: FakeCore;

  const deploy = (id: string, image: string | undefined, chart: string | undefined) => {
    if (chart) return core.put('app', [{ ...core.items.one('app', id)!, chartVersion: chart }]);
    const part = core.items.one('part', id) as unknown as { app: string; restarts?: number };
    const ref = parseRef(image!)!;
    const known = world.images.get(`${ref.host}/${ref.path}`)?.has(ref.tag!);
    const digest = known ? world.digestOf(`${ref.host}/${ref.path}`, ref.tag!) : undefined;
    core.put('part', [
      {
        ...part,
        id,
        image: writeRef({ host: ref.host, path: ref.path, tag: ref.tag! }),
        version: ref.tag,
        digest,
        startedAt: clock.now(),
      },
    ]);
    const problem = breaks.get(ref.tag!);
    const app = core.items.one('app', part.app)!;
    core.put('app', [{ ...app, state: problem ? 'down' : 'running', problem }]);
  };
  const order = async (given: ChangeOrder, run: ChangeRun, undoes?: ChangeRecord): Promise<ChangeRecord> => {
    hooks.run?.(given);
    const before = (given.edits ?? []).map(({ kind = 'app', id }) => {
      const item = core.items.one(kind, id) as unknown as { image?: string; digest?: string; chartVersion?: string };
      return { kind, id, change: kind === 'part' ? { image: item.image! } : { chart: item.chartVersion! } };
    });
    const record: ChangeRecord = {
      id: `change-${++count}`,
      title: given.title,
      type: given.type,
      apps: [],
      edits: given.edits ?? [],
      files: given.files ?? [
        { path: '/opt/stacks/app/compose.yaml', before: JSON.stringify(before), after: JSON.stringify(given.edits) },
      ],
      by: { id: run.me.id, name: run.me.name, kind: run.me.kind },
      way,
      state: 'writing',
      task: run.task,
      down: null,
      started: clock.now(),
      ended: null,
      ...(undoes && { undoes: undoes.id }),
    };
    records.unshift(record);
    const change = (more: Partial<ChangeRecord>) => {
      Object.assign(record, more);
      core.bus.emit('change', { change: { ...record } });
    };
    run.stage?.('write', 'busy');
    run.stage?.('write', 'done');
    const finish = () => {
      for (const { id, change: edit } of given.edits ?? []) deploy(id, edit.image, edit.chart);
      change({ state: 'done', ended: clock.now(), down: 20_000 });
    };
    if (way === 'pull' && !given.merge) {
      change({ state: 'open', link: 'https://git.home.example/pull/1' });
      (record as { finish?: () => void }).finish = finish;
      return { ...record };
    }
    run.stage?.('sync', 'busy');
    run.stage?.('sync', 'done');
    run.stage?.('start', 'busy');
    finish();
    run.stage?.('start', 'done');
    return { ...record };
  };

  const more = {
    config: { url: null, offline: false, demo: false },
    audit: { add() {}, read: () => [] },
    series: { add() {}, read: async () => [], last: () => null, peak: () => null, query: async () => [], flush() {} },
    alerts: {
      raise: (issue: { id: string; title: string; why?: string }) => raised.push(issue),
      clear() {},
      open: () => [],
      send: async () => {},
    },
    repos: { find: async () => null, tree: async () => [], read: async () => '' },
    access: {
      me: (id: string) => (id === 'alex' ? alex : null),
      rule: () => 'allow',
      sees: () => true,
      check() {},
      accounts: () => [],
      system: (name: string) => ({
        id: name,
        name: 'Updates',
        kind: 'automation',
        level: 'automation',
        can: {},
        apps: null,
      }),
      through: (_: string, me: Me) => me,
    },
    tasks: {
      start(input: Parameters<Core['tasks']['start']>[0]) {
        const id = `task-${++count}`;
        const stop = new AbortController();
        const task = {
          ...{
            id,
            what: input.what,
            kind: input.kind,
            state: 'busy',
            steps: [],
            done: null,
            started: clock.now(),
            ended: null,
          },
          by: { id: input.by.id, name: input.by.name, kind: input.by.kind },
        } as unknown as Task & { done_: Promise<unknown> };
        tasks.set(id, task);
        task.done_ = Promise.resolve()
          .then(() =>
            input.run({
              id,
              signal: stop.signal,
              step: (text: string) => task.steps.push({ text, time: clock.now(), state: 'done' }),
              note() {},
            } as never),
          )
          .then(
            () => void (task.state = 'done'),
            (fault) => {
              task.state = 'failed';
              task.fault = String(fault);
            },
          );
        return task;
      },
      get: (id: string) => tasks.get(id),
      list: () => [...tasks.values()],
      wait: async (id: string) => {
        await tasks.get(id)?.done_;
        return tasks.get(id)!;
      },
      act: async ({ action, id }: { action: string; id: string }) => {
        core.put('app', [{ ...core.items.one('app', id)!, state: action === 'stop' ? 'stopped' : 'running' }]);
        return more.tasks.start({ what: action, kind: 'action', by: alex, run: async () => {} });
      },
      ask: async () => null,
      part() {},
      print: (id: string, text: string, level?: string) => printed.push([id, text, level]),
      log: () => undefined,
      lastLines: () => [],
      seesLog: () => true,
    },
    changes: {
      plan: async (given: ChangeOrder) => ({
        way,
        files: [
          {
            path: '/opt/stacks/app/compose.yaml',
            before: 'image: old',
            after: `image: ${given.edits?.[0]?.change.image ?? given.edits?.[0]?.change.chart}`,
          },
        ],
        faults: [],
        restarts: true,
        down: 20_000,
      }),
      run: order,
      undo: async (id: string, run: ChangeRun) => {
        const old = records.find((record) => record.id === id)!;
        const back = JSON.parse(old.files[0]!.before) as ChangeOrder['edits'];
        return order({ title: `Roll back: ${old.title}`, type: 'undo', edits: back! }, run, old);
      },
      get: (id: string) => records.find((record) => record.id === id),
      list: () => records.map((record) => ({ ...record })),
    },
  };
  core = fakeCore(path, more as unknown as Partial<Core>);
  const items = core.items as unknown as Record<string, unknown>;
  items.view = (kind: string, id: string) => core.items.one(kind, id);
  items.apply = (drafted: FakeCore['applied'][number]) => {
    core.applied.push(drafted);
    return { faults: [] };
  };
  const live = core.live as unknown as Record<string, unknown>;
  const docs: Record<string, unknown> = {};
  live.doc = (topic: string, doc: unknown) => {
    docs[topic] = doc;
  };
  let read: (who: Who) => Waiting[] = () => [];
  live.source = (topic: string, source: typeof read) => {
    if (topic === 'waiting') read = source;
  };

  const updates = createUpdates(core, {
    clock,
    fetch: world.fetch as typeof fetch,
    pace: fast,
    random: () => 0.5,
    self: () => false,
    every: 1e9,
    ...options,
  });
  const settle = async () => {
    for (let i = 0; i < 400; i++) await new Promise((done) => setImmediate(done));
    await new Promise((done) => setTimeout(done, 3));
  };
  const home = {
    core,
    world,
    clock,
    updates,
    records,
    raised,
    printed,
    breaks,
    hooks,
    docs,
    tasks,
    settle,
    waiting: () => read(who),
    one: (id: string) => read(who).find((entry) => entry.id === id),
    async call<N extends keyof FakeCore['handlers']>(
      name: N,
      input: Parameters<NonNullable<FakeCore['handlers'][N]>>[0],
    ) {
      const result = await (core.handlers[name] as (input: unknown, who: Who, signal: AbortSignal) => unknown)(
        input,
        who,
        signal,
      );
      await settle();
      return result;
    },
    async round(ahead = 0) {
      clock.time += ahead;
      await updates.tick();
      await settle();
    },
    app(id: string, image: string, item: Record<string, unknown> = {}, part: Record<string, unknown> = {}) {
      const ref = parseRef(image)!;
      const key = `${ref.host}/${ref.path}`;
      const digest = ref.digest ?? (world.images.get(key)?.has(ref.tag!) ? world.digestOf(key, ref.tag!) : undefined);
      if (!core.items.one('app', id))
        core.put('app', [
          { id, name: id.charAt(0).toUpperCase() + id.slice(1), state: 'running', machines: ['mini'], ...item },
        ]);
      const name = `${id}-${ref.path.slice(ref.path.lastIndexOf('/') + 1)}`;
      core.put('part', [
        {
          id: name,
          name,
          app: id,
          machine: 'mini',
          state: 'running',
          type: 'container',
          image,
          version: ref.tag,
          digest,
          restarts: 0,
          startedAt: 1,
          ...part,
        },
      ]);
    },
  };
  core.put('machine', [
    {
      id: 'mini',
      name: 'Mini',
      state: 'online',
      type: 'physical',
      arch: 'amd64',
      diskSize: 500e9,
      diskUsed: 100e9,
      memorySize: 16e9,
    },
  ]);
  seed?.(home as never);
  if (automatic) core.handlers['updates.rules']!({ small: 'auto' }, who, signal);
  await updates.start?.(core);
  await settle();
  return home;
};
