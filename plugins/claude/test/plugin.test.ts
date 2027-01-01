import { openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const folder = new URL('..', import.meta.url);
const messages = 'POST https://api.anthropic.com/v1/messages';

it('asks the smallest model one short question', async () => {
  await using plugin = await openPlugin(folder, { fields: { key: 'x' }, answers: { [messages]: { content: [] } } });
  expect(await plugin.test()).toMatchObject({ name: 'Claude' });
  expect(plugin.sent).toHaveLength(1);
  expect(plugin.sent[0]!.body).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 16 });
});
it('fails with a wrong key', async () => {
  const error = { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } };
  await using plugin = await openPlugin(folder, { fields: { key: 'x' }, answers: { [messages]: reply(401, error) } });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});
