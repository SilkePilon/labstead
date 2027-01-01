import { expect, test } from 'vitest';
import { answer, openMusic, testMusic } from '../../_subsonic/test/suite.ts';

const service = { plugin: 'navidrome', file: 'navidrome' } as const;
testMusic({ ...service, name: 'Navidrome' });

test('connects with one sign-in for both interfaces', async () => {
  await using plugin = await openMusic(service);
  expect(await plugin.test()).toEqual({ version: '0.66.0', cannot: [] });
  expect(await plugin.call('connect.session')).toMatchObject({
    headers: { 'X-ND-Authorization': expect.stringMatching(/^Bearer /) },
    query: { u: 'admin' },
  });
  plugin.answer('GET /rest/getUser.view', answer({ user: { adminRole: false } }));
  plugin.answer('GET /rest/getUser.view?username=admin', answer({ user: { adminRole: false } }));
  expect(await plugin.test()).toMatchObject({ cannot: ['run', 'scan'] });
  plugin.answer('GET /rest/ping.view', answer({ type: 'gonic' }));
  await expect(plugin.test()).rejects.toThrow('There is no Navidrome at this address');
});

test('shows recorded music, counts and sizes', async () => {
  await using plugin = await openMusic(service);
  const { stream, stat, folder, job, event } = await plugin.collect();
  expect(stream).toMatchObject([{ name: 'Track 2', note: 'Slow Weather, Vervain', position: expect.any(Number) }]);
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['songs', 4],
    ['albums', 2],
    ['artists', 2],
    ['users', 1],
  ]);
  expect(folder).toMatchObject([{ name: 'Music', type: 'music', size: 15_931_332, items: 2, path: '/media/music' }]);
  expect(folder![0]!.largest[0]).toMatchObject({ name: 'Slow Weather, Vervain', usedAt: expect.any(Number) });
  expect(job).toMatchObject([{ state: 'succeeded', lastAt: expect.any(Number) }]);
  expect(event).toHaveLength(2);
});

test('leaves out the last use when others listen too', async () => {
  const users = { user: [{ username: 'alex' }, { username: 'sam' }] };
  await using plugin = await openMusic(service, { 'GET /rest/getUsers.view': answer({ users }) });
  const { folder } = await plugin.collect('library');
  expect(folder![0]!.largest.every(({ usedAt }: { usedAt?: number }) => usedAt === undefined)).toBe(true);
});
