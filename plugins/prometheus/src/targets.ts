import type { Draft, issue, stat } from '@labstead/sdk';
import { type Any, many, pageAt } from '../../_media/api.ts';
import { ask } from './api.ts';
import { keyOf, machineKeys } from './machines.ts';
import { upsTargets } from './ups.ts';

interface Target {
  labels: Record<string, string>;
  health: string;
  lastError?: string;
}
const KEPT = 'down';
const NAMED = 5;
const LAST = 100;
const LONGEST = 200;

const errorsOf = (lab: Any): Promise<Map<string, string>> =>
  lab.get<{ data?: { activeTargets?: Target[] } }>('/api/v1/targets', { query: { state: 'active' } }).then(
    ({ data }) =>
      new Map(
        (data?.activeTargets ?? []).flatMap(({ labels, lastError }) => (lastError ? [[keyOf(labels), lastError]] : [])),
      ),
    () => new Map(),
  );

export function shortError(text: string | undefined): string | undefined {
  if (!text) return undefined;
  if (/no such host|server misbehaving|lookup /.test(text)) return 'Its name does not exist';
  if (/connection refused/.test(text)) return 'Nothing answers on its port';
  if (/deadline exceeded|timeout/i.test(text)) return 'It does not answer in time';
  if (/no route to host|unreachable/.test(text)) return 'The machine cannot be reached';
  return text.replace(/^Get "[^"]*": /, '').slice(0, LONGEST);
}

export async function collectTargets(lab: Any): Promise<{ issue: Draft<typeof issue>[]; stat: Draft<typeof stat>[] }> {
  const [all, machines, upses] = await Promise.all([ask(lab, 'up'), machineKeys(lab), upsTargets(lab)]);
  const down = all.filter(({ value }) => value === 0).map(({ labels }) => labels);
  const before = (await lab.keep.get<Record<string, number>>(KEPT)) ?? {};
  const now = Date.now();
  const since = Object.fromEntries(down.map((labels) => [keyOf(labels), before[keyOf(labels)] ?? now]));
  if (Object.keys(since).sort().join('\n') !== Object.keys(before).sort().join('\n')) await lab.keep.set(KEPT, since);

  const link = pageAt(lab, '/targets');
  const jobs = new Map<string, string[]>();
  for (const labels of down)
    if (!machines.has(keyOf(labels)) && !upses.has(keyOf(labels)))
      jobs.set(labels.job ?? '', [...(jobs.get(labels.job ?? '') ?? []), labels.instance ?? '']);
  const errors = lab.settings.targets && jobs.size > 0 ? await errorsOf(lab) : new Map<string, string>();
  const shown = lab.settings.targets ? [...jobs] : [];
  return {
    issue: shown.map(([job, instances]) => {
      const [first = ''] = instances;
      const keys = instances.map((instance) => keyOf({ job, instance }));
      const names = instances.slice(0, NAMED).join(', ');
      const more = instances.length > NAMED ? ` and ${instances.length - NAMED} more` : '';
      return {
        id: `target/${job}`,
        name: instances.length === 1 ? `Target ${first} is down` : `${instances.length} targets of ${job} are down`,
        why: instances.length === 1 ? shortError(errors.get(keys[0]!)) : `${names}${more}`,
        level: 'look' as const,
        since: Math.min(...keys.map((key) => since[key] ?? now)),
        count: instances.length,
        link,
      };
    }),
    stat: [
      {
        id: 'targets',
        name: 'Targets',
        value: all.length,
        unit: all.length === 1 ? 'target' : 'targets',
        order: LAST,
        link,
      },
      {
        id: 'down',
        name: 'Targets down',
        value: down.length,
        unit: many(down.length, 'target').split(' ')[1],
        order: LAST + 1,
        link,
      },
    ],
  };
}
