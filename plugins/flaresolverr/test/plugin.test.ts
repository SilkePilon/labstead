import { openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const ready = { msg: 'FlareSolverr is ready!', version: '3.5.2', userAgent: 'Mozilla/5.0' };
const open = (answer: unknown) =>
  openPlugin(folder, { answers: { 'GET /': answer }, fields: { address: 'http://192.0.2.10:8191' } });

test('shows that it runs', async () => {
  await using plugin = await open(ready);
  expect(await plugin.test()).toEqual({ name: 'FlareSolverr', version: '3.5.2' });
  expect((await plugin.collect()).app).toMatchObject([
    { state: 'running', version: '3.5.2', addresses: ['192.0.2.10:8191'] },
  ]);
});

test('shows that it is down', async () => {
  await using plugin = await open(reply(500, 'Chrome failed'));
  expect((await plugin.collect()).app).toMatchObject([{ state: 'down' }]);
  plugin.break('refused');
  expect((await plugin.collect()).app).toMatchObject([{ state: 'down', problem: 'Connection refused' }]);
});

test('says what is wrong with the address', async () => {
  await using plugin = await open({ hello: 'world' });
  await expect(plugin.test()).rejects.toThrow('There is no FlareSolverr at this address');
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
