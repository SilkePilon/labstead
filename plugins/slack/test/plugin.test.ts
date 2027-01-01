import { openPlugin, reply } from '@labstead/kit/test';
import { markSecret } from '@labstead/sdk/runtime';
import { expect, it } from 'vitest';
import { down, many, over, several } from '../../_notify/test/messages.ts';

const key = `POST ${markSecret('webhook')}`;
const open = (answer: unknown) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { webhook: 'https://hooks.slack.com/services/T/B/x' },
    answers: { [key]: answer },
  });

it('checks the address without sending anything', async () => {
  await using good = await open(reply(400, 'no_text'));
  expect(await good.test()).toEqual({ name: 'Slack' });
  expect(good.sent.map(({ body }) => body)).toEqual([{}]);
  await using gone = await open(reply(404, 'no_service'));
  await expect(gone.test()).rejects.toMatchObject({ code: 'login', message: expect.stringContaining('deleted') });
});
it('sends a colored message with a button', async () => {
  await using plugin = await open('ok');
  for (const message of [down, several, many, over]) await plugin.call('notifier.send', message);
  const bodies = plugin.sent.map(({ body }) => body as { text: string; attachments: { blocks: object[] }[] });
  expect(bodies[0]).toMatchObject({
    text: '*my_app is down*',
    attachments: [
      {
        color: '#e5484d',
        blocks: [
          { type: 'section', text: { type: 'plain_text', text: down.text } },
          { type: 'actions', elements: [{ url: down.link }] },
        ],
      },
    ],
  });
  expect(bodies[1]!.attachments[0]).toMatchObject({
    blocks: [{ text: { text: '*my_app is down*\nExit &lt;1&gt; &amp; out of memory' } }],
  });
  expect(bodies[2]!.attachments).toHaveLength(16);
  expect(bodies[2]!.attachments.at(-1)).toMatchObject({ blocks: [{ text: { text: '15 more' } }, { type: 'actions' }] });
  expect(bodies[3]!.text).toBe('my_app is running again');
});
it('tells why Slack refuses', async () => {
  await using plugin = await open(reply(410, 'channel_is_archived'));
  await expect(plugin.call('notifier.send', down)).rejects.toThrow('The channel is archived');
});
