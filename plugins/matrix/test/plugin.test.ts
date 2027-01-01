import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { down, over, several } from '../../_notify/test/messages.ts';

const api = '/_matrix/client/v3';
const room = encodeURIComponent('!abc:example.com');
const open = (answers: Record<string, unknown> = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'https://matrix.example.com', token: 'x', room: '#home:example.com' },
    answers: {
      [`GET ${api}/account/whoami`]: { user_id: '@home:example.com' },
      [`POST ${api}/join/${encodeURIComponent('#home:example.com')}`]: { room_id: '!abc:example.com' },
      [`GET ${api}/rooms/${room}/state/m.room.encryption/`]: reply(404, { errcode: 'M_NOT_FOUND' }),
      ...answers,
    },
  });

it('asks for a room without encryption that it may enter', async () => {
  await using good = await open();
  expect(await good.test()).toEqual({ name: 'Matrix', about: 'Sends as @home:example.com' });
  await using secret = await open({ [`GET ${api}/rooms/${room}/state/m.room.encryption/`]: { algorithm: 'm.megolm' } });
  await expect(secret.test()).rejects.toThrow('This room is encrypted');
  await using closed = await open({ [`POST ${api}/join/${encodeURIComponent('#home:example.com')}`]: reply(403) });
  await expect(closed.test()).rejects.toThrow('Invite it first');
});
it('tells when a message is refused', async () => {
  await using plugin = await open();
  for (const message of [down, several, over]) await expect(plugin.call('notifier.send', message)).rejects.toThrow();
  const [first] = plugin.changes.filter(({ method }) => method === 'PUT');
  expect(first!.path).toMatch(/\/send\/m\.room\.message\/[0-9a-f-]{36}$/);
  expect(first!.body).toMatchObject({ msgtype: 'm.text', format: 'org.matrix.custom.html' });
});
