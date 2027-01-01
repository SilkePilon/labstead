import { openPlugin, reply } from '@labstead/kit/test';
import { markSecret } from '@labstead/sdk/runtime';
import { expect, it } from 'vitest';
import { down, many, several } from '../../_notify/test/messages.ts';

const webhook = markSecret('webhook');
const open = (answer: unknown) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { webhook: 'https://example.com/workflows/1/triggers/manual/paths/invoke' },
    answers: { [`GET ${webhook}`]: reply(405), [`POST ${webhook}`]: answer },
  });

it('sends a card with colors and a button, below 28 KB', async () => {
  await using plugin = await open(reply(202));
  expect(await plugin.test()).toMatchObject({ name: 'Microsoft Teams' });
  for (const message of [down, several, many]) await plugin.call('notifier.send', message);
  const bodies = plugin.changes.map(({ body }) => body as { attachments: { content: { body: object[] } }[] });
  expect(bodies[0]).toMatchObject({
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          type: 'AdaptiveCard',
          body: [{ type: 'Container', style: 'attention', items: [{ text: 'my\\_app is down' }, {}] }],
          actions: [{ type: 'Action.OpenUrl', url: down.link }],
        },
      },
    ],
  });
  expect(bodies[1]!.attachments[0]!.content.body).toHaveLength(3);
  expect(JSON.stringify(bodies[2]).length).toBeLessThan(28_000);
});
it('tells that the workflow is gone', async () => {
  await using plugin = await open(reply(404, { error: { code: 'WorkflowNotFound' } }));
  await expect(plugin.call('notifier.send', down)).rejects.toMatchObject({ code: 'login' });
});
