import { finishReboots } from './act/machines.ts';
import type { AnyLab } from './api/client.ts';
import { sweep } from './exec/node.ts';
import { type SourceId, theCluster } from './live/cluster.ts';
import { theUsage } from './live/usage.ts';
import { type Items, type KindId, View } from './read/view.ts';
import { knownSources } from './setup/release.ts';
import { readUpdates } from './updates/index.ts';
import { finishUpdates } from './updates/nodes.ts';

let current: View | undefined;
export const theView = (): View => (current ??= new View(theCluster(), theUsage()));

const kinds = <K extends KindId>(...list: K[]): K[] => list;

const SETTLE = 400;
const BETWEEN = 500;
const CALM = 10_000;
const REST = 25;

async function pick<K extends KindId>(lab: AnyLab, wanted: readonly K[]): Promise<Pick<Items, K>> {
  const view = theView();
  await view.cluster.ready(lab);
  view.sources = knownSources(lab);
  return view.read(wanted);
}

export const collectors = {
  usage: {
    every: '15s' as const,
    gives: kinds('machine', 'app', 'part'),
    run: async (lab: AnyLab) => {
      const view = theView();
      await view.cluster.ready(lab);
      if (view.cluster.watching) await view.cluster.greet(lab);
      await view.usage.round(lab, view.cluster);
      return pick(lab, ['machine', 'app', 'part']);
    },
  },
  storage: {
    every: '1m' as const,
    gives: kinds('volume', 'unused'),
    run: (lab: AnyLab) => pick(lab, ['volume', 'unused']),
  },
  work: {
    every: '1m' as const,
    gives: kinds('platform', 'job', 'event', 'issue', 'route'),
    run: (lab: AnyLab) => pick(lab, ['platform', 'job', 'event', 'issue', 'route']),
  },
  certificates: {
    every: '10m' as const,
    gives: kinds('certificate'),
    run: async (lab: AnyLab) => {
      const view = theView();
      await view.cluster.ready(lab);
      await view.readSlow(lab);
      await finishReboots(lab).catch(() => {});
      await finishUpdates(lab).catch(() => {});
      await sweep(lab).catch(() => {});
      return pick(lab, ['certificate']);
    },
  },
  updates: {
    every: '6h' as const,
    gives: ['update' as const],
    run: async (lab: AnyLab) => ({ update: await readUpdates(lab) }),
  },
};

export async function watch(lab: AnyLab): Promise<void> {
  const view = theView();
  view.sources = knownSources(lab);
  const dirty = new Set<SourceId>();
  let quietUntil = 0;
  const publish = async () => {
    while (!lab.signal.aborted) {
      await lab.sleep(BETWEEN);
      const only = dirty.size === 1 && dirty.has('notices');
      if (dirty.size === 0 || !view.cluster.primed || Date.now() < quietUntil + (only ? CALM : 0)) continue;
      await lab.sleep(SETTLE);
      const startedAt = Date.now();
      const from = new Set(dirty);
      dirty.clear();
      const changes = view.changes(from);
      if (Object.keys(changes).length > 0) lab.publish(changes);
      quietUntil = Date.now() + (Date.now() - startedAt) * REST;
    }
  };
  await Promise.race([view.cluster.follow(lab, (id) => dirty.add(id)), publish()]);
}
