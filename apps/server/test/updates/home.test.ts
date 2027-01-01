import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OtherUpdater, Past, Tracked } from '@labstead/protocol';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { Problem } from '../../src/problem.ts';
import { DAY, HOUR, MINUTE } from '../../src/updates/clock.ts';
import { createHome, type Home } from './home.ts';
import { testClock } from './tools.ts';
import { createWorld, type World } from './world.ts';

let world: World;
let home: Home;
beforeEach(() => {
  world = createWorld();
  world.image('docker.io/jellyfin/jellyfin', {
    '10.12.3': { at: '2026-12-01T00:00:00Z' },
    '10.12.4': { at: '2026-12-29T00:00:00Z', size: 410_000_000 },
    latest: { salt: '10.12.4' },
  });
  world.releases.set('jellyfin/jellyfin', [
    { tag: 'v10.12.4', body: '- Fix subtitle timing on Android TV' },
    { tag: 'v10.12.3' },
  ]);
});
afterEach(() => void home?.updates.stop?.(home.core));

const jellyfin = (one: Home) => one.app('jellyfin', 'jellyfin/jellyfin:10.12.3');
const past = async (one: Home) => (await one.call('updates.past', { limit: 50 })) as Past[];

test('a new home changes nothing by itself', async () => {
  home = await createHome({ world, seed: jellyfin, automatic: false });
  expect(home.one('jellyfin')).toMatchObject({ state: 'ready', grade: 'ok', plannedAt: null });
  for (let i = 0; i < 3; i++) await home.round(DAY);
  expect(home.records).toHaveLength(0);
});

test('an app in Git waits for its repository, and is ready as soon as that is connected', async () => {
  const seed = (one: Home) => {
    jellyfin(one);
    const app = one.core.items.one('app', 'jellyfin')!;
    one.core.put('app', [{ ...app, gitops: 'jellyfin', repo: 'https://git.example.com/alex/homelab.git' }]);
  };
  home = await createHome({ world, seed });
  expect(home.one('jellyfin')).toMatchObject({ grade: 'look', verdict: 'Git is not connected', files: [] });
  await home.round(DAY);
  expect(home.records).toHaveLength(0);

  Object.assign(home.core.repos, { find: async () => ({ repo: 'alex/homelab', connection: 'git' }) });
  Object.assign(home.core.plugins, { loaded: () => ({ plugin: { git: {} } }) });
  home.core.bus.emit('connection', { connection: { id: 'git', plugin: 'git', state: 'connected' } as never });
  await home.round(MINUTE);
  expect(home.one('jellyfin')).toMatchObject({ grade: 'ok', files: [{ path: '/opt/stacks/app/compose.yaml' }] });
});

