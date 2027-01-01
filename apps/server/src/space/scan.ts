import type { Item } from '@labstead/sdk';
import type { Actor, Core } from '../core.ts';
import { messageOf } from '../problem.ts';
import { findJunk } from './junk.ts';
import type { Hands, Machine } from './machine.ts';
import { isWithin, partsOf } from './paths.ts';
import { planRemote, planRoots, type RootPlan, serverOf } from './roots.ts';
import { isPlain } from './script/index.ts';
import type { Mount, Remote } from './script/read.ts';
import type { Store, StoredUnit } from './store.ts';
import { plant, prune } from './tree.ts';

export interface ScanOptions {
  root?: string;
  wake: boolean;
}
export interface Report {
  done: string[];
  partial: string[];
  asleep: string[];
  failed: { name: string; fault: string }[];
}
interface Watch {
  signal: AbortSignal;
  step(text: string, done?: number): void;
  state(root: string, busy: boolean): void;
}

const DAY = 86_400_000;
const SURVEY_SECONDS = 180;
export const ROOT_SECONDS = 2 * 3600;
const SLOW_UNIT = 300;
const MOST_NODES = 6000;
const DEEP = 8;
const TOGETHER = 3;

const plainOnly = (paths: string[]) => paths.filter(isPlain).join('\n');
export const leastFor = (used: number) => Math.round(Math.min(1e9, Math.max(1e6, used / 10_000)));

const inTurn = async <T>(list: T[], together: number, work: (one: T) => Promise<void>) => {
  const open = [...list];
  await Promise.all(
    Array.from({ length: Math.min(together, open.length) }, async () => {
      for (let one = open.shift(); one !== undefined; one = open.shift()) await work(one);
    }),
  );
};

