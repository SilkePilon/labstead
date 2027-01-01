import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { test as check, down, over, several } from '../../_notify/test/messages.ts';

const open = (answers: Record<string, unknown> = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'http://192.0.2.10:8000', name: 'home', tag: 'alerts' },
    answers: {
      'GET /json/urls/home?privacy=1&tag=alerts': { tags: [], urls: [{}, {}] },
      'POST /notify/home': 'ok',
      ...answers,
    },
  });

it('sends with a type and a tag', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'Apprise', about: '2 services' });
  for (const message of [down, several, over, check]) await plugin.call('notifier.send', message);
  expect(plugin.changes.map(({ body }) => body)).toMatchObject([
    { title: down.title, body: `${down.text}\n\n${down.link}`, type: 'failure', tag: 'alerts' },
    { type: 'failure' },
    { type: 'success' },
    { type: 'info' },
  ]);
});
it('explains what is wrong', async () => {
  await using empty = await open({ 'GET /json/urls/home?privacy=1&tag=alerts': reply(204) });
  await expect(empty.test()).rejects.toThrow('There are no services');
  await using wrong = await open({ 'GET /json/urls/home?privacy=1&tag=alerts': reply(401) });
  await expect(wrong.test()).rejects.toMatchObject({ code: 'login' });
  await using failed = await open({ 'POST /notify/home': reply(424, { error: 'x' }) });
  await expect(failed.call('notifier.send', down)).rejects.toThrow('At least one service');
});
