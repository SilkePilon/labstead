import type { LogLine } from '@labstead/sdk';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createAlerts } from '../../src/alerts/index.ts';
import { createChecks } from '../../src/checks/index.ts';
import type { Core } from '../../src/core.ts';
import { createItems } from '../../src/items/index.ts';
import { createLogs } from '../../src/logs/index.ts';
import { createSeries } from '../../src/series/index.ts';
import { createTasks } from '../../src/tasks/index.ts';
import { testParts } from '../kit/parts.ts';
import { Stream, startTest, type TestServer, type Visitor } from '../kit/server.ts';

let server: TestServer;
let owner: Visitor;
const lines: LogLine[] = [
  { time: 1000, text: 'hello' },
  { time: 2000, text: '\u001b[31mERROR\u001b[0m broken' },
];

beforeAll(async () => {
  const base = testParts(() => {});
  server = await startTest(
    {},
    {
      parts: {
        ...base,
        items: (core) => createItems(core, { grace: 0 }),
        series: createSeries,
        alerts: createAlerts,
        logs: createLogs,
        checks: (core) => createChecks(core),
        tasks: createTasks,
        plugins: (core) => ({
          ...(base.plugins!(core) as Core['plugins']),
          ...{ connection: () => undefined, state: () => undefined, loaded: () => undefined, chosen: () => undefined },
          able: (_, __, ability) =>
            ability === 'logs' ? { plugin: 'docker', connection: 'docker', id: 'x' } : undefined,
          stream: async function* () {
            yield* lines;
          } as never,
        }),
      },
    },
  );
  owner = await server.owner();
  const nas = {
    id: 'n1',
    name: 'NAS',
    type: 'physical',
    state: 'online',
    cpu: 12,
    memoryUsed: 2e9,
    memorySize: 8e9,
    diskUsed: 91,
    diskSize: 100,
  };
  const web = { id: 'w1', name: 'Web', state: 'running', cpu: 0.2 };
  server.core.items.apply({
    plugin: 'docker',
    connection: 'docker',
    collector: 'all',
    details: false,
    items: { machine: [nas], app: [web] },
  });
});
afterAll(() => server.clean());

it('shows issues, history, logs and the push key through the real server', async () => {
  const stream = await Stream.open(owner, ['issues']);
  const shown = await stream.until((message) => message.topic === 'issues' && message.set?.length);
  expect(shown.set).toMatchObject([
    { title: 'Disk of NAS', why: '91% in use', kind: 'machine', on: 'nas', muted: false },
  ]);
  await owner.call('alerts.mute', { id: shown.set[0].id, until: Date.now() + 60_000 });
  await stream.until((message) => message.topic === 'issues' && message.set?.[0]?.muted === true);
  stream.stop();

  const [series] = await owner.call('series.read', {
    of: [{ kind: 'machine', id: 'nas', field: 'cpu' }],
    from: Date.now() - 3_600_000,
    points: 60,
  });
  expect(series!.points.at(-1)![1]).toBe(12);

  const answer = await owner.fetch('/api/logs?kind=app&id=web&level=error');
  expect(answer.status).toBe(200);
  expect(await answer.text()).toContain('data: {"rows":[{"time":2000,"level":"error","text":"ERROR broken"}]}');
  expect((await server.visitor().fetch('/api/logs?kind=app&id=web')).status).toBe(401);
  expect(Buffer.from((await owner.boot()).push, 'base64url')).toHaveLength(65);
});

it('runs the actions of a check like every other action', async () => {
  const saved = await owner.call('checks.save', { name: 'Site', target: `${server.base}/health` });
  expect(saved).toMatchObject({ name: 'Site', every: 60_000 });
  await vi.waitFor(
    () => expect(server.core.items.all('check')).toMatchObject([{ id: 'site', state: 'running' }]),
    40_000,
  );
  expect((await owner.boot()).actions.map(({ id, on }: { id: string; on: string }) => `${on}.${id}`)).toContain(
    'check.pause',
  );
  const act = async (action: string) =>
    server.core.tasks.wait((await owner.call('actions.run', { action, kind: 'check', id: 'site', input: {} })).id);
  expect(await act('run')).toMatchObject({ state: 'done', what: 'Check now', action: 'labstead.run' });
  expect(await act('pause')).toMatchObject({ state: 'done' });
  expect(server.core.items.one('check', 'site')).toMatchObject({ state: 'stopped' });
  await expect(act('pause')).rejects.toThrow('This is not possible while Site is stopped');
  await owner.call('checks.remove', { id: 'site' });
  await vi.waitFor(() => expect(server.core.items.all('check')).toEqual([]));
  const day = 86_400_000;
  const [sums] = await owner.call('series.sums', {
    of: [{ kind: 'machine', id: 'nas', field: 'cpu' }],
    from: Date.now() - 2 * day,
    by: 'day',
  });
  expect(sums!.list.at(-1)).toMatchObject({ mean: 12 });
}, 50_000);

it('tells which machines are muted, also without an issue', async () => {
  const stream = await Stream.open(owner, ['mutes']);
  await owner.call('alerts.mute', { id: 'machine/nas', until: 0 });
  const added = await stream.until((message) => message.topic === 'mutes' && message.set?.length);
  expect(added.set).toEqual([{ id: 'machine/nas', until: 0 }]);
  await owner.call('alerts.mute', { id: 'machine/nas', until: null });
  await stream.until((message) => message.topic === 'mutes' && message.gone?.includes('machine/nas'));
  stream.stop();
});

it('remembers issues that ended', async () => {
  server.core.alerts.raise({ id: 'x', rule: 'test.one', tone: 'look', title: 'One' });
  server.core.alerts.clear('test.one');
  expect(await owner.call('issues.past', { days: 1, limit: 10 })).toMatchObject([
    { title: 'One', ended: expect.any(Number) },
  ]);
});

it('keeps a limited person away from issues and logs of other apps', async () => {
  const guest = await server.join(owner, 'Sam', 'member', ['other']);
  const stream = await Stream.open(guest, ['issues']);
  const first = await stream.until((message) => message.topic === 'issues');
  expect(first.set ?? []).toEqual([]);
  stream.stop();
  expect((await guest.fetch('/api/logs?kind=app&id=web')).status).toBe(404);
  const [series] = await guest.call('series.read', {
    of: [{ kind: 'machine', id: 'nas', field: 'cpu' }],
    from: Date.now() - 3_600_000,
    points: 60,
  });
  expect(series!.points).toEqual([]);
});