describe('a home that updates itself', () => {
  test('finds, checks, plans and installs a small release', async () => {
    home = await createHome({ world, seed: jellyfin });
    expect(home.one('jellyfin')).toMatchObject({
      installed: '10.12.3',
      available: '10.12.4',
      type: 'app',
      size: 'patch',
      state: 'scheduled',
      grade: 'ok',
      needs: ['restart'],
      verdict: 'All checks passed',
      notes: { text: ['Fix subtitle timing on Android TV'] },
      download: 410_000_000,
      files: [{ path: '/opt/stacks/app/compose.yaml' }],
      plannedAt: Date.UTC(2027, 0, 1, 13),
    });
    await home.round(30 * MINUTE);
    expect(home.records).toHaveLength(0);
    await home.round(31 * MINUTE);
    expect(home.records.map(({ title }) => title)).toEqual(['Update Jellyfin to 10.12.4']);
    expect(home.one('jellyfin')).toMatchObject({ state: 'installed', undo: true });
    expect(home.one('jellyfin')!.steps.map(({ name, state }) => `${name} ${state}`)).toEqual([
      'File changed done',
      'Downloaded done',
      'Started done',
      'Verified done',
    ]);
    const [done] = await past(home);
    expect(done).toMatchObject({
      state: 'installed',
      automatic: true,
      downtime: 20_000,
      installed: '10.12.3',
      available: '10.12.4',
    });
    expect(done!.endedAt - done!.startedAt).toBeGreaterThanOrEqual(30 * MINUTE);
    await home.round(HOUR + MINUTE);
    expect(home.waiting()).toEqual([]);
  });

  test('rolls back when the new version is down, and skips that version', async () => {
    home = await createHome({ world, seed: jellyfin });
    home.breaks.set('10.12.4', 'Exited with code 1');
    await home.round(HOUR + MINUTE);
    expect(home.records.map(({ type }) => type)).toEqual(['undo', 'update']);
    expect(home.core.items.one('part', 'jellyfin-jellyfin')).toMatchObject({ version: '10.12.3' });
    expect(home.one('jellyfin')).toMatchObject({
      state: 'rolledBack',
      problem: 'Jellyfin is down: Exited with code 1',
    });
    expect(home.raised[0]).toMatchObject({ title: 'Jellyfin was rolled back' });
    await home.round(HOUR + MINUTE);
    expect(home.one('jellyfin')).toMatchObject({ state: 'skipped', needs: ['outage', 'restart'] });
    expect(home.records).toHaveLength(2);
  });

  test('counts as rolled back when the platform already put the old version back', async () => {
    home = await createHome({ world, seed: jellyfin });
    const { changes } = home.core as unknown as { changes: Record<string, unknown> };
    changes.run = async (_: unknown, { task }: { task: string }) => {
      home.records.unshift({ id: 'change-x', task, state: 'failed', files: [], way: 'direct', down: null } as never);
      throw new Error('Jellyfin does not stay running');
    };
    changes.undo = async () => {
      throw new Error('Nothing changes');
    };
    await home.call('updates.install', { ids: ['jellyfin'], when: 'now' });
    expect(home.one('jellyfin')).toMatchObject({ state: 'rolledBack', problem: 'Jellyfin does not stay running' });
    expect(home.printed).toContainEqual([expect.any(String), 'Jellyfin does not stay running', 'error']);
  });

  test('only tells when the rules say so', async () => {
    home = await createHome({ world, seed: jellyfin });
    await home.call('updates.rules', { failure: 'tell' });
    home.breaks.set('10.12.4', 'Exited with code 1');
    await home.round(HOUR + MINUTE);
    expect(home.records).toHaveLength(1);
    expect(home.one('jellyfin')).toMatchObject({ state: 'failed', undo: true });
    await home.call('updates.undo', { id: 'jellyfin' });
    expect(home.core.items.one('part', 'jellyfin-jellyfin')).toMatchObject({ version: '10.12.3' });
    expect((await past(home))[0]).toMatchObject({ state: 'rolledBack', undo: false });
  });

  test('can be rolled back by hand later', async () => {
    home = await createHome({ world, seed: jellyfin });
    await home.call('updates.install', { ids: ['jellyfin'], when: 'now' });
    expect(home.one('jellyfin')!.state).toBe('installed');
    const [done] = await past(home);
    expect(done).toMatchObject({ automatic: false, undo: true });
    await home.call('updates.undo', { id: done!.id });
    expect(home.one('jellyfin')!.state).toBe('rolledBack');
  });

  test('waits while somebody is watching', async () => {
    home = await createHome({
      world,
      seed: (one) => {
        jellyfin(one);
        one.core.put('stream', [{ id: 's1', name: 'Movie', app: 'jellyfin' }]);
      },
    });
    expect(home.one('jellyfin')).toMatchObject({ state: 'scheduled', planned: 'idle', needs: ['sessions', 'restart'] });
    await home.round(HOUR + MINUTE);
    expect(home.records).toHaveLength(0);
    home.core.put('stream', [], ['s1']);
    await home.round(MINUTE);
    expect(home.records).toHaveLength(1);
  });

  test('a release that needs a review waits, skips and comes back', async () => {
    world.releases.set('jellyfin/jellyfin', [{ tag: 'v10.12.4', body: '## Breaking changes\n- The old API is gone' }]);
    home = await createHome({ world, seed: jellyfin });
    expect(home.one('jellyfin')).toMatchObject({
      state: 'review',
      grade: 'look',
      verdict: 'Breaking changes',
      needs: ['breaking', 'restart'],
    });
    await home.round(2 * HOUR);
    expect(home.records).toHaveLength(0);
    await home.call('updates.skip', { id: 'jellyfin', skip: true });
    expect(home.one('jellyfin')!.state).toBe('skipped');
    await home.call('updates.skip', { id: 'jellyfin', skip: false });
    expect(home.one('jellyfin')!.state).toBe('review');
    await home.call('updates.install', { ids: ['jellyfin'], when: 'window' });
    expect(home.one('jellyfin')).toMatchObject({
      state: 'scheduled',
      planned: 'time',
      plannedAt: Date.UTC(2027, 0, 2, 2),
    });
    await home.call('updates.cancel', { id: 'jellyfin' });
    expect(home.one('jellyfin')!.state).toBe('review');
  });

  test('a pull request waits for the merge', async () => {
    home = await createHome({ world, seed: jellyfin, way: 'pull' });
    await home.call('updates.install', { ids: ['jellyfin'], when: 'now' });
    expect(home.one('jellyfin')!.state).toBe('installing');
    (home.records[0] as unknown as { finish(): void }).finish();
    await home.settle();
    expect(home.one('jellyfin')!.state).toBe('installed');
  });
});

