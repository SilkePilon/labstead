import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const STATUS = 'GET /api/v1/info/status';
const answers = await fixture(new URL('fixtures/v3.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:8080' },
  });

test('shows the recorded state and use', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '3.6.3' });
  const { app, stat } = await plugin.collect();
  expect(app).toMatchObject([{ state: 'running', version: '3.6.3', addresses: ['192.0.2.10:8080'] }]);
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['actions', 1],
    ['week', 0],
  ]);
});

test.each([401, 403, 404])('works when the use is closed with %i', async (status) => {
  await using plugin = await open({
    'GET /api/v1/info/requests': reply(status),
    'GET /api/v1/info/wau': reply(status),
  });
  const { app, stat } = await plugin.collect();
  expect(app).toMatchObject([{ state: 'running' }]);
  expect(stat).toEqual([]);
});

test('shows when it is down', async () => {
  await using plugin = await open({ [STATUS]: { status: 'DOWN', version: '3.6.3' } });
  expect((await plugin.collect('state')).app).toMatchObject([{ state: 'down', problem: 'DOWN' }]);
  plugin.break('refused');
  expect((await plugin.collect('state')).app).toMatchObject([{ state: 'down', problem: expect.any(String) }]);
});

test('says what is wrong', async () => {
  await using plugin = await open({ [STATUS]: {} });
  await expect(plugin.test()).rejects.toThrow('There is no Stirling PDF at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
