import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const answers = await fixture(new URL('fixtures/status.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:8080', key: 'test' };

test('shows the service', async () => {
  await using plugin = await openPlugin(folder, { answers, fields });
  expect(await plugin.test()).toEqual({ version: '1.4.0' });
  expect((await plugin.collect()).app).toMatchObject([{ id: 'my-service', state: 'running', version: '1.4.0' }]);
});

test('restarts the service', async () => {
  await using plugin = await openPlugin(folder, { answers, fields });
  await plugin.collect();
  await plugin.act('restart', 'my-service');
  expect(plugin.changes).toMatchObject([{ method: 'POST', path: '/api/restart' }]);
});

test('says that the key is wrong', async () => {
  await using plugin = await openPlugin(folder, { answers, fields });
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});