describe('a restart of the server', () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'labstead-updates-'));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));
  const stuck = () => {
    const clock = testClock();
    const wait = clock.wait;
    clock.wait = (ms, signal) =>
      signal ? new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) : wait(ms);
    return clock;
  };

  test('goes on with the verification', async () => {
    const path = join(folder, 'home.db');
    const clock = stuck();
    const first = await createHome({ world, path, clock, seed: jellyfin });
    await first.call('updates.install', { ids: ['jellyfin'], when: 'now' });
    expect(first.one('jellyfin')!.steps.at(-1)).toMatchObject({ id: 'verify', state: 'busy' });
    first.updates.stop?.(first.core);
    first.core.db.close();
    home = await createHome({
      world,
      path,
      clock: testClock(clock.time + 5 * MINUTE),
      seed: (one) => one.app('jellyfin', 'jellyfin/jellyfin:10.12.4'),
    });
    await home.settle();
    expect(home.records).toHaveLength(0);
    const [done] = await past(home);
    expect(done).toMatchObject({ state: 'installed', available: '10.12.4' });
    expect(done!.endedAt - clock.time).toBeLessThan(31 * MINUTE);
  });
  test('accepts a version that started while the server was away', async () => {
    const path = join(folder, 'home.db');
    const first = await createHome({ world, path, clock: testClock(), seed: jellyfin });
    first.hooks.run = () => {
      throw new Promise(() => {});
    };
    (first.core.changes as { run: unknown }).run = () => new Promise(() => {});
    await first.call('updates.install', { ids: ['jellyfin'], when: 'now' });
    first.updates.stop?.(first.core);
    first.core.db.close();
    home = await createHome({ world, path, seed: (one) => one.app('jellyfin', 'jellyfin/jellyfin:10.12.4') });
    expect(home.records).toHaveLength(0);
    expect((await past(home))[0]).toMatchObject({ state: 'installed' });
  });
  test('waits for the list of apps before it judges', async () => {
    const path = join(folder, 'home.db');
    const first = await createHome({ world, path, clock: testClock(), seed: jellyfin });
    (first.core.changes as { run: unknown }).run = () => new Promise(() => {});
    await first.call('updates.install', { ids: ['jellyfin'], when: 'now' });
    first.updates.stop?.(first.core);
    first.core.db.close();
    const clock = testClock();
    const { wait } = clock;
    let held = true;
    clock.wait = async (ms) => {
      while (held) await new Promise((done) => setTimeout(done, 1));
      return wait(ms);
    };
    home = await createHome({ world, path, clock });
    expect(home.one('jellyfin')!.state).toBe('installing');
    home.app('jellyfin', 'jellyfin/jellyfin:10.12.4');
    held = false;
    await home.settle();
    expect(home.records).toHaveLength(0);
    expect((await past(home))[0]).toMatchObject({ state: 'installed' });
  });
  test('changes nothing when the result stays unknown', async () => {
    const path = join(folder, 'home.db');
    const first = await createHome({ world, path, clock: testClock(), seed: jellyfin });
    (first.core.changes as { run: unknown }).run = () => new Promise(() => {});
    await first.call('updates.install', { ids: ['jellyfin'], when: 'now' });
    first.updates.stop?.(first.core);
    first.core.db.close();
    home = await createHome({ world, path });
    expect(home.records).toHaveLength(0);
    expect((await past(home))[0]).toMatchObject({
      state: 'failed',
      problem: 'The result is unknown after a restart of the site',
    });
  });
  test('tries once more when nothing was changed yet', async () => {
    const path = join(folder, 'home.db');
    const first = await createHome({ world, path, clock: testClock(), seed: jellyfin });
    (first.core.changes as { run: unknown }).run = () => new Promise(() => {});
    await first.call('updates.install', { ids: ['jellyfin'], when: 'now' });
    first.updates.stop?.(first.core);
    first.core.db.close();
    home = await createHome({ world, path, seed: jellyfin });
    expect(home.records).toHaveLength(1);
    expect((await past(home))[0]).toMatchObject({ state: 'installed' });
  });
});

