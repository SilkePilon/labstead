import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const answers = await fixture(new URL('fixtures/v1.json', import.meta.url));
const open = (more = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    answers: { ...answers, ...more },
    fields: { address: 'http://192.0.2.10:9090', token: 'test' },
  });

test('shows recorded counts', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ version: '1.47.0' });
  const { stat } = await plugin.collect();
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['unread', 2],
    ['active', 3],
    ['archived', 0],
  ]);
  expect(JSON.stringify(stat)).not.toContain('Link 3');
});

test('works with an empty library', async () => {
  const none = { count: 0, results: [] };
  await using plugin = await openPlugin(new URL('..', import.meta.url), {
    answers: { 'GET /api/bookmarks/': none, 'GET /api/bookmarks/archived/': none },
    fields: { address: 'http://192.0.2.10:9090', token: 'test' },
  });
  expect((await plugin.collect()).stat).toMatchObject([{ value: 0 }, { value: 0 }, { value: 0 }]);
});

test('says what is wrong', async () => {
  await using plugin = await open({ 'GET /api/user/profile/': '<html></html>' });
  await expect(plugin.test()).rejects.toThrow('There is no linkding at this address');
  plugin.break(reply(401));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'timeout' });
});
