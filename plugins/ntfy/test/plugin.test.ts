import { openPlugin, reply } from '@labstead/kit/test';
import { markSecret } from '@labstead/sdk/runtime';
import { expect, it } from 'vitest';
import { down, over, several } from '../../_notify/test/messages.ts';

const auth = `GET /${markSecret('topic')}/auth`;
const open = (answers: Record<string, unknown> = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'https://ntfy.sh', topic: 'a-long-topic' },
    answers: {
      'GET /v1/health': { healthy: true },
      'GET /v1/account': { username: '*' },
      [auth]: { success: true },
      'POST /': { id: 'x' },
      ...answers,
    },
  });

it('sends with a priority, a button and the same number for the end', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ about: 'Anyone who knows the topic can read the messages' });
  for (const message of [down, over, several, { ...down, urgent: true }]) await plugin.call('notifier.send', message);
  expect(plugin.changes.map(({ body }) => body)).toMatchObject([
    { title: down.title, priority: 4, sequence_id: 'issue-1', actions: [{ action: 'view', url: down.link }] },
    { title: over.title, priority: 2, sequence_id: 'issue-1' },
    { message: `${down.title}. ${down.text}\nVolume photos. Full in 4 weeks` },
    { priority: 5 },
  ]);
});
it('explains what is wrong', async () => {
  await using other = await open({ 'GET /v1/health': 'Hello' });
  await expect(other.test()).rejects.toThrow('There is no ntfy server at this address');
  await using topic = await open({ [auth]: reply(404) });
  await expect(topic.test()).rejects.toThrow('A topic has up to 64');
  await using closed = await open({ [auth]: reply(403), 'POST /': reply(403) });
  await closed.test();
  await expect(closed.call('notifier.send', down)).rejects.toThrow('This topic is protected');
});