describe('updates of plugins', () => {
  const debian = {
    id: 'debian',
    name: 'Debian packages',
    machine: 'mini',
    state: 'scheduled',
    type: 'packages',
    installed: '13.3',
    available: '13.4',
    needs: ['reboot'],
    fixes: 4,
    severity: 'high',
    affects: ['jellyfin'],
    from: [{ plugin: 'system', connection: 'mini', id: 'debian' }],
    seen: 1,
  };
  test('need a review when the machine reboots, and go through the plugin', async () => {
    home = await createHome({
      world,
      seed: (one) => {
        jellyfin(one);
        one.core.put('update', [debian]);
      },
    });
    expect(home.one('debian')).toMatchObject({
      target: { kind: 'machine', id: 'mini' },
      state: 'review',
      verdict: 'Reboot required',
      needs: ['reboot', 'security'],
      affects: ['jellyfin'],
    });
    (home.core.plugins as { able: unknown }).able = (kind: string, _: string, ability: string) =>
      kind === 'update' && ability === 'updates' ? { plugin: 'system', connection: 'mini', id: 'debian' } : undefined;
    (home.core.plugins as { refresh: unknown }).refresh = () => {};
    home.core.answer('updates.install', () => home.core.put('update', [], ['debian']));
    await home.call('updates.install', { ids: ['debian'], when: 'now' });
    expect(home.core.calls.map(({ path }) => path.join('.'))).toContain('updates.install');
    expect((await past(home))[0]).toMatchObject({ state: 'installed', type: 'packages', undo: false });
  });
});

describe('versions', () => {
  test('lists what runs, with exceptions', async () => {
    world.image('docker.io/library/postgres', { '17': {}, '17.6': {}, '18': {}, '18.1': {} });
    home = await createHome({
      world,
      seed: (one) => {
        one.app('nextcloud', 'postgres:17');
        one.app('nextcloud', 'quay.io/acme/nextcloud:1.0.0');
      },
    });
    const list = (await home.call('updates.tracked', {})) as Tracked[];
    expect(list.map(({ id, target }) => [id, target.name])).toEqual([
      ['nextcloud.postgres', 'Postgres for Nextcloud'],
      ['nextcloud', 'Nextcloud'],
    ]);
    expect(home.one('nextcloud.postgres')).toMatchObject({
      state: 'blocked',
      verdict: 'Data migration not possible',
      undo: false,
    });
    await home.call('updates.policy', { id: 'nextcloud.postgres', policy: { how: 'off' } });
    expect(home.one('nextcloud.postgres')).toBeUndefined();
    await expect(home.call('updates.install', { ids: ['nextcloud.postgres'], when: 'now' })).rejects.toThrow(
      'not offered',
    );
  });
  test('checks a large home within minutes, and asks Docker Hub slower than others', async () => {
    home = await createHome({
      world,
      seed: (one) => {
        for (let i = 0; i < 30; i++) {
          world.image(`quay.io/acme/app${i}`, ['1.0.0', '1.0.1']);
          world.image(`docker.io/acme/hub${i}`, ['1.0.0', '1.0.1']);
          one.app(`app${i}`, `quay.io/acme/app${i}:1.0.0`);
          one.app(`hub${i}`, `acme/hub${i}:1.0.0`);
        }
      },
    });
    const seen = () => {
      const ids = home.waiting().map(({ id }) => id);
      return [ids.filter((id) => id.startsWith('app')).length, ids.filter((id) => id.startsWith('hub')).length];
    };
    expect(seen()[1]).toBeLessThanOrEqual(1);
    await home.round(2 * MINUTE);
    for (let i = 0; i < 12; i++) await home.round();
    expect(seen()[0]).toBe(30);
    expect(seen()[1]).toBeLessThan(10);
    await home.round(8 * MINUTE);
    for (let i = 0; i < 12; i++) await home.round();
    expect(seen()).toEqual([30, 30]);
  });
});

