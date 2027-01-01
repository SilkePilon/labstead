import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { test as check, down, many, over } from '../../_notify/test/messages.ts';

const at = (path: string) => `POST https://api.pushover.net/1/${path}.json`;
const open = (answers: Record<string, unknown> = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { user: 'u', token: 't', device: 'phone' },
    answers: {
      [at('users/validate')]: { status: 1, devices: ['phone', 'tablet'] },
      [at('messages')]: { status: 1, request: 'x' },
      ...answers,
    },
  });

it('sends with a priority and a link, within the limits', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Pushover', about: '2 devices' });
  for (const message of [down, many, over, check]) await plugin.call('notifier.send', message);
  const bodies = plugin.sent.slice(1).map(({ body }) => body as { message: string });
  expect(bodies).toMatchObject([
    { title: down.title, message: down.text, priority: 1, url: down.link, url_title: 'Open details', device: 'phone' },
    { priority: 1 },
    { priority: -1 },
    { priority: 0 },
  ]);
  expect(bodies[1]!.message.length).toBeLessThanOrEqual(1024);
  expect(bodies[1]!.message).toMatch(/\d+ more$/);
});
it('explains wrong keys and a full month', async () => {
  await using user = await open({ [at('users/validate')]: reply(400, { status: 0, errors: ['user key is invalid'] }) });
  await expect(user.test()).rejects.toMatchObject({ code: 'login', message: 'The user key is wrong' });
  await using token = await open({
    [at('users/validate')]: reply(400, { status: 0, errors: ['application token is invalid'] }),
  });
  await expect(token.test()).rejects.toThrow('The API token is wrong');
  await using full = await open({ [at('messages')]: reply(429, { status: 0 }) });
  await expect(full.call('notifier.send', down)).rejects.toMatchObject({ code: 'limit' });
});
