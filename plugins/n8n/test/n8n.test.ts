import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { runOf } from '../src/runs.ts';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:5678', key: 'test' };
const answers = await fixture(new URL('fixtures/v3.json', import.meta.url));
const open = (more = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });

const LIST = 'GET /api/v1/workflows?limit=50&excludePinnedData=true';
const ENDED = 'GET /api/v1/executions?limit=250';
const at = (minute: number) => new Date(Date.UTC(2027, 0, 1, 10, minute)).toISOString();
const run = (id: number, workflowId: string, status: string, more = {}) => ({
  id: String(id),
  workflowId,
  status,
  mode: 'trigger',
  startedAt: at(id),
  stoppedAt: at(id + 1),
  ...more,
});
const none = { data: [], nextCursor: null };
const small = (ended: object[], more = {}) =>
  open({
    [LIST]: { data: [{ id: 'a', name: 'A', active: true }], nextCursor: null },
    [ENDED]: { data: ended },
    'GET /api/v1/executions?limit=100': { data: ended },
    'GET /api/v1/executions?status=running&limit=100': none,
    'GET /api/v1/executions?status=waiting&limit=100': none,
    'GET /api/v1/executions?workflowId=a&limit=10': { data: ended },
    ...more,
  });

it('shows workflows with their runs', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '3.7.9', cannot: [] });
  const { app, workflow } = await plugin.collect('state', 'workflows');
  expect(app).toMatchObject([{ state: 'running', version: '3.7.9' }]);
  const named = Object.fromEntries(workflow!.map((one) => [one.name, one]));
  expect(named['Backup report']).toMatchObject({ state: 'failed', enabled: true, cannot: ['enable', 'stop'] });
  expect(named['Backup report'].runs).toHaveLength(2);
  expect(named['Long export']).toMatchObject({ state: 'running', cannot: ['enable', 'retry'] });
  expect(named['Email to documents']).toMatchObject({ state: 'succeeded' });
  expect(named['Old sync']).toMatchObject({ state: 'scheduled', enabled: false });
  expect(named['Old sync']).not.toHaveProperty('lastAt');
});

it('switches buttons off that the key does not allow', async () => {
  await using plugin = await open({
    'GET /api/v1/discover': { data: { scopes: ['workflow:list', 'execution:list', 'workflow:activate'] } },
  });
  expect(await plugin.test()).toMatchObject({ cannot: ['disable', 'retry', 'stop'] });
  await using old = await open({ 'GET /api/v1/discover': reply(404) });
  expect(await old.test()).toMatchObject({ cannot: [] });
});

it('leaves out runs by hand and counts a retry as success', async () => {
  await using plugin = await small([
    run(9, 'a', 'error', { mode: 'manual' }),
    run(8, 'a', 'crashed', { retrySuccessId: '9' }),
    run(7, 'a', 'canceled'),
    run(6, 'a', 'error'),
  ]);
  const { workflow } = await plugin.collect('workflows');
  expect(workflow).toMatchObject([{ state: 'succeeded', runs: [{ result: 'succeeded' }, { result: 'failed' }] }]);
});

it('says that a run crashed, and looks for old runs only once', async () => {
  await using plugin = await small([], {
    'GET /api/v1/executions?workflowId=a&limit=10': { data: [run(3, 'a', 'crashed')] },
  });
  expect((await plugin.collect('workflows')).workflow).toMatchObject([{ state: 'failed', problem: 'The run crashed' }]);
  await plugin.collect('workflows');
  expect(plugin.sent.filter(({ query }) => query?.workflowId === 'a')).toHaveLength(1);
});

it('reads all pages and leaves out the archive', async () => {
  await using plugin = await small([], {
    [LIST]: { data: [{ id: 'a', name: 'A', active: false }], nextCursor: 'next' },
    [`${LIST}&cursor=next`]: {
      data: [
        { id: 'b', name: 'B', active: false, description: 'Sends mail' },
        { id: 'c', name: 'C', active: false, isArchived: true },
      ],
    },
  });
  expect((await plugin.collect('workflows')).workflow).toMatchObject([{ id: 'a' }, { id: 'b', about: 'Sends mail' }]);
});

it('works with a version that cannot ask for running ones', async () => {
  await using plugin = await small([run(1, 'a', '', { status: undefined, finished: true })], {
    'GET /api/v1/executions?status=running&limit=100': reply(400, { message: 'bad' }),
    'GET /api/v1/executions?status=waiting&limit=100': reply(400, { message: 'bad' }),
  });
  expect((await plugin.collect('workflows')).workflow).toMatchObject([{ state: 'succeeded' }]);
});

it('runs every action', async () => {
  await using plugin = await small([run(5, 'a', 'success'), run(4, 'a', 'error')], {
    'GET /api/v1/executions?status=running&limit=100': { data: [run(6, 'a', 'running')] },
    'POST /api/v1/workflows/a/activate': {},
    'POST /api/v1/workflows/a/deactivate': {},
    'POST /api/v1/executions/4/retry': {},
    'POST /api/v1/executions/6/stop': {},
  });
  await plugin.collect('workflows');
  for (const action of ['enable', 'disable', 'retry', 'stop']) await plugin.act(action, 'a');
  expect(plugin.changes.map(({ path }) => path)).toEqual([
    '/api/v1/workflows/a/activate',
    '/api/v1/workflows/a/deactivate',
    '/api/v1/executions/4/retry',
    '/api/v1/executions/6/stop',
  ]);
});

it('says why an action is not possible', async () => {
  await using plugin = await small([run(5, 'a', 'success')]);
  await plugin.collect('workflows');
  await expect(plugin.act('retry', 'a')).rejects.toThrow('There is no failed run');
  await expect(plugin.act('stop', 'a')).rejects.toThrow('Nothing is running');
});

it('shows numbers of the week only when the key allows it', async () => {
  const summary = { total: { value: 40 }, failed: { value: 3 } };
  await using plugin = await open({ 'GET /api/v1/insights/summary': summary });
  expect((await plugin.collect('week')).stat).toMatchObject([{ value: 40 }, { value: 3 }]);
  await using closed = await open({ 'GET /api/v1/insights/summary': reply(403) });
  expect((await closed.collect('week')).stat ?? []).toEqual([]);
});

it('says what is wrong', async () => {
  const first = 'GET /api/v1/workflows?limit=1&excludePinnedData=true';
  await using locked = await open({ [first]: reply(401) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
  await using other = await open({ [first]: '<html></html>' });
  await expect(other.test()).rejects.toThrow('There is no n8n at this address');
  await using broken = await open({ 'GET /healthz': reply(503) });
  expect((await broken.collect('state')).app).toMatchObject([{ state: 'down' }]);
  expect(runOf({ id: 1, workflowId: 'a', status: 'success', startedAt: null })).toBeUndefined();
});