describe('another updater', () => {
  const watchtower = (one: Home) => {
    jellyfin(one);
    one.app('watchtower', 'containrrr/watchtower:latest');
  };
  test('pauses the built-in updates until the switch', async () => {
    home = await createHome({ world, seed: watchtower });
    expect(home.docs.updates).toMatchObject({ manager: 'watchtower' });
    expect(home.waiting()).toEqual([]);
    await home.round(2 * HOUR);
    expect(home.records).toHaveLength(0);
    const active = ((await home.call('updates.others', {})) as OtherUpdater[]).filter((one) => one.active);
    expect(active).toMatchObject([
      { id: 'watchtower', name: 'Watchtower', steps: ['Stop Watchtower', 'Track 2 versions'] },
    ]);
    await home.call('updates.take', { from: 'watchtower' });
    expect(home.core.items.one('app', 'watchtower')).toMatchObject({ state: 'stopped' });
    expect(home.docs.updates).toMatchObject({ manager: 'site' });
    expect(home.one('jellyfin')!.state).toBe('scheduled');
    await home.call('updates.back', { to: 'watchtower' });
    expect(home.docs.updates).toMatchObject({ manager: 'watchtower' });
  });
  test('offers and installs nothing before the first check for other services is done', async () => {
    const connections = [{ id: 'docker', plugin: 'docker', state: 'connecting' }];
    let isIn = false;
    home = await createHome({
      world,
      seed: (one) => {
        jellyfin(one);
        const plugins = one.core.plugins as unknown as Record<string, unknown>;
        plugins.connections = () => connections;
        plugins.loaded = () => ({ plugin: {}, entry: { provides: ['app'] } });
        (one.core.items as unknown as Record<string, unknown>).answered = () => isIn;
      },
    });
    expect(home.docs.updates).toMatchObject({ manager: 'unknown' });
    expect(home.waiting()).toEqual([]);
    await expect(home.call('updates.install', { ids: ['jellyfin'], when: 'now' })).rejects.toThrow('being checked');
    isIn = true;
    await home.round();
    expect(home.docs.updates).toMatchObject({ manager: 'site' });
    expect(home.one('jellyfin')).toBeDefined();
  });
  test('one that only sends messages does not hide one that installs', async () => {
    home = await createHome({
      world,
      seed: (one) => {
        jellyfin(one);
        one.app('watchtower', 'containrrr/watchtower:latest');
        one.app('second', 'nickfedor/watchtower:latest');
        (one.core.plugins as { able: unknown }).able = (kind: string, id: string) =>
          kind === 'part' ? { plugin: 'docker', connection: 'docker', id } : undefined;
        one.core.answer('setup.read', ({ item }: { item: { app: string } }) => ({
          setup: { variables: item.app === 'second' ? [] : [{ name: 'WATCHTOWER_MONITOR_ONLY', value: 'true' }] },
        }));
      },
    });
    expect(home.docs.updates).toMatchObject({ manager: 'watchtower' });
    await home.call('updates.take', { from: 'watchtower' });
    await home.settle();
    expect(home.core.items.one('app', 'second')).toMatchObject({ state: 'stopped' });
    expect(home.core.items.one('app', 'watchtower')).toMatchObject({ state: 'running' });
    expect(home.docs.updates).toMatchObject({ manager: 'site' });
  });
  test('comes back: pauses again', async () => {
    home = await createHome({ world, seed: jellyfin });
    expect(home.docs.updates).toMatchObject({ manager: 'site' });
    home.app('watchtower', 'nickfedor/watchtower:latest');
    await home.round(MINUTE);
    expect(home.docs.updates).toMatchObject({ manager: 'watchtower' });
  });
});

