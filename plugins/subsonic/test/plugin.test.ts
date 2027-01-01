import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { answer, openMusic, testMusic } from '../../_subsonic/test/suite.ts';

const service = { plugin: 'subsonic', file: 'airsonic' } as const;
testMusic({ ...service, name: 'music server with the Subsonic API' });

test('names the server, and never sends the password itself', async () => {
  await using plugin = await openMusic(service);
  expect(await plugin.test()).toMatchObject({ name: 'Airsonic', cannot: [] });
  const { query } = await plugin.call('connect.session');
  expect(query).toMatchObject({ u: 'admin', t: expect.stringMatching(/^[0-9a-f]{32}$/) });
  expect(query.s).toMatch(/^[0-9a-f]{32}$/);
  expect(query.t).not.toBe(createHash('md5').update('test').digest('hex'));
  plugin.answer('GET /rest/ping.view', answer({ type: 'gonic', serverVersion: '0.17.0' }));
  expect(await plugin.test()).toMatchObject({ name: 'Gonic', version: '0.17.0' });
});

test('shows a recorded stream that is converted, and counts', async () => {
  await using plugin = await openMusic(service);
  const { stream, stat, event } = await plugin.collect();
  expect(stream).toMatchObject([{ name: 'Track 2', method: 'transcoding', quality: 'MP3', audio: 'FLAC' }]);
  expect(stat!.map(({ id, value }) => [id, value])).toEqual([
    ['albums', 2],
    ['artists', 2],
    ['users', 1],
  ]);
  expect(event).toHaveLength(2);
});
