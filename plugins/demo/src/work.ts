import type { Draft } from '@labstead/sdk';
import type { issue, job, post, quota, site, workflow } from '@labstead/sdk/kinds';
import { conditionOf } from './apps.ts';
import type { JobSpec, SiteSpec } from './homes/types.ts';
import { level, seedOf, today } from './noise.ts';
import { DAY, dayOf, FIRST_DAY, HOUR, MINUTE, SECOND, startOfDay } from './time.ts';
import type { World } from './world.ts';

interface Run {
  at: number;
  took: number;
  result: 'succeeded' | 'failed';
}
const SHOWN = 28;
const plannedAt = ({ every, at }: JobSpec, index: number) => FIRST_DAY + at * MINUTE + index * every * MINUTE;
const failed = ({ fails }: JobSpec, index: number) =>
  fails !== undefined && ('odd' in fails ? Math.abs(index % 2) === (fails.odd ? 1 : 0) : index % fails.every === 0);

interface Work {
  state: 'scheduled' | 'running' | 'succeeded' | 'failed';
  enabled: boolean;
  nextAt: number | undefined;
  last: Run;
  runs: Run[];
}
function workOf(world: World, spec: JobSpec): Work {
  const { time, store } = world;
  const index = Math.floor((time - plannedAt(spec, 0)) / (spec.every * MINUTE));
  const planned = Array.from({ length: SHOWN }, (_, back): Run => {
    const at = plannedAt(spec, index - back);
    return {
      at,
      took: spec.took * SECOND * (0.9 + (seedOf(`${spec.id}${index - back}`) % 20) / 100),
      result: failed(spec, index - back) ? 'failed' : 'succeeded',
    };
  });
  const own = store
    .list<{ took: number; stopped?: boolean }>(`run:${spec.id}:`)
    .map(([, { at, value }]): Run => ({ at, took: value.took, result: value.stopped ? 'failed' : 'succeeded' }));
  const runs = [...own, ...planned].sort((a, b) => b.at - a.at);
  const [newest] = runs;
  const busy = time < newest!.at + newest!.took;
  const done = busy ? runs.slice(1) : runs;
  const enabled = store.get<boolean>(`enabled:${spec.id}`)?.value ?? true;
  return {
    state: busy ? 'running' : done[0]!.result,
    enabled,
    nextAt: enabled ? plannedAt(spec, index + 1) : undefined,
    last: done[0]!,
    runs: done.slice(0, SHOWN),
  };
}
const problemOf = (spec: JobSpec, { state }: Work) =>
  state === 'failed' ? (spec.fails?.problem ?? 'Stopped') : undefined;

export const jobs = (world: World): Draft<typeof job>[] =>
  world.home.jobs.map((spec) => {
    const work = workOf(world, spec);
    return {
      id: spec.id,
      name: spec.name,
      app: spec.app,
      machine: spec.machine,
      state: work.state,
      enabled: work.enabled,
      every: spec.every * MINUTE,
      schedule: spec.schedule,
      nextAt: work.nextAt,
      lastAt: work.last.at,
      took: work.last.took,
      problem: problemOf(spec, work),
      runs: work.runs,
    };
  });
export const workflowTotal = (world: World, id: string, time: number) => {
  const spec = world.home.workflows.find((one) => one.id === id)!;
  return Math.floor((time - FIRST_DAY + 140 * DAY) / (spec.every * MINUTE));
};
export const workflows = (world: World): Draft<typeof workflow>[] =>
  world.home.workflows.map((spec) => {
    const work = workOf(world, spec);
    return {
      id: spec.id,
      name: spec.name,
      app: spec.app,
      state: work.state,
      enabled: work.enabled,
      about: spec.about,
      lastAt: work.last.at,
      total: workflowTotal(world, spec.id, world.time),
      problem: problemOf(spec, work),
      runs: work.runs,
    };
  });
export const workTime = (world: World, id: string) =>
  [...world.home.jobs, ...world.home.workflows].find((one) => one.id === id)?.took ?? 10;

const alerts = {
  home: [
    {
      id: 'firmware',
      name: 'Firmware of the hall light',
      level: 'look',
      why: 'A newer version is ready',
      app: 'homeassistant',
      days: 2,
      count: 1,
    },
  ],
  cluster: [
    {
      id: 'latency',
      name: 'Slow disk on Pi 2',
      level: 'look',
      why: 'Writes take 38 ms',
      app: 'grafana',
      days: 0,
      count: 6,
    },
  ],
} as const;
export const issues = (world: World): Draft<typeof issue>[] =>
  alerts[world.home.id]
    .filter(({ id }) => !world.is('issue', id))
    .map(({ days, ...one }) => {
      const muted = world.store.get<number | null>(`mute:${one.id}`);
      const until = muted ? (muted.value === null ? muted.at + 3650 * DAY : muted.at + muted.value) : 0;
      return {
        ...one,
        since: startOfDay(dayOf(world.time) - days) - 2 * HOUR,
        mutedUntil: until > world.time ? until : undefined,
      };
    });

