import { openPlugin, reply } from '@labstead/kit/test';
import { markSecret } from '@labstead/sdk/runtime';
import { expect, it } from 'vitest';
import { test as check, down, many, over, several } from '../../_notify/test/messages.ts';

const webhook = markSecret('webhook');
const open = () =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { webhook: 'https://discord.com/api/webhooks/1/abc' },
    answers: {
      [`GET ${webhook}`]: { id: '1', type: 1, name: 'Home', channel_id: '2' },
      [`POST ${webhook}`]: { id: '77' },
      [`PATCH ${webhook}/messages/77`]: { id: '77' },
    },
  });

it('sends an embed with a button and changes it when the issue is over', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ name: 'Discord', about: 'Sends as Home', same: '1' });
  await plugin.call('notifier.send', down);
  await plugin.call('notifier.send', over);
  const [first, second] = plugin.changes;
  expect(first).toMatchObject({
    query: { wait: true, with_components: true },
    body: {
      embeds: [{ title: 'my\\_app is down', description: 'Exit \\<1\\> & out of memory', color: 0xe5484d }],
      allowed_mentions: { parse: [] },
      components: [{ type: 1, components: [{ type: 2, style: 5, url: down.link }] }],
    },
  });
  expect(first!.body).not.toHaveProperty('flags');
  expect(second).toMatchObject({ method: 'PATCH', body: { embeds: [{ color: 0x30a46c }] } });
});
it('stays within the limits and is silent for good news', async () => {
  await using plugin = await open();
  for (const message of [several, many, { ...over, id: 'unknown' }, check]) await plugin.call('notifier.send', message);
  const bodies = plugin.changes.map(({ body }) => body as { embeds: { title: string; description: string }[] });
  expect(bodies[0]).toMatchObject({ content: '**2 new issues**', embeds: [{}, {}] });
  expect(bodies[1]!.embeds).toHaveLength(10);
  const letters = bodies[1]!.embeds.reduce((sum, { title, description }) => sum + title.length + description.length, 0);
  expect(letters).toBeLessThanOrEqual(6000);
  expect(bodies[1]).toMatchObject({ content: '**30 new issues**, 20 more' });
  expect(bodies[2]).toMatchObject({ flags: 4096 });
  expect(bodies[3]).not.toHaveProperty('flags');
});
it('tells that the webhook is gone', async () => {
  await using plugin = await open();
  plugin.break(reply(404, { code: 10015 }));
  await expect(plugin.test()).rejects.toThrow('The webhook was deleted');
  await expect(plugin.call('notifier.send', down)).rejects.toThrow('The webhook was deleted');
  plugin.break('blocked');
  await expect(plugin.test()).rejects.toThrow('not the address of a Discord webhook');
  plugin.break(reply(429, { retry_after: 3 }));
  await expect(plugin.call('notifier.send', down)).rejects.toMatchObject({ code: 'limit' });
});
