import { openPlugin, reply } from '@labstead/kit/test';
import { markSecret } from '@labstead/sdk/runtime';
import { expect, it } from 'vitest';
import { down, over, several } from '../../_notify/test/messages.ts';

const fault = (status: number) =>
  reply(status, { id: 'web.incoming_webhook.general.app_error', message: 'Failed to handle the payload' });
const open = (answer: unknown) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { webhook: 'https://chat.example.com/hooks/abc' },
    answers: { [`POST ${markSecret('webhook')}`]: answer },
  });

it('checks the webhook without sending', async () => {
  await using good = await open(fault(404));
  expect(await good.test()).toEqual({ name: 'Mattermost' });
  await using gone = await open(fault(400));
  await expect(gone.test()).rejects.toMatchObject({ code: 'login' });
  await using other = await open(reply(404, 'page not found'));
  await expect(other.test()).rejects.toThrow('There is no Mattermost webhook');
});
it('sends colored attachments', async () => {
  await using plugin = await open('ok');
  for (const message of [down, several, over]) await plugin.call('notifier.send', message);
  expect(plugin.changes.map(({ body }) => body)).toMatchObject([
    {
      attachments: [
        { color: '#e5484d', title: down.title, title_link: down.link, fallback: `${down.title}. ${down.text}` },
      ],
    },
    { text: '**2 new issues**', attachments: [{}, {}] },
    { silent: true },
  ]);
});
