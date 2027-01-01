import { openDb } from '../../src/db/index.ts';
import { createCharts } from '../../src/updates/charts/client.ts';
import { createChartFinder } from '../../src/updates/charts/find.ts';
import { parseChart } from '../../src/updates/charts/ref.ts';
import type { Clock } from '../../src/updates/clock.ts';
import { createHosts } from '../../src/updates/notes/hosts.ts';
import { createNotes } from '../../src/updates/notes/index.ts';
import { createGate } from '../../src/updates/registry/gate.ts';
import { createHub } from '../../src/updates/registry/hub.ts';
import { createInspect } from '../../src/updates/registry/inspect.ts';
import { createOci } from '../../src/updates/registry/oci.ts';
import { parseRef, sourceOf } from '../../src/updates/registry/ref.ts';
import { createStore, migrations } from '../../src/updates/store.ts';
import { createTracker } from '../../src/updates/track.ts';
import type { Wanted } from '../../src/updates/types.ts';
import type { World } from './world.ts';

export const fast = () => ({ every: 0, burst: 1e6, daily: 1e9 });
export const testClock = (start = Date.UTC(2027, 0, 1, 12)): Clock & { time: number } => {
  const clock = {
    time: start,
    now: () => clock.time,
    async wait(ms: number) {
      clock.time += ms;
    },
  };
  return clock;
};

export const trackerOn = (world: World, { token }: { token?: string } = {}) => {
  const clock = testClock();
  const db = openDb(':memory:');
  db.migrate(migrations);
  const store = createStore(db, clock.now);
  const gate = createGate({ clock, fetch: world.fetch as typeof fetch, pace: fast });
  const oci = createOci(gate, () => undefined, clock);
  const hub = createHub(gate);
  const notes = createNotes(
    createHosts(gate, () => token),
    store,
  );
  const tracker = createTracker({
    oci,
    hub,
    inspect: createInspect(oci, () => true),
    charts: createCharts(gate, oci),
    findChart: createChartFinder(gate),
    notes,
    store,
    now: clock.now,
  });
  return { clock, store, gate, oci, hub, notes, tracker };
};

export const wantedImage = (images: string | string[], more: Partial<Wanted> = {}): Wanted => {
  const list = [images].flat().map((image) => {
    const ref = parseRef(image)!;
    const tag = ref.tag ?? 'latest';
    return { ref: { ...ref, tag }, source: sourceOf(ref), tag, parts: [], ...(ref.digest && { digest: ref.digest }) };
  });
  return {
    id: 'app',
    target: { kind: 'app', id: 'app', name: 'App' },
    type: 'app',
    app: 'app',
    main: true,
    source: list[0]!.source,
    tag: list[0]!.tag,
    images: list,
    archs: ['arm64'],
    machines: ['mini'],
    print: [images].flat().join(' '),
    ...more,
  };
};
export const wantedChart = (name: string, address: string, tag: string): Wanted => ({
  id: name,
  target: { kind: 'app', id: name, name },
  type: 'chart',
  app: name,
  main: true,
  source: address,
  tag,
  images: [],
  chart: address ? parseChart(name, address)! : { address: '', name },
  archs: ['arm64'],
  machines: [],
  print: `chart ${name} ${tag}`,
});
