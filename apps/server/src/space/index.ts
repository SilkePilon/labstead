import type { SpaceLive, SpaceNode, SpaceRoot, SpaceState, Task } from '@labstead/protocol';
import {
  growth,
  type Item,
  type Json,
  type machine as machineKind,
  outermost,
  type Point,
  type pool,
  stillSeen,
} from '@labstead/sdk';
import type { Core, Module, Who } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { type Facts, factsOf, OWN } from './claims.ts';
import { createCleaner, ownWaste } from './clean.ts';
import { createHands } from './machine.ts';
import { createScanner, type Report } from './scan.ts';
import { createStore, type KnownRoot } from './store.ts';
import { nextNight } from './time.ts';
import { buildView, type Sight, show, sketchView, type Tile, type View } from './view.ts';

const MINUTE = 60_000;
const DAY = 86_400_000;
const MONTH = 30 * DAY;
const WARM = 5 * MINUTE;
const KEPT = 3 * MINUTE;
const NIGHT_MS = 5 * 3600_000;
const watched = new Set(['folder', 'unused', 'volume', 'part', 'app']);

interface Seen {
  view: View;
  before: View | undefined;
  since: number | undefined;
  used: number;
}

export const createSpace = (core: Core, now: () => number = Date.now): Module & { scan(who?: Who): Task } => {
  const log = core.log('space');
  const store = createStore(core.db);
  const hands = createHands(core);
  const scanner = createScanner(core, store, hands, now);
  const busy = new Set<string>();
  const asleep = new Set<string>();
  const views = new Map<string, Seen>();
  let facts: Facts | undefined;
  let version = 1;
  let running: string | undefined;
  let next = 0;
  let started = 0;
  let timer: NodeJS.Timeout | undefined;
  const offs: (() => void)[] = [];

  const factsNow = () => (facts ??= factsOf(core));
  const machineOf = (id: string) => core.items.one<typeof machineKind>('machine', id);

  const changed = () => {
    version++;
    views.clear();
    facts = undefined;
    publish();
    core.live.again('space');
  };
  const seenOf = (known: KnownRoot): Seen | undefined => {
    const id = known.plan.id;
    const kept = views.get(id);
    if (kept) return Object.assign(kept, { used: now() });
    const tree = store.tree(id);
    if (!tree) return undefined;
    const view = buildView(known.plan, tree, known.junk, factsNow());
    const past = store.before(id, now() - MONTH);
    const old = past && past.time < (known.scanned ?? 0) - DAY / 2 ? past : undefined;
    const before = old && buildView({ ...known.plan, used: old.tree.bytes }, old.tree, {}, factsNow());
    const seen = { view, before, since: old?.time, used: now() };
    views.set(id, seen);
    return seen;
  };

  const stateOf = ({ plan, scanned, fault }: KnownRoot): SpaceState =>
    busy.has(plan.id)
      ? 'busy'
      : fault
        ? 'failed'
        : asleep.has(plan.id)
          ? 'asleep'
          : store.units.age(plan.id) !== null
            ? 'partial'
            : scanned === null
              ? 'waiting'
              : 'ready';
  const insideOf = (known: KnownRoot, all: KnownRoot[]) => {
    const machine = machineOf(known.plan.machine);
    if (!machine?.host || machine.type === 'physical') return undefined;
    return all.find((one) => one.plan.machine === machine.host)?.plan.id;
  };
  const headOf = (known: KnownRoot, all: KnownRoot[]): Omit<SpaceRoot, 'tree'> => ({
    id: known.plan.id,
    name: known.plan.name,
    machine: known.plan.machine,
    inside: insideOf(known, all),
    total: known.plan.total,
    free: known.plan.free,
    scanned: known.scanned,
    state: stateOf(known),
    fault: known.fault ?? undefined,
  });

  const estimates = (taken: ReadonlySet<string>): (Omit<SpaceRoot, 'tree'> & { used: number })[] => {
    const machines = core.items.all<typeof machineKind>('machine');
    const pools = core.items.all<typeof pool>('pool');
    return outermost(stillSeen(machines))
      .filter((machine) => !taken.has(machine.id) && machine.state === 'online')
      .flatMap((machine) => {
        const base = { machine: machine.id, scanned: null, state: 'estimate' as const };
        const own = pools.filter((one) => one.machine === machine.id && one.size > 0);
        if (own.length)
          return own.map((one) => ({
            ...base,
            id: `${machine.id}:pool:${one.id}`,
            name: one.name,
            total: one.size,
            free: Math.max(0, one.size - one.used),
            used: one.used,
          }));
        if (!machine.diskSize || machine.diskUsed === undefined) return [];
        return {
          ...base,
          id: `${machine.id}:disk`,
          name: machine.name,
          total: machine.diskSize,
          free: Math.max(0, machine.diskSize - machine.diskUsed),
          used: machine.diskUsed,
        };
      });
  };
  const sketches = () => {
    const roots = store.roots();
    const list = estimates(new Set(roots.map((one) => one.plan.machine)));
    const main = new Map<string, string>();
    for (const one of [...list].sort((a, b) => b.total - a.total))
      if (!main.has(one.machine!)) main.set(one.machine!, one.id);
    const empty: Facts = { folders: [], waste: [], parts: [], volumes: [], apps: new Map(), pools: new Map() };
    return list.map(({ used, ...head }) => ({
      head,
      used,
      view: sketchView(head.machine!, used, main.get(head.machine!) === head.id ? factsNow() : empty),
    }));
  };

  const sightOf = ({ me }: Who): Sight => ({
    me,
    names: me.apps === null && core.access.rule(me, 'logs') !== 'block',
    app: (id) => me.apps === null || me.apps.includes(id),
    item: (item) => core.access.sees(me, item as unknown as Item),
  });
  const wholeTree = (
    name: string,
    id: string,
    used: number,
    seen: Seen | undefined,
    depth: number,
    sight: Sight,
  ): SpaceNode => {
    const tiles = seen?.view.tiles ?? [];
    const open = sight.names ? tiles : tiles.filter((tile) => tile.type !== 'folder');
    const kids = open.map((tile) => show(tile, depth - 1, sight, seen?.before));
    const hidden = tiles.filter((tile) => !open.includes(tile)).reduce((sum, tile) => sum + tile.bytes, 0);
    if (hidden)
      kids.push({
        id: `${id}~`,
        name: 'Other folders',
        type: 'folder',
        icon: 'folder',
        bytes: Math.round(hidden),
        used: null,
        more: true,
      });
    return { id, name, bytes: Math.round(used), used: null, kids };
  };
  const asSeen = (view: View): Seen => ({ view, before: undefined, since: undefined, used: 0 });

  const cleaner = createCleaner(core, store, hands, { facts: factsNow, changed, now });

  function publish() {
    const items: Json[] = ownWaste(store).map(({ id, name, reason, type, bytes, count, machine, returns }) => ({
      id,
      name: `${name} on ${machineOf(machine!)?.name ?? machine}`,
      reason: reason!,
      type,
      size: Math.round(bytes),
      items: count!,
      machine: machine!,
      returns,
    }));
    const apply = (collector: string, list: Record<string, Json[]>) =>
      core.items.apply({ plugin: OWN, connection: OWN, collector, details: false, items: list });
    apply('unused', { unused: items });
    const runs = store.runs.all();
    const last = runs[0];
    apply('job', {
      job: [
        {
          id: 'space',
          name: 'Measure disk usage',
          state: running ? 'running' : last ? (last.problem ? 'failed' : 'succeeded') : 'scheduled',
          enabled: true,
          every: DAY,
          ...(next ? { nextAt: next } : {}),
          ...(last ? { lastAt: last.time, took: last.took } : {}),
          ...(last?.problem ? { problem: last.problem } : {}),
          runs: runs.map(({ time, took, problem }) => ({ at: time, took, result: problem ? 'failed' : 'succeeded' })),
        },
      ],
    });
  }

  const liveFor = (): SpaceLive => {
    const all = store.roots();
    return {
      busy: running !== undefined,
      version,
      next: next || null,
      unused: cleaner.unused().reduce((sum, one) => sum + one.bytes, 0),
      roots: [...all.map((known) => headOf(known, all)), ...sketches().map(({ head }) => head)],
    };
  };

  const problemOf = ({ failed }: Report) =>
    failed.length ? failed.map((one) => `${one.name}: ${one.fault}`).join('. ') : null;
  const scan = (by: Who['me'], options: { root?: string; wake: boolean }): Task => {
    const open = running && core.tasks.get(running);
    if (open) return open;
    const from = now();
    const task = core.tasks.start({
      what: 'Measure disk usage',
      kind: 'scan',
      by,
      permission: 'jobs',
      timeoutMs: NIGHT_MS,
      run: async ({ id, signal, step, note }) => {
        running = id;
        changed();
        let problem: string | null = null;
        try {
          const report = await scanner(
            options,
            { me: by, task: id, signal },
            {
              signal,
              step,
              state(root, on) {
                if (on) busy.add(root);
                else busy.delete(root);
                asleep.delete(root);
                changed();
              },
            },
          );
          for (const root of report.asleep) asleep.add(root);
          problem = problemOf(report);
          const words = [
            `${report.done.length} measured`,
            report.partial.length && `${report.partial.length} continue in the next scan`,
            report.asleep.length && `${report.asleep.length} asleep`,
          ].filter(Boolean);
          note(words.join(', '));
          if (report.failed.length && !report.done.length) throw new Error(problem!);
          return report;
        } catch (error) {
          problem ??= signal.aborted ? null : messageOf(error);
          throw error;
        } finally {
          running = undefined;
          busy.clear();
          if (!options.root) store.runs.add(from, now() - from, problem);
          changed();
        }
      },
    });
    running ??= task.state === 'busy' || task.state === 'waiting' ? task.id : undefined;
    return task;
  };

  const tick = () => {
    for (const [id, seen] of views) if (now() - seen.used > KEPT) views.delete(id);
    if (running) return;
    const last = store.runs.all()[0]?.time ?? 0;
    if (core.config.demo) return;
    const first = !last && now() - started > WARM;
    const due = next > 0 && now() >= next;
    if (!due && !first) return;
    next = nextNight(now(), core.settings.get().units.timeZone);
    if (!hands.machines().length) return;
    try {
      scan(core.access.system('space'), { wake: false });
    } catch (error) {
      log.warn('The nightly scan did not start', { error });
    }
  };

  const rootOf = (id: string): { known?: KnownRoot; seen: Seen; used: number; name: string } => {
    const known = store.root(id);
    if (known) {
      const seen = seenOf(known) ?? asSeen(sketchView(known.plan.machine, known.plan.used, factsNow()));
      return { known, seen, used: known.plan.used, name: known.plan.name };
    }
    const sketch = sketches().find(({ head }) => head.id === id);
    if (!sketch) throw new Problem(404, 'missing', 'This disk is not known');
    return { seen: asSeen(sketch.view), used: sketch.used, name: sketch.head.name };
  };

  core.live.page('space', () => liveFor());
  core.api.handle({
    'space.roots': ({ depth }, who) => {
      const sight = sightOf(who);
      const all = store.roots();
      return [
        ...all.map((known) => {
          const { seen, used, name } = rootOf(known.plan.id);
          const { id } = known.plan;
          return { ...headOf(known, all), since: seen.since, tree: wholeTree(name, id, used, seen, depth, sight) };
        }),
        ...sketches().map(({ head, used, view }) => ({
          ...head,
          tree: wholeTree(head.name, head.id, used, asSeen(view), depth, sight),
        })),
      ].sort((a, b) => b.total - a.total);
    },
    'space.open': ({ root, id, depth }, who) => {
      const sight = sightOf(who);
      const { seen, used, name } = rootOf(root);
      if (id === root) return wholeTree(name, root, used, seen, depth, sight);
      const tile: Tile | undefined = seen.view.byId.get(id);
      const top = seen.view.tiles.find((one) => one.id === id);
      if (!tile || (!top && !sight.names)) throw new Problem(404, 'missing', 'This folder is not there any more');
      return show(tile, depth, sight, seen.before);
    },
    'space.scan': ({ root, wake }, { me }) => scan(me, { root, wake }),
    'space.growth': ({ root, days }) => {
      const all = store.roots();
      const roots = root ? all.filter((one) => one.plan.id === root) : all.filter((one) => !insideOf(one, all));
      const total = roots.reduce((sum, one) => sum + one.plan.total, 0);
      const used = roots.reduce((sum, one) => sum + one.plan.used, 0);
      const perDay = new Map<number, Map<string, number>>();
      for (const { plan } of roots)
        for (const [day, bytes] of store.sizes(plan.id, now() - days * DAY))
          perDay.set(day, (perDay.get(day) ?? new Map()).set(plan.id, bytes));
      const last = new Map<string, number>();
      const points: [number, number][] = [];
      for (const [day, sizes] of [...perDay].sort(([a], [b]) => a - b)) {
        for (const [id, bytes] of sizes) last.set(id, bytes);
        if (last.size === roots.length) points.push([day, [...last.values()].reduce((a, b) => a + b, 0)]);
      }
      const rate = growth(points as Point[], total, { least: 3 * DAY });
      return { used, total, perDay: rate?.perDay ?? null, fullIn: rate?.fullIn ?? null, points };
    },
    'space.unused': (_, { me }) => (me.apps === null ? cleaner.unused() : []),
    'space.paths': ({ id }, { me }) => {
      if (me.apps !== null) throw new Problem(403, 'blocked', `${me.name} only sees some apps`);
      return cleaner.paths(id);
    },
    'space.clean': ({ ids, bytes }, who) => cleaner.clean(ids, bytes, who),
  });

  return {
    name: 'space',
    scan: (who) => scan(who?.me ?? core.access.system('space'), { wake: false }),
    start() {
      started = now();
      next = nextNight(now(), core.settings.get().units.timeZone);
      publish();
      let waiting: NodeJS.Timeout | undefined;
      offs.push(
        core.bus.on('items', ({ kind, set, gone }) => {
          const mine = (item: Item) => item.from.every((source) => source.plugin === OWN);
          if (!watched.has(kind) || (!gone.length && set.every(mine))) return;
          facts = undefined;
          waiting ??= setTimeout(() => {
            waiting = undefined;
            version++;
            views.clear();
            core.live.again('space');
          }, 5000).unref();
        }),
        () => clearTimeout(waiting),
        core.bus.on('settings', ({ settings }) => {
          next = nextNight(now(), settings.units.timeZone);
        }),
      );
      timer = setInterval(tick, MINUTE).unref();
    },
    stop() {
      clearInterval(timer);
      for (const off of offs.splice(0)) off();
    },
  };
};