export const createScanner = (core: Core, store: Store, hands: Hands, now: () => number) => {
  const log = core.log('space');
  const measured = (machines: Machine[], host: string) => {
    const plain = host.toLowerCase();
    return machines.some((one) =>
      [one.id, one.name, ...(one.hostnames ?? []), ...(one.ips ?? [])].some(
        (name) => name.toLowerCase() === plain || name.toLowerCase().split('.')[0] === plain,
      ),
    );
  };

  const survey = async (actor: Actor, report: Report): Promise<RootPlan[]> => {
    const machines = hands.machines();
    const plans: RootPlan[] = [];
    const shares = new Map<string, RootPlan>();
    const lost = new Set<string>();
    await inTurn(machines, TOGETHER, async (machine) => {
      const mounts: Mount[] = [];
      const remotes: Remote[] = [];
      try {
        for await (const row of hands.run(machine.id, 'survey', {}, actor, SURVEY_SECONDS)) {
          if (row.row === 'mount') mounts.push(row);
          else if (row.row === 'remote') remotes.push(row);
        }
      } catch (error) {
        if (actor.signal?.aborted) throw error;
        lost.add(machine.id);
        report.failed.push({ name: machine.name, fault: messageOf(error) });
        log.warn('The disks of a machine could not be read', { machine: machine.id, error });
        return;
      }
      plans.push(...planRoots(machine.id, mounts, remotes));
      const around = [...mounts, ...remotes].map((mount) => mount.path);
      for (const remote of remotes) {
        const host = serverOf(remote);
        if (!host || measured(machines, host) || shares.has(remote.source)) continue;
        shares.set(remote.source, planRemote(machine.id, remote, around));
      }
    });
    const all = [...plans, ...shares.values()].filter((plan) => plan.mounts.every((mount) => isPlain(mount.path)));
    const reached = new Set(machines.map((one) => one.id).filter((id) => !lost.has(id)));
    for (const plan of all) {
      store.planned(plan);
      store.size(plan.id, now(), plan.used, plan.total);
    }
    for (const old of store.roots()) {
      const gone = !all.some((plan) => plan.id === old.plan.id) && reached.has(old.plan.machine);
      if (gone && now() - (old.scanned ?? 0) > 30 * DAY) store.forget(old.plan.id);
    }
    return all;
  };

  const walk = async (plan: RootPlan, actor: Actor): Promise<boolean> => {
    const age = store.units.age(plan.id);
    if (age !== null && now() - age > 3 * DAY) store.units.clear(plan.id);
    const until = now() + ROOT_SECONDS * 1000;
    let complete = true;
    for (const mount of plan.mounts) {
      const seconds = Math.round((until - now()) / 1000);
      if (seconds <= 0) return false;
      const done = store.units
        .all(plan.id)
        .filter((unit) => unit.mount === mount.path)
        .map((unit) => (unit.own ? `${unit.path}/.` : unit.path));
      const fresh = (): StoredUnit => ({
        path: '',
        mount: mount.path,
        own: false,
        nodes: [],
        files: [],
        links: [],
        junk: [],
      });
      let open = fresh();
      let cut: string | undefined;
      const rows = hands.run(
        plan.machine,
        'walk',
        {
          ROOT: mount.path,
          LEAST: leastFor(plan.used),
          MOST: partsOf(mount.path).length + DEEP,
          LIMIT: seconds,
          MOUNTS: plainOnly(plan.around.filter((path) => path !== mount.path && isWithin(path, mount.path))),
          DONE: plainOnly(done),
          SPLIT: plainOnly(store.units.splits(plan.id, mount.path)),
        },
        actor,
        seconds,
      );
      for await (const row of rows) {
        switch (row.row) {
          case 'node':
            open.nodes.push(row);
            break;
          case 'file':
            open.files.push(row);
            break;
          case 'link':
            open.links.push(row);
            break;
          case 'junk':
            open.junk.push(row);
            break;
          case 'unit':
            if (isPlain(row.path)) store.units.save(plan.id, now(), { ...open, path: row.path, own: row.own });
            open = fresh();
            break;
          case 'cut':
            cut = row.path;
            open = fresh();
            break;
          case 'took':
            if (row.path === cut && row.seconds >= SLOW_UNIT) store.units.split(plan.id, now(), mount.path, cut);
            break;
          case 'space':
            if (plan.remote) Object.assign(plan, { total: row.total, used: row.used, free: row.free });
            break;
          case 'end':
            if (row.state === 'missing') throw new Error(`${mount.path} is not there any more`);
            if (row.state !== '0') complete = false;
            break;
        }
      }
      if (cut) complete = false;
    }
    return complete;
  };

  const settle = async (plan: RootPlan, actor: Actor) => {
    const units = store.units.all(plan.id);
    const least = leastFor(plan.used);
    const tree = prune(
      plant(
        plan.mounts.map((mount) => ({
          mount: mount.path,
          shows: mount.shows,
          units: units.filter((unit) => unit.mount === mount.path),
        })),
        least,
      ),
      MOST_NODES,
    );
    const downloads = core.items.all('download') as Item[];
    const junk = await findJunk({ hands, store, now: now(), actor }, plan, units, downloads);
    store.planned(plan);
    store.size(plan.id, now(), plan.used, plan.total);
    store.scan(plan.id, now(), tree, junk);
  };

  return async (options: ScanOptions, actor: Actor, watch: Watch): Promise<Report> => {
    const report: Report = { done: [], partial: [], asleep: [], failed: [] };
    watch.step('Looking for disks');
    const all = await survey(actor, report);
    const plans = options.root ? all.filter((plan) => plan.id === options.root) : all;
    if (options.root && !plans.length)
      report.failed.push({
        name: store.root(options.root)?.plan.name ?? options.root,
        fault: 'This disk was not found',
      });
    const nameOfMachine = (id: string) => core.items.one('machine', id)?.name ?? id;
    let finished = 0;
    await inTurn([...Map.groupBy(plans, (plan) => plan.machine).values()], TOGETHER, async (group) => {
      for (const plan of group) {
        watch.signal.throwIfAborted();
        if (plan.asleep === 'yes' && !options.wake) {
          report.asleep.push(plan.id);
          finished++;
          continue;
        }
        watch.step(`Measuring ${plan.name} on ${nameOfMachine(plan.machine)}`, finished / plans.length);
        watch.state(plan.id, true);
        try {
          if (await walk(plan, actor)) {
            await settle(plan, actor);
            report.done.push(plan.id);
          } else report.partial.push(plan.id);
        } catch (error) {
          if (watch.signal.aborted) throw error;
          const fault = messageOf(error);
          store.fault(plan.id, fault);
          report.failed.push({ name: plan.name, fault });
          log.warn('A disk could not be measured', { root: plan.id, error });
        } finally {
          finished++;
          watch.state(plan.id, false);
        }
      }
    });
    return report;
  };
};
