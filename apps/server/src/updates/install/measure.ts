import { app as appKind, check as checkKind, increase, logError, type Point, part as partKind } from '@labstead/sdk';
import type { Core } from '../../core.ts';
import { HOUR, MINUTE } from '../clock.ts';
import type { Measure, Member } from './run.ts';

export const appsOn = (core: Core, { app, machines }: Pick<Member, 'app' | 'machines'>) => {
  if (app) return [app];
  const here = new Set(machines);
  const apps = core.items
    .all(partKind)
    .filter((part) => part.machine && here.has(part.machine) && part.state === 'running');
  return [...new Set(apps.flatMap((part) => (part.app ? [part.app] : [])))];
};
const restartsOf = (core: Core, apps: ReadonlySet<string>) =>
  core.items
    .all(partKind)
    .filter((part) => part.app && apps.has(part.app))
    .reduce((sum, part) => sum + (part.restarts ?? 0), 0);
const checksOf = (core: Core, apps: ReadonlySet<string>) =>
  core.items.all(checkKind).filter((one) => one.app !== undefined && apps.has(one.app) && one.state !== 'stopped');

export const errorsBetween = async (core: Core, app: string, from: number, to: number): Promise<number | undefined> => {
  const groups = core.items.all(logError).filter((one) => one.app === app && one.level === 'error');
  if (!groups.length) return undefined;
  const recent = groups.filter((one) => one.lastAt >= from).slice(0, 50);
  if (!recent.length) return 0;
  const series = await core.series
    .read(
      recent.map(({ id }) => ({ kind: 'logError', id, field: 'count' })),
      from,
      to,
      120,
    )
    .catch(() => []);
  return recent.reduce((sum, group) => {
    const points = (series.find(({ id }) => id === group.id)?.points ?? []).flatMap(([time, value]): Point[] =>
      value === null ? [] : [[time, value]],
    );
    const fresh = group.firstAt >= from ? (points[0]?.[1] ?? group.count) : 0;
    return sum + fresh + (points.length > 1 ? increase(points) : 0);
  }, 0);
};

export const measure = async (core: Core, apps: readonly string[], now: number, span = HOUR): Promise<Measure> => {
  const own = new Set(apps);
  const [first] = apps;
  const single = apps.length === 1 ? first : undefined;
  const memory = single && core.series.last('app', single, 'memory', now - span)?.mean;
  const checks = checksOf(core, own);
  const answers = single
    ? checks.flatMap(({ id }) => core.series.last('check', id, 'responseTime', now - span)?.mean ?? [])
    : [];
  const errors = single ? await errorsBetween(core, single, now - span, now) : undefined;
  const states = apps.map((id) => core.items.one(appKind, id)?.state);
  return {
    ...(memory && { memory }),
    ...(answers.length && { response: answers.reduce((a, b) => a + b, 0) / answers.length }),
    ...(errors !== undefined && { errors: Math.round((errors * HOUR) / span) }),
    restarts: restartsOf(core, own),
    up: states.every((state) => state !== 'down') && checks.every(({ state }) => state !== 'down'),
    apps: apps.filter((id) => core.items.one(appKind, id)?.state === 'running'),
  };
};

export interface Trouble {
  text: string;
  sure: boolean;
}
export const troubleOf = (core: Core, before: Measure, machines: readonly string[]): Trouble | undefined => {
  const apps = new Set(before.apps);
  for (const id of apps) {
    const app = core.items.one(appKind, id);
    if (!app) return { text: `${id} is gone`, sure: false };
    if (app.state === 'down')
      return { text: app.problem ? `${app.name} is down: ${app.problem}` : `${app.name} is down`, sure: false };
    if (app.state === 'starting') return { text: `${app.name} does not finish starting`, sure: false };
  }
  const away = machines
    .map((id) => core.items.one('machine', id))
    .find((one) => one && (one as { state?: string }).state !== 'online');
  if (away) return { text: `${away.name} is offline`, sure: false };
  const restarts = restartsOf(core, apps) - before.restarts;
  if (restarts >= 3) return { text: `${restarts} restarts`, sure: true };
  if (before.up) {
    const failing = checksOf(core, apps).find(({ state }) => state === 'down');
    if (failing) return { text: failing.problem ?? `${failing.name} does not answer`, sure: false };
  }
  return undefined;
};

export const compare = (before: Measure, after: Measure): string | undefined => {
  if (after.errors !== undefined && after.errors >= 60 && after.errors > Math.max(1, before.errors ?? 0) * 10)
    return `${after.errors} errors per hour, ${before.errors ?? 0} before`;
  if (
    after.response !== undefined &&
    before.response !== undefined &&
    after.response > 2000 &&
    after.response > before.response * 5
  )
    return `Answers in ${(after.response / 1000).toFixed(1)} seconds, ${Math.round(before.response)} ms before`;
  return undefined;
};
export const patience = 2 * MINUTE;
