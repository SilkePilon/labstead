import { readApps, readVms, takeStats } from './apps.ts';
import { keepGuests, platformOf, readSystem, takeLive } from './machine.ts';
import type { NasLab } from './options.ts';
import { type Change, hold, use } from './session.ts';
import type { AppStats, Realtime } from './shapes.ts';

const LIVE = 'reporting.realtime:{"interval":10}';
const STATS = 'app.stats:{"interval":10}';
const refreshes: Record<string, string> = {
  'alert.list': 'alerts',
  'app.query': 'system',
  'vm.query': 'system',
  'pool.query': 'storage',
};

export const collectSystem = (lab: NasLab) =>
  use(lab, async (session) => {
    const [machine, guests, apps] = await Promise.all([
      readSystem(session),
      readVms(session).catch(() => []),
      readApps(lab, session).catch(() => []),
    ]);
    keepGuests(guests);
    return { platform: platformOf(machine), machine: [machine, ...guests], app: apps };
  });

export async function watch(lab: NasLab): Promise<void> {
  const take = ({ collection, fields }: Change) => {
    if (collection === LIVE) takeLive(lab, fields as Realtime);
    else if (collection === STATS) takeStats(lab, fields as AppStats[]);
    else if (refreshes[collection]) lab.refresh(refreshes[collection]);
  };
  await hold(lab, take, async (session) => {
    for (const name of [LIVE, STATS, ...Object.keys(refreshes)])
      await session.call('core.subscribe', name).catch((error: unknown) => lab.log(name, error));
  });
}
