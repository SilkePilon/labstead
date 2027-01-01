import type { Connection } from '@labstead/protocol';
import type { Message } from '@labstead/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAlerts } from '../../src/alerts/index.ts';
import type { Who } from '../../src/core.ts';
import { type FakeCore, fakeCore } from '../fake-core.ts';

const START = Date.UTC(2026, 10, 3, 12);
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const who = { me: { id: 'alex', name: 'Alex', apps: null } } as unknown as Who;
const signal = new AbortController().signal;

beforeEach(() => vi.useFakeTimers({ now: START }));
afterEach(() => vi.useRealTimers());

const setup = async (path?: string, prepare: (core: FakeCore) => void = () => {}) => {
  const core = fakeCore(path);
  const sent: Message[] = [];
  core.plugins.providers = () => [{ plugin: 'ntfy', connection: 'ntfy-1' }];
  core.answer('notifier.send', (message: never) => void sent.push(message));
  core.settings.save({ alerts: { channels: ['ntfy'] } });
  prepare(core);
  const alerts = createAlerts(core);
  (core as { alerts: unknown }).alerts = alerts;
  await alerts.module.start!(core);
  const pass = (time: number) => vi.advanceTimersByTimeAsync(time);
  return { core, alerts, sent, pass };
};
const app = (id: string, state: string, more: object = {}) => ({ id, name: id, state, ...more });
const machine = (id: string, state: string, more: object = {}) => ({
  id,
  name: id,
  state,
  cpu: 5,
  memoryUsed: 1e9,
  memorySize: 8e9,
  ...more,
});

