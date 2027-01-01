import type { event } from '@labstead/sdk';
import type { Core } from '../core.ts';
import type { App } from './draft.ts';
import type { Records } from './records.ts';

const LAST = 5;
const LONGEST_MS = 15 * 60_000;
const YEAR = 365 * 86_400_000;

const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

const ofApp = (core: Core, records: Records, app: App): number | null => {
  if (app.state === 'stopped') return 0;
  const measured = records
    .list({ app: app.id, since: Date.now() - YEAR })
    .filter(({ state, down }) => state === 'done' && down !== null)
    .slice(0, LAST)
    .map(({ down }) => down!);
  if (measured.length) return middle(measured)!;
  const events = core.items
    .all<typeof event>('event')
    .filter((one) => one.app === app.id && ['restart', 'start'].includes(one.type) && one.endedAt)
    .map((one) => one.endedAt! - one.at)
    .filter((time) => time > 0 && time < LONGEST_MS);
  if (events.length) return middle(events.slice(-LAST))!;
  return (app.ready ?? 0) > 1 ? 0 : null;
};

export const expectedDowntime = (core: Core, records: Records, apps: App[]) => {
  const times = apps.map((app) => ofApp(core, records, app));
  const known = times.filter((time) => time !== null);
  return known.length ? Math.max(...known) : null;
};
