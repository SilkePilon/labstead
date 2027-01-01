import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const answers = await fixture(new URL('fixtures/jackett.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:9117' };
const open = (more = {}) => openPlugin(folder, { answers: { ...answers, ...more }, fields });

test('shows indexers and the last error', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Jackett', version: '0.25.388' });
  const { indexer } = await plugin.collect();
  expect(indexer).toMatchObject([
    { id: 'internetarchive', name: 'Internet Archive', state: 'working', access: 'public' },
  ]);
  const broken = { id: 'x', name: 'X', type: 'semi-private', configured: true, last_error: 'Login failed\n at Foo' };
  plugin.answer('GET /api/v2.0/indexers', [broken, { ...broken, id: 'y', configured: false }]);
  expect((await plugin.collect()).indexer).toMatchObject([
    { id: 'x', state: 'failing', access: 'semiPrivate', problem: 'Login failed' },
  ]);
});

test('tests an indexer', async () => {
  await using plugin = await open({ 'POST /api/v2.0/indexers/internetarchive/test': '' });
  await plugin.collect();
  await plugin.act('test', 'internetarchive');
  expect(plugin.changes).toMatchObject([{ path: '/api/v2.0/indexers/internetarchive/test' }]);
  plugin.answer('POST /api/v2.0/indexers/internetarchive/test', reply(500, { error: 'No answer' }));
  await expect(plugin.act('test', 'internetarchive')).rejects.toMatchObject({ code: 'service' });
});

test('tells a wrong password from a wrong address', async () => {
  await using plugin = await open({ 'GET /api/v2.0/indexers': '<html><title>Jackett</title></html>' });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.answer('GET /api/v2.0/indexers', '<html>Welcome to nginx</html>');
  await expect(plugin.test()).rejects.toThrow('There is no Jackett at this address');
  plugin.answer('GET /api/v2.0/indexers', []);
  expect((await plugin.collect()).indexer).toEqual([]);
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