const limits = [
  { id: 'mail', name: 'Mail relay', plan: 'Free, 3,000 messages', period: 30, used: 41 },
  { id: 'maps', name: 'Map tiles', plan: 'Hobby', period: 7, used: 93 },
  { id: 'storage', name: 'Object storage', plan: '100 GB', period: 30, used: 58 },
];
const limitOf = (id: string) => limits.find((one) => one.id === id)!;
export const quotaUsed = (id: string, time: number) => {
  const { period, used } = limitOf(id);
  const part = (((time - FIRST_DAY) / DAY + period * 0.4) % period) / period;
  return Math.min(100, used * (0.35 + 0.65 * part));
};
export const quotas = (world: World): Draft<typeof quota>[] =>
  limits.map(({ id, name, plan, period }) => {
    const passed = ((world.time - FIRST_DAY) / DAY + period * 0.4) % period;
    return {
      id,
      name,
      plan,
      used: quotaUsed(id, world.time),
      period: period * DAY,
      resetsAt: world.time + (period - passed) * DAY,
    };
  });

export const siteAnswer = (spec: SiteSpec, time: number) =>
  level(`${spec.id}.site`, spec.answer, time, { rhythm: 'visitors', follows: 0.15, sway: 0.2 });
export const siteVisitors = (spec: SiteSpec, time: number) =>
  today(`${spec.id}.visitors`, spec.visitors, time, 'visitors');
export const siteOnline = (spec: SiteSpec, time: number) =>
  Math.round(
    level(`${spec.id}.online`, 1 + spec.visitors / 60, time, {
      rhythm: 'visitors',
      follows: 0.6,
      sway: 0.6,
      jitter: 0.5,
      bursts: 0.8,
    }),
  );
export const siteErrors = (spec: SiteSpec, time: number) => today(`${spec.id}.errors`, spec.errors, time, 'visitors');
const countries: [code: string, share: number][] = [
  ['DE', 0.38],
  ['NL', 0.16],
  ['AT', 0.12],
  ['US', 0.1],
  ['CH', 0.08],
  ['GB', 0.06],
  ['FR', 0.04],
  ['ES', 0.03],
  ['BR', 0.02],
  ['JP', 0.01],
];
const pages: Record<string, [path: string, title: string, share: number][]> = {
  blog: [
    ['/', 'Home', 0.4],
    ['/photos-at-home', 'Photos at home', 0.28],
    ['/quiet-rack', 'A quiet rack', 0.17],
  ],
  recipes: [
    ['/', 'Home', 0.3],
    ['/sourdough', 'Sourdough', 0.44],
  ],
  wiki: [
    ['/', 'Home', 0.5],
    ['/network', 'Network', 0.2],
  ],
  bakery: [
    ['/', 'Home', 0.42],
    ['/order', 'Order bread', 0.31],
    ['/opening-hours', 'Opening hours', 0.16],
  ],
  trails: [
    ['/', 'Home', 0.24],
    ['/ridge-loop', 'Ridge loop', 0.3],
    ['/lake-path', 'Lake path', 0.21],
  ],
  choir: [
    ['/', 'Home', 0.6],
    ['/concerts', 'Concerts', 0.3],
  ],
};
export const sites = (world: World): Draft<typeof site>[] =>
  world.home.sites.map((spec) => {
    const visitors = siteVisitors(spec, world.time);
    const condition = spec.app === undefined ? undefined : conditionOf(world, world.app(spec.app));
    return {
      id: spec.id,
      name: spec.name,
      app: spec.app,
      link: `https://${spec.host}`,
      state: condition?.state ?? 'running',
      hosts: [spec.host],
      visitors,
      online: siteOnline(spec, world.time),
      views: Math.round(visitors * 2.6),
      requests: visitors * 31,
      errors: siteErrors(spec, world.time),
      responseTime: condition && condition.state !== 'running' ? undefined : siteAnswer(spec, world.time),
      version: spec.version,
      deployedAt: FIRST_DAY - spec.deployed * DAY + 15 * HOUR,
      countries: countries
        .map(([code, share]) => ({ code, visitors: Math.round(visitors * share) }))
        .filter((row) => row.visitors > 0),
      pages: (pages[spec.id] ?? []).map(([path, title, share]) => ({
        path,
        title,
        views: Math.round(visitors * 2.6 * share),
      })),
    };
  });

const messages: [id: string, network: string, text: string, days: number, hour: number][] = [
  ['photos', 'Mastodon', 'Photos with Immich', 1, 9],
  ['photos-two', 'Bluesky', 'Photos with Immich', 1, 9.5],
  ['rack', 'Mastodon', 'Wiring a small rack', 4, 17],
  ['trail', 'Pixelfed', 'The ridge loop in winter', 6, 12],
  ['release', 'Bluesky', 'A new version of the blog', -1, 16],
];
export const posts = (world: World): Draft<typeof post>[] =>
  messages
    .filter(([id]) => !world.is('post', id))
    .map(([id, network, text, days, hour]) => {
      const published = world.store.get(`publish:${id}`);
      const state = published ? 'succeeded' : days < 0 ? 'failed' : 'scheduled';
      return {
        id,
        name: text,
        text,
        network,
        state,
        publishAt: published?.at ?? startOfDay(dayOf(world.time) + days) + hour * HOUR,
        problem: state === 'failed' ? 'Sign-in expired' : undefined,
      };
    });
