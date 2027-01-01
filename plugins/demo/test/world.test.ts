import { standardKinds } from '@labstead/sdk';
import { checkItems } from '@labstead/sdk/check';
import { afterEach, describe, expect, test } from 'vitest';
import {
  appMemory,
  apps,
  checks,
  conditionOf,
  databases,
  events,
  logErrors,
  outagesBetween,
  parts,
  stats,
  upShare,
} from '../src/apps.ts';
import { agents, builds, changes, gitopsApps, pullRequests, repos } from '../src/git.ts';
import { measureOf } from '../src/history.ts';
import { cluster } from '../src/homes/cluster.ts';
import { home } from '../src/homes/home.ts';
import type { AppSpec } from '../src/homes/types.ts';
import { cameras, grids, lights, printers, scenes, sensors, todos } from '../src/house.ts';
import { linesBetween } from '../src/logs.ts';
import { disks, machineCpu, machines, platforms, pools, powerMeters, upses } from '../src/machines.ts';
import { downloads, missings, releases, requests, streams } from '../src/media.ts';
import {
  adblocks,
  certificates,
  devices,
  guards,
  internets,
  routes,
  signIns,
  threats,
  tunnels,
  vpns,
} from '../src/network.ts';
import { folders, syncFolders, unusedData, volumes } from '../src/storage.ts';
import { Store } from '../src/store.ts';
import { DAY, FIRST_DAY, HOUR, MINUTE, shiftClock, startOfDay } from '../src/time.ts';
import { bump, updates, versionOf } from '../src/versions.ts';
import { issues, jobs, posts, quotas, sites, workflows } from '../src/work.ts';
import { World } from '../src/world.ts';

const at = (time: number, spec = home) => new World(spec, new Store(), time);
const evening = (day: number) => startOfDay(Math.floor((FIRST_DAY + HOUR) / DAY) + day) + 21 * HOUR;
const moments = Array.from({ length: 40 }, (_, index) => FIRST_DAY + index * 9.37 * DAY + index * 77 * MINUTE);

const collectors: Record<string, (world: World) => unknown> = {
  machine: machines,
  platform: platforms,
  disk: disks,
  ups: upses,
  app: apps,
  part: parts,
  check: checks,
  database: databases,
  stat: stats,
  issue: issues,
  event: events,
  logError: logErrors,
  job: jobs,
  workflow: workflows,
  update: updates,
  quota: quotas,
  pool: pools,
  volume: volumes,
  folder: folders,
  unused: unusedData,
  syncFolder: syncFolders,
  internet: internets,
  route: routes,
  certificate: certificates,
  adblock: adblocks,
  device: devices,
  tunnel: tunnels,
  signIn: signIns,
  guard: guards,
  threat: threats,
  vpn: vpns,
  stream: streams,
  download: downloads,
  missing: missings,
  release: releases,
  request: requests,
  site: sites,
  post: posts,
  light: lights,
  sensor: sensors,
  scene: scenes,
  powerMeter: powerMeters,
  camera: cameras,
  printer: printers,
  grid: grids,
  todo: todos,
  repo: repos,
  change: changes,
  pullRequest: pullRequests,
  build: builds,
  gitops: gitopsApps,
  agent: agents,
};
const listOf = (value: unknown) => (Array.isArray(value) ? value : [value]);

afterEach(() => shiftClock(0));

test('shows every shared kind', () => {
  expect(Object.keys(collectors).sort()).toEqual(Object.keys(standardKinds).sort());
  const seen = [home, cluster].flatMap((spec) =>
    Object.entries(collectors).flatMap(([kind, read]) => (listOf(read(at(evening(0), spec))).length > 0 ? [kind] : [])),
  );
  expect([...new Set(seen)].sort()).toEqual(Object.keys(standardKinds).sort());
});

