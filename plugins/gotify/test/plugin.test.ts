import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { down, many, over } from '../../_notify/test/messages.ts';

const open = (answers: Record<string, unknown> = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'http://192.0.2.10', token: 'A1' },
    answers: {
      'GET /version': { version: '3.2.0' },
      'GET /application': reply(401),
      'POST /message': { id: 1 },
      ...answers,
    },
  });

it('sends with a priority and a link', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Gotify', version: '3.2.0' });
  for (const message of [down, over, many]) await plugin.call('notifier.send', message);
  const bodies = plugin.changes.slice(1).map(({ body }) => body as { message: string });
  expect(bodies).toMatchObject([
    { title: down.title, message: `Exit \\<1\\> & out of memory\n\n[Open details](<${down.link}>)`, priority: 8 },
    { priority: 0 },
    { priority: 8 },
  ]);
  expect(bodies[2]!.message).toContain('more');
});
it('explains what is wrong', async () => {
  await using client = await open({ 'GET /application': [] });
  await expect(client.test()).rejects.toThrow('This is the token of a client');
  await using wrong = await open({ 'POST /message': reply(401) });
  await expect(wrong.test()).rejects.toThrow('The app token is wrong');
  await using other = await open({ 'GET /version': 'Hello' });
  await expect(other.test()).rejects.toThrow('There is no Gotify server');
});