test('updates of a machine belong to its own updater until the switch', async () => {
  const debian = {
    id: 'mini:apt',
    name: 'Debian packages',
    machine: 'mini',
    machines: ['mini'],
    state: 'scheduled',
    type: 'packages',
    installed: '2026-12-12',
    available: '2027-01-01',
    from: [{ plugin: 'system', connection: 'mini', id: 'mini:apt' }],
    seen: 1,
  };
  const commands: string[] = [];
  let on = true;
  home = await createHome({
    world,
    seed: (one) => {
      one.core.put('update', [debian]);
      (one.core.plugins as { able: unknown }).able = (kind: string) =>
        kind === 'machine' ? { plugin: 'system', connection: 'mini', id: 'mini' } : undefined;
      one.core.answer('runner.run', ({ command }: { command: string }) => {
        commands.push(command);
        if (command.startsWith('systemctl disable')) on = false;
        return [
          {
            out: on
              ? '== unattended-upgrades\nAPT::Periodic::Unattended-Upgrade "1";\nenabled\n'
              : '== unattended-upgrades\n',
          },
          { code: 0 },
        ];
      });
    },
  });
  expect(home.docs.updates).toMatchObject({ manager: 'site' });
  expect(commands).toHaveLength(1);
  const list = (await home.call('updates.tracked', {})) as Tracked[];
  expect(list[0]).toMatchObject({
    id: 'mini:apt',
    held: 'Managed by Unattended Upgrades',
    place: { label: 'Scope', text: 'Mini' },
  });
  await expect(home.call('updates.install', { ids: ['mini:apt'], when: 'now' })).rejects.toThrow(
    'Unattended Upgrades manages',
  );
  await home.round(2 * HOUR);
  expect(home.one('mini:apt')!.state).toBe('ready');
  await home.call('updates.take', { from: 'unattended-upgrades' });
  await home.round();
  expect(commands).toContain('systemctl disable --now apt-daily-upgrade.timer');
  expect(home.one('mini:apt')!.state).toBe('scheduled');
});

test('a machine that is connecting again gets its update a moment later', async () => {
  const debian = {
    id: 'mini-packages',
    name: 'Debian packages',
    machine: 'mini',
    machines: ['mini'],
    state: 'scheduled',
    type: 'packages',
    installed: '1',
    available: '2',
    from: [{ plugin: 'system', connection: 'system', id: 'x' }],
    seen: 1,
  };
  home = await createHome({ world, seed: (one) => one.core.put('update', [debian]) });
  Object.assign(home.core.plugins, {
    able: (kind: string) => (kind === 'update' ? { plugin: 'system', connection: 'system', id: 'x' } : undefined),
    refresh() {},
  });
  let asked = 0;
  home.core.answer('updates.install', () => {
    if (++asked < 3) throw new Problem(404, 'missing', 'Nothing can run commands on Mini');
    home.core.put('update', [], ['mini-packages']);
  });
  await home.call('updates.install', { ids: ['mini-packages'], when: 'now' });
  expect(asked).toBe(3);
  expect((await past(home))[0]).toMatchObject({ state: 'installed' });
});

describe('an interruption by the site itself', () => {
  test('a plugin that reloads during an install does not count against the version', async () => {
    const clock = testClock();
    const { wait } = clock;
    clock.wait = async (ms) => {
      await new Promise((done) => setTimeout(done, 1));
      return wait(ms);
    };
    home = await createHome({ world, clock, verifyFor: 10_000, seed: jellyfin });
    const { changes } = home.core as unknown as { changes: { run: (...args: unknown[]) => Promise<unknown> } };
    const { run } = changes;
    let broken = 0;
    changes.run = async (...args) => {
      if (broken++ === 0) {
        setTimeout(() => {
          home.core.put('app', [{ ...home.core.items.one('app', 'jellyfin')!, seen: Date.now() }]);
          home.app('jellyfin', 'jellyfin/jellyfin:10.12.3');
        }, 5);
        throw new Problem(500, 'box', 'The box is closed');
      }
      return run(...args);
    };
    await home.call('updates.install', { ids: ['jellyfin'], when: 'now' });
    await new Promise((done) => setTimeout(done, 100));
    await home.settle();
    expect(broken).toBe(2);
    expect((await past(home))[0]).toMatchObject({ state: 'installed' });
  });
  test('a change that was refused can be tried again', async () => {
    home = await createHome({ world, seed: jellyfin });
    const { changes } = home.core as unknown as { changes: { run: unknown } };
    changes.run = async () => {
      throw new Problem(409, 'changed', 'The file changed in the meantime');
    };
    await home.call('updates.install', { ids: ['jellyfin'], when: 'now' });
    expect((await past(home))[0]).toMatchObject({ state: 'failed', problem: 'The file changed in the meantime' });
    await home.round(25 * HOUR);
    expect(home.one('jellyfin')!.state).toMatch(/ready|scheduled|failed/);
    await home.call('updates.install', { ids: ['jellyfin'], when: 'now' });
  });
});
