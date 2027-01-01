import type { Draft } from '@labstead/sdk';
import type { folder, syncFolder, unused, volume } from '@labstead/sdk/kinds';
import { dice, seedOf } from './noise.ts';
import { age, DAY, dayOf, HOUR, MINUTE } from './time.ts';
import { GB, type World } from './world.ts';

export const volumeSize = (world: World, id: string) => {
  const spec = world.home.volumes.find((one) => one.id === id)!;
  return world.store.get<number>(`size:${id}`)?.value ?? spec.size * GB;
};
export const volumeUsed = (world: World, id: string, time: number) => {
  const spec = world.home.volumes.find((one) => one.id === id)!;
  const growth = age(time) * spec.perDay;
  const wobble = (dice(seedOf(id), dayOf(time)) - 0.5) * spec.perDay;
  return Math.min(volumeSize(world, id) * 0.985, (spec.used + growth + wobble) * GB);
};
export const volumes = (world: World): Draft<typeof volume>[] =>
  world.home.volumes
    .filter(({ id }) => !world.is('volume', id))
    .map((spec) => {
      const rebuild = world.store.get<number>(`rebuild:${spec.id}`);
      const rebuilding = rebuild !== undefined && world.time < rebuild.at + rebuild.value;
      const broken = spec.problem !== undefined && rebuild === undefined;
      const [healthy, wanted] = spec.copies ?? [];
      return {
        id: spec.id,
        name: spec.name,
        app: spec.apps[0],
        state: rebuilding ? 'rebuilding' : broken ? 'degraded' : 'healthy',
        used: volumeUsed(world, spec.id, world.time),
        size: volumeSize(world, spec.id),
        type: spec.type,
        path: spec.path,
        pool: spec.pool,
        apps: spec.apps.filter((id) => world.apps.some((app) => app.id === id)),
        copies: broken || rebuilding ? healthy : wanted,
        wantedCopies: wanted,
        grows: spec.grows ?? false,
        shared: spec.type !== 'volume',
        inUse: true,
        problem: broken ? spec.problem : undefined,
      };
    });

export const folderSize = (world: World, id: string, time: number) => {
  const spec = world.home.folders.find((one) => one.id === id)!;
  const gone = spec.largest.reduce(
    (sum, [, size, , group]) =>
      sum + (group && time >= (world.store.get(`gone:unused:${group}`)?.at ?? Number.POSITIVE_INFINITY) ? size : 0),
    0,
  );
  return Math.max(0, spec.size + (age(time) / 30) * spec.perMonth - gone) * GB;
};
export const folders = (world: World): Draft<typeof folder>[] =>
  world.home.folders.map((spec) => ({
    id: spec.id,
    name: spec.name,
    app: spec.app,
    type: spec.type,
    size: folderSize(world, spec.id, world.time),
    items: spec.items,
    path: spec.path,
    volume: spec.volume,
    scannedAt: world.store.get(`scan:${spec.id}`)?.at ?? world.time - (world.time % (6 * HOUR)),
    largest: spec.largest
      .filter(([, , , group]) => !group || !world.is('unused', group))
      .map(([name, size, ago, group, items]) => ({
        name,
        size: size * GB,
        items,
        usedAt: world.time - ago * DAY,
        inUse: ago === 0,
        unused: group,
      })),
  }));

export const unusedSize = (world: World, id: string, time: number) => {
  const spec = world.home.unused.find((one) => one.id === id)!;
  return spec.size * (1 + ((dayOf(time) % 30) - 15) * 0.006) * GB;
};
export const unusedData = (world: World): Draft<typeof unused>[] =>
  world.home.unused
    .filter(({ id }) => !world.is('unused', id))
    .map((spec) => ({
      id: spec.id,
      name: spec.name,
      type: spec.type,
      size: unusedSize(world, spec.id, world.time),
      items: spec.items,
      reason: spec.reason,
      returns: spec.returns ?? false,
    }));

export const syncFolders = (world: World): Draft<typeof syncFolder>[] =>
  world.home.syncFolders.map((spec) => {
    const part = (world.time % (50 * MINUTE)) / (50 * MINUTE);
    const busy = (spec.busy ?? false) && part < 0.4 && !world.store.has(`paused:sync:${spec.id}`);
    return {
      id: spec.id,
      name: spec.name,
      app: 'syncthing',
      state: busy ? 'syncing' : 'synced',
      size: spec.size * GB,
      items: spec.items,
      left: busy ? (1 - part / 0.4) * 1.8 * GB : 0,
      speed: busy ? 1.5e6 : 0,
      devices: spec.devices,
      syncedAt: busy ? world.time - part * 50 * MINUTE : world.time - (part - 0.4) * 50 * MINUTE,
    };
  });