describe.each([home, cluster])('$id', (spec) => {
  test('every item fits its kind, on 40 moments in a year', () => {
    const problems = moments.flatMap((time) =>
      Object.entries(collectors).flatMap(([kind, read]) =>
        checkItems(standardKinds[kind as keyof typeof standardKinds], listOf(read(at(time, spec)))).map(
          ({ where, text }) => `${new Date(time).toISOString()} ${where}: ${text}`,
        ),
      ),
    );
    expect(problems).toEqual([]);
  });

  test('references lead to items that exist', () => {
    const world = at(evening(2), spec);
    const ids = Object.fromEntries(
      Object.entries(collectors).map(([kind, read]) => [kind, new Set(listOf(read(world)).map(({ id }) => id))]),
    );
    const broken: string[] = [];
    for (const [kind, read] of Object.entries(collectors)) {
      const { fields } = standardKinds[kind as keyof typeof standardKinds] as {
        fields: Record<string, { type: string; kind?: string }>;
      };
      for (const item of listOf(read(world)) as Record<string, unknown>[]) {
        const links: [string, string, unknown][] = [
          ['app', 'app', item.app],
          ['machine', 'machine', item.machine],
        ];
        for (const [key, field] of Object.entries(fields))
          if (field.type === 'ref' || field.type === 'refs') links.push([key, field.kind!, item[key]]);
        for (const [key, target, value] of links) {
          for (const id of [value].flat())
            if (id !== undefined && !ids[target]!.has(id)) broken.push(`${kind}.${item.id}.${key} = ${id}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  test('something is always wrong, but never everything', () => {
    for (const time of moments) {
      const world = at(time, spec);
      const failed = jobs(world).filter(({ state }) => state === 'failed');
      expect(failed.length).toBeGreaterThanOrEqual(1);
      expect(failed.length).toBeLessThan(4);
      expect(volumes(world).some(({ used = 0, size = 1 }) => used / size > 0.9)).toBe(true);
      expect(updates(world).length).toBeGreaterThan(0);
      expect(apps(world).filter(({ state }) => state !== 'running').length).toBeLessThan(3);
    }
  });

  test('gives the same values after a restart', () => {
    const time = evening(5) + 1234;
    for (const read of Object.values(collectors)) expect(read(at(time, spec))).toEqual(read(at(time, spec)));
  });

  test('history ends at the value that is shown now', () => {
    const world = at(evening(3), spec);
    const wrong: string[] = [];
    for (const [kind, read] of Object.entries(collectors)) {
      const { fields } = standardKinds[kind as keyof typeof standardKinds] as {
        fields: Record<string, { history?: boolean }>;
      };
      for (const item of listOf(read(world)) as Record<string, unknown>[]) {
        for (const key of Object.keys(fields).filter((name) => fields[name]!.history && item[name] !== undefined)) {
          const measure = measureOf(world, kind, String(item.id), key);
          if (measure && measure(world.time) !== item[key])
            wrong.push(`${kind}.${item.id}.${key}: ${measure(world.time)} is not ${item[key]}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

test('the sizes of the homes', () => {
  expect([home.apps.length, home.machines.length]).toEqual([23, 3]);
  expect([cluster.apps.length, cluster.machines.length]).toEqual([30, 5]);
});

test('there is a rhythm of day and night', () => {
  const mean = (hour: number) => {
    const days = Array.from(
      { length: 30 },
      (_, day) => startOfDay(Math.floor((FIRST_DAY + HOUR) / DAY) + day) + hour * HOUR,
    );
    return days.reduce((sum, time) => sum + machineCpu(at(time), home.machines[0]!, time), 0) / days.length;
  };
  expect(mean(21)).toBeGreaterThan(mean(4) * 1.5);
  const watching = (hour: number) =>
    Array.from({ length: 30 }, (_, day) => streams(at(evening(day) + (hour - 21) * HOUR)).length).reduce(
      (a, b) => a + b,
      0,
    );
  for (let hour = 0; hour < 24; hour++) expect(watching(hour)).toBeGreaterThanOrEqual(30);
});

test('the clock can be shifted to see the evening', () => {
  const morning = evening(4) - 12 * HOUR;
  expect(lights(at(morning)).find(({ id }) => id === 'tv')?.on).toBe(false);
  shiftClock(12);
  expect(lights(at(morning)).find(({ id }) => id === 'tv')?.on).toBe(true);
});

test('immich runs out of memory until it gets more', async () => {
  const keep = { get: async () => undefined, set: async () => {}, delete: async () => {} };
  const store = new Store();
  const world = new World(home, store, evening(6));
  const immich = world.app('immich');
  const restartsOn = (time: number) =>
    parts(new World(home, store, time)).find(({ id }) => id === 'immich/immich-machine-learning')!.restarts!;
  const before = restartsOn(world.time);
  expect(before).toBeGreaterThan(0);
  const peak = Math.max(
    ...Array.from({ length: 200 }, (_, index) => appMemory(world, immich, world.time - index * 10 * MINUTE)),
  );
  expect(peak / 2 ** 20).toBeGreaterThan(1900);
  await store.set({ keep } as never, 'memory:immich', 4096, world.time);
  expect(restartsOn(world.time + 2 * DAY)).toBe(before);
});

test('an app is down for a few minutes now and then', () => {
  const freshrss = at(evening(0)).app('freshrss');
  const month = outagesBetween(freshrss, FIRST_DAY, FIRST_DAY + 30 * DAY);
  expect(month.length).toBeGreaterThan(8);
  const [{ at: from, until }] = month as [{ at: number; until: number }];
  expect(conditionOf(at(from + MINUTE), freshrss)).toMatchObject({ state: 'down', problem: 'HTTP 502' });
  expect(conditionOf(at(until + 1), freshrss).state).toBe('running');
});

test('versions go up over time and never down', () => {
  for (const app of [...home.apps, ...cluster.apps]) {
    const versions = moments.map((time) => versionOf(at(time), app));
    const order = versions.map((version) => version.split('.').map((part) => Number.parseInt(part, 10)));
    for (let index = 1; index < order.length; index++) {
      const [a, b] = [order[index - 1]!, order[index]!];
      const first = a.findIndex((value, place) => value !== b[place]);
      if (first >= 0)
        expect(b[first]!, `${app.id} ${versions[index - 1]} to ${versions[index]}`).toBeGreaterThan(a[first]!);
    }
  }
  expect([bump('10.12.3', 1), bump('3.2.0', -1), bump('v1.35.5+k3s1', 1)]).toEqual([
    '10.12.4',
    '3.1.2',
    'v1.35.6+k3s1',
  ]);
});

test('the updates of the first day are the ones of the plan', () => {
  const list = Object.fromEntries(
    updates(at(FIRST_DAY + 12 * HOUR)).map(({ id, installed, available, state }) => [
      id,
      [installed, available, state],
    ]),
  );
  expect(list).toMatchObject({
    immich: ['2.10.1', '3.0.0', 'review'],
    nextcloud: ['33.0.2', '34.0.0', 'review'],
    jellyfin: ['10.12.3', '10.12.4', 'ready'],
    mariadb: ['11.8.5', '12.2.1', 'blocked'],
    debian: ['13.3', '13.4', 'review'],
  });
});

test('logs have a past, a search and a level', () => {
  const world = at(evening(1), cluster);
  const traefik = [world.app('traefik')];
  const lines = linesBetween(world, traefik, world.time - DAY, world.time, { lines: 100 });
  expect(lines).toHaveLength(100);
  expect(lines.every(({ time }, index) => index === 0 || time! >= lines[index - 1]!.time!)).toBe(true);
  expect(
    linesBetween(world, traefik, world.time - DAY, world.time, { lines: 50, search: 'ridge' }).every(({ text }) =>
      text.includes('ridge'),
    ),
  ).toBe(true);
  const crashes = linesBetween(world, [world.app('n8n')], world.time - 2 * DAY, world.time, { lines: 2000 }).filter(
    ({ level }) => level === 'error',
  );
  expect(crashes.some(({ text }) => text.includes('out of memory'))).toBe(true);
});

test('only made-up names and addresses', () => {
  const text = JSON.stringify(
    [home, cluster].map((spec) => Object.values(collectors).map((read) => read(at(evening(1), spec)))),
  );
  const hosts = [...text.matchAll(/https?:\/\/([^/"]+)/g)].map(([, host]) => host!);
  const allowed =
    /(^|\.)example(\.com)?$|^(argoproj\.github\.io|traefik\.github\.io|charts\.jetstack\.io|charts\.longhorn\.io|prometheus-community\.github\.io|nextcloud\.github\.io)$/;
  expect([...new Set(hosts.filter((host) => !allowed.test(host)))]).toEqual([]);
  const addresses = [...text.matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g)].map(([address]) => address);
  expect(
    addresses.filter((address) => !/^(192\.0\.2|198\.51\.100|203\.0\.113)\./.test(address) && address !== '9.9.9.9'),
  ).toEqual([]);
  expect(text).not.toMatch(/—|–/);
});

test('something always moves in the live graphs', () => {
  const world = at(evening(3));
  const swing = (read: (time: number) => number | undefined) => {
    const values = Array.from({ length: 20 }, (_, step) => read(world.time - step * 15_000) ?? 0);
    return Math.max(...values) / Math.max(1e-9, Math.min(...values));
  };
  for (const machine of home.machines) expect(swing((time) => machineCpu(world, machine, time))).toBeGreaterThan(1.08);
  expect(swing(measureOf(world, 'internet', 'wan', 'latency')!)).toBeGreaterThan(1.08);
  expect(swing(measureOf(world, 'internet', 'wan', 'download')!)).toBeGreaterThan(1.15);
});

test('uptime of 90 days shows a few outages', () => {
  const world = at(evening(3));
  const days = (spec: AppSpec) =>
    Array.from({ length: 90 }, (_, back) =>
      upShare(world, spec, world.time - (back + 1) * DAY, world.time - back * DAY),
    );
  for (const spec of home.apps.filter(({ answer }) => answer !== undefined)) {
    const all = days(spec);
    const mean = all.reduce((a, b) => a + b, 0) / all.length;
    expect(mean).toBeGreaterThan(99.7);
    expect(mean).toBeLessThan(99.99);
    const broken = all.filter((up) => up < 99.5).length;
    expect(broken).toBeGreaterThan(0);
    expect(broken).toBeLessThan(9);
  }
});