describe('alerts', () => {
  it('opens an issue after the time of the rule and ends it', async () => {
    const { core, alerts, sent, pass } = await setup();
    core.put('app', [app('jellyfin', 'down', { problem: 'Out of memory' })]);
    await pass(50 * SECOND);
    expect(alerts.open()).toEqual([]);
    await pass(30 * SECOND);
    expect(alerts.open()).toMatchObject([
      {
        rule: 'app.down',
        title: 'jellyfin is down',
        why: 'Out of memory',
        tone: 'bad',
        kind: 'app',
        on: 'jellyfin',
        app: 'jellyfin',
        since: START,
        muted: false,
      },
    ]);
    await pass(MINUTE);
    expect(sent).toMatchObject([{ title: 'jellyfin is down', text: 'Out of memory', tone: 'bad' }]);
    core.put('app', [app('jellyfin', 'running')]);
    await pass(3 * MINUTE);
    expect(alerts.open()).toEqual([]);
    expect(sent[1]).toMatchObject({ title: 'jellyfin is running again', tone: 'ok' });
    expect(sent).toHaveLength(2);
  });

  it('stays calm when an app starts over and over, and when it flaps', async () => {
    const { core, alerts, sent, pass } = await setup();
    for (let i = 0; i < 30; i++) {
      core.put('app', [app('immich', i % 2 ? 'starting' : 'down')]);
      await pass(20 * SECOND);
    }
    expect(alerts.open()).toHaveLength(1);
    for (let i = 0; i < 20; i++) {
      core.put('app', [app('immich', i % 2 ? 'running' : 'down')]);
      await pass(MINUTE + 20 * SECOND);
    }
    expect(sent.length).toBeLessThan(12);
    const ids = new Set(core.issues.map(({ id }) => id));
    expect(ids.size).toBe(1);
  });

  it('sees a crash loop that runs for a moment now and then', async () => {
    const { core, alerts, pass } = await setup();
    for (let i = 0; i < 8; i++) {
      core.put('app', [app('tunnel', 'running', { since: Date.now() })]);
      await pass(SECOND);
      core.put('app', [app('tunnel', 'down', { since: Date.now() })]);
      await pass(25 * SECOND);
    }
    expect(alerts.open()).toMatchObject([{ title: 'tunnel is down' }]);
    core.put('app', [app('once', 'down')]);
    await pass(20 * SECOND);
    core.put('app', [app('once', 'running')]);
    await pass(10 * MINUTE);
    expect(alerts.open()).toHaveLength(1);
  });

  it('shows only the outage of a thing that is down', async () => {
    const { core, alerts, pass } = await setup();
    const nas = (state: string) => machine('nas', state, { diskUsed: 95, diskSize: 100 });
    core.put('machine', [nas('online')]);
    await pass(SECOND);
    expect(alerts.open()).toMatchObject([{ title: 'Disk of nas' }]);
    core.put('machine', [nas('offline')]);
    await pass(3 * MINUTE);
    expect(alerts.open()).toMatchObject([{ title: 'nas is offline' }]);
    core.put('machine', [nas('online')]);
    await pass(3 * MINUTE);
    expect(alerts.open()).toMatchObject([{ title: 'Disk of nas' }]);
  });

  it('leaves out what no source can see, and the totals of it', async () => {
    const { core, alerts, sent, pass } = await setup();
    const full = { diskUsed: 95, diskSize: 100 };
    core.put('machine', [machine('nas', 'online', full)]);
    await pass(MINUTE);
    const before = sent.length;
    expect(alerts.open()).toMatchObject([{ rule: 'machine.disk', on: 'nas' }]);
    core.put('machine', [machine('nas', 'online', { ...full, lost: Date.now() })]);
    await pass(MINUTE);
    expect(alerts.open()).toHaveLength(1);
    await pass(3 * MINUTE);
    expect(alerts.open()).toEqual([]);
    core.put('app', [app('jellyfin', 'down', { lost: Date.now() })]);
    await pass(5 * MINUTE);
    expect(alerts.open()).toEqual([]);
    expect(sent).toHaveLength(before);
    core.put('machine', [machine('nas', 'online', full)]);
    await pass(MINUTE);
    expect(alerts.open()).toMatchObject([{ rule: 'machine.disk', on: 'nas' }]);
  });

  it('tells that a connection is lost, and not that everything behind it is down', async () => {
    const { core, alerts, sent, pass } = await setup();
    const from = [{ plugin: 'docker', connection: 'd1', id: 'x' }];
    const own = [{ plugin: 'labstead', connection: 'checks', id: 'x' }];
    const link = (state: string) => {
      const connection = { id: 'd1', plugin: 'docker', name: 'mini', state, fault: 'the connection was closed' };
      core.plugins.connections = () => [connection] as never;
      core.bus.emit('connection', { connection } as never);
    };
    core.plugins.loaded = (() => ({ entry: { name: 'Docker', alerts: [], actions: [] } })) as never;
    link('connected');
    const check = (state: string) => ({ id: 'web', name: 'Web', app: 'web', state, up: 0, from: own });
    core.put('machine', [machine('mini', 'online', { from })]);
    core.put('app', [app('web', 'running', { from })]);
    link('failed');
    core.put('check', [check('down')]);
    await pass(MINUTE);
    link('connecting');
    link('failed');
    await pass(5 * MINUTE);
    expect(alerts.open()).toMatchObject([
      {
        title: 'Docker on mini is not connected',
        why: 'The connection was closed',
        tone: 'bad',
        on: 'd1',
        kind: 'connection',
      },
    ]);
    link('connected');
    core.put('check', [check('running')]);
    await pass(3 * MINUTE);
    expect(alerts.open()).toEqual([]);
    expect(sent.map(({ title }) => title)).toEqual([
      'Docker on mini is not connected',
      'Docker on mini is connected again',
    ]);
  });

  it('compares limits of the settings with a margin', async () => {
    const { core, alerts, pass } = await setup();
    const nas = (share: number) => machine('nas', 'online', { diskUsed: share, diskSize: 100 });
    core.put('machine', [nas(88)]);
    await pass(SECOND);
    expect(alerts.open()).toMatchObject([{ title: 'Disk of nas', why: '88% in use', tone: 'look' }]);
    core.put('machine', [nas(84)]);
    await pass(10 * MINUTE);
    expect(alerts.open()).toHaveLength(1);
    core.put('machine', [nas(80)]);
    await pass(2 * MINUTE);
    expect(alerts.open()).toEqual([]);
    core.put('machine', [nas(88)]);
    core.settings.save({ limits: { disk: 95 } });
    await pass(2 * MINUTE);
    expect(alerts.open()).toEqual([]);
    core.settings.save({ limits: { disk: null } });
    core.put('machine', [nas(99)]);
    await pass(2 * MINUTE);
    expect(alerts.open()).toEqual([]);
  });

  it('warns later about certificates that live only hours or days', async () => {
    const { core, alerts, pass } = await setup();
    const certificate = (left: number, life: number) => [
      { id: 'web', name: 'web', hosts: ['web'], issuedAt: START + left - life, expiresAt: START + left },
    ];
    core.put('certificate', certificate(10 * HOUR, 12 * HOUR));
    await pass(2 * MINUTE);
    expect(alerts.open()).toEqual([]);
    core.put('certificate', certificate(2 * HOUR, 12 * HOUR));
    await pass(2 * MINUTE);
    expect(alerts.open()).toMatchObject([{ title: 'Certificate web' }]);
    core.put('certificate', certificate(13 * 24 * HOUR, 90 * 24 * HOUR));
    await pass(2 * MINUTE);
    expect(alerts.open()).toHaveLength(1);
  });

  it('explains apps by their machine', async () => {
    const { core, alerts, sent, pass } = await setup();
    const apps = (state: string) => Array.from({ length: 12 }, (_, i) => app(`app-${i}`, state, { machines: ['nas'] }));
    core.put('machine', [machine('nas', 'online')]);
    core.put('app', apps('running'));
    await pass(10 * MINUTE);
    core.put('app', apps('down'));
    core.put('check', [{ id: 'check-1', name: 'app-1', app: 'app-1', state: 'down', up: 0 }]);
    await pass(10 * SECOND);
    core.put('machine', [machine('nas', 'offline')]);
    await pass(5 * MINUTE);
    expect(alerts.open()).toMatchObject([{ title: 'nas is offline', why: '12 apps affected' }]);
    expect(sent).toHaveLength(1);
    core.put('machine', [machine('nas', 'online')]);
    core.put('app', apps('running').slice(1));
    core.put('check', [{ id: 'check-1', name: 'app-1', app: 'app-1', state: 'running', up: 100 }]);
    await pass(10 * MINUTE);
    expect(alerts.open()).toMatchObject([{ title: 'app-0 is down' }]);
  });

  it('takes issues back that a later cause explains', async () => {
    const { core, alerts, sent, pass } = await setup();
    core.put('app', [app('paperless', 'down', { machines: ['mini'] })]);
    await pass(3 * MINUTE);
    expect(alerts.open()).toHaveLength(1);
    core.put('machine', [machine('mini', 'offline')]);
    await pass(4 * MINUTE);
    expect(alerts.open()).toMatchObject([{ title: 'mini is offline', why: '1 app affected' }]);
    expect(sent.map(({ title }) => title)).toEqual(['paperless is down', 'mini is offline']);
  });

  it('sends one digest per minute instead of a storm', async () => {
    const { core, sent, pass } = await setup();
    core.put(
      'app',
      Array.from({ length: 30 }, (_, i) => app(`app-${i}`, 'down')),
    );
    await pass(3 * MINUTE);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.title).toBe('30 new issues');
    expect(sent[0]!.text.split('\n')).toHaveLength(9);
    expect(sent[0]!.text).toContain('22 more');
  });

  it('joins updates to review and names the button of a rule', async () => {
    const { core, alerts, pass } = await setup(undefined, (fake) => {
      fake.plugins.loaded = (() => ({
        entry: { alerts: [], actions: [{ id: 'run', name: 'Retry', on: 'job' }] },
      })) as never;
    });
    const update = (id: string) => ({ id, name: id, state: 'review', available: '2.0.0', app: id });
    core.put('update', [update('Nextcloud')]);
    core.put('job', [
      {
        id: 'scan',
        name: 'Media scan',
        state: 'failed',
        problem: 'Folder not mounted',
        from: [{ plugin: 'jellyfin', connection: 'a', id: '1' }],
      },
    ]);
    await pass(40 * SECOND);
    expect(alerts.open()).toMatchObject([
      { title: 'Media scan failed', why: 'Folder not mounted', fix: { action: 'run', label: 'Retry' } },
      { title: 'Nextcloud 2.0.0', why: 'Review required', id: 'update.review', opens: 'updates' },
    ]);
    core.put('update', [update('Immich'), update('Forgejo')]);
    await pass(40 * SECOND);
    expect(alerts.open().find(({ rule }) => rule === 'update.review')).toMatchObject({
      title: '3 updates to review',
      why: 'Nextcloud, Immich and Forgejo',
    });
    core.settings.save({ alerts: { updates: false, jobs: false } });
    await pass(MINUTE);
    expect(alerts.open()).toEqual([]);
  });

  it('leaves out the button of a rule when the item cannot do it', async () => {
    const { core, alerts, pass } = await setup(undefined, (fake) => {
      fake.plugins.loaded = (() => ({
        entry: { alerts: [], actions: [{ id: 'run', name: 'Retry', on: 'job' }] },
      })) as never;
    });
    const from = [{ plugin: 'paperless', connection: 'a', id: '1' }];
    core.put('job', [{ id: 'import', name: 'Import', state: 'failed', cannot: ['run'], from }]);
    await pass(40 * SECOND);
    expect(alerts.open()).toMatchObject([{ title: 'Import failed' }]);
    expect(alerts.open()[0]!.fix).toBeUndefined();
  });

  it('counts restarts over 24 hours, sums waste and reads growth', async () => {
    const DAY = 24 * HOUR;
    const { core, alerts, pass } = await setup(undefined, (fake) => {
      fake.series = {
        read: async (of: { field: string }[], from: number, to: number) =>
          of.map((one) => ({
            ...one,
            step: 1,
            points: Array.from({ length: 120 }, (_, i) => {
              const time = from + ((to - from) * i) / 120;
              return [time, 50e9 + ((time - START) / DAY) * 1e9];
            }),
          })),
        sums: (of: object[]) => of.map((one) => ({ ...one, list: [{ sum: 2 }, { sum: null }, { sum: 3 }] })),
      } as never;
    });
    core.put('app', [app('immich', 'running', { restarts: 12, problem: 'Out of memory' })]);
    core.put('unused', [
      { id: 'a', size: 200e9 },
      { id: 'b', size: 198e9 },
    ]);
    core.put('volume', [
      { id: 'photos', name: 'photos', state: 'healthy', used: 50e9, size: 80e9 },
      { id: 'large', name: 'large', state: 'healthy', used: 50e9, size: 900e9 },
    ]);
    await pass(2 * MINUTE);
    expect(alerts.open().map(({ title, why }) => [title, why])).toEqual(
      expect.arrayContaining([
        ['immich restarts', 'Out of memory'],
        ['Unused data', '398 GB can be deleted'],
        ['Volume photos', 'Full in 4 weeks'],
      ]),
    );
    expect(alerts.open()).toHaveLength(3);
  });

  it('mutes one issue, a thing and everything', async () => {
    const { core, alerts, sent, pass } = await setup();
    core.put('app', [app('a', 'down'), app('b', 'down')]);
    await core.handlers['alerts.mute']!({ id: 'app/b', until: 0 }, who, signal);
    await pass(3 * MINUTE);
    expect(alerts.open().map(({ on, muted }) => [on, muted])).toEqual([
      ['a', false],
      ['b', true],
    ]);
    expect(sent.map(({ title }) => title)).toEqual(['a is down']);
    await core.handlers['alerts.mute']!({ id: alerts.open()[0]!.id, until: Date.now() + HOUR }, who, signal);
    expect(alerts.open().every(({ muted }) => muted)).toBe(true);
    await pass(HOUR + MINUTE);
    expect(alerts.open().filter(({ muted }) => muted)).toHaveLength(1);
    await core.handlers['alerts.mute']!({ id: null, until: 0 }, who, signal);
    core.put('app', [app('c', 'down')]);
    await pass(5 * MINUTE);
    expect(sent).toHaveLength(1);
    await core.handlers['alerts.mute']!({ id: null, until: null }, who, signal);
    await pass(2 * MINUTE);
    expect(sent[1]!.title).toBe('c is down');
  });

  it('waits for the end of the quiet hours and reminds after a day', async () => {
    const { core, sent, pass } = await setup();
    core.settings.save({ alerts: { quiet: { from: '12:30', to: '15:00' } } });
    core.put('app', [app('short', 'down'), app('long', 'down')]);
    await pass(10 * MINUTE);
    core.put('app', [app('short', 'running')]);
    await pass(HOUR);
    expect(sent).toEqual([]);
    await pass(HOUR);
    expect(sent.map(({ title }) => title)).toEqual(['long is down']);
    await pass(24 * HOUR);
    await pass(2 * HOUR);
    expect(sent[1]).toMatchObject({ title: 'long is down', text: 'Open for 1 day' });
    expect(sent).toHaveLength(2);
  });

  it('keeps issues over a restart without sending them twice', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const folder = mkdtempSync('/tmp/labstead-alerts-');
    const first = await setup(`${folder}/a.db`);
    first.core.put('app', [app('forgejo', 'down')]);
    await first.pass(3 * MINUTE);
    const [before] = first.alerts.open();
    await first.alerts.module.stop!(first.core);
    first.core.db.close();
    const second = await setup(`${folder}/a.db`);
    await second.pass(MINUTE);
    expect(second.alerts.open()).toMatchObject([{ id: before!.id, since: before!.since }]);
    second.core.put('app', [app('forgejo', 'down')]);
    await second.pass(10 * MINUTE);
    expect(second.sent).toEqual([]);
    second.core.put('app', [], ['forgejo']);
    await second.pass(10 * MINUTE);
    expect(second.alerts.open()).toEqual([]);
    rmSync(folder, { recursive: true });
  });

  it('shows issues of other services and of other parts', async () => {
    const { core, alerts, pass } = await setup();
    core.put('issue', [{ id: 'x1', name: 'Node clock skew', level: 'look', since: START - HOUR, why: 'mini' }]);
    alerts.raise({
      id: 'bot',
      rule: 'updates.other',
      tone: 'look',
      title: 'Watchtower is active',
      why: 'Updates paused',
      opens: 'updates',
    });
    await pass(MINUTE);
    expect(
      alerts
        .open()
        .map(({ title }) => title)
        .sort(),
    ).toEqual(['Node clock skew', 'Watchtower is active']);
    core.put('issue', [], ['x1']);
    alerts.clear('updates.other');
    expect(alerts.open()).toEqual([]);
  });

  it('tests a channel and tells what went wrong', async () => {
    const { core, sent } = await setup();
    expect(await core.handlers['alerts.test']!({ channel: 'ntfy' }, who, signal)).toEqual({ ok: true });
    expect(sent[0]!.title).toBe('Test message');
    core.answer('notifier.send', () => {
      throw new Error('HTTP 401');
    });
    expect(await core.handlers['alerts.test']!({ channel: 'ntfy' }, who, signal)).toEqual({
      ok: false,
      fault: 'HTTP 401',
    });
    expect(await core.handlers['alerts.test']!({ channel: 'push' }, who, signal)).toEqual({
      ok: false,
      fault: 'Notifications are not enabled on any device',
    });
  });

  it('gives the end of an issue the same id and keeps the parts of a collection', async () => {
    const { core, sent, pass } = await setup();
    core.put('app', [app('a', 'down')]);
    await pass(3 * MINUTE);
    core.put('app', [app('a', 'running')]);
    await pass(3 * MINUTE);
    expect(sent.map(({ tone }) => tone)).toEqual(['bad', 'ok']);
    expect(sent[0]!.id).toBeTruthy();
    expect(sent[1]!.id).toBe(sent[0]!.id);
    core.put('app', [app('b', 'down'), app('c', 'down')]);
    await pass(3 * MINUTE);
    expect(sent[2]).toMatchObject({ title: '2 new issues', parts: [{ title: 'b is down' }, { title: 'c is down' }] });
    expect(sent[2]!.id).toBeUndefined();
  });

  it('tries again with growing waits, then shows the fault on the connection', async () => {
    const { core, alerts, pass } = await setup();
    const complaints: (string | null)[] = [];
    const connection = { id: 'ntfy-1', plugin: 'ntfy', name: 'ntfy', state: 'connected' } as Connection;
    Object.assign(core.plugins, {
      complain: (_: string, fault: string | null) => complaints.push(fault),
      connection: () => connection,
    });
    let tries = 0;
    let broken = true;
    core.answer('notifier.send', () => {
      tries++;
      if (broken) throw new Error('The topic is reserved');
    });
    core.put('app', [app('a', 'down')]);
    await pass(25 * MINUTE);
    expect([tries, complaints]).toEqual([4, []]);
    await pass(HOUR);
    expect(tries).toBe(5);
    expect(complaints).toEqual(['The topic is reserved']);
    expect(alerts.open().map(({ title }) => title)).toContain('Messages to ntfy are not sent');
    broken = false;
    await core.handlers['alerts.test']!({ channel: 'ntfy' }, who, signal);
    await pass(2 * MINUTE);
    expect(complaints.at(-1)).toBe(null);
    expect(alerts.open().map(({ title }) => title)).toEqual(['a is down']);
  });
});
