import { type Answers, fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const answers = await fixture(new URL('fixtures/v5.3.json', import.meta.url));
const open = (more: Answers = {}) =>
  openPlugin(new URL('..', import.meta.url), {
    fields: { address: 'http://192.0.2.10:8080', key: 'test' },
    answers: { ...answers, ...more },
  });
const list = 'GET /v1/models/capabilities';

it('offers the model of a real server', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toEqual({ name: 'LocalAI', version: '5.3.1', about: '1 model' });
  expect(await plugin.call('assistant.list')).toMatchObject([{ id: 'qwen3-tiny' }]);
});
it('puts models first that say they can use tools, and leaves out other kinds', async () => {
  const data = [
    { id: 'plain-20b', capabilities: ['chat'] },
    { id: 'loaded-20b', capabilities: ['chat'], loaded: true },
    { id: 'tools-20b', capabilities: ['chat', 'tools'] },
    { id: 'whisper', capabilities: ['transcript'] },
  ];
  await using plugin = await open({ [list]: { data } });
  const offered = (await plugin.call('assistant.list')) as { id: string }[];
  expect(offered.map(({ id }) => id)).toEqual(['tools-20b', 'loaded-20b', 'plain-20b']);
});
it('says what is wrong', async () => {
  await using empty = await open({ [list]: { data: [] } });
  await expect(empty.test()).rejects.toThrow('no model for chats');
  const body = { error: { code: 401, message: 'An authentication key is required', type: 'invalid_request_error' } };
  await using locked = await open({ [list]: reply(401, body) });
  await expect(locked.test()).rejects.toMatchObject({ code: 'login' });
});
